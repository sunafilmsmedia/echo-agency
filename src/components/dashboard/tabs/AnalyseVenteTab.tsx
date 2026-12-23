import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, PhoneCall, Star, Handshake, TrendingUp, ExternalLink, MicOff, Loader2 } from "lucide-react";
import { useClients } from "@/hooks/useClients";
import { useSalesCallAnalyses, type SalesCallAnalysis } from "@/hooks/useSalesCallAnalyses";

const SIGNED = "signé / accord verbal";
const HOT = "chaud";
// Appels qui comptent comme de vrais appels de vente (pour les moyennes).
export const isSale = (c: SalesCallAnalysis) => c.call_type === "Découverte" || c.call_type === "Suivi / Closing";

const STATUS_STYLE: Record<string, string> = {
  [SIGNED]: "bg-emerald-500/15 text-emerald-500",
  [HOT]: "bg-amber-500/15 text-amber-500",
  "neutre / à suivre": "bg-sky-500/15 text-sky-500",
  "perdu / pas fit": "bg-red-500/15 text-red-500",
};

export function scoreColor(score: number) {
  if (score >= 7.5) return "text-emerald-500";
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

export function averageScore(calls: SalesCallAnalysis[]) {
  const scores = calls.filter(isSale).map((c) => c.score).filter((s): s is number => typeof s === "number");
  return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
}

// Rendu minimal du markdown de l'analyse : gras, puces, cases à cocher.
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>
      : <Fragment key={i}>{part}</Fragment>,
  );
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="text-sm text-foreground/90 space-y-1 leading-relaxed">
      {text.split("\n").map((raw, i) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={i} className="h-2" />;
        const bullet = line.match(/^\s*[-*]\s+(\[( |x)\]\s+)?(.*)$/i);
        if (bullet) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="text-muted-foreground shrink-0">{bullet[1] ? (bullet[2].toLowerCase() === "x" ? "☑" : "☐") : "•"}</span>
              <span className="min-w-0">{inline(bullet[3])}</span>
            </div>
          );
        }
        return <p key={i}>{inline(line.replace(/^#+\s*/, ""))}</p>;
      })}
    </div>
  );
}

