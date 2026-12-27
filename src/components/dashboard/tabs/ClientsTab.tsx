import { useState } from "react";
import { useClients, useCreateClient, useUpdateClient, useDeleteClient, useUpdateClientStatus } from "@/hooks/useClients";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatCurrency, formatDate, getContractEndDate, monthsUntil } from "@/lib/utils";
import { Plus, Pencil, Trash2, ChevronDown, Video, Mail, MapPin, FileX, Search, X } from "lucide-react";
import { toast } from "sonner";
import type { Client, ClientStatus } from "@/integrations/supabase/client";
import { KNOWN_QUEBEC_CITIES, lookupCityCoords } from "@/data/quebec-cities";
import { canonicalizeIndustry } from "@/lib/industry-categories";
import { useShootTeams } from "@/hooks/useShootTeams";

// Basic RFC-ish email validation — good enough to catch typos before hitting Resend.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isValidEmail = (v: string) => EMAIL_RE.test(v.trim());

// ─── Status config ────────────────────────────────────────────
const STATUS_CONFIG: Record<ClientStatus, { label: string; variant: any }> = {
  active:    { label: "Actif",     variant: "success" },
  pipeline:  { label: "Pipeline",  variant: "default" },
  on_hold:   { label: "En pause",  variant: "warning" },
  contract_broken: { label: "Bris de contrat", variant: "destructive" },
  completed: { label: "Complété",  variant: "secondary" },
};

// ─── Industry + Services options ──────────────────────────────
const INDUSTRY_PRESETS = [
  "Courtier immobilier",
  "Courtier hypothécaire",
];

// Structure simplifiée : 2 forfaits (contenu + ads inclus dans les 2) + 3 extras.
// Le prix mensuel et le nombre de vidéos/mois se règlent dans les champs MRR et
// Vidéos/mois du form (éditables librement pour chaque client).
// Anciens IDs (leadgen, contenu16, contenu20, videos, brand_direction, etc.) restent
// tolérés par le renderer — ils ne s'affichent juste plus dans le picker.
const SERVICE_OPTIONS: { id: string; label: string; emoji: string; group: "forfait" | "extra" }[] = [
  // ─ Forfait principal (1 seul choix logique) ─
  { id: "tournage_mensuel",  label: "1 tournage / mois (contenu + ads)",   emoji: "🎬", group: "forfait" },
  { id: "tournage_bimestr",  label: "1 tournage aux 2 mois (contenu + ads)", emoji: "🎬", group: "forfait" },

  // ─ Extras (upsells) ─
  { id: "crm",               label: "CRM personnalisé",                    emoji: "📇", group: "extra" },
  { id: "bot_ai",            label: "Bot AI conversationnel",              emoji: "💬", group: "extra" },
  { id: "ai",                label: "Logiciel IA de qualification",        emoji: "🤖", group: "extra" },
];

const SERVICE_GROUP_LABELS: Record<"forfait" | "extra", string> = {
  forfait: "Forfait principal",
  extra:   "Extras / upsells",
};

