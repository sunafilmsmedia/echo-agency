import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase, type AgencySettings, type ClientPortalCode, type ClientJournalEntry, type Client } from "@/integrations/supabase/client";
import { toast } from "sonner";

// ─── Agency settings ─────────────────────────────────────────────────────────

export function useAgencySettings() {
  return useQuery({
    queryKey: ["agency-settings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("agency_settings")
        .select("*")
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data as AgencySettings | null;
    },
  });
}

export function useAgencySettingsBySlug(slug: string | undefined) {
  return useQuery({
    queryKey: ["agency-settings-slug", slug],
    enabled: !!slug,
    queryFn: async () => {
      // Page publique : on ne reçoit que le nom et la couleur, par une fonction Supabase.
      const { data, error } = await supabase.rpc("public_agency_by_slug", { p_slug: slug! });
      if (error) throw error;
      const row = ((data ?? []) as Pick<AgencySettings, "id" | "name" | "slug" | "color">[])[0];
      return row ?? null;
    },
  });
}

export function useUpdateAgencySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<AgencySettings>) => {
      // Find existing row (singleton-style)
      const { data: existing } = await supabase.from("agency_settings").select("id").limit(1).maybeSingle();
      if (existing) {
        const { error } = await supabase.from("agency_settings").update(payload).eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("agency_settings").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agency-settings"] });
      qc.invalidateQueries({ queryKey: ["agency-settings-slug"] });
      toast.success("Réglages sauvegardés");
    },
    onError: (e: any) => toast.error(e?.message ?? "Erreur lors de la sauvegarde"),
  });
}

// ─── Client portal codes ─────────────────────────────────────────────────────

function generateAccessCode(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

export function useClientPortalCodes() {
  return useQuery({
    queryKey: ["client-portal-codes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("client_portal_codes").select("*");
      if (error) throw error;
      return data as ClientPortalCode[];
    },
  });
}

export function useEnsureClientCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (clientId: string): Promise<string> => {
      // Existing?
      const { data: existing } = await supabase
        .from("client_portal_codes")
        .select("access_code")
        .eq("client_id", clientId)
        .maybeSingle();
      if (existing) return existing.access_code;
      // Create new (retry on collision)
      for (let i = 0; i < 5; i++) {
        const code = generateAccessCode();
        const { error } = await supabase.from("client_portal_codes").insert({ client_id: clientId, access_code: code });
        if (!error) return code;
        if (error.code !== "23505") throw error; // not a unique violation → real error
      }
      throw new Error("Impossible de générer un code unique");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["client-portal-codes"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Erreur"),
  });
}

export function useRegenerateClientCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (clientId: string): Promise<string> => {
      await supabase.from("client_portal_codes").delete().eq("client_id", clientId);
      for (let i = 0; i < 5; i++) {
        const code = generateAccessCode();
        const { error } = await supabase.from("client_portal_codes").insert({ client_id: clientId, access_code: code });
        if (!error) return code;
        if (error.code !== "23505") throw error;
      }
      throw new Error("Impossible de générer un code unique");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["client-portal-codes"] });
      toast.success("Nouveau code généré");
    },
    onError: (e: any) => toast.error(e?.message ?? "Erreur"),
  });
}

export function useResendClientInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (clientId: string) => {
      const { data, error } = await supabase.functions.invoke("send-client-access-code", {
        body: { action: "resend", client_id: clientId },
      });
      if (error) {
        const body = await (error as any).context?.json?.().catch(() => null);
        if (body?.error === "MISSING_CLIENT_EMAIL") throw new Error("Ce client n'a pas d'email — ajoute-le dans Client Management");
        throw new Error(body?.message ?? body?.error ?? error.message);
      }
      return data as { sentTo: string };
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["client-portal-codes"] });
      toast.success(`Invitation renvoyée à ${data?.sentTo ?? "le client"}`);
    },
    onError: (e: any) => toast.error(e?.message ?? "Erreur lors de l'envoi"),
  });
}

