import { useState, useEffect } from "react";
import { useRevenueMetrics, useRevenueMetricsHistory, useRevenueMetricsYTD, useUpdateRevenueMetrics, useUpdateRevenueMetricsForPeriod, useRevenueGoals, useSaveRevenueGoals } from "@/hooks/useRevenueMetrics";
import { useExpenseItems, useCreateExpenseItem, useDeleteExpenseItem } from "@/hooks/useExpenseItems";
import { useExtraExpenseItems, useCreateExtraExpenseItem, useDeleteExtraExpenseItem, uploadExpenseReceipt } from "@/hooks/useExtraExpenseItems";
import { useExtraRevenueItems, useCreateExtraRevenueItem, useDeleteExtraRevenueItem } from "@/hooks/useExtraRevenueItems";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatCurrency } from "@/lib/utils";
import {
  AreaChart, Area, BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine,
} from "recharts";
import { ChevronDown, Plus, Trash2, TrendingUp, DollarSign, AlertTriangle, Zap, RefreshCw, Pencil, Check, X, History, Paperclip, FileText } from "lucide-react";
import { useStripeRevenue } from "@/hooks/useStripeRevenue";
import { useClients } from "@/hooks/useClients";
import type { Client } from "@/integrations/supabase/client";
import { useCalendlyRdvCount } from "@/hooks/useCalendlyRdvCount";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLostDealReasons, useRefreshFathomClosing } from "@/hooks/useLostDealReasons";

const LOST_BLUE = "hsl(213 90% 60%)";
const COMPLETED_VIOLET = "hsl(262 70% 68%)";

const EXPENSE_CATEGORIES = [
  { key: "salaires_employes",  label: "Salaires Employés" },
  { key: "salaires_direction", label: "Salaires Direction" },
  { key: "systemes_logiciels", label: "Systèmes & Logiciels" },
  { key: "frais_bureau",       label: "Frais de Bureau" },
  { key: "marketing_publicites", label: "Marketing & Publicités" },
  { key: "commodites",         label: "Commodités" },
  { key: "transport",          label: "Transport" },
];

