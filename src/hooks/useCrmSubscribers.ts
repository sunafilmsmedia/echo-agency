import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

// Abonné au CRM (SaaS) — séparé des clients d'agence. Table crm_subscribers,
// réservée au propriétaire d'Echo.
export type CrmSubscriberStatus = "installation" | "essai" | "actif" | "en_pause" | "annule";

export interface CrmSubscriber {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  client_id: string | null;        // client d'agence lié, s'il y en a un
  ghl_location_id: string | null;  // sous-compte dans le CRM
  status: CrmSubscriberStatus;
  monthly_price: number;
  setup_fee: number | null;
  started_at: string | null;
  cancelled_at: string | null;
  notes: string | null;
  access_code: string | null;      // code du centre client (page /abonne)
  access_sent_at: string | null;   // dernier envoi du courriel d'accès
  created_at: string;
  updated_at: string;
}

// Utilisation de l'analyse d'appels (vue crm_subscriber_usage).
export interface CrmSubscriberUsage {
  subscriber_id: string;
  calls_total: number;
  analyzed_total: number;
  calls_month: number;
  analyzed_month: number;
  analyzed_seconds_month: number;
  last_call_at: string | null;
}

export type CrmSubscriberWithUsage = CrmSubscriber & { usage: CrmSubscriberUsage | null };

export type CrmSubscriberInput = Omit<CrmSubscriber, "id" | "created_at" | "updated_at" | "access_code" | "access_sent_at">;

const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? 0 : Number(v));

export function useCrmSubscribers() {
  return useQuery({
    queryKey: ["crm-subscribers"],
    queryFn: async (): Promise<CrmSubscriberWithUsage[]> => {
      const [subs, usage] = await Promise.all([
        supabase.from("crm_subscribers").select("*").order("created_at", { ascending: false }),
        supabase.from("crm_subscriber_usage").select("*"),
      ]);
      if (subs.error) throw subs.error;
      if (usage.error) throw usage.error;
      const byId = new Map<string, CrmSubscriberUsage>();
      for (const u of (usage.data ?? []) as CrmSubscriberUsage[]) {
        byId.set(u.subscriber_id, {
          ...u,
          calls_total: num(u.calls_total),
          analyzed_total: num(u.analyzed_total),
          calls_month: num(u.calls_month),
          analyzed_month: num(u.analyzed_month),
          analyzed_seconds_month: num(u.analyzed_seconds_month),
        });
      }
      return ((subs.data ?? []) as CrmSubscriber[]).map((s) => ({
        ...s,
        monthly_price: num(s.monthly_price),
        setup_fee: s.setup_fee == null ? null : num(s.setup_fee),
        usage: byId.get(s.id) ?? null,
      }));
    },
  });
}

function friendlyError(message: string) {
  return message.includes("crm_subscribers_ghl_location_id_key")
    ? "Ce sous-compte CRM est déjà relié à un autre abonné."
    : message;
}

export function useSaveCrmSubscriber() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: CrmSubscriberInput & { id?: string }) => {
      const { error } = id
        ? await supabase.from("crm_subscribers").update({ ...payload, updated_at: new Date().toISOString() }).eq("id", id)
        : await supabase.from("crm_subscribers").insert([payload]);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["crm-subscribers"] });
      toast.success(vars.id ? "Abonné mis à jour." : "Abonné ajouté.");
    },
    onError: (e: Error) => toast.error(friendlyError(e.message)),
  });
}

export function useDeleteCrmSubscriber() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("crm_subscribers").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm-subscribers"] });
      toast.success("Abonné supprimé.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

// Résultat de la synchronisation avec le compte agence du CRM (fonction crm-subscribers-sync).
export interface CrmSyncResult {
  ok: boolean;
  subAccounts?: number;
  added?: string[];
  emailed?: string[];
  notEmailed?: string[];
  updated?: string[];
  includedWithAgency?: number;
  errors?: string[];
  error?: string;
}

export function useSyncCrmSubscribers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<CrmSyncResult> => {
      const { data, error } = await supabase.functions.invoke("crm-subscribers-sync", { body: {} });
      if (error) throw error;
      return data as CrmSyncResult;
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["crm-subscribers"] });
      if (r.error || (r.errors?.length ?? 0) > 0) {
        toast.error(r.error ?? `Synchronisation incomplète : ${r.errors!.length} sous-compte(s) en erreur.`);
        return;
      }
      const added = r.added?.length ?? 0;
      const updated = r.updated?.length ?? 0;
      toast.success(
        added + updated === 0
          ? `Tout est à jour (${r.subAccounts ?? 0} sous-comptes vérifiés, aucun nouvel abonnement).`
          : `${added} abonné(s) ajouté(s), ${updated} mis à jour.`,
      );
    },
    onError: (e: Error) => toast.error(`Synchronisation impossible : ${e.message}`),
  });
}

// Envoie (ou renvoie) à un abonné le courriel avec son code et le lien de son centre client.
export function useSendCrmAccess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (subscriberId: string) => {
      const { data, error } = await supabase.functions.invoke("crm-subscribers-sync", {
        body: { action: "send_access", subscriber_id: subscriberId },
      });
      // En cas de refus, la fonction renvoie la raison dans le corps de la réponse.
      if (error) {
        const reason = await (error as { context?: Response }).context?.json?.().then((b: { reason?: string }) => b?.reason).catch(() => null);
        throw new Error(reason || error.message);
      }
      if (!data?.ok) throw new Error(data?.reason ?? "Envoi impossible.");
      return data as { ok: true; to: string };
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["crm-subscribers"] });
      toast.success(`Accès envoyé à ${r.to}.`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
