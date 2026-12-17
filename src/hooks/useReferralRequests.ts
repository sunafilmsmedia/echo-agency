import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export type ReferralType = "immobilier" | "hypothecaire";

export interface ReferralRequest {
  id: string;
  client_id: string;
  requested_type: ReferralType;
  sector: string;
  details: string | null;
  status: "open" | "done";
  created_at: string;
  handled_at: string | null;
}

export const REFERRAL_LABEL: Record<ReferralType, string> = {
  immobilier: "courtier immobilier",
  hypothecaire: "courtier hypothécaire",
};

// Types de courtier qu'un client peut demander, selon son propre métier :
// un courtier hypothécaire demande un immobilier, et l'inverse. Métier
// inconnu ou autre (Airbnb, etc.) : les deux sont offerts.
export function referralTypesFor(industry: string | null | undefined): ReferralType[] {
  const s = (industry ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (s.includes("hypo")) return ["immobilier"];
  if (s.includes("immobili")) return ["hypothecaire"];
  return ["immobilier", "hypothecaire"];
}

// Demandes d'un client (portail).
export function useClientReferralRequests(clientId: string | undefined) {
  return useQuery({
    queryKey: ["referral-requests", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("referral_requests")
        .select("*")
        .eq("client_id", clientId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ReferralRequest[];
    },
  });
}

// Demandes ouvertes de tous les clients (dashboard de l'agence).
export function useOpenReferralRequests() {
  return useQuery({
    queryKey: ["referral-requests", "open"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("referral_requests")
        .select("*")
        .eq("status", "open")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ReferralRequest[];
    },
  });
}

export function useCreateReferralRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { client_id: string; requested_type: ReferralType; sector: string; details: string | null }) => {
      const { error } = await supabase.from("referral_requests").insert(payload);
      if (error) throw error;

      // Trace dans le carnet partagé + courriel à l'agence (même canal que les idées).
      const content =
        `🤝 Demande de référence : ${REFERRAL_LABEL[payload.requested_type]}\n` +
        `Secteur : ${payload.sector}` +
        (payload.details ? `\nDétails : ${payload.details}` : "");
      const { error: journalError } = await supabase
        .from("client_journal_entries")
        .insert({ client_id: payload.client_id, content, author: "client" });
      if (!journalError) {
        supabase.functions
          .invoke("notify-journal-entry", { body: { clientId: payload.client_id, content, author: "client" } })
          .catch((err) => console.warn("[notify-journal-entry] failed:", err));
      }
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["referral-requests"] });
      qc.invalidateQueries({ queryKey: ["client-journal", vars.client_id] });
      toast.success("Demande envoyée");
    },
    onError: () => toast.error("La demande n'a pas pu être envoyée"),
  });
}

export function useMarkReferralDone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("referral_requests")
        .update({ status: "done", handled_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["referral-requests"] });
      toast.success("Demande marquée comme traitée");
    },
    onError: () => toast.error("Erreur lors de la mise à jour"),
  });
}

// ─── Portail client : mêmes actions, via les fonctions à code d'accès ────────

export function usePortalReferralRequests(code: string | null, clientId: string | undefined) {
  return useQuery({
    queryKey: ["referral-requests", clientId],
    enabled: !!code && !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("portal_referral_requests", { p_code: code });
      if (error) throw error;
      return (data ?? []) as ReferralRequest[];
    },
  });
}

export function usePortalCreateReferralRequest(code: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { requested_type: ReferralType; sector: string; details: string | null }) => {
      const { data, error } = await supabase.rpc("portal_create_referral_request", {
        p_code: code, p_type: payload.requested_type, p_sector: payload.sector, p_details: payload.details,
      });
      if (error) throw error;
      const res = data as { client_id: string; content: string };
      // Courriel à l'agence (même canal que les idées), sans bloquer l'écran.
      supabase.functions
        .invoke("notify-journal-entry", { body: { clientId: res.client_id, content: res.content, author: "client" } })
        .catch((err) => console.warn("[notify-journal-entry] failed:", err));
      return res.client_id;
    },
    onSuccess: (clientId) => {
      qc.invalidateQueries({ queryKey: ["referral-requests"] });
      qc.invalidateQueries({ queryKey: ["client-journal", clientId] });
      toast.success("Demande envoyée");
    },
    onError: () => toast.error("La demande n'a pas pu être envoyée"),
  });
}
