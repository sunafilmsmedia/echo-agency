import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Plus, Trash2, TrendingUp, Loader2, Calculator, Users, Pencil } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";
import { useRevenueMetrics } from "@/hooks/useRevenueMetrics";
import { useClients } from "@/hooks/useClients";
import {
  useSalaryEmployees, useCreateSalaryEmployee, useDeleteSalaryEmployee,
  useSalaryHistory, useAllSalaryHistory, useApplyRevision, useChangePoste,
} from "@/hooks/useSalaryEmployees";
import type { SalaryRevisionHistoryRow } from "@/integrations/supabase/client";
import { GRILLES, evaluerRevision, dateProchaineRevision, type Employe, type Piste, type Decision } from "@/lib/salaryGrid";

const PISTE_LABEL: Record<Piste, string> = { marketing: "Marketing", montage: "Montage", videaste: "Vidéaste" };
const CHART_COLORS = ["#34d399", "#60a5fa", "#f472b6", "#fbbf24", "#a78bfa", "#f87171", "#2dd4bf", "#fb923c"];

function today() {
  return new Date().toISOString().slice(0, 10);
}

function titreActuel(e: Employe): string {
  const ech = GRILLES[e.piste].echelons.find((x) => x.id === e.echelon);
  return ech?.titre ?? `Échelon ${e.echelon}`;
}

// Fusionne l'historique de révisions (toutes personnes ou une seule) en une
// série temporelle unique — une colonne par employé, points épars reliés
// avec connectNulls pour dessiner la progression de chacun sur un même axe.
function buildProgressionSeries(employes: Employe[], allHistory: SalaryRevisionHistoryRow[]) {
  const parEmploye = new Map<string, SalaryRevisionHistoryRow[]>();
  allHistory.forEach((h) => {
    if (h.statut === "report") return; // aucun changement de salaire
    const list = parEmploye.get(h.employee_id) ?? [];
    list.push(h);
    parEmploye.set(h.employee_id, list);
  });

  const merged = new Map<string, Record<string, number>>();
  const setPoint = (date: string, nom: string, salaire: number) => {
    merged.set(date, { ...(merged.get(date) ?? {}), [nom]: salaire });
  };

  employes.forEach((e) => {
    const revisions = (parEmploye.get(e.id) ?? []).slice().sort((a, b) => a.date.localeCompare(b.date));
    if (revisions.length > 0) {
      setPoint(e.dateEntree, e.nom, revisions[0].salaire_avant);
      revisions.forEach((h) => setPoint(h.date, e.nom, h.salaire_apres));
    } else {
      setPoint(e.dateEntree, e.nom, e.salaireAnnuel);
    }
    setPoint(today(), e.nom, e.salaireAnnuel);
  });

  return Array.from(merged.keys()).sort().map((date) => ({ date, ...merged.get(date) }));
}

function dateLabel(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("fr-CA", { day: "2-digit", month: "short", year: "2-digit" });
}

// Combien de clients actifs (au revenu moyen actuel) il faut pour couvrir
// une masse salariale mensuelle donnée — le coeur du simulateur d'affordabilité.
function useAffordabilite() {
  const { data: metrics } = useRevenueMetrics();
  const { data: allClients = [] } = useClients();
  const mrr = metrics?.total_revenue ?? 0;
  const activeClients = allClients.filter((c) => c.status === "active").length;
  const revenuMoyenParClient = activeClients > 0 ? mrr / activeClients : 0;
  return { mrr, activeClients, revenuMoyenParClient };
}

// ── Ajouter un employé ───────────────────────────────────────────────────────

function AjouterEmployeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const createEmploye = useCreateSalaryEmployee();
  const [nom, setNom] = useState("");
  const [piste, setPiste] = useState<Piste>("marketing");
  const [echelon, setEchelon] = useState<number>(GRILLES.marketing.echelons[0].id);
  const [salaire, setSalaire] = useState(String(GRILLES.marketing.echelons[0].annuel));
  const [dateEntree, setDateEntree] = useState(today());
  const [dateEchelon, setDateEchelon] = useState(today());

  function changePiste(p: Piste) {
    setPiste(p);
    setEchelon(GRILLES[p].echelons[0].id);
    setSalaire(String(GRILLES[p].echelons[0].annuel));
  }
  function changeEchelon(id: number) {
    setEchelon(id);
    const ech = GRILLES[piste].echelons.find((x) => x.id === id);
    if (ech) setSalaire(String(ech.annuel));
  }
  function reset() {
    setNom(""); setPiste("marketing");
    setEchelon(GRILLES.marketing.echelons[0].id);
    setSalaire(String(GRILLES.marketing.echelons[0].annuel));
    setDateEntree(today()); setDateEchelon(today());
  }

  async function submit() {
    if (!nom.trim()) { toast.error("Nom requis"); return; }
    await createEmploye.mutateAsync({
      nom: nom.trim(), piste, echelon, salaireAnnuel: Number(salaire) || 0,
      dateEntree, dateEchelon,
    });
    reset();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Ajouter un employé</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Nom</Label>
            <Input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Sandra" />
          </div>
          <div className="space-y-1.5">
            <Label>Piste</Label>
            <Select value={piste} onValueChange={(v) => changePiste(v as Piste)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(GRILLES) as Piste[]).map((p) => (
                  <SelectItem key={p} value={p}>{PISTE_LABEL[p]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Échelon actuel</Label>
            <Select value={String(echelon)} onValueChange={(v) => changeEchelon(Number(v))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {GRILLES[piste].echelons.map((ech) => (
                  <SelectItem key={ech.id} value={String(ech.id)}>{ech.titre}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Salaire annuel actuel ($)</Label>
            <Input type="number" value={salaire} onChange={(e) => setSalaire(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Date d'entrée (ancienneté)</Label>
              <Input type="date" value={dateEntree} onChange={(e) => setDateEntree(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Entrée dans cet échelon</Label>
              <Input type="date" value={dateEchelon} onChange={(e) => setDateEchelon(e.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={submit} disabled={createEmploye.isPending}>
            {createEmploye.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Ajouter"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Résultat d'une révision ─────────────────────────────────────────────────

const STATUT_LABEL: Record<Decision["statut"], string> = {
  pas_encore: "Pas encore due",
  promotion: "Promotion",
  bande: "Montée de bande",
  maintien: "Maintien",
  report: "Révision reportée",
  plafond: "Plafond de la grille",
};

function DecisionCard({ decision, onApply, applying }: { decision: Decision; onApply: () => void; applying: boolean }) {
  const variant = decision.statut === "promotion" || decision.statut === "bande"
    ? "success" as const
    : decision.statut === "report"
    ? "warning" as const
    : "secondary" as const;

  return (
    <Card className="border-primary/30">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <Badge variant={variant}>{STATUT_LABEL[decision.statut]}</Badge>
          <span className="text-xs text-muted-foreground">Prochaine révision : {decision.prochaineRevision}</span>
        </div>
        <p className="text-sm text-muted-foreground">{decision.raison}</p>
        {decision.statut !== "report" && (
          <div className="flex items-center justify-between pt-2 border-t border-border/50">
            <div>
              <p className="text-xs text-muted-foreground">{decision.titre}</p>
              <p className="text-lg font-bold">{formatCurrency(decision.nouveauSalaire)}<span className="text-xs text-muted-foreground font-normal">/an</span></p>
            </div>
            {decision.hausse > 0 && <p className="text-emerald-400 text-sm font-semibold">+{formatCurrency(decision.hausse)}</p>}
          </div>
        )}
        <Button className="w-full" onClick={onApply} disabled={applying}>
          {applying ? <Loader2 className="w-4 h-4 animate-spin" /> : "Appliquer cette révision"}
        </Button>
      </CardContent>
    </Card>
  );
}

// ── Modifier un employé (poste → salaire) ────────────────────────────────────

// Salaire de la grille pour un poste : bande choisie, plus la croissance déjà acquise.
function salaireGrille(piste: Piste, echelon: number, bande: number, ajustementAcquis: number): number {
  const ech = GRILLES[piste].echelons.find((x) => x.id === echelon);
  if (!ech) return 0;
  const base = ech.bandes?.[bande] ?? ech.annuel;
  return Math.round(base * (1 + ajustementAcquis));
}

function ModifierEmployeDialog({ employe, open, onOpenChange }: { employe: Employe; open: boolean; onOpenChange: (v: boolean) => void }) {
  const changePoste = useChangePoste();
  const [nom, setNom] = useState(employe.nom);
  const [piste, setPiste] = useState<Piste>(employe.piste);
  const [echelon, setEchelon] = useState<number>(employe.echelon);
  const [bande, setBande] = useState<number>(employe.bande ?? 0);
  const [salaire, setSalaire] = useState(String(employe.salaireAnnuel));
  const [dateEffet, setDateEffet] = useState(today());

  // Repart de la fiche à chaque ouverture.
  useEffect(() => {
    if (!open) return;
    setNom(employe.nom); setPiste(employe.piste); setEchelon(employe.echelon);
    setBande(employe.bande ?? 0); setSalaire(String(employe.salaireAnnuel)); setDateEffet(today());
  }, [open, employe]);

  // Changer le poste recalcule le salaire selon la grille.
  function choisir(p: Piste, e: number, b: number) {
    setPiste(p); setEchelon(e); setBande(b);
    setSalaire(String(salaireGrille(p, e, b, employe.ajustementAcquis)));
  }

  const ech = GRILLES[piste].echelons.find((x) => x.id === echelon);
  const posteChange = piste !== employe.piste || echelon !== employe.echelon || bande !== (employe.bande ?? 0);
  const salaireNum = Number(salaire) || 0;
  const diff = salaireNum - employe.salaireAnnuel;

  async function submit() {
    if (!nom.trim()) { toast.error("Nom requis"); return; }
    if (salaireNum <= 0) { toast.error("Salaire requis"); return; }
    await changePoste.mutateAsync({
      employe, nom: nom.trim(), piste, echelon, bande,
      titre: ech?.titre ?? `Échelon ${echelon}`, salaireAnnuel: salaireNum, dateEffet,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Modifier {employe.nom}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Nom</Label>
            <Input value={nom} onChange={(e) => setNom(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Piste</Label>
            <Select value={piste} onValueChange={(v) => choisir(v as Piste, GRILLES[v as Piste].echelons[0].id, 0)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(GRILLES) as Piste[]).map((p) => (
                  <SelectItem key={p} value={p}>{PISTE_LABEL[p]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Poste</Label>
            <Select value={String(echelon)} onValueChange={(v) => choisir(piste, Number(v), 0)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {GRILLES[piste].echelons.map((x) => (
                  <SelectItem key={x.id} value={String(x.id)}>{x.titre} — {formatCurrency(x.annuel)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {ech?.bandes && ech.bandes.length > 1 && (
            <div className="space-y-1.5">
              <Label>Bande</Label>
              <Select value={String(bande)} onValueChange={(v) => choisir(piste, echelon, Number(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ech.bandes.map((montant, i) => (
                    <SelectItem key={i} value={String(i)}>Bande {i + 1} — {formatCurrency(montant)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Salaire annuel</Label>
              <Input type="number" value={salaire} onChange={(e) => setSalaire(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Date d'effet</Label>
              <Input type="date" value={dateEffet} onChange={(e) => setDateEffet(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {diff === 0
              ? "Salaire inchangé."
              : `${formatCurrency(employe.salaireAnnuel)} → ${formatCurrency(salaireNum)} (${diff > 0 ? "+" : "−"}${formatCurrency(Math.abs(diff))}/an).`}
            {employe.ajustementAcquis > 0 && posteChange && ` Inclut la croissance acquise de ${Math.round(employe.ajustementAcquis * 100)} %.`}
            {posteChange && " La prochaine révision repart de la date d'effet."}
          </p>
          {diff < 0 && (
            <p className="text-xs text-amber-400">Ce poste paie moins que le salaire actuel — ajuste le montant si tu veux le garder.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={submit} disabled={changePoste.isPending}>
            {changePoste.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Enregistrer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Détail employé ───────────────────────────────────────────────────────────

function EmployeDetail({ employe, employes, onBack }: { employe: Employe; employes: Employe[]; onBack: () => void }) {
  const { mrr, activeClients, revenuMoyenParClient } = useAffordabilite();
  const { data: history } = useSalaryHistory(employe.id);
  const applyRevision = useApplyRevision();
  const deleteEmploye = useDeleteSalaryEmployee();
  const [showEdit, setShowEdit] = useState(false);

  const mode = GRILLES[employe.piste].mode;
  const [moisAuNiveauSuivant, setMoisAuNiveauSuivant] = useState(0);
  const [standardsTenus, setStandardsTenus] = useState(true);
  const [decision, setDecision] = useState<Decision | null>(null);

  const dateRevision = dateProchaineRevision(employe);
  const due = today() >= dateRevision;

  function calculer() {
    setDecision(evaluerRevision(employe, { moisAuNiveauSuivant, standardsTenus }, mrr, today()));
  }

  // ── Simulateur d'affordabilité : "si on met ce salaire-là" ──────────────
  const [salaireTest, setSalaireTest] = useState(String(employe.salaireAnnuel));
  useEffect(() => {
    if (decision && decision.statut !== "report") setSalaireTest(String(decision.nouveauSalaire));
  }, [decision]);

  // La fiche a changé (poste ou salaire modifié) : la révision calculée ne vaut plus.
  useEffect(() => {
    setDecision(null);
    setSalaireTest(String(employe.salaireAnnuel));
  }, [employe.salaireAnnuel, employe.piste, employe.echelon, employe.bande]);

  const salaireTestNum = Number(salaireTest) || 0;
  const autresSalaires = employes.filter((e) => e.id !== employe.id).reduce((s, e) => s + e.salaireAnnuel, 0);
  const masseSalarialeMensuelle = (autresSalaires + salaireTestNum) / 12;
  const pctDuMrr = mrr > 0 ? (masseSalarialeMensuelle / mrr) * 100 : 0;
  const clientsNecessaires = revenuMoyenParClient > 0 ? Math.ceil(masseSalarialeMensuelle / revenuMoyenParClient) : 0;
  const deltaClients = clientsNecessaires - activeClients;

  // Progression de ce seul employé, pour le petit graphique sous sa fiche.
  const progression = buildProgressionSeries([employe], history ?? []);

  async function appliquer() {
    if (!decision) return;
    await applyRevision.mutateAsync({ employe, decision, aujourdhui: today() });
    setDecision(null);
  }

  function supprimer() {
    deleteEmploye.mutate(employe.id);
    onBack();
  }

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="w-4 h-4" /> Retour
      </button>
      <ModifierEmployeDialog employe={employe} open={showEdit} onOpenChange={setShowEdit} />

      <Card>
        <CardContent className="p-5 space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-lg font-bold">{employe.nom}</h3>
              <p className="text-sm text-muted-foreground">{titreActuel(employe)} · {PISTE_LABEL[employe.piste]}</p>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" onClick={() => setShowEdit(true)} title="Modifier le poste">
                <Pencil className="w-4 h-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={supprimer}>
                <Trash2 className="w-4 h-4 text-destructive" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-muted-foreground text-xs">Salaire actuel</p><p className="font-semibold">{formatCurrency(employe.salaireAnnuel)}/an</p></div>
            <div><p className="text-muted-foreground text-xs">Croissance acquise</p><p className="font-semibold">{Math.round(employe.ajustementAcquis * 100)}%</p></div>
            <div><p className="text-muted-foreground text-xs">Entrée (ancienneté)</p><p className="font-semibold">{employe.dateEntree}</p></div>
            <div><p className="text-muted-foreground text-xs">Entrée échelon actuel</p><p className="font-semibold">{employe.dateEchelon}</p></div>
          </div>
          <div className={`rounded-lg p-3 text-sm ${due ? "bg-amber-500/10 text-amber-400" : "bg-muted/40 text-muted-foreground"}`}>
            {due ? "Révision due — prochaine le " : "Prochaine révision le "}{dateRevision}
          </div>
        </CardContent>
      </Card>

      {progression.length > 1 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-primary" /> Progression — {employe.nom}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={progression}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 5% 18%)" />
                <XAxis dataKey="date" tickFormatter={dateLabel} tick={{ fontSize: 10, fill: "hsl(215 15% 55%)" }} />
                <YAxis tick={{ fontSize: 10, fill: "hsl(215 15% 55%)" }} tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} />
                <Tooltip
                  labelFormatter={dateLabel}
                  contentStyle={{ backgroundColor: "hsl(240 6% 9%)", border: "1px solid hsl(240 5% 18%)", borderRadius: 8 }}
                  formatter={(v: number) => [formatCurrency(v), employe.nom]}
                />
                <Line type="stepAfter" dataKey={employe.nom} stroke={CHART_COLORS[0]} strokeWidth={2} dot connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-sm flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-primary" /> Simulateur d'affordabilité
            </h4>
            {salaireTestNum !== employe.salaireAnnuel && (
              <button onClick={() => setSalaireTest(String(employe.salaireAnnuel))}
                className="text-[10px] text-muted-foreground hover:text-foreground underline">
                reset au salaire actuel
              </button>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Salaire annuel à tester</Label>
            <Input type="number" value={salaireTest} onChange={(e) => setSalaireTest(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm pt-2 border-t border-border/40">
            <div>
              <p className="text-muted-foreground text-xs">Masse salariale équipe</p>
              <p className="font-semibold">{formatCurrency(masseSalarialeMensuelle)}<span className="text-xs text-muted-foreground font-normal">/mois</span></p>
            </div>
            <div>
              <p className="text-muted-foreground text-xs">% du MRR actuel</p>
              <p className={`font-semibold ${pctDuMrr > 60 ? "text-destructive" : pctDuMrr > 40 ? "text-amber-400" : "text-emerald-400"}`}>
                {Math.round(pctDuMrr)}%
              </p>
            </div>
            <div>
              <p className="text-muted-foreground text-xs">Revenu moyen / client</p>
              <p className="font-semibold">{formatCurrency(revenuMoyenParClient)}</p>
            </div>
            <div>
              <p className="text-muted-foreground text-xs">Clients requis pour payer l'équipe</p>
              <p className="font-semibold">{clientsNecessaires}<span className="text-xs text-muted-foreground font-normal"> (actifs : {activeClients})</span></p>
            </div>
          </div>
          {deltaClients !== 0 && (
            <p className={`text-xs ${deltaClients > 0 ? "text-amber-400" : "text-emerald-400"}`}>
              {deltaClients > 0
                ? `Il manque ${deltaClients} client${deltaClients > 1 ? "s" : ""} actif${deltaClients > 1 ? "s" : ""} pour couvrir ce salaire.`
                : `Marge de ${Math.abs(deltaClients)} client${Math.abs(deltaClients) > 1 ? "s" : ""} au-delà du nécessaire.`}
            </p>
          )}
        </CardContent>
      </Card>

      {due && !decision && (
        <Card>
          <CardContent className="p-5 space-y-4">
            <h4 className="font-semibold text-sm">Faire la révision</h4>
            {mode === "niveau" && (
              <div className="space-y-1.5">
                <Label>Depuis combien de mois fait-il/elle déjà le niveau suivant ?</Label>
                <Input type="number" min={0} value={moisAuNiveauSuivant} onChange={(e) => setMoisAuNiveauSuivant(Number(e.target.value) || 0)} />
              </div>
            )}
            <div className="flex items-center gap-2">
              <Checkbox id="standards" checked={standardsTenus} onCheckedChange={(v) => setStandardsTenus(!!v)} />
              <Label htmlFor="standards" className="text-sm font-normal">Standards tenus sur la période (délais, qualité, volume)</Label>
            </div>
            <Button className="w-full" onClick={calculer}>Calculer la révision</Button>
          </CardContent>
        </Card>
      )}

      {decision && <DecisionCard decision={decision} onApply={appliquer} applying={applyRevision.isPending} />}

      {history && history.length > 0 && (
        <Card>
          <CardContent className="p-5 space-y-3">
            <h4 className="font-semibold text-sm">Historique</h4>
            <div className="space-y-2">
              {history.map((h) => (
                <div key={h.id} className="flex items-center justify-between text-sm border-b border-border/40 pb-2 last:border-0 last:pb-0">
                  <div>
                    <p className="font-medium">{h.date} — {h.titre}</p>
                    <p className="text-xs text-muted-foreground">{h.raison}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">{formatCurrency(h.salaire_apres)}</p>
                    {h.hausse > 0 && <p className="text-xs text-emerald-400">+{formatCurrency(h.hausse)}</p>}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ── Liste ─────────────────────────────────────────────────────────────────

export function SalairesTab() {
  const { data: employes, isLoading } = useSalaryEmployees();
  const { data: allHistory = [] } = useAllSalaryHistory();
  const { mrr, activeClients, revenuMoyenParClient } = useAffordabilite();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const selected = employes?.find((e) => e.id === selectedId) ?? null;

  if (isLoading) {
    return <div className="p-6 text-sm text-muted-foreground">Chargement…</div>;
  }

  if (selected) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <EmployeDetail employe={selected} employes={employes ?? []} onBack={() => setSelectedId(null)} />
      </div>
    );
  }

  const masseSalarialeAnnuelle = (employes ?? []).reduce((s, e) => s + e.salaireAnnuel, 0);
  const masseSalarialeMensuelle = masseSalarialeAnnuelle / 12;
  const pctDuMrr = mrr > 0 ? (masseSalarialeMensuelle / mrr) * 100 : 0;
  const clientsNecessaires = revenuMoyenParClient > 0 ? Math.ceil(masseSalarialeMensuelle / revenuMoyenParClient) : 0;
  const progression = buildProgressionSeries(employes ?? [], allHistory);

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2"><TrendingUp className="w-5 h-5 text-primary" /> Progression salariale</h2>
          <p className="text-sm text-muted-foreground">Révisions aux 6 mois — grille + KPI + croissance SFM.</p>
        </div>
        <Button onClick={() => setShowAdd(true)}><Plus className="w-4 h-4 mr-1.5" /> Ajouter</Button>
      </div>

      {(employes ?? []).length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" /> Masse salariale vs Revenu
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-muted-foreground text-xs">Masse salariale</p>
                <p className="font-semibold">{formatCurrency(masseSalarialeMensuelle)}<span className="text-xs text-muted-foreground font-normal">/mois</span></p>
              </div>
              <div>
                <p className="text-muted-foreground text-xs">% du MRR actuel</p>
                <p className={`font-semibold ${pctDuMrr > 60 ? "text-destructive" : pctDuMrr > 40 ? "text-amber-400" : "text-emerald-400"}`}>
                  {Math.round(pctDuMrr)}%
                </p>
              </div>
              <div>
                <p className="text-muted-foreground text-xs">Revenu moyen / client</p>
                <p className="font-semibold">{formatCurrency(revenuMoyenParClient)}</p>
              </div>
              <div>
                <p className="text-muted-foreground text-xs">Clients requis pour payer l'équipe</p>
                <p className="font-semibold">{clientsNecessaires}<span className="text-xs text-muted-foreground font-normal"> (actifs : {activeClients})</span></p>
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground italic">
              Basé sur le MRR et le nombre de clients actifs actuels — le détail par personne (et le simulateur) est dans la fiche de chaque employé.
            </p>
          </CardContent>
        </Card>
      )}

      {progression.length > 1 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-primary" /> Progression de l'équipe
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={progression}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 5% 18%)" />
                <XAxis dataKey="date" tickFormatter={dateLabel} tick={{ fontSize: 10, fill: "hsl(215 15% 55%)" }} />
                <YAxis tick={{ fontSize: 10, fill: "hsl(215 15% 55%)" }} tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`} />
                <Tooltip
                  labelFormatter={dateLabel}
                  contentStyle={{ backgroundColor: "hsl(240 6% 9%)", border: "1px solid hsl(240 5% 18%)", borderRadius: 8 }}
                  formatter={(v: number, nom: string) => [formatCurrency(v), nom]}
                />
                {(employes ?? []).map((e, i) => (
                  <Line key={e.id} type="stepAfter" dataKey={e.nom} stroke={CHART_COLORS[i % CHART_COLORS.length]} strokeWidth={2} dot={{ r: 2 }} connectNulls />
                ))}
              </LineChart>
            </ResponsiveContainer>
            <div className="flex flex-wrap gap-3 mt-2">
              {(employes ?? []).map((e, i) => (
                <span key={e.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
                  {e.nom}
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="space-y-2">
        {(employes ?? []).map((e) => {
          const dateRevision = dateProchaineRevision(e);
          const due = today() >= dateRevision;
          return (
            <Card key={e.id} className="cursor-pointer hover:border-primary/40 transition-colors" onClick={() => setSelectedId(e.id)}>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-semibold">{e.nom}</p>
                  <p className="text-xs text-muted-foreground">{titreActuel(e)} · {PISTE_LABEL[e.piste]}</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold">{formatCurrency(e.salaireAnnuel)}/an</p>
                  <Badge variant={due ? "warning" : "secondary"} className="mt-1">
                    {due ? "Révision due" : `Révision le ${dateRevision}`}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          );
        })}
        {(employes ?? []).length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-8">Aucun employé suivi pour l'instant.</p>
        )}
      </div>

      <AjouterEmployeDialog open={showAdd} onOpenChange={setShowAdd} />
    </div>
  );
}