// Reusable pickers so add & edit dialogs share the same UI
function IndustryPicker({
  value, onChange,
}: { value: string; onChange: (v: string) => void }) {
  const isPreset = INDUSTRY_PRESETS.includes(value);
  const [mode, setMode] = useState<"preset" | "autre">(!value || isPreset ? "preset" : "autre");

  return (
    <div className="space-y-2">
      <Select
        value={mode === "autre" ? "__autre__" : (value || "")}
        onValueChange={(v) => {
          if (v === "__autre__") {
            setMode("autre");
            onChange("");
          } else {
            setMode("preset");
            onChange(v);
          }
        }}
      >
        <SelectTrigger><SelectValue placeholder="Choisir un domaine..." /></SelectTrigger>
        <SelectContent>
          {INDUSTRY_PRESETS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
          <SelectItem value="__autre__">Autre (préciser)</SelectItem>
        </SelectContent>
      </Select>
      {mode === "autre" && (
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Ex: Restaurant, E-commerce, Coach..."
        />
      )}
    </div>
  );
}

function ServicesPicker({
  value, onChange,
}: { value: string[]; onChange: (v: string[]) => void }) {
  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((s) => s !== id) : [...value, id]);
  };
  const groups: ("forfait" | "extra")[] = ["forfait", "extra"];
  return (
    <div className="space-y-2.5">
      {groups.map((g) => {
        const opts = SERVICE_OPTIONS.filter((o) => o.group === g);
        if (opts.length === 0) return null;
        return (
          <div key={g}>
            <p className="text-[9px] font-bold uppercase tracking-widest text-muted-foreground mb-1.5">
              {SERVICE_GROUP_LABELS[g]}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {opts.map((opt) => {
                const active = value.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggle(opt.id)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all ${
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/30 text-muted-foreground border-border hover:border-primary/50"
                    }`}
                  >
                    {opt.emoji} {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Bris de contrat ──────────────────────────────────────────
const todayIso = () => new Date().toLocaleDateString("en-CA");

function BreakContractDialog({ client, open, onOpenChange }: { client: Client; open: boolean; onOpenChange: (o: boolean) => void }) {
  const update = useUpdateClient();
  const [reason, setReason] = useState(client.contract_break_reason ?? "");
  const [date, setDate] = useState(client.contract_break_date ?? todayIso());

  const save = async () => {
    if (!reason.trim()) {
      toast.error("Indique la raison du bris de contrat.");
      return;
    }
    await update.mutateAsync({
      id: client.id,
      status: "contract_broken",
      contract_break_reason: reason.trim(),
      contract_break_date: date || todayIso(),
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Bris de contrat — {client.name}</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Le client a arrêté son contrat avant la fin. Il comptera comme client perdu dans les revenus, le churn et les KPI.
        </p>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Date de l'arrêt</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Raison *</Label>
            <Textarea rows={3} placeholder="Pourquoi le client a arrêté son contrat ?" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button variant="destructive" onClick={save} disabled={update.isPending}>Enregistrer le bris de contrat</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── ClientCard ───────────────────────────────────────────────
function ClientCard({ client, onEdit, onDelete }: { client: Client; onEdit: () => void; onDelete: () => void }) {
  const updateStatus = useUpdateClientStatus();
  const [showBreak, setShowBreak] = useState(false);

  // Empêche la transition vers 'active' si le client n'a pas d'email valide :
  // sans email, l'automation ne peut pas envoyer le code d'accès.
  const handleStatusChange = (nextStatus: ClientStatus) => {
    if (nextStatus === "active" && !isValidEmail(client.email ?? "")) {
      toast.error("Ajoute d'abord un email valide au client (nécessaire pour l'envoi automatique du code d'accès).");
      onEdit();
      return;
    }
    // Un bris de contrat demande une raison : on passe par la petite fenêtre.
    if (nextStatus === "contract_broken") {
      setShowBreak(true);
      return;
    }
    updateStatus.mutate({ id: client.id, status: nextStatus });
  };

  const endDate = getContractEndDate(client.contract_start_date, client.contract_length_months, client.contract_end_date);
  const monthsLeft = monthsUntil(endDate);

  const contractColor =
    monthsLeft === null ? "text-muted-foreground" :
    monthsLeft <= 1 ? "text-destructive" :
    monthsLeft <= 3 ? "text-amber-400" :
    "text-emerald-400";

  // Contract elapsed % — how much of the contract duration has passed
  const contractProgress = (() => {
    if (!client.contract_start_date || !endDate) return null;
    const start = new Date(client.contract_start_date).getTime();
    const end   = new Date(endDate).getTime();
    const now   = Date.now();
    if (end <= start) return null;
    const pct = Math.round(((now - start) / (end - start)) * 100);
    return Math.max(0, Math.min(100, pct));
  })();

  const serviceIcon =
    client.notes?.includes("Content + Ads") ? "⚡" :
    client.notes?.includes("Content Only") ? "📝" :
    client.notes?.includes("Ads Only") ? "🎯" : "💼";

  const statusCfg = STATUS_CONFIG[client.status];

  return (
    <Card className="hover:border-border transition-colors">
      <CardContent className="pt-4 pb-4 space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-sm text-foreground truncate">{client.name}</p>
            {client.industry && <p className="text-xs text-muted-foreground">{client.industry}</p>}
            {client.email && (
              <p className="text-[10px] text-muted-foreground/80 flex items-center gap-1 mt-0.5 truncate">
                <Mail className="w-3 h-3 shrink-0" /> {client.email}
              </p>
            )}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-1">
                <Badge variant={statusCfg.variant} className="cursor-pointer">
                  {statusCfg.label} <ChevronDown className="w-3 h-3 ml-0.5" />
                </Badge>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {(Object.entries(STATUS_CONFIG) as [ClientStatus, typeof STATUS_CONFIG[ClientStatus]][]).map(([key, cfg]) => (
                <DropdownMenuItem key={key} onClick={() => handleStatusChange(key)}>
                  {cfg.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {client.status === "contract_broken" && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs space-y-0.5">
            <p className="font-medium text-destructive flex items-center gap-1.5">
              <FileX className="w-3.5 h-3.5" />
              Bris de contrat{client.contract_break_date ? ` le ${formatDate(client.contract_break_date)}` : ""}
            </p>
            <p className="text-muted-foreground">{client.contract_break_reason || "Raison non précisée."}</p>
          </div>
        )}
        <BreakContractDialog client={client} open={showBreak} onOpenChange={setShowBreak} />

        {/* Services row */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {(client.services ?? []).map((sid) => {
            const opt = SERVICE_OPTIONS.find((o) => o.id === sid);
            if (!opt) return null;
            return (
              <span key={sid} className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                {opt.emoji} {opt.label}
              </span>
            );
          })}
          {(client.services ?? []).length === 0 && (
            <span className="text-sm">{serviceIcon}</span>
          )}
          {client.videos_per_month > 0 && (
            <span className="text-[10px] text-primary flex items-center gap-1 ml-1">
              <Video className="w-3 h-3" /> {client.videos_per_month} vid/mois
            </span>
          )}
          {client.monthly_recurring_revenue && (
            <span className="text-xs font-semibold text-emerald-400 ml-auto">
              {formatCurrency(client.monthly_recurring_revenue)}/mois
            </span>
          )}
        </div>

        {/* Contract remaining */}
        {endDate && (
          <div className={`text-xs ${contractColor}`}>
            {monthsLeft === null ? "" :
             monthsLeft < 0 ? "Contrat expiré" :
             `${monthsLeft} mois restants`}
          </div>
        )}

        {/* Contract progress — % of contract duration elapsed */}
        {contractProgress !== null ? (
          <div>
            <div className="flex justify-between text-xs text-muted-foreground mb-1">
              <span>Progression du contrat</span>
              <span className="font-medium text-foreground">{contractProgress}%</span>
            </div>
            <Progress value={contractProgress} className="h-1.5" />
          </div>
        ) : (
          <div className="text-[10px] text-muted-foreground italic">
            Ajoute une date de début + durée pour tracker la progression du contrat
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-2 pt-1">
          <Button size="sm" variant="ghost" onClick={onEdit} className="flex-1 gap-1.5 text-xs">
            <Pencil className="w-3.5 h-3.5" /> Modifier
          </Button>
          <Button size="sm" variant="ghost" onClick={onDelete} className="text-destructive hover:text-destructive hover:bg-destructive/10">
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Add Dialog ───────────────────────────────────────────────
function ClientAddDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateClient();
  const { data: teams = [] } = useShootTeams();
  const { data: editTeams = [] } = useShootTeams("edit");
  const [form, setForm] = useState({
    name: "", email: "", industry: "", status: "pipeline" as ClientStatus,
    monthly_recurring_revenue: "", contract_length_months: "",
    videos_per_month: "", next_shoot_date: "", notes: "",
    services: [] as string[],
    city: "",
    shoot_team_id: "" as string,
    edit_team_id: "" as string,
  });

  const emailTrimmed = form.email.trim();
  const emailFilled  = emailTrimmed.length > 0;
  const emailValid   = emailFilled ? isValidEmail(emailTrimmed) : true;
  const activeBlocked = form.status === "active" && !isValidEmail(emailTrimmed);

  const cityCoords = lookupCityCoords(form.city);
  const cityUnknown = form.city.trim().length > 0 && !cityCoords;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name) return;
    if (activeBlocked) {
      toast.error("Un email valide est requis pour passer le client en 'Actif'.");
      return;
    }
    if (emailFilled && !emailValid) {
      toast.error("Format d'email invalide.");
      return;
    }
    await create.mutateAsync({
      name: form.name,
      email: emailFilled ? emailTrimmed : null,
      industry: form.industry || null,
      status: form.status,
      monthly_recurring_revenue: form.monthly_recurring_revenue ? Number(form.monthly_recurring_revenue) : null,
      contract_length_months: form.contract_length_months ? Number(form.contract_length_months) : null,
      videos_per_month: form.videos_per_month ? Number(form.videos_per_month) : 0,
      next_shoot_date: form.next_shoot_date || null,
      notes: form.notes || null,
      services: form.services,
      city: form.city.trim() || null,
      latitude:  cityCoords?.lat ?? null,
      longitude: cityCoords?.lng ?? null,
      shoot_team_id: form.shoot_team_id || null,
      edit_team_id: form.edit_team_id || null,
    });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nouveau Client</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label>Nom du client *</Label>
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Email du client {form.status === "active" && <span className="text-destructive">*</span>}</Label>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="client@exemple.com"
              className={emailFilled && !emailValid ? "border-destructive" : ""}
            />
            <p className="text-[10px] text-muted-foreground">
              Requis pour le passage en statut « Actif » — le code d'accès est envoyé à cet email.
            </p>
            {emailFilled && !emailValid && (
              <p className="text-[10px] text-destructive">Format d'email invalide.</p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Ville (Québec)</Label>
            <Input
              list="quebec-cities-list"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder="Ex: Montréal, Sherbrooke, Gatineau..."
              className={cityUnknown ? "border-amber-500/60" : ""}
            />
            <datalist id="quebec-cities-list">
              {KNOWN_QUEBEC_CITIES.map((c) => <option key={c} value={c} />)}
            </datalist>
            {cityUnknown && (
              <p className="text-[10px] text-amber-500">
                Ville inconnue de notre table — le client ne sera pas affiché sur la carte. Choisis dans la liste pour le géolocaliser.
              </p>
            )}
            {cityCoords && (
              <p className="text-[10px] text-emerald-400 flex items-center gap-1">
                <MapPin className="w-3 h-3" /> géolocalisé
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Domaine</Label>
            <IndustryPicker value={form.industry} onChange={(v) => setForm({ ...form, industry: v })} />
          </div>
          <div className="space-y-1">
            <Label>Services fournis</Label>
            <ServicesPicker value={form.services} onChange={(v) => setForm({ ...form, services: v })} />
            <p className="text-[10px] text-muted-foreground">Coche tous les services inclus dans le contrat.</p>
          </div>
          <div className="space-y-1">
            <Label>Équipe de tournage</Label>
            <Select
              value={form.shoot_team_id || "__none__"}
              onValueChange={(v) => setForm({ ...form, shoot_team_id: v === "__none__" ? "" : v })}
            >
              <SelectTrigger><SelectValue placeholder="Aucune équipe" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Aucune équipe</SelectItem>
                {teams.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    🎬 {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {teams.length === 0 && (
              <p className="text-[10px] text-muted-foreground">
                Crée d'abord une équipe dans l'onglet « Équipes de tournage ».
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Équipe de montage</Label>
            <Select
              value={form.edit_team_id || "__none__"}
              onValueChange={(v) => setForm({ ...form, edit_team_id: v === "__none__" ? "" : v })}
            >
              <SelectTrigger><SelectValue placeholder="Aucune équipe" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Aucune équipe</SelectItem>
                {editTeams.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    ✂️ {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {editTeams.length === 0 && (
              <p className="text-[10px] text-muted-foreground">
                Crée d'abord une équipe dans l'onglet « Équipes de montage ».
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Statut *</Label>
            <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as ClientStatus })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="pipeline">Pipeline</SelectItem>
                <SelectItem value="active">Actif</SelectItem>
                <SelectItem value="on_hold">En pause</SelectItem>
              </SelectContent>
            </Select>
            {activeBlocked && (
              <p className="text-[10px] text-destructive">Ajoute un email valide pour permettre le statut « Actif ».</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>MRR ($)</Label>
              <Input type="number" value={form.monthly_recurring_revenue} onChange={(e) => setForm({ ...form, monthly_recurring_revenue: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Contrat (mois)</Label>
              <Input type="number" value={form.contract_length_months} onChange={(e) => setForm({ ...form, contract_length_months: e.target.value })} />
            </div>
          </div>
          {(form.services.includes("tournage_mensuel") || form.services.includes("tournage_bimestr") || form.services.includes("videos")) && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Vidéos/mois</Label>
                <Input type="number" value={form.videos_per_month} onChange={(e) => setForm({ ...form, videos_per_month: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Prochain tournage</Label>
                <Input type="date" value={form.next_shoot_date} onChange={(e) => setForm({ ...form, next_shoot_date: e.target.value })} />
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label>Notes</Label>
            <Textarea rows={3} placeholder="Contexte, objectifs, contraintes..." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={create.isPending || activeBlocked || (emailFilled && !emailValid)}>
              {create.isPending ? "Création..." : "Créer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Edit Dialog ──────────────────────────────────────────────
function ClientEditDialog({ client, onClose }: { client: Client; onClose: () => void }) {
  const update = useUpdateClient();
  const { data: teams = [] } = useShootTeams();
  const { data: editTeams = [] } = useShootTeams("edit");
  const [form, setForm] = useState({
    name: client.name,
    email: client.email || "",
    industry: client.industry || "",
    status: client.status,
    contract_break_reason: client.contract_break_reason || "",
    contract_break_date: client.contract_break_date || "",
    monthly_recurring_revenue: client.monthly_recurring_revenue?.toString() || "",
    contract_value: client.contract_value?.toString() || "",
    videos_per_month: client.videos_per_month?.toString() || "",
    next_shoot_date: client.next_shoot_date || "",
    contract_start_date: client.contract_start_date || "",
    contract_end_date: client.contract_end_date || "",
    notes: client.notes || "",
    services: client.services ?? [],
    city: client.city || "",
    shoot_team_id: client.shoot_team_id || "" as string,
    edit_team_id: client.edit_team_id || "" as string,
  });

  const emailTrimmed = form.email.trim();
  const emailFilled  = emailTrimmed.length > 0;
  const emailValid   = emailFilled ? isValidEmail(emailTrimmed) : true;
  const activeBlocked = form.status === "active" && !isValidEmail(emailTrimmed);

  const cityCoords = lookupCityCoords(form.city);
  const cityUnknown = form.city.trim().length > 0 && !cityCoords;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeBlocked) {
      toast.error("Un email valide est requis pour passer le client en 'Actif'.");
      return;
    }
    if (emailFilled && !emailValid) {
      toast.error("Format d'email invalide.");
      return;
    }
    const broken = form.status === "contract_broken";
    if (broken && !form.contract_break_reason.trim()) {
      toast.error("Indique la raison du bris de contrat.");
      return;
    }
    await update.mutateAsync({
      id: client.id,
      name: form.name,
      email: emailFilled ? emailTrimmed : null,
      industry: form.industry || null,
      status: form.status as ClientStatus,
      ...(broken ? {
        contract_break_reason: form.contract_break_reason.trim(),
        contract_break_date: form.contract_break_date || todayIso(),
      } : {}),
      monthly_recurring_revenue: form.monthly_recurring_revenue ? Number(form.monthly_recurring_revenue) : null,
      contract_value: form.contract_value ? Number(form.contract_value) : null,
      videos_per_month: form.videos_per_month ? Number(form.videos_per_month) : 0,
      next_shoot_date: form.next_shoot_date || null,
      contract_start_date: form.contract_start_date || null,
      contract_end_date: form.contract_end_date || null,
      notes: form.notes || null,
      services: form.services,
      city: form.city.trim() || null,
      latitude:  cityCoords?.lat ?? null,
      longitude: cityCoords?.lng ?? null,
      shoot_team_id: form.shoot_team_id || null,
      edit_team_id: form.edit_team_id || null,
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Modifier — {client.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label>Nom du client</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Email du client {form.status === "active" && <span className="text-destructive">*</span>}</Label>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="client@exemple.com"
              className={emailFilled && !emailValid ? "border-destructive" : ""}
            />
            <p className="text-[10px] text-muted-foreground">
              Requis pour le statut « Actif » — le code d'accès est envoyé à cet email.
            </p>
            {emailFilled && !emailValid && (
              <p className="text-[10px] text-destructive">Format d'email invalide.</p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Ville (Québec)</Label>
            <Input
              list="quebec-cities-list-edit"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder="Ex: Montréal, Sherbrooke, Gatineau..."
              className={cityUnknown ? "border-amber-500/60" : ""}
            />
            <datalist id="quebec-cities-list-edit">
              {KNOWN_QUEBEC_CITIES.map((c) => <option key={c} value={c} />)}
            </datalist>
            {cityUnknown && (
              <p className="text-[10px] text-amber-500">
                Ville inconnue — le client ne sera pas affiché sur la carte. Choisis dans la liste pour le géolocaliser.
              </p>
            )}
            {cityCoords && (
              <p className="text-[10px] text-emerald-400 flex items-center gap-1">
                <MapPin className="w-3 h-3" /> géolocalisé
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Domaine</Label>
            <IndustryPicker value={form.industry} onChange={(v) => setForm({ ...form, industry: v })} />
          </div>
          <div className="space-y-1">
            <Label>Services fournis</Label>
            <ServicesPicker value={form.services} onChange={(v) => setForm({ ...form, services: v })} />
            <p className="text-[10px] text-muted-foreground">Coche tous les services inclus dans le contrat.</p>
          </div>
          <div className="space-y-1">
            <Label>Équipe de tournage</Label>
            <Select
              value={form.shoot_team_id || "__none__"}
              onValueChange={(v) => setForm({ ...form, shoot_team_id: v === "__none__" ? "" : v })}
            >
              <SelectTrigger><SelectValue placeholder="Aucune équipe" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Aucune équipe</SelectItem>
                {teams.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    🎬 {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {teams.length === 0 && (
              <p className="text-[10px] text-muted-foreground">
                Crée d'abord une équipe dans l'onglet « Équipes de tournage ».
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Équipe de montage</Label>
            <Select
              value={form.edit_team_id || "__none__"}
              onValueChange={(v) => setForm({ ...form, edit_team_id: v === "__none__" ? "" : v })}
            >
              <SelectTrigger><SelectValue placeholder="Aucune équipe" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Aucune équipe</SelectItem>
                {editTeams.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    ✂️ {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {editTeams.length === 0 && (
              <p className="text-[10px] text-muted-foreground">
                Crée d'abord une équipe dans l'onglet « Équipes de montage ».
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label>Statut</Label>
            <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as ClientStatus })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Actif</SelectItem>
                <SelectItem value="pipeline">Pipeline</SelectItem>
                <SelectItem value="on_hold">En pause</SelectItem>
                <SelectItem value="contract_broken">Bris de contrat</SelectItem>
                <SelectItem value="completed">Complété</SelectItem>
              </SelectContent>
            </Select>
            {activeBlocked && (
              <p className="text-[10px] text-destructive">Ajoute un email valide pour permettre le statut « Actif ».</p>
            )}
          </div>
          {form.status === "contract_broken" && (
            <div className="col-span-full space-y-3 rounded-md border border-destructive/30 bg-destructive/5 p-3">
              <div className="space-y-1">
                <Label>Date du bris de contrat</Label>
                <Input type="date" value={form.contract_break_date || todayIso()} onChange={(e) => setForm({ ...form, contract_break_date: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Raison du bris de contrat *</Label>
                <Textarea rows={2} placeholder="Pourquoi le client a arrêté son contrat ?" value={form.contract_break_reason} onChange={(e) => setForm({ ...form, contract_break_reason: e.target.value })} />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>MRR ($/mois)</Label>
              <Input type="number" value={form.monthly_recurring_revenue} onChange={(e) => setForm({ ...form, monthly_recurring_revenue: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Valeur contrat ($)</Label>
              <Input type="number" value={form.contract_value} onChange={(e) => setForm({ ...form, contract_value: e.target.value })} />
            </div>
          </div>
          {(form.services.includes("tournage_mensuel") || form.services.includes("tournage_bimestr") || form.services.includes("videos")) && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Vidéos/mois</Label>
                <Input type="number" value={form.videos_per_month} onChange={(e) => setForm({ ...form, videos_per_month: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Prochain tournage</Label>
                <Input type="date" value={form.next_shoot_date} onChange={(e) => setForm({ ...form, next_shoot_date: e.target.value })} />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Début du contrat</Label>
              <Input type="date" value={form.contract_start_date} onChange={(e) => setForm({ ...form, contract_start_date: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Fin du contrat</Label>
              <Input type="date" value={form.contract_end_date} onChange={(e) => setForm({ ...form, contract_end_date: e.target.value })} />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Notes</Label>
            <Textarea rows={3} placeholder="Ex: Content + Ads, 50% progress" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={update.isPending || activeBlocked || (emailFilled && !emailValid)}>
              {update.isPending ? "Sauvegarde..." : "Sauvegarder"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── ClientsTab ───────────────────────────────────────────────
export function ClientsTab() {
  const { data: clients = [], isLoading } = useClients();
  const deleteClient = useDeleteClient();
  const [showAdd, setShowAdd] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [search, setSearch] = useState("");

  // Recherche : sans accents ni majuscules, sur le nom, le courriel, la ville et le domaine.
  const norm = (v: string | null | undefined) =>
    (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const query = norm(search).trim();
  const matches = (c: Client) =>
    !query || [c.name, c.email, c.city, c.industry].some((v) => norm(v).includes(query));

  const active    = clients.filter((c) => c.status === "active");
  const pipeline  = clients.filter((c) => c.status === "pipeline");
  const lost      = clients.filter((c) => ["contract_broken", "completed", "on_hold"].includes(c.status));

  // Durée moyenne qu'un client reste avec nous : du 1er contrat signé
  // (contract_start_date) jusqu'à aujourd'hui s'il est encore là (actif / en pause),
  // ou jusqu'à sa fin de contrat s'il est parti (perdu / complété).
  // Pipeline exclu (pas encore signé), clients sans date de début ignorés.
  const tenure = (() => {
    const MS_PER_MONTH = 1000 * 60 * 60 * 24 * 30.44;
    const now = Date.now();
    const stillHere: number[] = [];
    const departed: number[] = [];
    for (const c of clients) {
      if (c.status === "pipeline" || !c.contract_start_date) continue;
      const start = new Date(c.contract_start_date).getTime();
      let end = now;
      const gone = c.status === "completed" || c.status === "contract_broken";
      if (c.status === "contract_broken") {
        // Bris de contrat : le client est parti à la date de l'arrêt, pas à la fin prévue.
        end = Math.min(now, new Date(c.contract_break_date ?? c.updated_at).getTime());
      } else if (gone) {
        const contractEnd = getContractEndDate(c.contract_start_date, c.contract_length_months, c.contract_end_date);
        end = Math.min(now, contractEnd ? new Date(contractEnd).getTime() : new Date(c.updated_at).getTime());
      }
      const months = Math.max(0, (end - start) / MS_PER_MONTH);
      (gone ? departed : stillHere).push(months);
    }
    const avg = (xs: number[]) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
    return {
      all: avg([...stillHere, ...departed]),
      stillHere: avg(stillHere),
      departed: avg(departed),
      count: stillHere.length + departed.length,
      departedCount: departed.length,
    };
  })();
  const fmtMonths = (m: number | null) => m === null ? "—" : `${m.toFixed(1).replace(".", ",")} mois`;

  const avgVideos = active.length > 0
    ? Math.round(active.reduce((s, c) => s + (c.videos_per_month || 0), 0) / active.length)
    : 0;

  // Breakdown by industry — délégué au canonicalizer partagé (utilisé aussi
  // par la carte, garantit qu'un client est classé dans la même bucket ici et
  // sur la carte). Actifs seulement — pipeline/perdu/on_hold/complété exclus.
  const industryCounts = (() => {
    const counts: Record<string, { label: string; emoji: string; count: number }> = {};
    for (const c of active) {
      const cat = canonicalizeIndustry(c.industry);
      counts[cat.key] ??= { label: cat.label, emoji: cat.emoji, count: 0 };
      counts[cat.key].count++;
    }
    return Object.values(counts).sort((a, b) => b.count - a.count);
  })();

  if (isLoading) return <div className="p-6 text-muted-foreground text-sm">Chargement...</div>;

  const Section = ({ title, items, badge }: { title: string; items: Client[]; badge: string }) => (
    <div>
      <div className="flex items-center gap-2 mb-3">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <Badge variant="secondary" className="text-xs">{badge}</Badge>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{query ? "Aucun résultat" : "Aucun client"}</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {items.map((c) => (
            <ClientCard
              key={c.id}
              client={c}
              onEdit={() => setEditingClient(c)}
              onDelete={() => { if (confirm(`Supprimer ${c.name}?`)) deleteClient.mutate(c.id); }}
            />
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="p-6 space-y-6">
      {/* Domaines — hero card style (même vibe que la Marge de Profit) */}
      {industryCounts.length > 0 && (() => {
        // Total = clients ACTIFS seulement (pipeline / perdu / on_hold exclus)
        const total = active.length;
        const top = industryCounts[0];
        const topPct = total > 0 ? Math.round((top.count / total) * 100) : 0;
        return (
          <div
            className="relative rounded-2xl border-2 border-primary/40 bg-primary/[0.04] p-6 overflow-hidden"
            style={{ boxShadow: "0 0 80px -20px rgba(147,51,234,0.35)" }}
          >
            {/* Corner glow */}
            <div aria-hidden className="absolute -top-10 -right-10 w-48 h-48 rounded-full pointer-events-none"
                 style={{ background: "radial-gradient(circle, rgba(147,51,234,0.35), transparent 65%)", filter: "blur(30px)" }} />

            <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,320px)_1fr] gap-8">
              {/* Left — hero total + top domain */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-primary mb-2">
                  🎯 Portefeuille actif
                </p>
                <p className="text-6xl md:text-7xl font-bold tracking-tight text-primary leading-none">
                  {total}
                </p>
                <p className="text-sm text-muted-foreground mt-3">
                  <span className="text-[10px] uppercase tracking-wider">Actifs seulement</span> · Réparti sur <span className="font-semibold text-foreground">{industryCounts.length} domaine{industryCounts.length > 1 ? "s" : ""}</span>
                </p>
                <div className="mt-4 pt-4 border-t border-border/30">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Domaine dominant</p>
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{top.emoji}</span>
                    <div>
                      <p className="text-sm font-semibold text-foreground">{top.label}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {top.count} client{top.count > 1 ? "s" : ""} · {topPct}% du portefeuille
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right — grid des domaines avec grosse tuile chacun */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {industryCounts.map((d, i) => {
                  const pct = total > 0 ? (d.count / total) * 100 : 0;
                  const isTop = i === 0;
                  return (
                    <div key={d.label}
                      className={`relative rounded-xl border p-3 overflow-hidden ${
                        isTop
                          ? "border-primary/50 bg-primary/[0.08]"
                          : "border-border/40 bg-background/40"
                      }`}>
                      {/* Fond qui se remplit selon la % */}
                      <div aria-hidden className="absolute inset-y-0 left-0 pointer-events-none transition-all duration-500 ease-out"
                           style={{
                             width: `${Math.max(6, pct)}%`,
                             background: `linear-gradient(90deg, ${isTop ? "hsl(var(--primary) / 0.20)" : "hsl(var(--primary) / 0.10)"}, transparent 100%)`,
                           }} />
                      <div className="relative">
                        <div className="flex items-center justify-between">
                          <span className="text-lg">{d.emoji}</span>
                          <span className={`text-2xl font-bold tabular-nums ${isTop ? "text-primary" : "text-foreground"}`}>
                            {d.count}
                          </span>
                        </div>
                        <p className="text-[11px] text-foreground font-medium mt-2 leading-tight truncate">{d.label}</p>
                        <p className="text-[10px] text-muted-foreground mt-0.5">{Math.round(pct)}%</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Durée moyenne client — carré dédié */}
      <div className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.04] p-5">
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-5 items-center">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400 mb-2">
              ⏳ Durée moyenne d'un client
            </p>
            <p className="text-5xl font-bold tracking-tight text-emerald-400 leading-none tabular-nums">
              {tenure.all === null ? "—" : tenure.all.toFixed(1).replace(".", ",")}
              {tenure.all !== null && <span className="text-xl font-semibold ml-2">mois</span>}
            </p>
            <p className="text-xs text-muted-foreground mt-3">
              {tenure.all !== null && tenure.all >= 12 && <>≈ {(tenure.all / 12).toFixed(1).replace(".", ",")} an{tenure.all >= 24 ? "s" : ""} · </>}
              Calculé depuis la date du 1er contrat, sur {tenure.count} client{tenure.count > 1 ? "s" : ""} signé{tenure.count > 1 ? "s" : ""}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:w-72">
            <div className="rounded-xl border border-border/40 bg-background/40 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Encore là</p>
              <p className="text-xl font-bold text-foreground tabular-nums mt-1">{fmtMonths(tenure.stillHere)}</p>
              <p className="text-[10px] text-muted-foreground">{tenure.count - tenure.departedCount} client{tenure.count - tenure.departedCount > 1 ? "s" : ""}</p>
            </div>
            <div className="rounded-xl border border-border/40 bg-background/40 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Partis</p>
              <p className="text-xl font-bold text-foreground tabular-nums mt-1">{fmtMonths(tenure.departed)}</p>
              <p className="text-[10px] text-muted-foreground">{tenure.departedCount} client{tenure.departedCount > 1 ? "s" : ""}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Stats bar */}
      <div className="flex items-center gap-6">
        <div className="text-sm">
          <span className="text-muted-foreground">Vidéos/client </span>
          <span className="font-semibold text-foreground">{avgVideos}</span>
        </div>
        <div className="ml-auto">
          <Button onClick={() => setShowAdd(true)} size="sm" className="gap-2 shadow-glow">
            <Plus className="w-4 h-4" /> Ajouter un client
          </Button>
        </div>
      </div>

      {/* Recherche */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher un client (nom, courriel, ville, domaine)"
          className="pl-9 pr-9"
          aria-label="Rechercher un client"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label="Effacer la recherche"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <Section title="Clients Actifs" items={active.filter(matches)} badge={`${active.filter(matches).length}`} />
      <Section
        title="Pipeline"
        items={pipeline.filter(matches)}
        badge={`${pipeline.length} • ${formatCurrency(pipeline.reduce((s, c) => s + (c.monthly_recurring_revenue ?? 0), 0))}`}
      />
      <Section title="Autres" items={lost.filter(matches)} badge={`${lost.length}`} />

      {showAdd && <ClientAddDialog open onClose={() => setShowAdd(false)} />}
      {editingClient && <ClientEditDialog client={editingClient} onClose={() => setEditingClient(null)} />}
    </div>
  );
}