export function RevenueTab() {
  const { data: metrics, isLoading } = useRevenueMetrics();
  const { data: stripe, isLoading: stripeLoading, refetch: refetchStripe } = useStripeRevenue();
  const qc = useQueryClient();
  const { data: history = [] } = useRevenueMetricsHistory();
  const { data: ytd = [] } = useRevenueMetricsYTD();
  const { data: expenseItems = [] } = useExpenseItems();
  const { data: extraExpenseItems = [] } = useExtraExpenseItems();
  const { data: extraRevenueItems = [] } = useExtraRevenueItems();
  const updateMetrics = useUpdateRevenueMetrics();
  const updateMetricsForPeriod = useUpdateRevenueMetricsForPeriod();
  const { data: savedGoals } = useRevenueGoals();
  const saveGoals = useSaveRevenueGoals();
  const createExpense = useCreateExpenseItem();
  const deleteExpense = useDeleteExpenseItem();
  const createExtraExpense = useCreateExtraExpenseItem();
  const deleteExtraExpense = useDeleteExtraExpenseItem();
  const createExtraRevenue = useCreateExtraRevenueItem();
  const deleteExtraRevenue = useDeleteExtraRevenueItem();

  // Itemized extras for the current month (each one labeled, read from DB)
  const extraRevenue  = extraRevenueItems.reduce((s, i) => s + i.amount, 0);
  const extraExpenses = extraExpenseItems.reduce((s, i) => s + i.amount, 0);
  const [newExtraRevenueItem, setNewExtraRevenueItem] = useState<{ label: string; amount: string }>({ label: "", amount: "" });
  const [newExtraExpense, setNewExtraExpense] = useState<{ label: string; amount: string; file: File | null }>({ label: "", amount: "", file: null });
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [mrrGoal, setMrrGoal] = useState(0);
  const [yearlyGoal, setYearlyGoal] = useState(0);
  const [nextYearGoal, setNextYearGoal] = useState(0);
  const [showLossReasons, setShowLossReasons] = useState(false);
  const [growthForm, setGrowthForm] = useState({ leads_per_week: 0, rdv_per_week: 0, closing_rate: 50, clients_per_week: 0 });

  // ─── Auto-computed growth metrics ────────────────────────────
  const { data: allClients = [] } = useClients();
  const growthAuto = (() => {
    const today = new Date();
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const monthEnd   = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    const daysElapsed = (today.getDate());
    const weeksElapsed = Math.max(1, daysElapsed / 7);

    // New active clients created this month
    const newThisMonth = allClients.filter((c) => {
      if (!c.created_at) return false;
      const d = new Date(c.created_at);
      return d >= monthStart && d <= monthEnd && c.status === "active";
    }).length;

    // Churn this month: ONLY clients en bris de contrat this month.
    // "on_hold" = pause temporaire → pas un churn.
    // "completed" = contrat terminé naturellement → pas un churn non plus.
    // Un bris de contrat compte aussi, à la date de l'arrêt.
    const lostDate = (c: (typeof allClients)[number]) =>
      c.status === "contract_broken" && c.contract_break_date
        ? new Date(`${c.contract_break_date}T12:00:00`)
        : c.updated_at ? new Date(c.updated_at) : null;
    const isLost = (c: (typeof allClients)[number]) => c.status === "contract_broken";
    const churnedThisMonth = allClients.filter((c) => {
      const d = isLost(c) ? lostDate(c) : null;
      return !!d && d >= monthStart && d <= monthEnd;
    }).length;

    // Denominator = active + churned this month (clients that were "on the books" this month)
    const activeNow = allClients.filter((c) => c.status === "active").length;
    const denomForChurn = activeNow + churnedThisMonth;
    const churnRate = denomForChurn > 0 ? Math.round((churnedThisMonth / denomForChurn) * 100) : 0;

    // ── Clients signés par mois ──────────────────────────────────
    // Date de signature = la plus ancienne entre le début du contrat et la
    // création de la fiche : les clients importés en lot gardent leur vrai
    // début, ceux signés avant leur premier mois comptent au mois de la signature.
    const ymKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const signings = new Map<string, number>();
    allClients.forEach((c) => {
      if (c.status === "pipeline") return; // pas encore signé
      const created = c.created_at ? ymKey(new Date(c.created_at)) : null;
      const start = c.contract_start_date ? c.contract_start_date.slice(0, 7) : null;
      const key = created && start ? (start < created ? start : created) : (start ?? created);
      if (key) signings.set(key, (signings.get(key) ?? 0) + 1);
    });
    // Bris de contrat par mois, au mois de l'arrêt.
    const losses = new Map<string, number>();
    allClients.forEach((c) => {
      const d = isLost(c) ? lostDate(c) : null;
      if (!d) return;
      const key = ymKey(d);
      losses.set(key, (losses.get(key) ?? 0) + 1);
    });
    // Contrats terminés par mois : statut « Terminé », au mois de fin de contrat
    // (ou du changement de statut si la date de fin manque ou est à venir).
    const completions = new Map<string, number>();
    allClients.forEach((c) => {
      if (c.status !== "completed") return;
      const end = c.contract_end_date ? c.contract_end_date.slice(0, 7) : null;
      const key = end && end <= ymKey(today) ? end : c.updated_at ? ymKey(new Date(c.updated_at)) : null;
      if (key) completions.set(key, (completions.get(key) ?? 0) + 1);
    });
    const currentKey = ymKey(today);
    const signingSeries = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(today.getFullYear(), today.getMonth() - (11 - i), 1);
      const key = ymKey(d);
      return {
        key,
        label: d.toLocaleDateString("fr-CA", { month: "short" }).replace(".", ""),
        fullLabel: d.toLocaleDateString("fr-CA", { month: "long", year: "numeric" }),
        count: signings.get(key) ?? 0,
        lost: -(losses.get(key) ?? 0), // négatif : barre vers le bas
        completed: -(completions.get(key) ?? 0),
        current: key === currentKey,
      };
    });
    // Moyenne sur les 6 derniers mois complets (le mois en cours fausserait la moyenne).
    const last6 = signingSeries.filter((m) => !m.current).slice(-6);
    const avgSignedPerMonth = last6.length > 0 ? +(last6.reduce((t, m) => t + m.count, 0) / last6.length).toFixed(1) : 0;
    let bestMonth: { label: string; count: number } | null = null;
    signings.forEach((count, key) => {
      if (!bestMonth || count > bestMonth.count) {
        const [y, m] = key.split("-").map(Number);
        bestMonth = { label: new Date(y, m - 1, 1).toLocaleDateString("fr-CA", { month: "long", year: "numeric" }), count };
      }
    });

    const brokenContracts = allClients
      .filter((c) => c.status === "contract_broken")
      .sort((a, b) => (b.contract_break_date ?? "").localeCompare(a.contract_break_date ?? ""));

    return {
      brokenContracts,
      clientsPerMonth: newThisMonth,
      signedThisMonth: signings.get(currentKey) ?? 0,
      avgSignedPerMonth,
      bestMonth: bestMonth as { label: string; count: number } | null,
      signingSeries,
      clientsPerWeek: +(newThisMonth / weeksElapsed).toFixed(1),
      churnRate,
      activeNow,
      churnedThisMonth,
    };
  })();

  // ─── Calendly RDV/week (live from API) ───────────────────────
  const calendly = useCalendlyRdvCount();
  const [newExpense, setNewExpense] = useState<{ category: string; label: string; amount: string } | null>(null);
  const [openCategories, setOpenCategories] = useState<Set<string>>(new Set());

  // Objectifs : dernier objectif sauvegardé, peu importe le mois.
  useEffect(() => {
    if (savedGoals) {
      setMrrGoal(savedGoals.mrrGoal);
      setYearlyGoal(savedGoals.yearlyGoal);
      setNextYearGoal(savedGoals.nextYearGoal);
    }
  }, [savedGoals]);
  const goalsDirty = !!savedGoals && (mrrGoal !== savedGoals.mrrGoal || yearlyGoal !== savedGoals.yearlyGoal || nextYearGoal !== savedGoals.nextYearGoal);
  const goalYear = new Date().getFullYear();
  const persistGoals = () => {
    if (goalsDirty) saveGoals.mutate({ mrr_goal: mrrGoal, yearly_goal: yearlyGoal, next_yearly_goal: nextYearGoal });
  };

  useEffect(() => {
    if (metrics) {
      setGrowthForm({
        leads_per_week: metrics.leads_per_week ?? 0,
        rdv_per_week: metrics.rdv_per_week ?? 0,
        closing_rate: metrics.closing_rate ?? 50,
        clients_per_week: metrics.clients_per_week ?? 0,
      });
    }
  }, [metrics]);

  const mrr = metrics?.total_revenue ?? 0;
  const recurringExpenses = expenseItems.reduce((s, i) => s + i.amount, 0);
  const totalExpenses = recurringExpenses + extraExpenses;
  const totalRevenue = mrr + extraRevenue;
  const netProfit = totalRevenue - totalExpenses;

  // Auto-sync when expense/revenue items change (create/delete), recurring or extra —
  // keeps revenue_metrics.extra_expenses/extra_revenue/monthly_expenses current for history/YTD.
  useEffect(() => {
    if (!metrics) return;
    const catTotals: Record<string, number> = {};
    EXPENSE_CATEGORIES.forEach(({ key }) => {
      catTotals[key] = expenseItems.filter((i) => i.category === key).reduce((s, i) => s + i.amount, 0);
    });
    updateMetrics.mutate({
      extra_expenses: extraExpenses,
      extra_revenue: extraRevenue,
      monthly_expenses: recurringExpenses + extraExpenses,
      expense_items_snapshot: expenseItems.map((i) => ({ category: i.category, label: i.label, amount: i.amount })),
      ...catTotals,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenseItems, extraExpenseItems, extraRevenueItems]);

  const submitExtraRevenue = () => {
    const amount = parseFloat(newExtraRevenueItem.amount);
    if (!newExtraRevenueItem.label.trim() || !Number.isFinite(amount) || amount === 0) return;
    createExtraRevenue.mutate({ label: newExtraRevenueItem.label.trim(), amount }, {
      onSuccess: () => {
        toast.success(`+ ${formatCurrency(amount)} ajoutés au revenu du mois (${newExtraRevenueItem.label.trim()})`);
        setNewExtraRevenueItem({ label: "", amount: "" });
      },
    });
  };

  const submitExtraExpense = async () => {
    const amount = parseFloat(newExtraExpense.amount);
    if (!newExtraExpense.label.trim() || !Number.isFinite(amount) || amount === 0) return;
    setUploadingReceipt(true);
    try {
      const receiptUrl = newExtraExpense.file ? await uploadExpenseReceipt(newExtraExpense.file) : null;
      await createExtraExpense.mutateAsync({ label: newExtraExpense.label.trim(), amount, receipt_url: receiptUrl });
      toast.success(`+ ${formatCurrency(amount)} ajoutés aux dépenses extra (${newExtraExpense.label.trim()})`);
      setNewExtraExpense({ label: "", amount: "", file: null });
    } catch (e: any) {
      toast.error(e?.message?.includes("Bucket not found") ? "Erreur upload du PDF" : (e?.message ?? "Erreur lors de l'ajout"));
    } finally {
      setUploadingReceipt(false);
    }
  };

  // Chart data
  const chartData = history.slice(-12).map((m) => ({
    month: new Date(m.period_start).toLocaleDateString("fr-CA", { month: "short" }),
    revenue: m.total_revenue + m.extra_revenue,
    expenses: m.monthly_expenses,
  }));

  // Add projections
  if (chartData.length >= 2) {
    const rates = chartData.slice(1).map((d, i) => (chartData[i].revenue > 0 ? d.revenue / chartData[i].revenue : 1));
    const avgRate = rates.reduce((s, r) => s + r, 0) / rates.length;
    const lastRevenue = chartData[chartData.length - 1].revenue;
    for (let i = 1; i <= 3; i++) {
      chartData.push({
        month: `+${i}m`,
        revenue: Math.round(lastRevenue * Math.pow(avgRate, i)),
        expenses: 0,
      });
    }
  }

  // YTD
  const now = new Date();
  const monthsElapsed = now.getMonth() + 1;
  const ytdRevenue   = ytd.reduce((s, m) => s + m.total_revenue + m.extra_revenue, 0);
  const ytdExpenses  = ytd.reduce((s, m) => s + m.monthly_expenses, 0);

  // Count past months that actually have data (>0), so we can spot gaps.
  const monthsWithRevenueData = ytd.filter((m) => (m.total_revenue + m.extra_revenue) > 0).length;
  const monthsWithExpenseData = ytd.filter((m) => m.monthly_expenses > 0).length;

  // For any past month with no data recorded, assume the current month's run-rate.
  // This avoids the classic bug where empty history + current-month expenses → fake 100% profit
  // for the months where nothing was logged.
  const revenueGap  = Math.max(0, monthsElapsed - monthsWithRevenueData);
  const expenseGap  = Math.max(0, monthsElapsed - monthsWithExpenseData);
  const filledYtdRevenue  = ytdRevenue  + (totalRevenue  * revenueGap);
  const filledYtdExpenses = ytdExpenses + (totalExpenses * expenseGap);

  const remainingMonths  = 12 - monthsElapsed;
  const yearlyProjection = filledYtdRevenue  + (totalRevenue  * remainingMonths);
  const annualExpenses   = filledYtdExpenses + (totalExpenses * remainingMonths);

  // Explainer bits used in the tiles below
  const revenueGapNote = revenueGap > 0 ? ` · ${revenueGap} mois estimé${revenueGap > 1 ? "s" : ""} au run-rate` : "";
  const expenseGapNote = expenseGap > 0 ? ` · ${expenseGap} mois estimé${expenseGap > 1 ? "s" : ""} au run-rate` : "";


  const toggleCategory = (key: string) => {
    setOpenCategories((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  if (isLoading) return <div className="p-6 text-sm text-muted-foreground">Chargement...</div>;

  return (
    <div className="p-6 space-y-6">
      {/* Stripe live data */}
      <Card className="border-violet-500/20 bg-gradient-to-r from-violet-500/5 to-transparent">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-violet-400" />
              <span>Stripe — Données en temps réel</span>
              {stripe && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
            </div>
            <button
              onClick={() => refetchStripe()}
              className="text-muted-foreground hover:text-foreground transition-colors"
              disabled={stripeLoading}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${stripeLoading ? "animate-spin" : ""}`} />
            </button>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {stripeLoading ? (
            <p className="text-xs text-muted-foreground">Connexion à Stripe...</p>
          ) : stripe ? (
            <div className="space-y-4">
              {/* KPIs */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-card/60 rounded-lg p-3 border border-border/40">
                  <p className="text-xs text-muted-foreground">MRR Stripe</p>
                  <p className="text-xl font-bold text-violet-400 mt-0.5">{formatCurrency(stripe.mrr)}</p>
                </div>
                <div className="bg-card/60 rounded-lg p-3 border border-border/40">
                  <p className="text-xs text-muted-foreground">Abonnés actifs</p>
                  <p className="text-xl font-bold text-foreground mt-0.5">{stripe.activeCount}</p>
                </div>
              </div>

              {/* Monthly revenue bars */}
              <div>
                <p className="text-xs text-muted-foreground mb-2">Revenus des 6 derniers mois</p>
                <div className="space-y-1.5">
                  {stripe.monthlyRevenue.map((m) => {
                    const max = Math.max(...stripe.monthlyRevenue.map((x) => x.revenue), 1);
                    return (
                      <div key={m.month} className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground w-16 flex-shrink-0">{m.month}</span>
                        <div className="flex-1 h-2 bg-muted/40 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-violet-400 rounded-full transition-all"
                            style={{ width: `${(m.revenue / max) * 100}%` }}
                          />
                        </div>
                        <span className="text-xs font-medium text-foreground w-16 text-right flex-shrink-0">
                          {formatCurrency(m.revenue)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Recent charges */}
              {stripe.recentCharges.length > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground mb-2">Paiements récents</p>
                  <div className="space-y-1.5">
                    {stripe.recentCharges.slice(0, 5).map((c) => (
                      <div key={c.id} className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground truncate flex-1">{c.description}</span>
                        <span className="text-muted-foreground mx-2 flex-shrink-0">{c.date}</span>
                        <span className="text-emerald-400 font-medium flex-shrink-0">{formatCurrency(c.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-destructive">Erreur de connexion Stripe. Vérifie ta clé dans les secrets Supabase.</p>
          )}
        </CardContent>
      </Card>

      {/* Big Profit Margin hero card */}
      {(() => {
        const marginPct = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0;
        const positive = netProfit >= 0;
        const excellent = marginPct >= 30;
        const good      = marginPct >= 15;
        const label = !positive ? "Perte" : excellent ? "Excellent" : good ? "Sain" : "Marge serrée";
        const borderCol = !positive ? "border-destructive/50" : excellent ? "border-emerald-500/60" : good ? "border-primary/50" : "border-amber-500/50";
        const bgCol     = !positive ? "bg-destructive/[0.06]" : excellent ? "bg-emerald-500/[0.06]" : good ? "bg-primary/[0.05]" : "bg-amber-500/[0.05]";
        const textCol   = !positive ? "text-destructive" : excellent ? "text-emerald-400" : good ? "text-primary" : "text-amber-400";
        const glowCol   = !positive ? "rgba(239,68,68,0.35)" : excellent ? "rgba(0,200,83,0.4)" : good ? "rgba(147,51,234,0.35)" : "rgba(251,191,36,0.35)";
        const clamped = Math.max(0, Math.min(100, marginPct));
        return (
          <div className={`relative rounded-2xl border-2 ${borderCol} ${bgCol} p-6 overflow-hidden`}
               style={{ boxShadow: `0 0 80px -20px ${glowCol}` }}>
            {/* Progress fill (background) */}
            <div aria-hidden className="absolute inset-y-0 left-0 pointer-events-none transition-all duration-700 ease-out"
                 style={{
                   width: `${clamped}%`,
                   background: `linear-gradient(90deg, ${glowCol.replace("0.35", "0.15").replace("0.4", "0.18")} 0%, transparent 100%)`,
                 }} />
            {/* Corner glow */}
            <div aria-hidden className="absolute -top-10 -right-10 w-48 h-48 rounded-full pointer-events-none"
                 style={{ background: `radial-gradient(circle, ${glowCol}, transparent 65%)`, filter: "blur(30px)" }} />
            <div className="relative grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6 items-center">
              <div>
                <p className={`text-[10px] font-bold uppercase tracking-widest ${textCol} mb-2`}>
                  📈 Marge de profit — {label}
                </p>
                <p className={`text-6xl md:text-7xl font-bold tracking-tight ${textCol} leading-none`}>
                  {positive ? "" : "−"}{Math.abs(marginPct)}<span className="text-3xl md:text-4xl align-top ml-1">%</span>
                </p>
                <p className="text-sm text-muted-foreground mt-3">
                  Profit net : <span className={`font-semibold ${textCol}`}>{positive ? "" : "−"}{formatCurrency(Math.abs(netProfit))}</span>
                  {" "}sur {formatCurrency(totalRevenue)} de revenus
                </p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-1 gap-2 min-w-[180px]">
                <div className="rounded-lg border border-border/40 bg-background/40 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Revenus</p>
                  <p className="text-sm font-bold text-foreground">{formatCurrency(totalRevenue)}</p>
                </div>
                <div className="rounded-lg border border-border/40 bg-background/40 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Dépenses</p>
                  <p className="text-sm font-bold text-destructive">−{formatCurrency(totalExpenses)}</p>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Top metric cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {/* MRR Récurrent — total combiné visible en gros quand extras > 0 */}
        <Card>
          <CardContent className="pt-4 pb-4">
            <p className="text-xs text-muted-foreground mb-1">MRR Récurrent</p>
            {extraRevenue > 0 && (
              <p className="text-lg font-bold text-emerald-400 leading-tight">
                {formatCurrency(mrr + extraRevenue)}
              </p>
            )}
            <p className={`${extraRevenue > 0 ? "text-xs text-muted-foreground line-through" : "text-lg font-bold text-foreground"}`}>
              {formatCurrency(mrr)}
            </p>
            {extraRevenue > 0 && (
              <p className="text-[10px] text-emerald-400 mt-0.5">
                +{formatCurrency(extraRevenue)} extras ce mois
              </p>
            )}
            {!extraRevenue && (
              <p className="text-xs text-muted-foreground mt-0.5">{metrics?.active_clients_count ?? 0} clients</p>
            )}
          </CardContent>
        </Card>

        {/* Extra revenu — résumé, le détail par entrée est plus bas */}
        <Card className={extraRevenue > 0 ? "border-emerald-500/40 bg-emerald-500/[0.03]" : ""}>
          <CardContent className="pt-4 pb-4">
            <p className="text-xs text-muted-foreground mb-1">Extra revenu</p>
            <p className={`text-lg font-bold ${extraRevenue > 0 ? "text-emerald-400" : "text-foreground"}`}>
              {formatCurrency(extraRevenue)}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {extraRevenueItems.length > 0
                ? `${extraRevenueItems.length} entrée${extraRevenueItems.length > 1 ? "s" : ""} ce mois`
                : "Détail plus bas ↓"}
            </p>
          </CardContent>
        </Card>

        {[
          { label: "Revenu Total", value: formatCurrency(totalRevenue), sub: null },
          { label: "Pipeline", value: formatCurrency(metrics?.pipeline_value ?? 0), sub: `${metrics?.pipeline_clients_count ?? 0} clients` },
          { label: "MRR Potentiel", value: formatCurrency(mrr + (metrics?.projected_pipeline_revenue ?? 0)), sub: null },
          {
            label: "Revenu moyen / client",
            value: formatCurrency(growthAuto.activeNow > 0 ? mrr / growthAuto.activeNow : 0),
            sub: `${growthAuto.activeNow} clients actifs`,
          },
          { label: "Profit Net", value: formatCurrency(netProfit), sub: null, profit: true },
        ].map(({ label, value, sub, profit }) => (
          <Card key={label} className={profit ? (netProfit >= 0 ? "border-emerald-500/30" : "border-destructive/30") : ""}>
            <CardContent className="pt-4 pb-4">
              <p className="text-xs text-muted-foreground mb-1">{label}</p>
              <p className={`text-lg font-bold ${profit ? (netProfit >= 0 ? "text-emerald-400" : "text-destructive") : "text-foreground"}`}>
                {value}
              </p>
              {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Revenus extra du mois — items individuels avec label, comme les dépenses extra */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-emerald-400" /> Revenus Extra
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="px-3 py-2.5 rounded-lg border border-dashed border-emerald-500/30 bg-emerald-500/[0.03] space-y-2">
            <p className="text-sm font-medium text-foreground flex items-center gap-2">
              Revenus extra ce mois
              {extraRevenue > 0 && (
                <span className="text-emerald-400 font-semibold">· Total : {formatCurrency(extraRevenue)}</span>
              )}
            </p>

            {extraRevenueItems.length > 0 && (
              <div className="space-y-1.5">
                {extraRevenueItems.map((item) => (
                  <div key={item.id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1 text-muted-foreground truncate">{item.label}</span>
                    <span className="text-emerald-400">{formatCurrency(item.amount)}</span>
                    <button onClick={() => deleteExtraRevenue.mutate(item.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                placeholder="C'est quoi le revenu ?"
                value={newExtraRevenueItem.label}
                onChange={(e) => setNewExtraRevenueItem((p) => ({ ...p, label: e.target.value }))}
                className="h-8 text-xs flex-1 min-w-[140px]"
              />
              <Input
                type="number"
                placeholder="$"
                value={newExtraRevenueItem.amount}
                onChange={(e) => setNewExtraRevenueItem((p) => ({ ...p, amount: e.target.value }))}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitExtraRevenue(); } }}
                className="h-8 w-20 text-xs text-right"
              />
              <Button size="sm" className="h-8 px-3 text-xs" onClick={submitExtraRevenue}
                disabled={!newExtraRevenueItem.label.trim() || !newExtraRevenueItem.amount || parseFloat(newExtraRevenueItem.amount) === 0}>
                Ajouter
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Revenue chart */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center justify-between">
            <span className="flex items-center gap-2"><TrendingUp className="w-4 h-4 text-primary" /> Évolution des Revenus</span>
            <span className="text-xs text-muted-foreground font-normal">— Projection 3 mois</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={chartData}>
              <defs>
                <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(158 100% 72%)" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="hsl(158 100% 72%)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 5% 18%)" />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: "hsl(215 15% 55%)" }} />
              <YAxis tick={{ fontSize: 11, fill: "hsl(215 15% 55%)" }} tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} />
              <Tooltip
                contentStyle={{ backgroundColor: "hsl(240 6% 9%)", border: "1px solid hsl(240 5% 18%)", borderRadius: 8 }}
                formatter={(v: number) => [formatCurrency(v), "Revenu"]}
              />
              <Area type="monotone" dataKey="revenue" stroke="hsl(158 100% 72%)" fill="url(#revGrad)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
          {/* ── Projections annuelles — grosses cartes très visibles ── */}
          <div className="mt-5 pt-5 border-t border-border/40">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                🎯 Projections fin d'année {new Date().getFullYear()}
              </h4>
              <span className="text-[10px] text-muted-foreground italic">
                basé sur {monthsElapsed} mois écoulés
              </span>
            </div>
            {(revenueGap > 0 || expenseGap > 0) && (
              <div className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-400/90">
                ⚠ {revenueGap > 0 && `${revenueGap} mois passé${revenueGap > 1 ? "s" : ""} sans revenus enregistrés`}
                {revenueGap > 0 && expenseGap > 0 && " · "}
                {expenseGap > 0 && `${expenseGap} mois passé${expenseGap > 1 ? "s" : ""} sans dépenses enregistrées`}
                . Ces mois sont estimés au run-rate actuel — corrige l'historique mensuel plus bas pour une projection précise.
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Revenu projeté */}
              <div className="rounded-xl border-2 border-emerald-500/30 bg-emerald-500/[0.04] p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400/80 mb-1">
                  Revenu annuel projeté
                </p>
                <p className="text-2xl font-bold text-emerald-400 tracking-tight">
                  {formatCurrency(yearlyProjection)}
                </p>
                <p className="text-[10px] text-muted-foreground mt-1">
                  YTD réel {formatCurrency(ytdRevenue)}{revenueGapNote}
                </p>
              </div>

              {/* Dépenses projetées */}
              <div className="rounded-xl border-2 border-destructive/30 bg-destructive/[0.04] p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-destructive/80 mb-1">
                  Dépenses annuelles projetées
                </p>
                <p className="text-2xl font-bold text-destructive tracking-tight">
                  {formatCurrency(annualExpenses)}
                </p>
                <p className="text-[10px] text-muted-foreground mt-1">
                  YTD réel {formatCurrency(ytdExpenses)}{expenseGapNote}
                </p>
              </div>

              {/* Profit projeté */}
              {(() => {
                const yearlyProfit = yearlyProjection - annualExpenses;
                const isPositive = yearlyProfit >= 0;
                return (
                  <div className={`rounded-xl border-2 p-4 ${isPositive ? "border-primary/40 bg-primary/[0.04]" : "border-destructive/50 bg-destructive/[0.06]"}`}>
                    <p className={`text-[10px] font-bold uppercase tracking-wider mb-1 ${isPositive ? "text-primary/80" : "text-destructive/80"}`}>
                      Profit annuel projeté
                    </p>
                    <p className={`text-2xl font-bold tracking-tight ${isPositive ? "text-primary" : "text-destructive"}`}>
                      {isPositive ? "" : "−"}{formatCurrency(Math.abs(yearlyProfit))}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Marge : {yearlyProjection > 0 ? Math.round((yearlyProfit / yearlyProjection) * 100) : 0}%
                    </p>
                  </div>
                );
              })()}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Editable monthly history */}
      <MonthlyHistoryCard
        history={history}
        updateForPeriod={(period_start, total_revenue, monthly_expenses) =>
          updateMetricsForPeriod.mutate({ period_start, total_revenue, extra_revenue: 0, monthly_expenses })}
      />

      {/* Growth metrics */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center justify-between">
            Métriques de Croissance
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {/* RDV/semaine — affiché seulement quand Calendly le calcule */}
            {calendly.data && (
              <MetricCell label="RDV/semaine" badge="Calendly">
                <p className="font-semibold text-sm text-primary">{calendly.data.perWeek}</p>
              </MetricCell>
            )}

            {/* Closing (%) — recalculé chaque lundi à partir des appels Fathom */}
            <MetricCell label="Closing (%)" badge="Fathom">
              <p className="font-semibold text-sm">{growthForm.closing_rate}%</p>
            </MetricCell>

            {/* Clients signés par mois — moyenne auto */}
            <MetricCell label="Clients signés / mois" badge="Auto">
              <p className="font-semibold text-sm text-primary">{growthAuto.avgSignedPerMonth}</p>
              <p className="text-[10px] text-muted-foreground">moyenne des 6 derniers mois</p>
            </MetricCell>
          </div>

          {/* Signatures par mois — 12 derniers mois */}
          <div className="pt-3 border-t border-border/40 space-y-3">
            <div className="grid grid-cols-2 gap-4">
              <MetricCell label="Signés ce mois" badge="Auto">
                <p className="font-semibold text-sm text-primary">{growthAuto.signedThisMonth}</p>
              </MetricCell>
              <MetricCell label="Meilleur mois" badge="Auto">
                {growthAuto.bestMonth ? (
                  <p className="font-semibold text-sm">
                    {growthAuto.bestMonth.count} clients <span className="text-xs text-muted-foreground font-normal">— {growthAuto.bestMonth.label}</span>
                  </p>
                ) : (
                  <p className="font-semibold text-sm">—</p>
                )}
              </MetricCell>
            </div>
            <ResponsiveContainer width="100%" height={190}>
              <BarChart data={growthAuto.signingSeries} stackOffset="sign">
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 5% 18%)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "hsl(215 15% 55%)" }} />
                <YAxis allowDecimals={false} width={24} tick={{ fontSize: 10, fill: "hsl(215 15% 55%)" }} tickFormatter={(v: number) => String(Math.abs(v))} />
                <ReferenceLine y={0} stroke="hsl(215 15% 40%)" />
                <Tooltip
                  cursor={{ fill: "hsl(240 5% 18% / 0.4)" }}
                  contentStyle={{ backgroundColor: "hsl(240 6% 9%)", border: "1px solid hsl(240 5% 18%)", borderRadius: 8 }}
                  labelFormatter={(_, items) => items?.[0]?.payload?.fullLabel ?? ""}
                  formatter={(v: number, name: string) => [Math.abs(v), name === "lost" ? "Bris de contrat" : name === "completed" ? "Contrats terminés" : "Clients signés"]}
                />
                <Bar dataKey="count" stackId="clients" radius={[4, 4, 0, 0]}>
                  {growthAuto.signingSeries.map((m) => (
                    <Cell key={m.key} fill="hsl(var(--primary))" fillOpacity={m.current ? 0.45 : 1} />
                  ))}
                </Bar>
                <Bar dataKey="lost" stackId="clients" radius={[4, 4, 0, 0]}>
                  {growthAuto.signingSeries.map((m) => (
                    <Cell key={m.key} fill={LOST_BLUE} fillOpacity={m.current ? 0.45 : 1} />
                  ))}
                </Bar>
                <Bar dataKey="completed" stackId="clients" radius={[4, 4, 0, 0]}>
                  {growthAuto.signingSeries.map((m) => (
                    <Cell key={m.key} fill={COMPLETED_VIOLET} fillOpacity={m.current ? 0.45 : 1} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-muted-foreground">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-primary" />Clients signés</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: LOST_BLUE }} />Bris de contrat (vers le bas)</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: COMPLETED_VIOLET }} />Contrats terminés (vers le bas)</span>
            </div>
            <p className="text-[10px] text-muted-foreground">
              12 derniers mois (mois en cours en pâle). Signé = début de contrat ou ajout de la fiche, le plus ancien des deux. Perdu = fiche au statut « Bris de contrat », au mois de l'arrêt. Terminé = fiche au statut « Terminé », au mois de fin de contrat. Une fiche supprimée n'apparaît pas.
            </p>
            <Button size="sm" variant="outline" onClick={() => setShowLossReasons(true)}>
              <AlertTriangle className="h-3.5 w-3.5 mr-1.5" />
              Voir pourquoi on perd les clients
            </Button>
          </div>

          {/* Second row: auto-computed monthly stats */}
          <div className="grid grid-cols-3 gap-4 pt-3 border-t border-border/40">
            <MetricCell label="Clients actifs" badge="Auto">
              <p className="font-semibold text-sm">{growthAuto.activeNow}</p>
            </MetricCell>
            <MetricCell label="Churn / mois" badge="Auto">
              <p className="font-semibold text-sm">{growthAuto.churnedThisMonth}</p>
            </MetricCell>
            <MetricCell label="Taux de churn" badge="Auto">
              <p className={`font-semibold text-sm ${
                growthAuto.churnRate >= 10 ? "text-destructive" :
                growthAuto.churnRate >= 5  ? "text-amber-400" :
                "text-emerald-400"
              }`}>{growthAuto.churnRate}%</p>
            </MetricCell>
          </div>

          <LossReasonsDialog open={showLossReasons} onOpenChange={setShowLossReasons} brokenContracts={growthAuto.brokenContracts} />

          {calendly.isError && (
            <p className="text-[10px] text-amber-400">
              ⚠ Calendly non connecté ou clé invalide : les RDV/semaine sont masqués. Va dans Réglages pour l'activer.
            </p>
          )}
          {!calendly.data && !calendly.isLoading && !calendly.isError && (
            <p className="text-[10px] text-muted-foreground italic">
              💡 Connecte Calendly dans Réglages pour afficher tes RDV/semaine, comptés automatiquement.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Expense breakdown */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-primary" /> Dépenses Détaillées
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {EXPENSE_CATEGORIES.map(({ key, label }) => {
            const items = expenseItems.filter((i) => i.category === key);
            const total = items.reduce((s, i) => s + i.amount, 0);
            const isOpen = openCategories.has(key);

            return (
              <Collapsible key={key} open={isOpen} onOpenChange={() => toggleCategory(key)}>
                <CollapsibleTrigger className="flex items-center justify-between w-full px-3 py-2 rounded-lg hover:bg-accent/50 transition-colors text-sm">
                  <span className="font-medium">{label}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">{formatCurrency(total)}</span>
                    <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </div>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="ml-3 mt-1 space-y-1.5 border-l border-border/40 pl-4 pb-2">
                    {items.map((item) => (
                      <div key={item.id} className="flex items-center gap-2 text-sm">
                        <span className="flex-1 text-muted-foreground">{item.label}</span>
                        <span>{formatCurrency(item.amount)}</span>
                        <button onClick={() => deleteExpense.mutate(item.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    {newExpense?.category === key ? (
                      <div className="flex items-center gap-2">
                        <Input
                          placeholder="Label"
                          value={newExpense.label}
                          onChange={(e) => setNewExpense({ ...newExpense, label: e.target.value })}
                          className="h-7 text-xs flex-1"
                        />
                        <Input
                          type="number"
                          placeholder="$"
                          value={newExpense.amount}
                          onChange={(e) => setNewExpense({ ...newExpense, amount: e.target.value })}
                          className="h-7 text-xs w-24"
                        />
                        <Button
                          size="sm"
                          className="h-7 text-xs px-2"
                          onClick={() => {
                            if (newExpense.label && newExpense.amount) {
                              createExpense.mutate({ category: key, label: newExpense.label, amount: Number(newExpense.amount) });
                              setNewExpense(null);
                            }
                          }}
                        >OK</Button>
                        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setNewExpense(null)}>✕</Button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setNewExpense({ category: key, label: "", amount: "" })}
                        className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                      >
                        <Plus className="w-3 h-3" /> Ajouter un détail
                      </button>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })}

          {/* Dépenses extra du mois — items individuels avec label + PDF (relevé bancaire) optionnel */}
          <div className="px-3 py-2.5 mt-2 rounded-lg border border-dashed border-amber-500/30 bg-amber-500/[0.03] space-y-2">
            <p className="text-sm font-medium text-foreground flex items-center gap-2">
              Dépenses extra ce mois
              {extraExpenses > 0 && (
                <span className="text-amber-400 font-semibold">· Total : {formatCurrency(extraExpenses)}</span>
              )}
            </p>

            {extraExpenseItems.length > 0 && (
              <div className="space-y-1.5">
                {extraExpenseItems.map((item) => (
                  <div key={item.id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1 text-muted-foreground truncate">{item.label}</span>
                    {item.receipt_url && (
                      <a href={item.receipt_url} target="_blank" rel="noopener noreferrer"
                        className="text-muted-foreground hover:text-primary transition-colors" title="Voir le PDF joint">
                        <FileText className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <span className="text-amber-400">{formatCurrency(item.amount)}</span>
                    <button onClick={() => deleteExtraExpense.mutate(item.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                placeholder="C'est quoi la dépense ?"
                value={newExtraExpense.label}
                onChange={(e) => setNewExtraExpense((p) => ({ ...p, label: e.target.value }))}
                className="h-8 text-xs flex-1 min-w-[140px]"
              />
              <Input
                type="number"
                placeholder="$"
                value={newExtraExpense.amount}
                onChange={(e) => setNewExtraExpense((p) => ({ ...p, amount: e.target.value }))}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitExtraExpense(); } }}
                className="h-8 w-20 text-xs text-right"
              />
              <label className={`h-8 px-2 inline-flex items-center gap-1 text-xs rounded-md border cursor-pointer transition-colors ${newExtraExpense.file ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                title="Joindre un PDF (relevé bancaire, reçu...)">
                <Paperclip className="w-3.5 h-3.5" />
                {newExtraExpense.file ? newExtraExpense.file.name.slice(0, 14) : "PDF"}
                <input type="file" accept="application/pdf" className="hidden"
                  onChange={(e) => setNewExtraExpense((p) => ({ ...p, file: e.target.files?.[0] ?? null }))} />
              </label>
              <Button size="sm" className="h-8 px-3 text-xs" onClick={submitExtraExpense}
                disabled={uploadingReceipt || !newExtraExpense.label.trim() || !newExtraExpense.amount || parseFloat(newExtraExpense.amount) === 0}>
                {uploadingReceipt ? "..." : "Ajouter"}
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Le relevé bancaire PDF est optionnel — il sert juste de preuve pour bien recalculer dépenses et revenus plus tard.
            </p>
          </div>

          <div className="pt-3 border-t border-border/40 space-y-1.5 text-sm">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Dépenses récurrentes</span>
              <span>{formatCurrency(recurringExpenses)}</span>
            </div>
            {extraExpenses > 0 && (
              <div className="flex items-center justify-between text-amber-400">
                <span>+ Extra ce mois</span>
                <span>{formatCurrency(extraExpenses)}</span>
              </div>
            )}
            <div className="flex items-center justify-between font-semibold pt-1.5 border-t border-border/30">
              <span>Total Dépenses</span>
              <span className="text-destructive">{formatCurrency(totalExpenses)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Goals + Warnings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-sm">Objectifs</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-muted-foreground">Objectif Mensuel</span>
                <span>{formatCurrency(mrr)} / <Input
                  type="number"
                  value={mrrGoal}
                  onChange={(e) => setMrrGoal(Number(e.target.value))}
                  onBlur={persistGoals}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  className="inline-block w-24 h-5 text-xs p-1"
                /></span>
              </div>
              <Progress value={mrrGoal > 0 ? Math.min(100, (mrr / mrrGoal) * 100) : 0} />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-muted-foreground">
                  Objectif Annuel {goalYear}
                  {yearlyGoal > 0 && yearlyProjection >= yearlyGoal && <span className="ml-1.5 text-emerald-500 font-medium">✓ atteint</span>}
                </span>
                <span>{formatCurrency(yearlyProjection)} / <Input
                  type="number"
                  value={yearlyGoal}
                  onChange={(e) => setYearlyGoal(Number(e.target.value))}
                  onBlur={persistGoals}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  className="inline-block w-24 h-5 text-xs p-1"
                /></span>
              </div>
              <Progress value={yearlyGoal > 0 ? Math.min(100, (yearlyProjection / yearlyGoal) * 100) : 0} />
            </div>
            <div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Objectif Annuel {goalYear + 1} <span className="opacity-70">· débute en janvier</span></span>
                <Input
                  type="number"
                  value={nextYearGoal}
                  onChange={(e) => setNextYearGoal(Number(e.target.value))}
                  onBlur={persistGoals}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  className="inline-block w-24 h-5 text-xs p-1"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-sm flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-400" /> Alertes Scaling</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {totalRevenue > 0 && totalExpenses / totalRevenue > 0.6 && (
              <div className="text-destructive text-xs p-2 rounded bg-destructive/10">⚠️ Dépenses &gt;60% des revenus</div>
            )}
            {totalRevenue > 0 && totalExpenses / totalRevenue > 0.4 && totalExpenses / totalRevenue <= 0.6 && (
              <div className="text-amber-400 text-xs p-2 rounded bg-amber-400/10">⚡ Dépenses &gt;40% des revenus</div>
            )}
            {mrrGoal > 0 && mrr < mrrGoal * 0.8 && (
              <div className="text-amber-400 text-xs p-2 rounded bg-amber-400/10">📉 MRR en dessous de 80% de l'objectif</div>
            )}
            {netProfit >= 0 && totalExpenses / totalRevenue <= 0.4 && mrr >= mrrGoal * 0.8 && (
              <div className="text-emerald-400 text-xs p-2 rounded bg-emerald-400/10">✅ Tout va bien — continuez!</div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// Dernier jour du mois pour un period_start "YYYY-MM-01" — timezone-safe.
function periodEndFor(periodStart: string) {
  const [yearStr, monthStr] = periodStart.split("-");
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const lastDay = new Date(year, month, 0).getDate();
  return `${yearStr}-${monthStr}-${String(lastDay).padStart(2, "0")}`;
}

// Détail ligne par ligne d'un mois donné : dépenses récurrentes (instantané
// pris au moment où ce mois était "en cours"), dépenses extra et revenus
// extra pour cette période — pas juste le total agrégé.
function MonthDetail({ periodStart, periodEnd, existing }: { periodStart: string; periodEnd: string; existing: any | null }) {
  const { data: extraExpenseItems = [] } = useExtraExpenseItems({ start: periodStart, end: periodEnd });
  const { data: extraRevenueItems = [] } = useExtraRevenueItems({ start: periodStart, end: periodEnd });
  const recurring: { category: string; label: string; amount: number }[] = existing?.expense_items_snapshot ?? [];

  const recurringByCategory = EXPENSE_CATEGORIES
    .map(({ key, label }) => ({ label, items: recurring.filter((i) => i.category === key) }))
    .filter((g) => g.items.length > 0);

  const extraExpTotal = extraExpenseItems.reduce((s, i) => s + i.amount, 0);
  const extraRevTotal = extraRevenueItems.reduce((s, i) => s + i.amount, 0);
  // Mois d'avant l'itemisation des extras : seul le total a été gardé.
  const extraExpUndetailed = extraExpenseItems.length === 0 ? (existing?.extra_expenses ?? 0) : 0;
  const extraRevUndetailed = extraRevenueItems.length === 0 ? (existing?.extra_revenue ?? 0) : 0;
  const nothing = recurringByCategory.length === 0 && extraExpenseItems.length === 0 && extraRevenueItems.length === 0
    && extraExpUndetailed === 0 && extraRevUndetailed === 0;

  return (
    <div className="mt-2 pt-2 border-t border-border/30 space-y-3 text-sm">
      {recurringByCategory.length > 0 && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Dépenses récurrentes</p>
          <div className="space-y-2">
            {recurringByCategory.map((g) => (
              <div key={g.label}>
                <p className="text-xs font-medium text-foreground/80 mb-1 flex items-center justify-between">
                  <span>{g.label}</span>
                  <span>{formatCurrency(g.items.reduce((s, i) => s + i.amount, 0))}</span>
                </p>
                <div className="space-y-1 ml-2">
                  {g.items.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>{item.label}</span>
                      <span>{formatCurrency(item.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {extraExpenseItems.length > 0 && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1.5">
            Dépenses extra · {formatCurrency(extraExpTotal)}
          </p>
          <div className="space-y-1">
            {extraExpenseItems.map((item) => (
              <div key={item.id} className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  {item.label}
                  {item.receipt_url && (
                    <a href={item.receipt_url} target="_blank" rel="noopener noreferrer" className="hover:text-primary" title="Voir le PDF joint">
                      <FileText className="w-3 h-3" />
                    </a>
                  )}
                </span>
                <span className="text-amber-400">{formatCurrency(item.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {extraRevenueItems.length > 0 && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-1.5">
            Revenus extra · {formatCurrency(extraRevTotal)}
          </p>
          <div className="space-y-1">
            {extraRevenueItems.map((item) => (
              <div key={item.id} className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{item.label}</span>
                <span className="text-emerald-400">{formatCurrency(item.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {extraExpUndetailed > 0 && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground italic">Dépenses extra — détail non conservé</span>
          <span className="text-amber-400">{formatCurrency(extraExpUndetailed)}</span>
        </div>
      )}

      {extraRevUndetailed > 0 && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground italic">Revenus extra — détail non conservé</span>
          <span className="text-emerald-400">{formatCurrency(extraRevUndetailed)}</span>
        </div>
      )}

      {nothing && (
        <p className="text-xs text-muted-foreground italic">
          Aucun détail ligne par ligne enregistré pour ce mois — seuls les totaux ont été saisis.
        </p>
      )}
    </div>
  );
}

// ── Editable monthly history card ─────────────────────────────────────────────

function MonthlyHistoryCard({
  history,
  updateForPeriod,
}: {
  history: any[];
  updateForPeriod: (period_start: string, total_revenue: number, monthly_expenses: number) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [editRevenue, setEditRevenue]   = useState("");
  const [editExpenses, setEditExpenses] = useState("");
  const [openDetail, setOpenDetail] = useState<Set<string>>(new Set());
  const toggleDetail = (period_start: string) => {
    setOpenDetail((prev) => {
      const next = new Set(prev);
      next.has(period_start) ? next.delete(period_start) : next.add(period_start);
      return next;
    });
  };

  // 12 derniers mois glissants, le plus récent en premier — pas seulement
  // l'année civile, sinon l'historique disparaît de la vue chaque janvier.
  const now = new Date();
  // Build date strings manually to avoid UTC/local timezone shifts
  const periodStartFor = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  const currentPeriodStart = periodStartFor(now);

  const allMonths: { period_start: string; existing: any | null }[] = [];
  for (let i = 0; i < 12; i++) {
    const period_start = periodStartFor(new Date(now.getFullYear(), now.getMonth() - i, 1));
    const existing = history.find((h: any) => h.period_start === period_start) ?? null;
    allMonths.push({ period_start, existing });
  }

  const monthLabel = (iso: string) => {
    const [y, mo] = iso.split("-").map(Number);
    return new Date(y, mo - 1, 1).toLocaleDateString("fr-CA", { month: "long", year: "numeric" });
  };

  const startEdit = (period_start: string, existing: any) => {
    setEditing(period_start);
    setEditRevenue(existing ? String(existing.total_revenue + existing.extra_revenue) : "");
    setEditExpenses(existing ? String(existing.monthly_expenses) : "");
  };
  const cancelEdit = () => { setEditing(null); setEditRevenue(""); setEditExpenses(""); };
  const saveEdit = (period_start: string) => {
    const rev = Number(editRevenue) || 0;
    const exp = Number(editExpenses) || 0;
    updateForPeriod(period_start, rev, exp);
    cancelEdit();
  };
  const applyMargin = (margin: number) => {
    const rev = Number(editRevenue) || 0;
    if (rev > 0) setEditExpenses(String(Math.round(rev * (1 - margin / 100))));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm flex items-center justify-between">
          <span className="flex items-center gap-2">
            <History className="w-4 h-4 text-primary" /> Historique mensuel — 12 derniers mois (modifiable)
          </span>
          <span className="text-xs text-muted-foreground font-normal">Corrige une valeur si elle est inexacte</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="divide-y divide-border/30">
          {allMonths.map(({ period_start, existing }) => {
            const total    = existing ? (existing.total_revenue + existing.extra_revenue) : 0;
            const expenses = existing ? existing.monthly_expenses : 0;
            const profit   = total - expenses;
            const margin   = total > 0 ? Math.round((profit / total) * 100) : 0;
            const isCurrent  = period_start === currentPeriodStart;
            const isEditing  = editing === period_start;
            const isMissing  = !existing;
            const isDetailOpen = openDetail.has(period_start);

            return (
              <div key={period_start} className="py-2.5">
                {/* Row header */}
                <div className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-medium capitalize text-foreground">{monthLabel(period_start)}</p>
                      {isCurrent && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary font-semibold uppercase tracking-wider">
                          En cours
                        </span>
                      )}
                      {isMissing && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-semibold uppercase tracking-wider">
                          Non rempli
                        </span>
                      )}
                    </div>
                    {!isMissing && !isEditing && (
                      <p className="text-[10px] text-muted-foreground">
                        Dépenses: {formatCurrency(expenses)} · Profit: {formatCurrency(profit)}
                        {total > 0 && <span className={`ml-1 font-semibold ${margin >= 30 ? "text-emerald-400" : margin >= 15 ? "text-amber-400" : "text-destructive"}`}>({margin}%)</span>}
                      </p>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-bold font-mono ${isMissing ? "text-muted-foreground" : "text-foreground"}`}>
                        {isMissing ? "—" : formatCurrency(total)}
                      </span>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-primary"
                        onClick={() => toggleDetail(period_start)} title="Voir le détail">
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isDetailOpen ? "rotate-180" : ""}`} />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-primary"
                        onClick={() => startEdit(period_start, existing)}>
                        <Pencil className="w-3 h-3" />
                      </Button>
                    </div>
                  )}
                </div>

                {isDetailOpen && !isEditing && (
                  <MonthDetail periodStart={period_start} periodEnd={existing?.period_end ?? periodEndFor(period_start)} existing={existing} />
                )}

                {/* Inline edit form */}
                {isEditing && (
                  <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Revenu total</label>
                      <Input autoFocus type="number" placeholder="35000"
                        value={editRevenue}
                        onChange={(e) => setEditRevenue(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") saveEdit(period_start); if (e.key === "Escape") cancelEdit(); }}
                        className="h-8 text-sm font-mono" />
                    </div>
                    <div>
                      <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center justify-between">
                        Dépenses
                        <button onClick={() => applyMargin(30)} className="text-[9px] text-primary hover:underline font-bold normal-case"
                          title="Auto-remplir avec une marge de 30%">
                          Auto 30% marge
                        </button>
                      </label>
                      <Input type="number" placeholder="24500"
                        value={editExpenses}
                        onChange={(e) => setEditExpenses(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") saveEdit(period_start); if (e.key === "Escape") cancelEdit(); }}
                        className="h-8 text-sm font-mono" />
                    </div>
                    <div className="sm:col-span-2 flex items-center gap-2 justify-end">
                      <Button size="sm" variant="ghost" onClick={cancelEdit} className="gap-1.5"><X className="w-3.5 h-3.5"/> Annuler</Button>
                      <Button size="sm" onClick={() => saveEdit(period_start)} className="gap-1.5"><Check className="w-3.5 h-3.5"/> Enregistrer</Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-[10px] text-muted-foreground mt-3 italic">
          La projection annuelle utilise ces valeurs. Une correction ici améliore la précision.
        </p>
      </CardContent>
    </Card>
  );
}


// Top des raisons pour lesquelles les prospects ne signent pas (appels de vente).
function LossReasonsDialog({ open, onOpenChange, brokenContracts }: { open: boolean; onOpenChange: (o: boolean) => void; brokenContracts: Client[] }) {
  const { data: reasons = [], isLoading } = useLostDealReasons(open);
  const max = Math.max(1, ...reasons.map((r) => r.count));
  const total = reasons[0]?.total_lost ?? reasons.reduce((t, r) => t + r.count, 0);
  const period = reasons[0]?.period_label;
  const prospects = reasons[0]?.total_prospects;
  const syncedAt = reasons[0]?.synced_at;
  const refresh = useRefreshFathomClosing();
  const qc = useQueryClient();
  const launchRefresh = () =>
    refresh.mutate(undefined, {
      onSuccess: () => {
        toast.success("Analyse lancée. Les chiffres seront à jour dans environ 2 minutes.");
        setTimeout(() => {
          qc.invalidateQueries({ queryKey: ["lost-deal-reasons"] });
          qc.invalidateQueries({ queryKey: ["revenue-metrics"] });
        }, 120000);
      },
      onError: () => toast.error("Impossible de lancer l'analyse Fathom."),
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pourquoi on perd les clients</DialogTitle>
          <DialogDescription>
            Les 10 raisons les plus fréquentes chez les prospects qui n'ont pas signé
            {total ? ` (${total} sur ${prospects ?? "?"} prospects` : ""}{period ? `, ${period})` : total ? ")" : ""}. Classées automatiquement à partir des résumés d'appels de vente Fathom, donc approximatives.
          </DialogDescription>
        </DialogHeader>
        {brokenContracts.length > 0 && (
          <div className="space-y-2 rounded-md border border-border/60 p-3">
            <p className="text-sm font-semibold">Bris de contrat ({brokenContracts.length})</p>
            <ul className="space-y-1.5">
              {brokenContracts.map((c) => (
                <li key={c.id} className="text-xs">
                  <span className="font-medium">{c.name}</span>
                  {c.contract_break_date && <span className="text-muted-foreground"> · {c.contract_break_date}</span>}
                  <p className="text-muted-foreground">{c.contract_break_reason || "Raison non précisée."}</p>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-muted-foreground">Clients qui ont arrêté leur contrat avant la fin. Les raisons ci-dessous concernent les prospects qui n'ont jamais signé.</p>
          </div>
        )}
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Chargement…</p>
        ) : reasons.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune raison enregistrée pour l'instant.</p>
        ) : (
          <ol className="space-y-3">
            {reasons.map((r, i) => (
              <li key={r.id} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-semibold">{i + 1}. {r.label}</p>
                  <p className="text-xs text-muted-foreground whitespace-nowrap">
                    {r.count} {total ? `· ${Math.round((r.count / total) * 100)} %` : ""}
                  </p>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${(r.count / max) * 100}%`, backgroundColor: LOST_BLUE }} />
                </div>
                {r.detail && <p className="text-xs text-muted-foreground">{r.detail}</p>}
                {r.examples && <p className="text-[11px] text-muted-foreground/80 italic">{r.examples}</p>}
              </li>
            ))}
          </ol>
        )}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/40">
          <p className="text-[11px] text-muted-foreground">
            {syncedAt
              ? `Mis à jour le ${new Date(syncedAt).toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric" })}. Recalcul automatique chaque lundi.`
              : "Recalcul automatique chaque lundi."}
          </p>
          <Button size="sm" variant="ghost" onClick={launchRefresh} disabled={refresh.isPending}>
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Actualiser
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MetricCell({ label, badge, children }: { label: string; badge?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        {badge && (
          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 uppercase tracking-wider">
            {badge}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
