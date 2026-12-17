import { useState, useEffect, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Lock, ArrowRight, LogOut, ExternalLink, DollarSign,
  FolderOpen, Lightbulb, Send, User, Sparkles, Calendar as CalendarIcon, Loader2,
  Eye, Target, Trophy, TrendingUp, Wand2, BookOpen, Download, Handshake, MapPin, CheckCircle2, RefreshCw, PhoneCall,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase, type AgencySettings, type Client, type ClientJournalEntry } from "@/integrations/supabase/client";
import { useResolveAccessCode, useClientJournal, useAddJournalEntry } from "@/hooks/usePortal";
import { EchoTintedLogo } from "@/components/EchoTintedLogo";
import {
  useClientReferralRequests, useCreateReferralRequest, referralTypesFor, REFERRAL_LABEL, type ReferralType,
} from "@/hooks/useReferralRequests";

import { usePortalCallAnalyses } from "@/hooks/useSalesCallAnalyses";
import { CallRow, averageScore, isSale, scoreColor } from "@/components/dashboard/tabs/AnalyseVenteTab";

const SESSION_KEY = "client_portal_session"; // stores access code only

// ── KPI sync helper (still localStorage-backed — kept as-is) ──────────────────

interface KpiSync {
  avgViews: number | null;
  monthsTracked: number;
  latest: number | null;
  previous: number | null;
}

function computeKpiSync(clientId: string, monthsBack = 3): KpiSync {
  const now = new Date();
  const values: { y: number; m: number; views: number }[] = [];
  for (let i = 0; i < monthsBack; i++) {
    let m = now.getMonth() + 1 - i;
    let y = now.getFullYear();
    while (m < 1) { m += 12; y--; }
    try {
      const raw = localStorage.getItem(`kpi_${y}_${String(m).padStart(2, "0")}`);
      if (raw) {
        const data = JSON.parse(raw);
        const row = data?.[clientId];
        if (row?.views != null) values.push({ y, m, views: row.views });
      }
    } catch {}
  }
  if (values.length === 0) return { avgViews: null, monthsTracked: 0, latest: null, previous: null };
  const avg = Math.round(values.reduce((a, b) => a + b.views, 0) / values.length);
  return { avgViews: avg, monthsTracked: values.length, latest: values[0]?.views ?? null, previous: values[1]?.views ?? null };
}

// ── KPI mensuels du client, lus dans Supabase ─────────────────────────────────
// Le portail tourne dans le navigateur du client : le localStorage de l'agence
// n'y existe pas, donc on lit directement les lignes du mois.

// Les statistiques du portail commencent en novembre 2026 : avant, les données
// sont trop incomplètes pour être montrées aux clients.
const STATS_START = { year: 2026, month: 11 };

interface KpiMonthRow {
  year: number; month: number; views: number | null; leads: number | null; budget: number | null; closed: number | null;
  views_breakdown: { instagram?: number | null; tiktok?: number | null; facebook?: number | null } | null;
  views_synced_at: string | null;
}

function useClientKpiMonths(clientId: string) {
  return useQuery({
    queryKey: ["portal-kpi-months", clientId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("kpi_client_month")
        .select("year, month, views, leads, budget, closed, views_breakdown, views_synced_at")
        .eq("client_id", clientId)
        .order("year", { ascending: false })
        .order("month", { ascending: false })
        .limit(24);
      if (error) throw error;
      return ((data ?? []) as KpiMonthRow[]).filter(
        (r) => r.year > STATS_START.year || (r.year === STATS_START.year && r.month >= STATS_START.month),
      );
    },
  });
}

