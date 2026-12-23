import { useState } from "react";
import {
  Send, Sparkles, ArrowRight, Check, PhoneCall, Repeat, Bot, Users,
  ExternalLink, Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Petit chat de la page d'accueil : quatre questions, puis ouverture de
// l'aperçu du centre client (/preview) au nom de l'entreprise.

const CALL_VOLUMES = [
  { id: "0-5",   label: "Moins de 5" },
  { id: "5-15",  label: "5 à 15" },
  { id: "15-30", label: "15 à 30" },
  { id: "30+",   label: "Plus de 30" },
];

const PURPOSES = [
  { id: "calls",    label: "Savoir pourquoi je perds des ventes au téléphone", icon: PhoneCall },
  { id: "followup", label: "Relancer mes leads sans y penser",                 icon: Repeat },
  { id: "bot",      label: "Un bot IA qui répond à mes leads",                 icon: Bot },
  { id: "crm",      label: "Suivre tous mes leads au même endroit",            icon: Users },
];

type Step = 0 | 1 | 2 | 3 | 4;

interface Props { onCreateClick: () => void; }

export function LandingChat(_props: Props) {
  const [step, setStep] = useState<Step>(0);

  const [businessName, setBusinessName] = useState(() => {
    try { return sessionStorage.getItem("echo_signup_business_name") || ""; }
    catch { return ""; }
  });
  const [services, setServices]     = useState("");
  const [calls, setCalls]           = useState("");
  const [purposes, setPurposes]     = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);

  const togglePurpose = (id: string) => {
    setPurposes(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  };

  const finishAndOpenPreview = () => {
    setGenerating(true);
    const data = {
      businessName: businessName.trim(),
      services: services.trim(),
      callsPerWeek: calls,
      purposes,
    };
    try { sessionStorage.setItem("echo_preview_data", JSON.stringify(data)); } catch { /* stockage indisponible */ }
    setTimeout(() => {
      setGenerating(false);
      window.open("/preview", "_blank");
    }, 600);
  };

  const initials = businessName.trim().charAt(0).toUpperCase() || "M";
  const displayName = businessName.trim() || "Mon entreprise";
  const callsLabel = CALL_VOLUMES.find(r => r.id === calls)?.label || "";

  return (
    <div className="relative rounded-3xl border border-border/50 bg-card/80 backdrop-blur-sm overflow-hidden shadow-2xl shadow-primary/5">

      {/* Chat header */}
      <div className="flex items-center gap-2.5 px-5 py-4 border-b border-border/40 bg-gradient-to-r from-primary/10 to-transparent">
        <div className="w-9 h-9 rounded-xl bg-primary/20 flex items-center justify-center">
          <Sparkles className="w-4 h-4 text-primary" />
        </div>
        <div>
          <p className="text-sm font-bold text-foreground">Echo</p>
          <p className="text-[11px] text-muted-foreground">Vois ton centre client en 60 secondes</p>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {[0,1,2,3,4].map(i => (
            <div key={i} className={`w-1.5 h-1.5 rounded-full transition-colors ${step >= i ? "bg-primary" : "bg-border/50"}`} />
          ))}
        </div>
      </div>

      {/* Conversation */}
      <div className="p-5 space-y-4 max-h-[560px] overflow-y-auto">

        {/* Q1 — Nom de l'entreprise */}
        <ChatBubble from="echo">Comment s'appelle ton entreprise ?</ChatBubble>
        {step === 0 ? (
          <div className="flex gap-2 pl-10">
            <Input autoFocus placeholder="ex. : Suna Films Media" value={businessName}
              onChange={e => setBusinessName(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && businessName.trim()) setStep(1); }}
              className="h-10" />
            <Button onClick={() => setStep(1)} disabled={!businessName.trim()} size="icon" className="h-10 w-10 flex-shrink-0">
              <Send className="w-4 h-4" />
            </Button>
          </div>
        ) : (
          <ChatBubble from="user">{businessName}</ChatBubble>
        )}

        {/* Q2 — Ce qu'il vend */}
        {step >= 1 && (
          <>
            <ChatBubble from="echo">Qu'est-ce que tu vends au téléphone ?</ChatBubble>
            {step === 1 ? (
              <div className="flex gap-2 pl-10">
                <Input autoFocus placeholder="ex. : courtage immobilier, prêts hypothécaires, coaching" value={services}
                  onChange={e => setServices(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter" && services.trim()) setStep(2); }}
                  className="h-10" />
                <Button onClick={() => setStep(2)} disabled={!services.trim()} size="icon" className="h-10 w-10 flex-shrink-0">
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            ) : (
              <ChatBubble from="user">{services}</ChatBubble>
            )}
          </>
        )}

        {/* Q3 — Volume d'appels */}
        {step >= 2 && (
          <>
            <ChatBubble from="echo">Combien d'appels de vente fais-tu par semaine ?</ChatBubble>
            {step === 2 ? (
              <div className="pl-10 grid grid-cols-2 gap-2">
                {CALL_VOLUMES.map(r => (
                  <button key={r.id}
                    onClick={() => { setCalls(r.id); setTimeout(() => setStep(3), 200); }}
                    className={`px-3 py-2.5 rounded-xl border text-sm transition-all ${
                      calls === r.id
                        ? "border-primary/60 bg-primary/10 text-foreground"
                        : "border-border/50 bg-muted/20 text-foreground hover:border-primary/30"
                    }`}>
                    {r.label}
                  </button>
                ))}
              </div>
            ) : (
              <ChatBubble from="user">{callsLabel}</ChatBubble>
            )}
          </>
        )}

        {/* Q4 — Ce qu'il cherche */}
        {step >= 3 && (
          <>
            <ChatBubble from="echo">
              Qu'est-ce qui t'aiderait le plus ?
              <span className="block text-[11px] text-muted-foreground mt-0.5">Coche tout ce qui s'applique</span>
            </ChatBubble>
            {step === 3 ? (
              <div className="pl-10 space-y-2">
                {PURPOSES.map(p => {
                  const Icon = p.icon;
                  const checked = purposes.includes(p.id);
                  return (
                    <button key={p.id} onClick={() => togglePurpose(p.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left text-sm transition-all ${
                        checked
                          ? "border-primary/60 bg-primary/10 text-foreground"
                          : "border-border/50 bg-muted/20 text-foreground hover:border-primary/30"
                      }`}>
                      <div className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 ${
                        checked ? "border-primary bg-primary" : "border-muted-foreground/40"
                      }`}>
                        {checked && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                      </div>
                      <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${checked ? "text-primary" : "text-muted-foreground"}`} />
                      {p.label}
                    </button>
                  );
                })}
                <Button onClick={() => setStep(4)} disabled={purposes.length === 0} className="w-full mt-2">
                  Voir mon centre client <ArrowRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            ) : (
              <ChatBubble from="user">
                {purposes.map(id => PURPOSES.find(p => p.id === id)?.label).filter(Boolean).join(", ")}
              </ChatBubble>
            )}
          </>
        )}

        {/* Fin — ouvrir l'aperçu */}
        {step >= 4 && (
          <>
            <ChatBubble from="echo">
              C'est prêt. Voici un aperçu du centre client de <span className="font-semibold">{displayName}</span>, avec des appels d'exemple analysés par l'IA.
            </ChatBubble>

            <div className="pl-10 space-y-3">
              <div className="rounded-xl border border-border/50 bg-background p-3 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 bg-primary/15">
                  <span className="text-sm font-bold text-primary">{initials}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-foreground truncate">{displayName} <span className="text-[10px] font-normal text-muted-foreground">· centre client Echo</span></p>
                  <p className="text-[11px] text-muted-foreground truncate">{services}</p>
                </div>
              </div>

              <Button onClick={finishAndOpenPreview} disabled={generating} className="w-full h-12 text-base gap-2">
                {generating ? (
                  <><Loader2 className="w-4 h-4 animate-spin"/> Ouverture…</>
                ) : (
                  <>Ouvrir mon centre client <ExternalLink className="w-4 h-4" /></>
                )}
              </Button>
              <p className="text-[11px] text-muted-foreground text-center">
                Aperçu avec des données d'exemple. Tes vrais appels les remplacent une fois ton CRM branché.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function ChatBubble({ from, children }: { from: "echo" | "user"; children: React.ReactNode }) {
  if (from === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-tr-md bg-primary/15 border border-primary/20 px-3.5 py-2 text-sm text-foreground">
          {children}
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0">
        <Sparkles className="w-3 h-3 text-primary" />
      </div>
      <div className="max-w-[85%] rounded-2xl rounded-tl-md bg-muted/40 border border-border/40 px-3.5 py-2 text-sm text-foreground">
        {children}
      </div>
    </div>
  );
}
