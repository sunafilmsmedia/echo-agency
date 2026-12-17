import { useMemo, useState } from "react";
import { ChevronDown, PhoneCall, Star, CalendarCheck, ThumbsUp, Wrench, MessageSquareWarning, ArrowRight } from "lucide-react";
import { useClients } from "@/hooks/useClients";
import { useSalesCallAnalyses, type SalesCallAnalysis } from "@/hooks/useSalesCallAnalyses";

const BOOKED = "rendez-vous pris";

function scoreColor(score: number) {
  if (score >= 8) return "text-emerald-500";
  if (score >= 5) return "text-amber-500";
  return "text-red-500";
}

function formatDuration(sec: number | null) {
  if (!sec) return "";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m} min ${String(s).padStart(2, "0")}` : `${s} s`;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("fr-CA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function average(calls: SalesCallAnalysis[]) {
  const scores = calls.map((c) => c.coaching?.score).filter((s): s is number => typeof s === "number");
  return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
}

function Bullets({ icon: Icon, title, items, tone }: { icon: typeof ThumbsUp; title: string; items?: string[]; tone: string }) {
  if (!items || items.length === 0) return null;
  return (
    <div>
      <p className={`text-[10px] font-bold uppercase tracking-widest mb-1.5 flex items-center gap-1.5 ${tone}`}>
        <Icon className="w-3 h-3" /> {title}
      </p>
      <ul className="space-y-1 text-sm text-foreground/90 list-disc pl-4">
        {items.map((it, i) => <li key={i}>{it}</li>)}
      </ul>
    </div>
  );
}

function CallRow({ call }: { call: SalesCallAnalysis }) {
  const [open, setOpen] = useState(false);
  const c = call.coaching ?? {};
  const score = typeof c.score === "number" ? c.score : null;
  return (
    <div className="rounded-xl border border-border/40 bg-background/40">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-3 p-3 text-left">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">
            {formatDate(call.call_date)}
            <span className="text-muted-foreground font-normal">
              {call.duration_sec ? ` · ${formatDuration(call.duration_sec)}` : ""}
              {call.direction === "inbound" ? " · entrant" : call.direction === "outbound" ? " · sortant" : ""}
            </span>
          </p>
          {c.outcome && (
            <span className={`inline-block mt-1 text-[11px] px-2 py-0.5 rounded-full ${c.outcome === BOOKED ? "bg-emerald-500/15 text-emerald-500" : "bg-muted text-muted-foreground"}`}>
              {c.outcome}
            </span>
          )}
        </div>
        {score != null && (
          <span className={`text-lg font-bold tabular-nums ${scoreColor(score)}`}>{score}<span className="text-xs text-muted-foreground font-normal">/10</span></span>
        )}
        <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="px-3 pb-4 space-y-4 border-t border-border/40 pt-3">
          {(c.summary || call.summary) && <p className="text-sm text-foreground/90">{c.summary || call.summary}</p>}
          <Bullets icon={ThumbsUp} title="Bien fait" items={c.strengths} tone="text-emerald-500" />
          <Bullets icon={Wrench} title="À améliorer" items={c.improvements} tone="text-amber-500" />
          <Bullets icon={MessageSquareWarning} title="Objections du prospect" items={c.objections} tone="text-muted-foreground" />
          {c.next_step && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest mb-1.5 flex items-center gap-1.5 text-muted-foreground">
                <ArrowRight className="w-3 h-3" /> Prochaine étape
              </p>
              <p className="text-sm text-foreground/90">{c.next_step}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AnalyseVenteTab() {
  const { data: calls = [], isLoading, error } = useSalesCallAnalyses();
  const { data: clients = [] } = useClients();
  const [openClient, setOpenClient] = useState<string | null>(null);

  const groups = useMemo(() => {
    const byClient = new Map<string, SalesCallAnalysis[]>();
    for (const c of calls) {
      const list = byClient.get(c.client_id) ?? [];
      list.push(c);
      byClient.set(c.client_id, list);
    }
    return Array.from(byClient.entries())
      .map(([clientId, list]) => ({
        clientId,
        name: clients.find((cl) => cl.id === clientId)?.name?.trim() || "Client inconnu",
        calls: list,
        avg: average(list),
        booked: list.filter((c) => c.coaching?.outcome === BOOKED).length,
      }))
      .sort((a, b) => new Date(b.calls[0].call_date).getTime() - new Date(a.calls[0].call_date).getTime());
  }, [calls, clients]);

  if (isLoading) return <div className="p-6 text-muted-foreground text-sm">Chargement...</div>;
  if (error) return <div className="p-6 text-sm text-red-500">Impossible de charger les analyses d'appels.</div>;

  const avgAll = average(calls);
  const bookedAll = calls.filter((c) => c.coaching?.outcome === BOOKED).length;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Analyse de vente</h2>
        <p className="text-sm text-muted-foreground">
          Chaque appel d'un client avec un prospect est analysé automatiquement par l'IA : résumé, points forts, points à améliorer et note sur 10.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-border/40 bg-card p-5">
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
            <PhoneCall className="w-3 h-3" /> Appels analysés
          </p>
          <p className="text-3xl font-bold text-foreground tabular-nums">{calls.length}</p>
          <p className="text-xs text-muted-foreground mt-1">{groups.length} client{groups.length > 1 ? "s" : ""}</p>
        </div>
        <div className="rounded-2xl border border-border/40 bg-card p-5">
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
            <Star className="w-3 h-3" /> Note moyenne
          </p>
          <p className="text-3xl font-bold text-foreground tabular-nums">
            {avgAll != null ? avgAll.toFixed(1) : "—"}<span className="text-sm text-muted-foreground font-normal"> /10</span>
          </p>
        </div>
        <div className="rounded-2xl border border-border/40 bg-card p-5">
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
            <CalendarCheck className="w-3 h-3" /> Rendez-vous pris
          </p>
          <p className="text-3xl font-bold text-emerald-500 tabular-nums">{bookedAll}</p>
          <p className="text-xs text-muted-foreground mt-1">
            {calls.length > 0 ? `${Math.round((bookedAll / calls.length) * 100)} % des appels` : "aucun appel pour l'instant"}
          </p>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 p-8 text-center">
          <PhoneCall className="w-6 h-6 mx-auto text-muted-foreground mb-3" />
          <p className="text-sm font-medium text-foreground">Aucun appel analysé pour l'instant</p>
          <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
            Les analyses apparaîtront ici toutes seules, classées par client, dès que les premiers appels seront transcrits.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => {
            const open = openClient === g.clientId;
            return (
              <div key={g.clientId} className="rounded-2xl border border-border/40 bg-card">
                <button type="button" onClick={() => setOpenClient(open ? null : g.clientId)} className="w-full flex items-center gap-4 p-4 text-left">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-foreground truncate">{g.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {g.calls.length} appel{g.calls.length > 1 ? "s" : ""} · {g.booked} rendez-vous pris · dernier le {formatDate(g.calls[0].call_date)}
                    </p>
                  </div>
                  {g.avg != null && (
                    <span className={`text-xl font-bold tabular-nums ${scoreColor(g.avg)}`}>
                      {g.avg.toFixed(1)}<span className="text-xs text-muted-foreground font-normal">/10</span>
                    </span>
                  )}
                  <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
                </button>
                {open && (
                  <div className="px-4 pb-4 space-y-2">
                    {g.calls.map((c) => <CallRow key={c.id} call={c} />)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