export function CallRow({ call, defaultOpen = false }: { call: SalesCallAnalysis; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const sale = isSale(call);
  // Appel remonté mais pas analysé : pas d'enregistrement, ou analyse à venir.
  if (!call.analysis_md) {
    const noAudio = call.has_audio === false;
    return (
      <div className="rounded-xl border border-dashed border-border/60 bg-background/40 p-3 flex items-center gap-3">
        {noAudio ? <MicOff className="w-4 h-4 text-amber-500 shrink-0" /> : <Loader2 className="w-4 h-4 text-muted-foreground shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground truncate">
            {call.contact_name?.trim() || "Contact inconnu"}
            <span className="text-muted-foreground font-normal">
              {` · ${formatDate(call.call_date)}`}
              {call.duration_sec ? ` · ${formatDuration(call.duration_sec)}` : ""}
            </span>
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {noAudio ? "Pas d'enregistrement dans Go High Level : impossible à analyser." : "Analyse en attente, elle arrive au prochain passage."}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-border/40 bg-background/40">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-3 p-3 text-left">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground truncate">
            {call.contact_name?.trim() || "Contact inconnu"}
            <span className="text-muted-foreground font-normal">
              {` · ${formatDate(call.call_date)}`}
              {call.duration_sec ? ` · ${formatDuration(call.duration_sec)}` : ""}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            {call.call_type && <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{call.call_type}</span>}
            {sale && call.deal_status && (
              <span className={`text-[11px] px-2 py-0.5 rounded-full ${STATUS_STYLE[call.deal_status] ?? "bg-muted text-muted-foreground"}`}>{call.deal_status}</span>
            )}
            {sale && call.close_probability != null && (
              <span className="text-[11px] text-muted-foreground">{call.close_probability} % de chances de closer</span>
            )}
          </div>
          {call.summary && !open && <p className="text-xs text-muted-foreground mt-1.5 line-clamp-2">{call.summary}</p>}
        </div>
        {sale && call.score != null && (
          <span className={`text-lg font-bold tabular-nums shrink-0 ${scoreColor(call.score)}`}>
            {call.score.toFixed(1)}<span className="text-xs text-muted-foreground font-normal">/10</span>
          </span>
        )}
        <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="px-3 pb-4 space-y-4 border-t border-border/40 pt-3">
          {call.progress && (
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-[10px] font-bold uppercase tracking-widest mb-1 flex items-center gap-1.5 text-muted-foreground">
                <TrendingUp className="w-3 h-3" /> Progression depuis le dernier appel
              </p>
              <p className="text-sm text-foreground/90">{call.progress}</p>
            </div>
          )}
          {call.analysis_md ? <Markdown text={call.analysis_md} /> : call.summary && <p className="text-sm">{call.summary}</p>}
          {call.drive_file_url && (
            <a href={call.drive_file_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground underline underline-offset-2">
              <ExternalLink className="w-3 h-3" /> Transcript et analyse dans Drive
            </a>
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
        noAudio: list.filter((c) => !c.analysis_md && c.has_audio === false).length,
        sales: list.filter(isSale).length,
        avg: averageScore(list),
        signed: list.filter((c) => c.deal_status === SIGNED).length,
        hot: list.filter((c) => c.deal_status === HOT).length,
      }))
      .sort((a, b) => new Date(b.calls[0].call_date).getTime() - new Date(a.calls[0].call_date).getTime());
  }, [calls, clients]);

  if (isLoading) return <div className="p-6 text-muted-foreground text-sm">Chargement...</div>;
  if (error) return <div className="p-6 text-sm text-red-500">Impossible de charger les analyses d'appels.</div>;

  const salesAll = calls.filter(isSale);
  const analysedAll = calls.filter((c) => !!c.analysis_md);
  const avgAll = averageScore(calls);
  const signedAll = calls.filter((c) => c.deal_status === SIGNED).length;
  const hotAll = calls.filter((c) => c.deal_status === HOT).length;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Analyse de vente</h2>
        <p className="text-sm text-muted-foreground">
          Chaque appel d'un client avec un prospect est analysé automatiquement par l'IA : statut, chances de closer, objections, note sur 10 et progression d'un appel à l'autre.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-border/40 bg-card p-5">
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
            <PhoneCall className="w-3 h-3" /> Appels de vente analysés
          </p>
          <p className="text-3xl font-bold text-foreground tabular-nums">{salesAll.length}</p>
          <p className="text-xs text-muted-foreground mt-1">
            {groups.length} client{groups.length > 1 ? "s" : ""}
            {analysedAll.length > salesAll.length ? ` · ${analysedAll.length - salesAll.length} appel${analysedAll.length - salesAll.length > 1 ? "s" : ""} trop court${analysedAll.length - salesAll.length > 1 ? "s" : ""}` : ""}
          </p>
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
            <Handshake className="w-3 h-3" /> Signés ou accord verbal
          </p>
          <p className="text-3xl font-bold text-emerald-500 tabular-nums">{signedAll}</p>
          <p className="text-xs text-muted-foreground mt-1">{hotAll} prospect{hotAll > 1 ? "s" : ""} chaud{hotAll > 1 ? "s" : ""}</p>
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
                      {g.sales} appel{g.sales > 1 ? "s" : ""} de vente · {g.signed} signé{g.signed > 1 ? "s" : ""} · {g.hot} chaud{g.hot > 1 ? "s" : ""} · dernier appel le {formatDate(g.calls[0].call_date)}
                    </p>
                    {g.noAudio > 0 && (
                      <p className="text-xs text-amber-500 mt-0.5 flex items-center gap-1">
                        <MicOff className="w-3 h-3" /> {g.noAudio} appel{g.noAudio > 1 ? "s" : ""} sans enregistrement — à activer dans son Go High Level
                      </p>
                    )}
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
