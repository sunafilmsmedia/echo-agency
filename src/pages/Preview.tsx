import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, PhoneCall, Target, Link2, Bot, Repeat, CalendarClock, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallRow, averageScore, isSale, scoreColor } from "@/components/dashboard/tabs/AnalyseVenteTab";
import type { SalesCallAnalysis } from "@/hooks/useSalesCallAnalyses";

// Aperçu public du centre client Echo (page /preview), ouvert depuis le chat de
// la page d'accueil. C'est la même mise en page que le vrai centre client d'un
// abonné CRM (/abonne), centrée sur l'analyse des appels de vente, avec des
// appels d'EXEMPLE : rien ici ne vient d'un vrai client.

interface PreviewData {
  businessName?: string;
  services?: string;
}

const GREEN = "#00C853";
const GREEN_HSL = "145 100% 39%";

function readData(): PreviewData {
  try { return JSON.parse(sessionStorage.getItem("echo_preview_data") ?? "{}") ?? {}; }
  catch { return {}; }
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

// Cinq appels d'exemple, écrits dans le même format que les vraies analyses.
function sampleCalls(offer: string): SalesCallAnalysis[] {
  const base = { client_id: "exemple", direction: "outbound", progress: null, drive_file_url: null, has_audio: true };
  return [
    {
      ...base, id: "ex-1", call_date: hoursAgo(3), duration_sec: 1266, contact_name: "Marc-André Gagnon",
      call_type: "Découverte", deal_status: "chaud", close_probability: 65, score: 7.8,
      summary: `Premier appel pour ${offer}. Bon lien dès le départ et besoin bien compris, mais le prix est arrivé avant la valeur et aucun prochain rendez-vous n'a été fixé.`,
      analysis_md: [
        "🟡 **Appel de découverte : bon départ, fin à resserrer**",
        "Durée : 21 min",
        "",
        "**Statut** : chaud, 65 % de chances de closer",
        "",
        "**Ce qui a bien marché**",
        "- Tu as laissé le prospect parler les cinq premières minutes : il a nommé son vrai problème lui-même.",
        "- Tu as reformulé son objectif avec ses mots avant de présenter quoi que ce soit.",
        "",
        "**Ce qui a coûté**",
        "- Le prix est sorti à la 9e minute, avant d'avoir chiffré ce que le problème lui coûte.",
        "- L'appel se termine sur « je te reviens là-dessus » sans date.",
        "",
        "**Objections**",
        "- « Je dois en parler à mon associé » : pas creusée. Demande ce que l'associé va vouloir savoir.",
        "",
        "**Prochaines étapes**",
        "- [ ] Envoyer un récapitulatif aujourd'hui avec les deux chiffres qu'il a donnés",
        "- [ ] Proposer deux plages pour un appel à trois avec l'associé",
        "",
        "**Notes par critère**",
        "- Écoute : 9/10",
        "- Découverte du besoin : 8/10",
        "- Présentation de l'offre : 7/10",
        "- Gestion des objections : 6/10",
        "- Conclusion : 5/10",
        "",
        "**À dire la prochaine fois** : « Avant de parler prix, combien ça te coûte chaque mois de ne pas régler ça ? »",
      ].join("\n"),
    },
    {
      ...base, id: "ex-2", call_date: hoursAgo(27), duration_sec: 1580, contact_name: "Julie Tremblay",
      call_type: "Suivi / Closing", deal_status: "signé / accord verbal", close_probability: 95, score: 8.6,
      progress: "Au premier appel, l'objection du budget était restée ouverte. Cette fois tu l'as traitée dès le début et elle n'est pas revenue.",
      summary: "Deuxième appel, accord verbal obtenu. Tu as repris ses chiffres du premier appel et proposé un seul choix clair au lieu de trois.",
      analysis_md: [
        "🟢 **Appel de closing : accord verbal**",
        "Durée : 26 min",
        "",
        "**Statut** : signé / accord verbal",
        "",
        "**Ce qui a bien marché**",
        "- Ouverture sur ses propres chiffres du premier appel.",
        "- Une seule offre présentée, avec une date de départ.",
        "- Tu as demandé la décision clairement au lieu d'attendre qu'elle la propose.",
        "",
        "**Ce qui a coûté**",
        "- Trois minutes de détails techniques qu'elle n'avait pas demandés.",
        "",
        "**Prochaines étapes**",
        "- [ ] Envoyer le contrat dans l'heure",
        "- [ ] Confirmer la date de départ par écrit",
        "",
        "**Notes par critère**",
        "- Écoute : 9/10",
        "- Présentation de l'offre : 9/10",
        "- Gestion des objections : 8/10",
        "- Conclusion : 9/10",
      ].join("\n"),
    },
    {
      ...base, id: "ex-3", call_date: hoursAgo(52), duration_sec: 742, contact_name: "Patrick Lavoie",
      call_type: "Découverte", deal_status: "neutre / à suivre", close_probability: 30, score: 5.4,
      summary: "Tu as présenté l'offre au complet dans les trois premières minutes. Le prospect a peu parlé et l'appel s'est terminé sans engagement.",
      analysis_md: [
        "🟠 **Appel de découverte : trop de présentation, pas assez de questions**",
        "Durée : 12 min",
        "",
        "**Statut** : neutre / à suivre, 30 % de chances de closer",
        "",
        "**Ce qui a coûté**",
        "- Tu as parlé environ 80 % du temps.",
        "- Aucune question sur sa situation actuelle avant de présenter.",
        "- « Envoie-moi ça par courriel » accepté sans proposer de suivi.",
        "",
        "**Ce qui a bien marché**",
        "- Ton clair et énergique, l'offre est bien expliquée.",
        "",
        "**Prochaines étapes**",
        "- [ ] Le rappeler dans deux jours avec trois questions sur sa situation",
        "",
        "**Notes par critère**",
        "- Écoute : 4/10",
        "- Découverte du besoin : 4/10",
        "- Présentation de l'offre : 8/10",
        "- Conclusion : 4/10",
        "",
        "**À dire la prochaine fois** : « Avant de te présenter quoi que ce soit, raconte-moi comment tu fais ça aujourd'hui. »",
      ].join("\n"),
    },
    {
      ...base, id: "ex-4", call_date: hoursAgo(75), duration_sec: 965, contact_name: "Sophie Bélanger",
      call_type: "Découverte", deal_status: "perdu / pas fit", close_probability: 5, score: 6.1,
      summary: "Bon appel, mais le prospect n'a pas le budget ni le besoin pour l'instant. Tu l'as reconnu tôt et tu n'as pas forcé : c'est la bonne décision.",
      analysis_md: [
        "⚪ **Appel de découverte : pas le bon moment pour ce prospect**",
        "Durée : 16 min",
        "",
        "**Statut** : perdu / pas fit",
        "",
        "**Ce qui a bien marché**",
        "- Qualification faite en moins de six minutes.",
        "- Tu as terminé proprement et laissé la porte ouverte.",
        "",
        "**Ce qui a coûté**",
        "- Dix minutes de plus après avoir compris que ce n'était pas un bon fit.",
        "",
        "**Prochaines étapes**",
        "- [ ] Le mettre en relance dans 90 jours",
      ].join("\n"),
    },
    {
      ...base, id: "ex-5", call_date: hoursAgo(98), duration_sec: 185, contact_name: "Fournisseur",
      call_type: "Pas une vente", deal_status: "pas une vente", close_probability: null, score: null,
      summary: "Appel administratif avec un fournisseur. Reconnu comme tel et laissé hors de tes moyennes.",
      analysis_md: "Appel administratif : aucune vente en jeu. Il n'entre pas dans ta note moyenne.",
    },
  ] as SalesCallAnalysis[];
}

const FOCUS = [
  { title: "Fixe le prochain rendez-vous avant de raccrocher", detail: "2 appels sur 4 se terminent sans date. C'est là que tu perds le plus de ventes." },
  { title: "Pose tes questions avant de présenter", detail: "Dans tes meilleurs appels, c'est le prospect qui parle le plus." },
  { title: "Chiffre le problème avant de donner ton prix", detail: "Le prix arrive trop tôt dans tes appels de découverte." },
];

const CRM_ITEMS = [
  { icon: Repeat, label: "Relances de base", state: "Inclus", on: true, detail: "Chaque nouveau lead est relancé sans que tu y penses." },
  { icon: PhoneCall, label: "Analyse de tes appels par l'IA", state: "Sur demande", on: true, detail: "Note sur 10, chances de closer et quoi améliorer, après chaque appel." },
  { icon: Bot, label: "Bot IA", state: "Sur demande", on: false, detail: "Répond à tes leads et prend les rendez-vous à ta place." },
  { icon: CalendarClock, label: "Relances avancées", state: "Bientôt", on: false, detail: "Confirmation de rendez-vous, no-show, relance à vie, avis Google." },
];

export default function Preview() {
  const navigate = useNavigate();
  const data = useMemo(readData, []);
  const name = (data.businessName ?? "").trim() || "ton entreprise";
  const offer = ((data.services ?? "").trim() || "ton offre").slice(0, 70);

  const calls = useMemo(() => sampleCalls(offer), [offer]);
  const sales = calls.filter(isSale);
  const avg = averageScore(calls);
  const open = sales.filter((c) => c.deal_status === "chaud" || c.deal_status === "neutre / à suivre");
  const signed = sales.filter((c) => c.deal_status === "signé / accord verbal").length;
  const create = () => navigate("/login?intent=create");

  return (
    <div className="min-h-screen bg-background text-foreground" style={{ ["--primary" as string]: GREEN_HSL, ["--ring" as string]: GREEN_HSL }}>
      {/* Barre du haut */}
      <div className="sticky top-0 z-20 border-b border-border/40 bg-background/90 backdrop-blur">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center gap-3">
          <p className="text-lg font-extrabold tracking-tight">echo<span style={{ color: GREEN }}>.</span></p>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-border/60 text-muted-foreground">Aperçu · données d'exemple</span>
          <Button size="sm" onClick={create} className="ml-auto rounded-full font-semibold" style={{ background: GREEN, color: "#0A0A0A" }}>
            Je veux le mien <ArrowRight className="w-4 h-4 ml-1" />
          </Button>
        </div>
      </div>

      <div className="relative">
        <div className="absolute inset-x-0 top-0 h-64 pointer-events-none" style={{ background: `radial-gradient(circle at 50% 0%, ${GREEN}14, transparent 70%)` }} />
        <div className="relative max-w-3xl mx-auto px-4 py-8 space-y-5">
          <header>
            <p className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: GREEN }}>Centre client · Echo</p>
            <h1 className="text-2xl font-bold tracking-tight mt-1">Bonjour {name}</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Voici à quoi ressemble ton centre client. Les appels ci-dessous sont des exemples : les tiens les remplacent dès que ton CRM est branché.
            </p>
          </header>

          {/* Chiffres clés */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl border border-border/50 bg-card p-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Note moyenne</p>
              <p className={`text-2xl font-bold tabular-nums mt-1 ${avg != null ? scoreColor(avg) : ""}`}>
                {avg != null ? avg.toFixed(1) : "—"}<span className="text-xs text-muted-foreground font-normal">/10</span>
              </p>
            </div>
            <div className="rounded-2xl border border-border/50 bg-card p-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Appels de vente</p>
              <p className="text-2xl font-bold tabular-nums mt-1">{sales.length}</p>
              <p className="text-[11px] text-muted-foreground">{signed} conclu{signed > 1 ? "s" : ""}</p>
            </div>
            <div className="rounded-2xl border border-border/50 bg-card p-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Encore ouverts</p>
              <p className="text-2xl font-bold tabular-nums mt-1">{open.length}</p>
              <p className="text-[11px] text-muted-foreground">à relancer</p>
            </div>
          </div>

          {/* Ce qu'il faut travailler */}
          <div className="rounded-2xl border border-border/50 bg-card p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: `${GREEN}1a` }}>
                <Target className="w-4 h-4" style={{ color: GREEN }} />
              </div>
              <div>
                <h2 className="text-sm font-bold">À travailler cette semaine</h2>
                <p className="text-sm text-muted-foreground">Ce qui revient le plus souvent dans tes appels.</p>
              </div>
            </div>
            <ol className="space-y-2">
              {FOCUS.map((f, i) => (
                <li key={f.title} className="flex gap-3 rounded-xl border border-border/40 bg-background/40 p-3">
                  <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0" style={{ background: `${GREEN}1a`, color: GREEN }}>{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{f.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{f.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Analyse des appels */}
          <div className="rounded-2xl border border-border/50 bg-card p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: `${GREEN}1a` }}>
                <PhoneCall className="w-4 h-4" style={{ color: GREEN }} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-bold">Analyse de tes appels</h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Chacun de tes appels avec un prospect est analysé automatiquement : ce qui a bien marché, ce qui a coûté et quoi dire la prochaine fois. Clique sur un appel pour voir l'analyse.
                </p>
              </div>
            </div>
            <div className="space-y-2">
              {calls.map((c, i) => <CallRow key={c.id} call={c} defaultOpen={i === 0} />)}
            </div>
          </div>

          {/* Le CRM derrière */}
          <div className="rounded-2xl border border-border/50 bg-card p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: `${GREEN}1a` }}>
                <Link2 className="w-4 h-4" style={{ color: GREEN }} />
              </div>
              <div>
                <h2 className="text-sm font-bold">Ton CRM</h2>
                <p className="text-sm text-muted-foreground">Ton centre client est relié à ton CRM. Voici ce qui tourne derrière.</p>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {CRM_ITEMS.map((it) => (
                <div key={it.label} className={`rounded-xl border p-3 ${it.on ? "border-border/40 bg-background/40" : "border-dashed border-border/50"}`}>
                  <div className="flex items-center gap-2">
                    <it.icon className="w-4 h-4 text-muted-foreground" />
                    <p className="text-sm font-medium flex-1 min-w-0 truncate">{it.label}</p>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                          style={it.on ? { background: `${GREEN}1a`, color: GREEN } : undefined}>
                      {it.state}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1.5">{it.detail}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Appel à l'action */}
          <div className="rounded-2xl p-6 text-center space-y-3" style={{ background: "#0A0A0A", border: `1px solid ${GREEN}55` }}>
            <Sparkles className="w-5 h-5 mx-auto" style={{ color: GREEN }} />
            <h2 className="text-lg font-bold text-white">Ton centre client, avec tes vrais appels</h2>
            <p className="text-sm text-[#b5b5b0]">127 $ par mois. Installation à part, prix personnalisé selon ce qu'il y a à monter pour toi.</p>
            <Button onClick={create} className="rounded-full font-semibold px-6" style={{ background: GREEN, color: "#0A0A0A" }}>
              Je veux le mien <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </div>

          <p className="text-center text-[11px] text-muted-foreground">Echo - Ton CRM</p>
        </div>
      </div>
    </div>
  );
}
