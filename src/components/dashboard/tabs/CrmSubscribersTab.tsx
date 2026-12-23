import { useMemo, useState } from "react";
import { useClients } from "@/hooks/useClients";
import {
  useCrmSubscribers, useSaveCrmSubscriber, useDeleteCrmSubscriber, useSyncCrmSubscribers, useSendCrmAccess,
  type CrmSubscriberStatus, type CrmSubscriberWithUsage,
} from "@/hooks/useCrmSubscribers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Pencil, Trash2, Users, Wallet, Hourglass, PhoneCall, Loader2, Link2, Link2Off, RefreshCw, Send } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import type { Client } from "@/integrations/supabase/client";

const DEFAULT_PRICE = 127;

const STATUS: Record<CrmSubscriberStatus, { label: string; cls: string }> = {
  actif:    { label: "Actif",    cls: "bg-emerald-500/15 text-emerald-500" },
  essai:    { label: "En essai", cls: "bg-sky-500/15 text-sky-500" },
  installation: { label: "En installation", cls: "bg-violet-500/15 text-violet-500" },
  en_pause: { label: "En pause", cls: "bg-amber-500/15 text-amber-500" },
  annule:   { label: "Annulé",   cls: "bg-red-500/15 text-red-500" },
};
const STATUS_ORDER: CrmSubscriberStatus[] = ["actif", "essai", "installation", "en_pause", "annule"];

type ClientWithCrm = Client & { ghl_location_id?: string | null; email?: string | null };

function shortDate(iso: string | null) {
  if (!iso) return "—";
  // Les dates « AAAA-MM-JJ » sont lues à midi pour éviter le décalage d'un jour.
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return d.toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" });
}

