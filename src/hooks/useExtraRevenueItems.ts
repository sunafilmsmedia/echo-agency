import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase, type ExtraRevenueItem } from "@/integrations/supabase/client";
import { toast } from "sonner";

function currentPeriod() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return {
    start: start.toISOString().split("T")[0],
    end: end.toISOString().split("T")[0],
  };
}

async function invalidateAll(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ["extra-revenue-items"] });
  qc.invalidateQueries({ queryKey: ["revenue-metrics"] });
  qc.invalidateQueries({ queryKey: ["revenue-metrics-ytd"] });
  qc.invalidateQueries({ queryKey: ["revenue-metrics-history"] });
}

// Extra revenue for a given month — defaults to the current one. Past
// months are never deleted, just not editable from the quick-add form;
// pass an explicit period to look one up (see MonthDetail in RevenueTab).
export function useExtraRevenueItems(period?: { start: string; end: string }) {
  const { start, end } = period ?? currentPeriod();
  return useQuery({
    queryKey: ["extra-revenue-items", start],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("extra_revenue_items")
        .select("*")
        .eq("period_start", start)
        .eq("period_end", end)
        .order("created_at");
      if (error) throw error;
      return data as ExtraRevenueItem[];
    },
  });
}

export function useCreateExtraRevenueItem() {
  const qc = useQueryClient();
  const { start, end } = currentPeriod();
  return useMutation({
    mutationFn: async (payload: { label: string; amount: number }) => {
      const { error } = await supabase.from("extra_revenue_items").insert([{
        ...payload,
        period_start: start,
        period_end: end,
      }]);
      if (error) throw error;
    },
    onSuccess: () => invalidateAll(qc),
    onError: () => toast.error("Erreur lors de l'ajout"),
  });
}

export function useDeleteExtraRevenueItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("extra_revenue_items").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => invalidateAll(qc),
    onError: () => toast.error("Erreur lors de la suppression"),
  });
}
