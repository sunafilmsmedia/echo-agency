import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Analyse de vente d'un appel, faite par l'IA (edge function ghl-calls-sync).
export interface SalesCallAnalysis {
  id: string;
  client_id: string;
  call_date: string;
  direction: string | null;
  duration_sec: number | null;
  contact_name: string | null;
  call_type: string | null;      // Découverte, Suivi / Closing, Pas une vente, Trop court
  deal_status: string | null;    // signé / accord verbal, chaud, neutre / à suivre, perdu / pas fit, pas une vente
  close_probability: number | null; // %
  score: number | null;          // sur 10
  summary: string | null;
  progress: string | null;       // ce qui a changé depuis l'appel précédent
  analysis_md: string | null;    // analyse complète, en markdown
  drive_file_url: string | null;
}

// Appels analysés, du plus récent au plus ancien. La vue ne contient ni la
// transcription ni les numéros de téléphone.
export function useSalesCallAnalyses() {
  return useQuery({
    queryKey: ["sales-call-analyses"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sales_call_analyses")
        .select("*")
        .order("call_date", { ascending: false })
        .limit(1000);
      if (error) throw error;
      // Les colonnes numériques peuvent arriver en texte : on les remet en nombres.
      const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
      return ((data ?? []) as SalesCallAnalysis[]).map((r) => ({
        ...r,
        score: num(r.score),
        close_probability: num(r.close_probability),
        duration_sec: num(r.duration_sec),
      }));
    },
  });
}