// Bouton « Mettre à jour » : demande à Metricool les vues à jour de ce client
// (mois en cours + mois précédent), avec le détail par réseau.
function useRefreshViews(clientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("metricool-views-sync", { body: { clientId } });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error ?? "Mise à jour impossible");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["portal-kpi-months", clientId] });
      toast.success("Tes vues sont à jour");
    },
    onError: () => toast.error("La mise à jour n'a pas fonctionné. Réessaie dans un instant."),
  });
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default function ClientPortal() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    const urlCode = params.get("code");
    if (urlCode) {
      const upper = urlCode.toUpperCase();
      setCode(upper);
      localStorage.setItem(SESSION_KEY, upper);
      return;
    }
    const saved = localStorage.getItem(SESSION_KEY);
    if (saved) setCode(saved.toUpperCase());
  }, [params]);

  const { data: snapshot, isLoading, error } = useResolveAccessCode(code);

  const handleLogout = () => {
    localStorage.removeItem(SESSION_KEY);
    setCode(null);
  };

  if (code && isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  if (code && (!snapshot || error)) {
    // Code invalid — clear and show login
    localStorage.removeItem(SESSION_KEY);
    return <LoginScreen onSubmit={(c) => { setCode(c); localStorage.setItem(SESSION_KEY, c); }} />;
  }

  if (!snapshot) {
    return <LoginScreen onSubmit={(c) => { setCode(c); localStorage.setItem(SESSION_KEY, c); }} />;
  }

  return <PortalView client={snapshot.client} agency={snapshot.agency} onLogout={handleLogout} />;
}

// ── Login screen ──────────────────────────────────────────────────────────────

function LoginScreen({ onSubmit }: { onSubmit: (code: string) => void }) {
  const [input, setInput]     = useState("");
  const [error, setError]     = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!input.trim()) return;
    setError("");
    setLoading(true);
    const upper = input.trim().toUpperCase();
    const { data } = await supabase
      .from("client_portal_codes")
      .select("access_code")
      .eq("access_code", upper)
      .maybeSingle();
    setLoading(false);
    if (!data) {
      setError("Code introuvable. Vérifie avec ton agence.");
      return;
    }
    onSubmit(upper);
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="fixed inset-0 bg-gradient-glow pointer-events-none" />
      <div className="relative w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-primary/15 flex items-center justify-center">
            <Lock className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">Portail client</h1>
          <p className="text-sm text-muted-foreground">Entre le code d'accès fourni par ton agence</p>
        </div>
        <div className="rounded-2xl border border-border/50 bg-card p-6 space-y-4">
          <div className="space-y-2">
            <label className="text-xs text-muted-foreground">Code d'accès</label>
            <Input
              autoFocus
              placeholder="ABC123"
              value={input}
              onChange={(e) => { setInput(e.target.value.toUpperCase()); setError(""); }}
              onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
              className="text-center font-mono text-lg tracking-widest uppercase h-12"
              maxLength={8}
            />
            {error && <p className="text-xs text-rose-400">{error}</p>}
          </div>
          <Button onClick={handleSubmit} disabled={loading || !input.trim()} className="w-full h-11 shadow-glow">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Accéder à mon portail <ArrowRight className="w-4 h-4 ml-1" /></>}
          </Button>
        </div>
        <p className="text-center text-xs text-muted-foreground">Pas de code? Demande-le à ton agence.</p>
      </div>
    </div>
  );
}

// ── Portal view ───────────────────────────────────────────────────────────────

