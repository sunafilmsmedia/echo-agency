import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Lock, PhoneCall, Link2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { EchoTintedLogo } from "@/components/EchoTintedLogo";
import { CallRow, averageScore, isSale, scoreColor } from "@/components/dashboard/tabs/AnalyseVenteTab";
import type { SalesCallAnalysis } from "@/hooks/useSalesCallAnalyses";

// Centre client d'un abonné CRM (page /abonne?code=XXXXXX). Tout est lu par des
// fonctions Supabase qui vérifient le code : crm_portal_snapshot et
// crm_portal_call_analyses.
interface Snapshot {
  subscriber: { name: string; status: string; crm_linked: boolean; started_at: string | null };
  agency: { name: string; slug: string; color: string | null } | null;
}

const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">{children}</div>;
}

export default function SubscriberPortal() {
  const [params, setParams] = useSearchParams();
  const code = (params.get("code") ?? "").trim().toUpperCase();
  const [typed, setTyped] = useState("");
  const [showAll, setShowAll] = useState(false);

  const snapshot = useQuery({
    queryKey: ["crm-portal-snapshot", code],
    enabled: code.length >= 6,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("crm_portal_snapshot", { p_code: code });
      if (error) throw error;
      return (data ?? null) as Snapshot | null;
    },
  });

  const calls = useQuery({
    queryKey: ["crm-portal-calls", code],
    enabled: !!snapshot.data,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("crm_portal_call_analyses", { p_code: code });
      if (error) throw error;
      return ((data ?? []) as SalesCallAnalysis[]).map((r) => ({
        ...r,
        score: num(r.score),
        close_probability: num(r.close_probability),
        duration_sec: num(r.duration_sec),
      }));
    },
  });

  if (code.length < 6 || (snapshot.isFetched && !snapshot.data)) {
    const invalid = code.length >= 6;
    return (
      <Shell>
        <form
          className="w-full max-w-sm space-y-4 text-center"
          onSubmit={(e) => { e.preventDefault(); if (typed.trim()) setParams({ code: typed.trim().toUpperCase() }); }}
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-muted/40 flex items-center justify-center">
            <Lock className="w-6 h-6 text-muted-foreground" />
          </div>
          <h1 className="text-xl font-bold">Ton centre client</h1>
          <p className="text-sm text-muted-foreground">
            {invalid
              ? "Ce code n'est pas reconnu. Vérifie le courriel que tu as reçu, ou écris-nous."
              : "Entre le code d'accès reçu par courriel."}
          </p>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Code à 6 caractères"
                 maxLength={6} autoCapitalize="characters" className="text-center font-mono tracking-[0.4em] uppercase" />
          <Button type="submit" className="w-full" disabled={typed.trim().length < 6}>Entrer</Button>
        </form>
      </Shell>
    );
  }

  if (snapshot.isLoading || !snapshot.data) {
    return (
      <Shell>
        {snapshot.error
          ? <p className="text-sm text-muted-foreground">Erreur réseau. Recharge la page.</p>
          : <Loader2 className="w-6 h-6 animate-spin text-primary" />}
      </Shell>
    );
  }

  const { subscriber, agency } = snapshot.data;
  // Les abonnés CRM voient Echo (vert et noir), pas l'identité de l'agence.
  void agency;
  const color = "#00C853";
  const agencyName = "Echo";
  const firstName = subscriber.name.trim().split(/\s+/)[0] ?? "";
  const list = calls.data ?? [];
  const sales = list.filter(isSale);
  const avg = averageScore(list);
  const visible = showAll ? list : list.slice(0, 5);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="absolute inset-x-0 top-0 h-64 pointer-events-none"
           style={{ background: `radial-gradient(circle at 50% 0%, ${color}18, transparent 70%)` }} />
      <div className="relative max-w-2xl mx-auto px-4 py-10 space-y-5">
        <header className="flex items-center gap-3">
          <EchoTintedLogo color={color} size="w-11 h-11" rounded="rounded-xl" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">Centre client · {agencyName}</p>
            <h1 className="text-xl font-bold tracking-tight truncate">Bonjour {firstName}</h1>
          </div>
        </header>

        <div className="rounded-2xl border border-border/50 bg-card p-5 flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: `${color}1a` }}>
            <Link2 className="w-4 h-4" style={{ color }} />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold">Ton CRM</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              {subscriber.crm_linked
                ? "Ton centre client est relié à ton compte CRM. Ce qui se passe dans ton CRM remonte ici."
                : "Ton compte CRM est en cours de branchement. On te prévient dès que c'est fait."}
            </p>
          </div>
        </div>

        {list.length > 0 ? (
          <div className="rounded-2xl border border-border/50 bg-card p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: `${color}1a` }}>
                <PhoneCall className="w-4 h-4" style={{ color }} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-bold">Analyse de tes appels</h2>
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
            <div className="space-y-2">{visible.map((c) => <CallRow key={c.id} call={c} />)}</div>
            {list.length > 5 && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="text-sm font-semibold hover:opacity-80" style={{ color }}>
                {showAll ? "Voir moins" : `Voir les ${list.length} appels`}
              </button>
            )}
          </div>
        ) : !calls.isLoading && (
          <div className="rounded-2xl border border-dashed border-border/60 p-5 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-muted/40 flex items-center justify-center flex-shrink-0">
              <Sparkles className="w-4 h-4 text-muted-foreground" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold">Analyse de tes appels par l'IA</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Cette option n'est pas encore activée sur ton compte. Une fois activée, chaque appel avec un prospect est noté et commenté ici. Écris-nous pour l'ajouter.
              </p>
            </div>
          </div>
        )}

        <p className="text-center text-[11px] text-muted-foreground pt-2">{agencyName} · propulsé par Echo</p>
      </div>
    </div>
  );
}