function SubscriberDialog({
  subscriber, clients, open, onClose,
}: { subscriber?: CrmSubscriberWithUsage; clients: ClientWithCrm[]; open: boolean; onClose: () => void }) {
  const save = useSaveCrmSubscriber();
  const isEdit = !!subscriber;

  const [name, setName] = useState(subscriber?.name ?? "");
  const [email, setEmail] = useState(subscriber?.email ?? "");
  const [phone, setPhone] = useState(subscriber?.phone ?? "");
  const [clientId, setClientId] = useState(subscriber?.client_id ?? "none");
  const [locationId, setLocationId] = useState(subscriber?.ghl_location_id ?? "");
  const [status, setStatus] = useState<CrmSubscriberStatus>(subscriber?.status ?? "actif");
  const [price, setPrice] = useState(String(subscriber?.monthly_price ?? DEFAULT_PRICE));
  const [setupFee, setSetupFee] = useState(subscriber?.setup_fee != null ? String(subscriber.setup_fee) : "");
  const [startedAt, setStartedAt] = useState(subscriber?.started_at ?? new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState(subscriber?.notes ?? "");

  // Choisir un client d'agence remplit ce qu'on sait déjà de lui.
  const pickClient = (id: string) => {
    setClientId(id);
    const c = clients.find((x) => x.id === id);
    if (!c) return;
    if (!name.trim()) setName(c.name);
    if (!email.trim() && c.email) setEmail(c.email);
    if (!locationId.trim() && c.ghl_location_id) setLocationId(c.ghl_location_id);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const monthly = Number(price);
    await save.mutateAsync({
      id: subscriber?.id,
      name: name.trim(),
      email: email.trim() || null,
      phone: phone.trim() || null,
      client_id: clientId === "none" ? null : clientId,
      ghl_location_id: locationId.trim() || null,
      status,
      monthly_price: Number.isFinite(monthly) && price.trim() !== "" ? monthly : DEFAULT_PRICE,
      setup_fee: setupFee.trim() === "" || !Number.isFinite(Number(setupFee)) ? null : Number(setupFee),
      started_at: startedAt || null,
      cancelled_at: status === "annule" ? (subscriber?.cancelled_at ?? new Date().toISOString().slice(0, 10)) : null,
      notes: notes.trim() || null,
    });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Modifier — ${subscriber?.name}` : "Nouvel abonné CRM"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label>Déjà client de l'agence ? <span className="text-muted-foreground font-normal">(facultatif)</span></Label>
            <Select value={clientId} onValueChange={pickClient}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Non, abonné CRM seulement</SelectItem>
                {clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Nom *</Label>
            <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Prénom et nom, ou entreprise" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Courriel</Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Téléphone</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label>Statut</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as CrmSubscriberStatus)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUS_ORDER.map((s) => <SelectItem key={s} value={s}>{STATUS[s].label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Prix par mois ($)</Label>
              <Input type="number" min="0" step="1" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Installation ($)</Label>
              <Input type="number" min="0" step="1" value={setupFee} onChange={(e) => setSetupFee(e.target.value)} placeholder="Sur mesure" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Abonné depuis</Label>
              <Input type="date" value={startedAt ?? ""} onChange={(e) => setStartedAt(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>ID du sous-compte CRM</Label>
              <Input value={locationId} onChange={(e) => setLocationId(e.target.value)} placeholder="Location ID" className="font-mono text-xs" />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Notes internes</Label>
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={save.isPending}>{isEdit ? "Sauvegarder" : "Ajouter"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Kpi({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border/40 bg-card p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="w-3.5 h-3.5" />
        <p className="text-[11px] font-medium uppercase tracking-wider">{label}</p>
      </div>
      <p className="text-2xl font-bold text-foreground mt-1.5 tracking-tight">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

export function CrmSubscribersTab() {
  const { data: subscribers = [], isLoading, error } = useCrmSubscribers();
  const { data: clients = [] } = useClients();
  const remove = useDeleteCrmSubscriber();
  const sync = useSyncCrmSubscribers();
  const sendAccess = useSendCrmAccess();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CrmSubscriberWithUsage | undefined>();
  const [filter, setFilter] = useState<CrmSubscriberStatus | "tous">("tous");

  const stats = useMemo(() => {
    const actifs = subscribers.filter((s) => s.status === "actif");
    return {
      actifs: actifs.length,
      mrr: actifs.reduce((sum, s) => sum + (s.monthly_price || 0), 0),
      essai: subscribers.filter((s) => s.status === "essai").length,
      analyzedMonth: subscribers.reduce((sum, s) => sum + (s.usage?.analyzed_month ?? 0), 0),
      minutesMonth: Math.round(subscribers.reduce((sum, s) => sum + (s.usage?.analyzed_seconds_month ?? 0), 0) / 60),
    };
  }, [subscribers]);

  const rows = filter === "tous" ? subscribers : subscribers.filter((s) => s.status === filter);
  const clientName = (id: string | null) => (id ? clients.find((c) => c.id === id)?.name ?? null : null);

  const openNew = () => { setEditing(undefined); setDialogOpen(true); };
  const openEdit = (s: CrmSubscriberWithUsage) => { setEditing(s); setDialogOpen(true); };

  if (isLoading) {
    return <div className="h-full flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  }
  if (error) {
    return (
      <div className="p-6 md:p-8">
        <p className="text-sm text-destructive">Impossible de charger les abonnés CRM : {(error as Error).message}</p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-primary">CRM · abonnements</p>
          <h2 className="text-xl font-bold text-foreground tracking-tight mt-0.5">Abonnés CRM</h2>
          <p className="text-sm text-muted-foreground mt-1">Les personnes qui paient pour le CRM, séparées de tes clients d'agence.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => sync.mutate()} disabled={sync.isPending} size="sm" variant="outline"
                  title="Vérifie les abonnements dans le CRM. Se fait aussi tout seul chaque heure.">
            <RefreshCw className={`w-4 h-4 mr-1.5 ${sync.isPending ? "animate-spin" : ""}`} /> Synchroniser avec le CRM
          </Button>
          <Button onClick={openNew} size="sm"><Plus className="w-4 h-4 mr-1.5" /> Ajouter un abonné</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Users} label="Abonnés actifs" value={String(stats.actifs)} />
        <Kpi icon={Wallet} label="Revenu mensuel" value={formatCurrency(stats.mrr)} hint="Abonnés actifs seulement" />
        <Kpi icon={Hourglass} label="En essai" value={String(stats.essai)} />
        <Kpi icon={PhoneCall} label="Appels analysés ce mois" value={String(stats.analyzedMonth)}
             hint={stats.analyzedMonth > 0 ? `${stats.minutesMonth} min analysées` : undefined} />
      </div>

      {subscribers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 p-10 text-center">
          <div className="w-12 h-12 mx-auto rounded-xl bg-primary/10 flex items-center justify-center">
            <Users className="w-5 h-5 text-primary" />
          </div>
          <p className="text-sm font-semibold text-foreground mt-3">Aucun abonné CRM pour l'instant</p>
          <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
            Dès qu'une personne prend un forfait dans le CRM, elle apparaît ici toute seule (vérifié chaque heure). Tu peux aussi en ajouter une à la main.
          </p>
          <Button onClick={openNew} size="sm" className="mt-4"><Plus className="w-4 h-4 mr-1.5" /> Ajouter un abonné</Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {(["tous", ...STATUS_ORDER] as const).map((f) => {
              const count = f === "tous" ? subscribers.length : subscribers.filter((s) => s.status === f).length;
              return (
                <button key={f} onClick={() => setFilter(f)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    filter === f ? "border-primary/50 bg-primary/10 text-primary" : "border-border/40 text-muted-foreground hover:text-foreground"}`}>
                  {f === "tous" ? "Tous" : STATUS[f].label} · {count}
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-border/40 bg-card overflow-x-auto">
            <table className="w-full text-sm min-w-[900px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border/40">
                  <th className="px-4 py-2.5 font-medium">Abonné</th>
                  <th className="px-4 py-2.5 font-medium">Statut</th>
                  <th className="px-4 py-2.5 font-medium">Prix / mois</th>
                  <th className="px-4 py-2.5 font-medium">Depuis</th>
                  <th className="px-4 py-2.5 font-medium">Sous-compte CRM</th>
                  <th className="px-4 py-2.5 font-medium">Appels ce mois</th>
                  <th className="px-4 py-2.5 font-medium">Centre client</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const linked = clientName(s.client_id);
                  const u = s.usage;
                  return (
                    <tr key={s.id} className="border-b border-border/20 last:border-0 hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{s.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {[s.email, linked ? `Client d'agence : ${linked}` : null].filter(Boolean).join(" · ") || "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                      </td>
                      <td className="px-4 py-3 text-foreground tabular-nums">{formatCurrency(s.monthly_price)}</td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{shortDate(s.started_at)}</td>
                      <td className="px-4 py-3">
                        {s.ghl_location_id ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-500"><Link2 className="w-3.5 h-3.5" /> Relié</span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Link2Off className="w-3.5 h-3.5" /> Pas relié</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {u && u.calls_total > 0 ? (
                          <>
                            <p className="text-foreground tabular-nums">{u.analyzed_month} analysé{u.analyzed_month > 1 ? "s" : ""} <span className="text-muted-foreground">sur {u.calls_month}</span></p>
                            <p className="text-[11px] text-muted-foreground">Dernier appel : {shortDate(u.last_call_at)}</p>
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">Aucun appel reçu</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {linked ? (
                          <span className="text-xs text-muted-foreground">Espace client d'agence</span>
                        ) : (
                          <>
                            <p className="text-xs text-foreground">{s.access_sent_at ? `Accès envoyé le ${shortDate(s.access_sent_at)}` : "Accès pas encore envoyé"}</p>
                            {s.access_code && <p className="text-[11px] text-muted-foreground font-mono">Code {s.access_code}</p>}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          {!linked && (
                            <button
                              onClick={() => {
                                if (!s.email) { alert("Ajoute d'abord un courriel à cet abonné."); return; }
                                if (confirm(`${s.access_sent_at ? "Renvoyer" : "Envoyer"} le courriel d'accès au centre client à ${s.email} ?`)) sendAccess.mutate(s.id);
                              }}
                              disabled={sendAccess.isPending}
                              className="p-1.5 rounded hover:bg-muted/50" title={s.access_sent_at ? "Renvoyer l'accès au centre client" : "Envoyer l'accès au centre client"}>
                              <Send className="w-3.5 h-3.5 text-muted-foreground" />
                            </button>
                          )}
                          <button onClick={() => openEdit(s)} className="p-1.5 rounded hover:bg-muted/50" title="Modifier">
                            <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
                          </button>
                          <button
                            onClick={() => { if (confirm(`Supprimer l'abonné « ${s.name} » ? Ses appels et analyses ne sont pas supprimés. S'il a encore un forfait dans le CRM, il reviendra à la prochaine synchronisation : mets-le plutôt « Annulé ».`)) remove.mutate(s.id); }}
                            className="p-1.5 rounded hover:bg-destructive/10" title="Supprimer">
                            <Trash2 className="w-3.5 h-3.5 text-muted-foreground hover:text-destructive" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-muted-foreground">Aucun abonné avec ce statut.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {dialogOpen && (
        <SubscriberDialog
          key={editing?.id ?? "new"}
          subscriber={editing}
          clients={clients as ClientWithCrm[]}
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </div>
  );
}