function PortalView({ client, agency, onLogout }: { client: Client; agency: AgencySettings; onLogout: () => void }) {
  const monthlyFee     = client.monthly_recurring_revenue ?? 0;
  const monthlyViews   = (client as any).monthly_views ?? undefined;
  const costPerLead    = (client as any).cost_per_lead ?? undefined;
  const driveUrl       = client.google_drive_url ?? undefined;
  const brandGuideUrl  = agency.brand_guide_url ?? undefined;
  const agencyName     = agency.name;
  const agencyColor    = agency.color;

  const { data: entries = [] } = useClientJournal(client.id);
  const addEntry = useAddJournalEntry();
  const [newEntry, setNewEntry] = useState("");

  // KPI : lignes mensuelles Supabase d'abord, localStorage en secours.
  const { data: kpiMonths = [] } = useClientKpiMonths(client.id);
  const kpi = useMemo<KpiSync>(() => {
    const withViews = kpiMonths.filter((r) => r.views != null).slice(0, 3);
    if (withViews.length === 0) return computeKpiSync(client.id, 3);
    return {
      avgViews: Math.round(withViews.reduce((t, r) => t + (r.views ?? 0), 0) / withViews.length),
      monthsTracked: withViews.length,
      latest: withViews[0]?.views ?? null,
      previous: withViews[1]?.views ?? null,
    };
  }, [kpiMonths, client.id]);

  // Coût par lead du dernier mois qui a des leads et un budget.
  const leadMonth = useMemo(() => {
    // Le mois en cours est exclu : ses leads arrivent au fil des jours alors
    // que le budget couvre le mois entier, le coût par lead serait gonflé.
    const now = new Date();
    const row = kpiMonths.find((r) =>
      (r.leads ?? 0) > 0 && (r.budget ?? 0) > 0 &&
      !(r.year === now.getFullYear() && r.month === now.getMonth() + 1));
    if (!row) return null;
    const label = new Date(row.year, row.month - 1, 1).toLocaleDateString("fr-CA", { month: "long", year: "numeric" });
    return { label, leads: row.leads as number, cpl: Number(row.budget) / (row.leads as number) };
  }, [kpiMonths]);
  // Résumé : mois en cours + cumul de l'année. Les clients closés ne sont pas
  // affichés pour l'instant (peu de CRM marquent les ventes gagnées).
  const summary = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const thisYear = kpiMonths.filter((r) => r.year === year);
    const current = thisYear.find((r) => r.month === now.getMonth() + 1);
    const sum = (key: "leads" | "views") =>
      thisYear.some((r) => r[key] != null) ? thisYear.reduce((t, r) => t + (r[key] ?? 0), 0) : null;
    return {
      year,
      monthLabel: now.toLocaleDateString("fr-CA", { month: "long" }),
      monthLeads: current?.leads ?? null,
      yearLeads: sum("leads"),
      yearViews: sum("views"),
    };
  }, [kpiMonths]);
  // Sans CRM accessible, il n'y a pas de leads : la carte du coût par lead est masquée.
  const showCpl = leadMonth !== null || (costPerLead !== undefined && costPerLead !== null);
  const refreshViews = useRefreshViews(client.id);
  const canRefreshViews = client.metricool_blog_id != null;
  const lastViewsSync = kpiMonths.map((r) => r.views_synced_at).filter(Boolean).sort().pop() ?? null;
  const hasLeads  = kpiMonths.some((r) => r.leads != null);
  const displayedViews = kpi.avgViews ?? monthlyViews ?? null;
  const viewsFromKpi   = kpi.avgViews !== null;
  const trendPct = (kpi.latest !== null && kpi.previous !== null && kpi.previous > 0)
    ? Math.round(((kpi.latest - kpi.previous) / kpi.previous) * 100)
    : null;

  const todayKey = new Date().toISOString().split("T")[0];

  const submitEntry = () => {
    if (!newEntry.trim()) return;
    addEntry.mutate(
      { client_id: client.id, content: newEntry.trim(), author: "client" },
      { onSuccess: () => setNewEntry("") },
    );
  };

  // Group entries by date (using entry_date)
  const grouped = useMemo(() => {
    const map = new Map<string, ClientJournalEntry[]>();
    for (const e of entries) {
      const key = e.entry_date;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [entries]);

  const formatDate = (iso: string) => {
    if (iso === todayKey) return "Aujourd'hui";
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (iso === yesterday.toISOString().split("T")[0]) return "Hier";
    const [y, mo, d] = iso.split("-").map(Number);
    const dt = new Date(y, mo - 1, d);
    return dt.toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long" });
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <style>{`
        .acc-c { color: ${agencyColor}; }
        .acc-bg { background-color: ${agencyColor}; }
        .acc-bg-soft { background-color: ${agencyColor}1a; }
        .acc-border { border-color: ${agencyColor}66; }
      `}</style>

      <div className="fixed inset-0 bg-gradient-glow pointer-events-none" />

      {/* Header */}
      <header className="relative z-10 border-b border-border/40 bg-background/80 backdrop-blur-sm">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <EchoTintedLogo color={agencyColor} size="w-10 h-10" rounded="rounded-xl" />
            <div>
              <p className="text-sm font-bold text-foreground">{client.name}</p>
              <p className="text-[11px] text-muted-foreground">Portail · powered by {agencyName}</p>
            </div>
          </div>
          <button onClick={onLogout} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
            <LogOut className="w-3.5 h-3.5" /> Se déconnecter
          </button>
        </div>
      </header>

      <main className="relative z-10 max-w-4xl mx-auto px-6 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Bonjour, {client.name.split(" ")[0]} 👋</h1>
          <p className="text-sm text-muted-foreground mt-1">Voici ton espace personnel avec {agencyName}</p>
        </div>

        {/* 3 stat cards */}
        <div className={`grid grid-cols-1 gap-4 ${showCpl ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          <div className="rounded-2xl border border-border/50 bg-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg acc-bg-soft flex items-center justify-center">
                <DollarSign className="w-4 h-4 acc-c" />
              </div>
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Forfait mensuel</p>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-bold text-foreground">${monthlyFee.toLocaleString("fr-CA")}</span>
              <span className="text-xs text-muted-foreground">/mois</span>
            </div>
          </div>

          <div className="rounded-2xl border border-border/50 bg-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg acc-bg-soft flex items-center justify-center">
                <Eye className="w-4 h-4 acc-c" />
              </div>
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex-1">Vues moyennes / mois</p>
              {viewsFromKpi && (
                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full"
                  style={{ background: `${agencyColor}1a`, color: agencyColor }}>
                  <Trophy className="w-2.5 h-2.5 inline mr-0.5" /> KPI
                </span>
              )}
            </div>
            {displayedViews !== null ? (
              <>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-2xl font-bold text-foreground">{displayedViews.toLocaleString("fr-CA")}</span>
                  {trendPct !== null && trendPct !== 0 && (
                    <span className={`text-[10px] font-semibold ${trendPct > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      <TrendingUp className={`w-2.5 h-2.5 inline ${trendPct < 0 ? "rotate-180" : ""}`} />
                      {trendPct > 0 ? "+" : ""}{trendPct}%
                    </span>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground italic">Données en attente</p>
            )}
          </div>

          {showCpl && (
          <div className="rounded-2xl border border-border/50 bg-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg acc-bg-soft flex items-center justify-center">
                <Target className="w-4 h-4 acc-c" />
              </div>
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">{leadMonth ? "Coût par lead" : "Coût par lead moyen"}</p>
            </div>
            {leadMonth ? (
              <>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-foreground">{leadMonth.cpl.toFixed(2)} $</span>
                  <span className="text-xs text-muted-foreground">/ lead</span>
                </div>
                <p className="text-[11px] text-muted-foreground">{leadMonth.leads} leads en {leadMonth.label}</p>
              </>
            ) : costPerLead !== undefined && costPerLead !== null ? (
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold text-foreground">${Number(costPerLead).toFixed(2)}</span>
                <span className="text-xs text-muted-foreground">/ lead</span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground italic">Données en attente</p>
            )}
          </div>
          )}
        </div>

        {/* Résumé chiffré : mois en cours + année */}
        {(summary.yearLeads !== null || summary.yearViews !== null) && (
          <div className="rounded-2xl border border-border/50 bg-card p-5">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-4">Ton résumé {summary.year}</p>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {[
                { label: `Leads en ${summary.monthLabel}`, value: summary.monthLeads, hint: "jusqu'à aujourd'hui" },
                { label: `Leads en ${summary.year}`, value: summary.yearLeads, hint: summary.year === STATS_START.year ? "depuis novembre" : "depuis janvier" },
                { label: `Vues en ${summary.year}`, value: summary.yearViews, hint: summary.year === STATS_START.year ? "depuis novembre" : "sur tes vidéos" },
              ].filter((s) => s.value !== null).map((s) => (
                <div key={s.label}>
                  <p className="text-2xl font-bold text-foreground tabular-nums">
                    {(s.value as number).toLocaleString("fr-CA")}
                  </p>
                  <p className="text-xs font-medium text-foreground mt-0.5">{s.label}</p>
                  <p className="text-[11px] text-muted-foreground">{s.hint}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Performances mois par mois — les colonnes venant du CRM (leads, coût
            par lead) n'apparaissent que si le client a ces données. */}
        {(canRefreshViews || kpiMonths.some((r) => r.leads != null || r.views != null)) && (
          <div className="rounded-2xl border border-border/50 bg-card overflow-hidden">
            <div className="px-5 py-4 border-b border-border/40 flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-sm font-bold text-foreground">Tes performances mois par mois</h2>
                <p className="text-[11px] text-muted-foreground">Depuis novembre 2026. Chaque mois est conservé : tu peux toujours revenir voir un mois passé.</p>
              </div>
              {canRefreshViews && (
                <div className="flex flex-col items-end gap-1">
                  <Button size="sm" variant="outline" onClick={() => refreshViews.mutate()} disabled={refreshViews.isPending} className="gap-1.5">
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshViews.isPending ? "animate-spin" : ""}`} />
                    {refreshViews.isPending ? "Mise à jour…" : "Mettre à jour mes vues"}
                  </Button>
                  {lastViewsSync && (
                    <span className="text-[10px] text-muted-foreground">
                      Dernière mise à jour : {new Date(lastViewsSync).toLocaleString("fr-CA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                </div>
              )}
            </div>
            {!kpiMonths.some((r) => r.leads != null || r.views != null) ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">Aucun chiffre pour l'instant. Clique sur « Mettre à jour mes vues » pour aller chercher tes vues.</p>
            ) : (
            <div className="overflow-x-auto">
              <table className={`w-full text-sm ${hasLeads ? "min-w-[480px]" : ""}`}>
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-muted-foreground text-right">
                    <th className="text-left font-semibold px-5 py-2.5">Mois</th>
                    {hasLeads && <th className="font-semibold px-3 py-2.5">Leads</th>}
                    <th className="font-semibold px-3 py-2.5">Vues</th>
                    {hasLeads && <th className="font-semibold px-3 py-2.5">Coût par lead</th>}

                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {kpiMonths.filter((r) => r.leads != null || r.views != null).map((r) => {
                    const now = new Date();
                    const isCurrent = r.year === now.getFullYear() && r.month === now.getMonth() + 1;
                    const label = new Date(r.year, r.month - 1, 1).toLocaleDateString("fr-CA", { month: "long", year: "numeric" });
                    const cpl = !isCurrent && (r.leads ?? 0) > 0 && (r.budget ?? 0) > 0 ? Number(r.budget) / (r.leads as number) : null;
                    return (
                      <tr key={`${r.year}-${r.month}`} className="text-right tabular-nums">
                        <td className="text-left px-5 py-3 text-foreground font-medium capitalize whitespace-nowrap">
                          {label}
                          {isCurrent && (
                            <span className="ml-2 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full normal-case"
                              style={{ background: `${agencyColor}1a`, color: agencyColor }}>en cours</span>
                          )}
                        </td>
                        {hasLeads && <td className="px-3 py-3 text-foreground font-semibold">{r.leads != null ? r.leads.toLocaleString("fr-CA") : "—"}</td>}
                        <td className="px-3 py-3 text-foreground">
                          {r.views != null ? r.views.toLocaleString("fr-CA") : "—"}
                          {r.views_breakdown && (
                            <span className="block text-[10px] text-muted-foreground font-normal whitespace-nowrap">
                              {([["Instagram", r.views_breakdown.instagram], ["TikTok", r.views_breakdown.tiktok], ["Facebook", r.views_breakdown.facebook]] as [string, number | null | undefined][])
                                .filter(([, v]) => v != null)
                                .map(([n, v]) => `${n} ${(v as number).toLocaleString("fr-CA")}`)
                                .join(" · ")}
                            </span>
                          )}
                        </td>
                        {hasLeads && <td className="px-3 py-3 text-foreground">{cpl !== null ? `${cpl.toFixed(2)} $` : "—"}</td>}

                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
          </div>
        )}

        {/* Resources — 3 cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Drive */}
          <div className="rounded-2xl border border-border/50 bg-card p-5 space-y-3 flex flex-col">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg acc-bg-soft flex items-center justify-center">
                <FolderOpen className="w-4 h-4 acc-c" />
              </div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tes vidéos & ressources</p>
            </div>
            <p className="text-sm text-foreground flex-1">Accède à toutes tes vidéos finalisées sur Google Drive.</p>
            {driveUrl ? (
              <a href={driveUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 acc-c text-sm font-semibold hover:underline">
                Ouvrir mon dossier Drive <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <p className="text-xs text-muted-foreground italic">Ton agence n'a pas encore configuré ton dossier.</p>
            )}
          </div>

          {/* Skill de scripting — zip à téléverser dans Claude */}
          <div className="rounded-2xl border acc-border bg-card p-5 space-y-3 flex flex-col"
            style={{ background: `linear-gradient(135deg, ${agencyColor}08, transparent)` }}>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg acc-bg-soft flex items-center justify-center">
                <Wand2 className="w-4 h-4 acc-c" />
              </div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Machine à scripts vidéo</p>
            </div>
            <p className="text-sm text-foreground flex-1">
              On te partage les idées dans ton carnet — installe ce skill dans Claude pour les scripter quand tu veux participer.
            </p>
            <a href="/downloads/scripter-contenu.zip" download="scripter-contenu.zip"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg acc-bg text-white text-sm font-semibold hover:opacity-90 transition-opacity self-start">
              <Download className="w-3.5 h-3.5" />
              Télécharger le skill (.zip)
            </a>
            <p className="text-xs text-muted-foreground">
              Garde le fichier zippé, puis téléverse-le dans les skills de ton compte Claude.
            </p>
          </div>

          {/* Brand guide */}
          <div className="rounded-2xl border acc-border bg-card p-5 space-y-3 flex flex-col"
            style={{ background: `linear-gradient(135deg, ${agencyColor}08, transparent)` }}>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg acc-bg-soft flex items-center justify-center">
                <BookOpen className="w-4 h-4 acc-c" />
              </div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Guide privé</p>
            </div>
            <p className="text-sm text-foreground flex-1">
              Notre guide exclusif pour nos clients — stratégies, frameworks et meilleures pratiques pour construire ta marque.
            </p>
            {brandGuideUrl ? (
              <a href={brandGuideUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg acc-bg text-white text-sm font-semibold hover:opacity-90 transition-opacity self-start">
                <BookOpen className="w-3.5 h-3.5" />
                Lire le guide
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            ) : (
              <p className="text-xs text-muted-foreground italic">Ton agence n'a pas encore configuré cette section.</p>
            )}
          </div>
        </div>

        <SalesCallsCard agencyColor={agencyColor} />

        <ReferralCard client={client} agencyName={agencyName} agencyColor={agencyColor} />

        {/* Journal */}
        <div className="rounded-2xl border border-border/50 bg-card overflow-hidden">
          <div className="px-5 py-4 border-b border-border/40 flex items-center gap-2">
            <Lightbulb className="w-4 h-4 acc-c" />
            <div>
              <h2 className="text-sm font-bold text-foreground">Carnet d'idées partagé</h2>
              <p className="text-[11px] text-muted-foreground">Ajoute des idées, updates, retours — {agencyName} les voit et y répond.</p>
            </div>
          </div>

          <div className="px-5 py-4 border-b border-border/40 bg-muted/20">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full acc-bg flex items-center justify-center flex-shrink-0">
                <User className="w-3.5 h-3.5 text-white" />
              </div>
              <div className="flex-1 space-y-2">
                <textarea
                  value={newEntry}
                  onChange={(e) => setNewEntry(e.target.value)}
                  placeholder="Une idée, un update, une vie qui s'est passée aujourd'hui…"
                  className="w-full bg-background border border-border/50 rounded-lg p-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary/50 resize-none"
                  rows={2}
                />
                <div className="flex justify-end">
                  <Button onClick={submitEntry} disabled={!newEntry.trim() || addEntry.isPending} size="sm" className="acc-bg text-white border-0 hover:opacity-90 gap-1.5">
                    {addEntry.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin"/> : <><Send className="w-3.5 h-3.5" /> Publier</>}
                  </Button>
                </div>
              </div>
            </div>
          </div>

          <div className="divide-y divide-border/30">
            {grouped.length === 0 ? (
              <div className="px-5 py-10 flex flex-col items-center text-center gap-3">
                <EchoTintedLogo color={agencyColor} pose="sitting" size="w-20 h-20" />
                <p className="text-sm text-muted-foreground">Aucune entrée pour l'instant.<br/>Partage ta première idée!</p>
              </div>
            ) : (
              grouped.map(([date, dayEntries]) => (
                <div key={date} className="px-5 py-4">
                  <div className="flex items-center gap-2 mb-3">
                    <CalendarIcon className="w-3.5 h-3.5 text-muted-foreground" />
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{formatDate(date)}</p>
                  </div>
                  <div className="space-y-3">
                    {dayEntries.map(entry => (
                      <JournalEntryRow key={entry.id} entry={entry} agencyName={agencyName} agencyColor={agencyColor} />
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <p className="text-center text-[10px] text-muted-foreground">
          Portail propulsé par <span className="font-semibold text-foreground">Echo</span>
        </p>
      </main>
    </div>
  );
}

function JournalEntryRow({ entry, agencyName, agencyColor }: {
  entry: ClientJournalEntry; agencyName: string; agencyColor: string;
}) {
  const isClient = entry.author === "client";
  const time = new Date(entry.created_at).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="flex items-start gap-3">
      <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0"
        style={{ background: isClient ? agencyColor : `${agencyColor}1a` }}>
        {isClient ? (
          <User className="w-3.5 h-3.5 text-white" />
        ) : (
          <Sparkles className="w-3.5 h-3.5" style={{ color: agencyColor }} />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2 mb-1">
          <span className="text-xs font-semibold text-foreground">{isClient ? "Toi" : agencyName}</span>
          <span className="text-[10px] text-muted-foreground">{time}</span>
          {!isClient && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wider"
              style={{ background: `${agencyColor}1a`, color: agencyColor }}>
              Agence
            </span>
          )}
        </div>
        <div className={`rounded-xl p-3 text-sm leading-relaxed ${isClient ? "bg-muted/40 text-foreground" : "border"}`}
          style={!isClient ? { background: `${agencyColor}0a`, borderColor: `${agencyColor}33`, color: "var(--foreground)" } : {}}>
          {entry.content}
        </div>
      </div>
    </div>
  );
}

// ── Communauté : demander une référence à un autre membre ────────────────────
// Un courtier hypothécaire demande un courtier immobilier (et l'inverse),
// dans le secteur de son choix. L'agence fait ensuite la mise en contact.
// Analyse de vente : les appels du client avec ses prospects, analysés par l'IA.
// La carte n'apparaît que si au moins un appel a été analysé.
function SalesCallsCard({ agencyColor }: { agencyColor: string }) {
  const code = typeof window !== "undefined" ? localStorage.getItem(SESSION_KEY) : null;
  const { data: calls = [] } = usePortalCallAnalyses(code);
  const [showAll, setShowAll] = useState(false);
  if (calls.length === 0) return null;

  const sales = calls.filter(isSale);
  const avg = averageScore(calls);
  const visible = showAll ? calls : calls.slice(0, 5);

  return (
    <div className="rounded-2xl border border-border/50 bg-card overflow-hidden">
      <div className="p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg acc-bg-soft flex items-center justify-center flex-shrink-0">
            <PhoneCall className="w-4 h-4 acc-c" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-foreground">Analyse de tes appels</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Chacun de tes appels avec un prospect est analysé automatiquement : ce qui a bien marché, ce qui a coûté et quoi dire la prochaine fois.
            </p>
          </div>
          {avg != null && (
            <div className="text-right flex-shrink-0">
              <p className={`text-2xl font-bold tabular-nums ${scoreColor(avg)}`}>
                {avg.toFixed(1)}<span className="text-xs text-muted-foreground font-normal">/10</span>
              </p>
              <p className="text-[11px] text-muted-foreground">moyenne · {sales.length} appel{sales.length > 1 ? "s" : ""} de vente</p>
            </div>
          )}
        </div>
        <div className="space-y-2">
          {visible.map((c) => <CallRow key={c.id} call={c} />)}
        </div>
        {calls.length > 5 && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="text-sm font-semibold hover:opacity-80" style={{ color: agencyColor }}>
            {showAll ? "Voir moins" : `Voir les ${calls.length} appels`}
          </button>
        )}
      </div>
    </div>
  );
}

function ReferralCard({ client, agencyName, agencyColor }: { client: Client; agencyName: string; agencyColor: string }) {
  const types = referralTypesFor(client.industry);
  const { data: requests = [] } = useClientReferralRequests(client.id);
  const createRequest = useCreateReferralRequest();
  const [openType, setOpenType] = useState<ReferralType | null>(null);
  const [sector, setSector] = useState("");
  const [details, setDetails] = useState("");

  const submit = () => {
    if (!openType || !sector.trim()) return;
    createRequest.mutate(
      { client_id: client.id, requested_type: openType, sector: sector.trim(), details: details.trim() || null },
      { onSuccess: () => { setOpenType(null); setSector(""); setDetails(""); } },
    );
  };

  return (
    <div className="rounded-2xl border acc-border bg-card overflow-hidden"
      style={{ background: `linear-gradient(135deg, ${agencyColor}0d, transparent 60%)` }}>
      <div className="p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg acc-bg-soft flex items-center justify-center flex-shrink-0">
            <Handshake className="w-4 h-4 acc-c" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-foreground">La communauté {agencyName}</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Faire partie de {agencyName}, c'est aussi un réseau de courtiers de confiance. Un de tes clients a besoin
              d'un {types.map((t) => REFERRAL_LABEL[t]).join(" ou d'un ")}? Dis-nous dans quel secteur, on te met en contact avec un membre.
            </p>
          </div>
        </div>

        {openType === null ? (
          <div className="flex flex-wrap gap-2">
            {types.map((t) => (
              <button key={t} onClick={() => setOpenType(t)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg acc-bg text-white text-sm font-semibold hover:opacity-90 transition-opacity">
                <Handshake className="w-3.5 h-3.5" />
                Demander un {REFERRAL_LABEL[t]}
              </button>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-border/50 bg-background/60 p-4 space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Référence demandée : {REFERRAL_LABEL[openType]}
            </p>
            <div className="space-y-1.5">
              <label htmlFor="referral-sector" className="text-xs font-medium text-foreground">Dans quel secteur?</label>
              <Input id="referral-sector" value={sector} onChange={(e) => setSector(e.target.value)}
                placeholder="Ex. : Gatineau, Rive-Sud, Plateau-Mont-Royal…" autoFocus
                onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="referral-details" className="text-xs font-medium text-foreground">Détails <span className="text-muted-foreground font-normal">(optionnel)</span></label>
              <textarea id="referral-details" value={details} onChange={(e) => setDetails(e.target.value)} rows={2}
                placeholder="Le besoin de ton client, le délai, tout ce qui aide à trouver la bonne personne."
                className="w-full bg-background border border-border/50 rounded-lg p-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary/50 resize-none" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setOpenType(null)} disabled={createRequest.isPending}>Annuler</Button>
              <Button size="sm" onClick={submit} disabled={!sector.trim() || createRequest.isPending}
                className="acc-bg text-white border-0 hover:opacity-90 gap-1.5">
                {createRequest.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Send className="w-3.5 h-3.5" /> Envoyer la demande</>}
              </Button>
            </div>
          </div>
        )}

        {requests.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Tes demandes</p>
            {requests.map((r) => (
              <div key={r.id} className="flex items-center gap-3 text-sm rounded-lg border border-border/40 bg-background/40 px-3 py-2">
                <MapPin className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                <span className="flex-1 min-w-0 truncate text-foreground">
                  <span className="capitalize">{REFERRAL_LABEL[r.requested_type]}</span> · {r.sector}
                </span>
                <span className="text-[11px] text-muted-foreground flex-shrink-0">
                  {new Date(r.created_at).toLocaleDateString("fr-CA", { day: "numeric", month: "short" })}
                </span>
                {r.status === "done" ? (
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center gap-1 flex-shrink-0">
                    <CheckCircle2 className="w-3 h-3" /> Traitée
                  </span>
                ) : (
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 flex-shrink-0">En cours</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
