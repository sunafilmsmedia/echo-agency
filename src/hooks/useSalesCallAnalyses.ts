import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Analyse d'un appel faite par l'IA (edge function ghl-calls-sync).
export interface CallCoaching {
  summary?: string;
  outcome?: string;
  objections?: string[];
  next_step?: string;
  strengths?: string[];
  improvements?: string[];
  score?: number; // 1 à 10
}

export interface SalesCallAnalysis {
  id: string;
  client_id: string;
  call_date: string;
  direction: string | null;
  duration_sec: number | null;
  summary: string | null;
  coaching: CallCoaching;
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
      return (data ?? []) as SalesCallAnalysis[];
    },
  });
}