// ─── Resolve code → client + agency snapshot (for portal) ────────────────────

export interface PortalSnapshot {
  client: Client;
  agency: AgencySettings;
  accessCode: string;
}

export function useResolveAccessCode(code: string | null) {
  return useQuery({
    queryKey: ["resolve-code", code],
    enabled: !!code,
    queryFn: async (): Promise<PortalSnapshot | null> => {
      // La fonction vérifie le code et ne renvoie que la fiche de ce client
      // et l'identité de l'agence (aucune clé, aucune note interne).
      const upperCode = (code || "").trim().toUpperCase();
      const { data, error } = await supabase.rpc("portal_snapshot", { p_code: upperCode });
      if (error) throw error;
      const client = (data as { client?: Client } | null)?.client;
      const agency = (data as { agency?: AgencySettings } | null)?.agency;
      if (!client || !agency) return null;
      return { client: client as Client, agency: agency as AgencySettings, accessCode: upperCode };
    },
  });
}

// ─── Journal entries ─────────────────────────────────────────────────────────

export function useClientJournal(clientId: string | undefined) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["client-journal", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_journal_entries")
        .select("*")
        .eq("client_id", clientId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as ClientJournalEntry[];
    },
  });

  // Realtime
  useEffect(() => {
    if (!clientId) return;
    const channel = supabase
      .channel(`journal:${clientId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "client_journal_entries", filter: `client_id=eq.${clientId}` },
        () => qc.invalidateQueries({ queryKey: ["client-journal", clientId] })
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [clientId, qc]);

  return query;
}

export function useAddJournalEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { client_id: string; content: string; author: "client" | "agency" }) => {
      const { error } = await supabase.from("client_journal_entries").insert(payload);
      if (error) throw error;
      // Fire-and-forget email notification when the CLIENT posts.
      // We don't await it — it shouldn't block the UI, and failures don't block the insert.
      if (payload.author === "client") {
        supabase.functions.invoke("notify-journal-entry", {
          body: {
            clientId: payload.client_id,
            content: payload.content,
            author: payload.author,
          },
        }).catch((err) => console.warn("[notify-journal-entry] failed:", err));
      }
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["client-journal", vars.client_id] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Erreur"),
  });
}

// ─── Portail client : carnet partagé via les fonctions à code d'accès ────────
// Le portail ne lit pas la table : la fonction vérifie le code du client.

export function usePortalJournal(code: string | null, clientId: string | undefined) {
  return useQuery({
    queryKey: ["client-journal", clientId],
    enabled: !!code && !!clientId,
    refetchInterval: 20000, // les réponses de l'agence apparaissent sans recharger
    queryFn: async () => {
      const { data, error } = await supabase.rpc("portal_journal", { p_code: code });
      if (error) throw error;
      return (data ?? []) as ClientJournalEntry[];
    },
  });
}

export function usePortalAddJournalEntry(code: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (content: string) => {
      const { data: clientId, error } = await supabase.rpc("portal_add_journal_entry", { p_code: code, p_content: content });
      if (error) throw error;
      // Courriel à l'agence, sans bloquer l'écran.
      supabase.functions
        .invoke("notify-journal-entry", { body: { clientId, content, author: "client" } })
        .catch((err) => console.warn("[notify-journal-entry] failed:", err));
      return clientId as string;
    },
    onSuccess: (clientId) => {
      qc.invalidateQueries({ queryKey: ["client-journal", clientId] });
    },
    onError: () => toast.error("Ta note n'a pas pu être publiée. Réessaie dans un instant."),
  });
}

// Écran de connexion : le code existe-t-il ?
export async function checkPortalCode(code: string): Promise<{ valid: boolean; error: boolean }> {
  const { data, error } = await supabase.rpc("portal_check_code", { p_code: code });
  return { valid: data === true, error: !!error };
}
