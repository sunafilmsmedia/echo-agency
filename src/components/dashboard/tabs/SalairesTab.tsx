import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Plus, Trash2, TrendingUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { useRevenueMetrics } from "@/hooks/useRevenueMetrics";
import {
  useSalaryEmployees, useCreateSalaryEmployee, useDeleteSalaryEmployee,
  useSalaryHistory, useApplyRevision,
} from "@/hooks/useSalaryEmployees";
import { GRILLES, evaluerRevision, dateProchaineRevision, type Employe, type Piste, type Decision } from "@/lib/salaryGrid";

const PISTE_LABEL: Record<Piste, string> = { marketing: "Marketing", montage: "Montage", videaste: "Vidéaste" };

function today() {
  return new Date().toISOString().slice(0, 10);
}

function titreActuel(e: Employe): string {
  const ech = GRILLES[e.piste].echelons.find((x) => x.id === e.echelon);
  return ech?.titre ?? `Échelon ${e.echelon}`;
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

// ── Détail employé ───────────────────────────────────────────────────────────

function EmployeDetail({ employe, onBack }: { employe: Employe; onBack: () => void }) {
  const { data: metrics } = useRevenueMetrics();
  const mrr = metrics?.total_revenue ?? 0;
  const { data: history } = useSalaryHistory(employe.id);
  const applyRevision = useApplyRevision();
  const deleteEmploye = useDeleteSalaryEmployee();

  const mode = GRILLES[employe.piste].mode;
  const [moisAuNiveauSuivant, setMoisAuNiveauSuivant] = useState(0);
  const [standardsTenus, setStandardsTenus] = useState(true);
  const [decision, setDecision] = useState<Decision | null>(null);

  const dateRevision = dateProchaineRevision(employe);
  const due = today() >= dateRevision;

  function calculer() {
    setDecision(evaluerRevision(employe, { moisAuNiveauSuivant, standardsTenus }, mrr, today()));
  }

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

      <Card>
        <CardContent className="p-5 space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-lg font-bold">{employe.nom}</h3>
              <p className="text-sm text-muted-foreground">{titreActuel(employe)} · {PISTE_LABEL[employe.piste]}</p>
            </div>
            <Button variant="ghost" size="icon" onClick={supprimer}>
              <Trash2 className="w-4 h-4 text-destructive" />
            </Button>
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const selected = employes?.find((e) => e.id === selectedId) ?? null;

  if (isLoading) {
    return <div className="p-6 text-sm text-muted-foreground">Chargement…</div>;
  }

  if (selected) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <EmployeDetail employe={selected} onBack={() => setSelectedId(null)} />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2"><TrendingUp className="w-5 h-5 text-primary" /> Progression salariale</h2>
          <p className="text-sm text-muted-foreground">Révisions aux 6 mois — grille + KPI + croissance SFM.</p>
        </div>
        <Button onClick={() => setShowAdd(true)}><Plus className="w-4 h-4 mr-1.5" /> Ajouter</Button>
      </div>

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
