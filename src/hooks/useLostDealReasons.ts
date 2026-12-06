import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface LostDealReason {
  id: string;
  position: number;
  label: string;
  count: number;
  detail: string | null;
  examples: string | null;
  period_label: string | null;
  total_lost: number | null;
}

// Raisons de refus des prospects, classées à partir des appels de vente.
export function useLostDealReasons(enabled = true) {
  return useQuery({
    queryKey: ["lost-deal-reasons"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("lost_deal_reasons")
        .select("*")
        .order("position");
      if (error) throw error;
      return (data ?? []) as LostDealReason[];
    },
  });
}
