// monthly-client-report — le 8 de chaque mois, envoie à chaque client un
// courriel « rapport du mois passé » : résumé (leads, vues, coût par lead,
// clients closés), un conseil à appliquer et un lien vers son centre client.
//
// Qui le reçoit : client actif, avec courriel, qui a fait le mois COMPLET
// (début de contrat — ou création de la fiche — au plus tard le 1er du mois)
// et qui a des chiffres ce mois-là. Sinon : rien n'est envoyé.
// Un client ne reçoit jamais deux fois le même mois (client_monthly_reports).
//
// POST {}                 → envoie le mois précédent, en arrière-plan
// POST { preview: true }  → liste qui recevrait quoi, sans rien envoyer
// POST { test: true, client?: "nom" }
//                         → envoie UN exemple à l'adresse de notification de
//                           l'agence seulement (jamais au client)
// POST { year, month }    → un mois précis (avec n'importe quel mode)
//
// Courriel : Resend, clé dans agency_settings.resend_api_key.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const APP_BASE_URL_FALLBACK = "https://echo-agency15.vercel.app";
const TIMEZONE = "America/Toronto";
const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
const nf = (n: number) => n.toLocaleString("fr-CA");
const money = (n: number) => `${n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

function previousMonth(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "numeric" }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === "year")!.value);
  const month = Number(parts.find((p) => p.type === "month")!.value);
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

interface Row { leads: number | null; views: number | null; budget: number | null; closed: number | null }
interface Tip { key: string; title: string; body: string }

// Le conseil du mois. Les conseils tirés des chiffres passent en premier ;
// sinon on alterne entre des conseils généraux selon le mois (et le client),
// pour ne pas répéter le même d'un rapport à l'autre.
function pickTip(cur: Row, prev: Row | null, month: number, offset: number): Tip {
  const leads = cur.leads ?? 0;
  const hasLeads = cur.leads != null && leads > 0;

  if (hasLeads && cur.closed != null && cur.closed > 0) {
    const rate = (cur.closed / leads) * 100;
    if (rate < 5) {
      return {
        key: "closing_rate",
        title: "Ton taux de closing",
        body: `Tu as conclu ${nf(cur.closed)} vente${cur.closed > 1 ? "s" : ""} sur ${nf(leads)} leads, soit ${rate.toFixed(1)} %. Le levier le plus rapide : rappeler chaque nouveau lead dans les 5 minutes. Plus tu attends, plus la personne a le temps de parler à quelqu'un d'autre.`,
      };
    }
  }
  if (hasLeads && prev?.leads != null && prev.leads > 0 && leads < prev.leads * 0.8) {
    const drop = Math.round((1 - leads / prev.leads) * 100);
    return {
      key: "leads_drop",
      title: "Tes leads ont ralenti",
      body: `Tu as reçu ${drop} % de leads de moins que le mois d'avant. De notre côté, on regarde tes publicités. De ton côté, écris-nous dans ton carnet d'idées les questions que tes clients te posent en ce moment : ce sont les meilleurs sujets pour tes prochaines vidéos.`,
    };
  }
  if (!hasLeads && cur.views != null && prev?.views != null && prev.views > 0 && cur.views < prev.views * 0.8) {
    return {
      key: "views_drop",
      title: "Tes vues ont ralenti",
      body: "Tes vidéos ont été moins vues que le mois d'avant. Ce qui aide le plus : répondre à chaque commentaire dans l'heure qui suit la publication, et repartager chaque vidéo en story le jour même.",
    };
  }

  const general: Tip[] = hasLeads
    ? [
        ...(cur.closed == null || cur.closed === 0
          ? [{
              key: "mark_won",
              title: "Marque tes ventes dans ton CRM",
              body: `Tu as reçu ${nf(leads)} leads, mais aucune vente n'est marquée « gagnée » dans ton CRM. Prends une minute par dossier conclu pour le marquer : c'est ce qui nous permet de savoir quelles vidéos et quelles publicités t'amènent de vrais clients.`,
            }]
          : []),
        {
          key: "crm_notes",
          title: "Plus de notes dans ton CRM",
          body: "Après chaque appel, écris deux lignes dans la fiche du lead : son projet, son délai, la prochaine étape. Dans trois semaines, c'est cette note qui te permettra de le relancer avec le bon message plutôt qu'un « je prends des nouvelles ».",
        },
        {
          key: "speed_to_lead",
          title: "Rappelle tes leads plus vite",
          body: "Un lead rappelé dans les 5 minutes se convertit beaucoup mieux qu'un lead rappelé le lendemain. Active les notifications de ton CRM sur ton téléphone et garde un texto type prêt à envoyer quand tu ne peux pas appeler.",
        },
        {
          key: "follow_up",
          title: "Relance ceux qui n'ont pas répondu",
          body: "La plupart des ventes se font après plusieurs relances. Bloque 20 minutes par semaine pour reprendre les leads du mois qui n'ont pas répondu : un appel, puis un texto, puis un courriel.",
        },
      ]
    : [
        {
          key: "share_ideas",
          title: "Nourris ton carnet d'idées",
          body: "Les vidéos qui performent le mieux partent d'une vraie question de client. Chaque fois qu'on t'en pose une bonne, note-la dans ton carnet d'idées : on en fait ta prochaine vidéo.",
        },
        {
          key: "reply_comments",
          title: "Réponds à tes commentaires",
          body: "Répondre à chaque commentaire dans l'heure qui suit la publication aide la vidéo à être montrée à plus de gens, et montre aux prospects que tu es accessible.",
        },
        {
          key: "reshare",
          title: "Repartage tes vidéos",
          body: "Chaque vidéo publiée mérite une story le jour même et un rappel quelques jours plus tard. C'est la façon la plus simple d'aller chercher plus de vues sans produire plus de contenu.",
        },
      ];
  // offset : décale la rotation d'un client à l'autre.
  return general[(month + offset) % general.length];
}

function delta(cur: number | null, prev: number | null | undefined): string {
  if (cur == null || prev == null || prev <= 0) return "";
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return "stable vs le mois d'avant";
  return `${pct > 0 ? "+" : ""}${pct} % vs le mois d'avant`;
}

function buildEmail(o: {
  firstName: string; agencyName: string; color: string; monthLabel: string; portalUrl: string;
  cur: Row; prev: Row | null; tip: Tip;
}): string {
  const { cur, prev, color } = o;
  const stats: { label: string; value: string; sub: string }[] = [];
  if (cur.leads != null) stats.push({ label: "Leads reçus", value: nf(cur.leads), sub: delta(cur.leads, prev?.leads) });
  if (cur.views != null) stats.push({ label: "Vues sur tes vidéos", value: nf(cur.views), sub: delta(cur.views, prev?.views) });
  if (cur.leads != null && cur.leads > 0 && cur.budget != null && Number(cur.budget) > 0) {
    stats.push({ label: "Coût par lead", value: money(Number(cur.budget) / cur.leads), sub: "budget pub ÷ leads" });
  }
  if (cur.closed != null && cur.closed > 0) stats.push({ label: "Clients closés", value: nf(cur.closed), sub: "selon ton CRM" });

  const statCells = stats.map((s) => `
          <td style="padding:6px;vertical-align:top;" width="${Math.floor(100 / stats.length)}%">
            <div style="border:1px solid #eef0f2;border-radius:12px;padding:16px 12px;text-align:center;">
              <p style="margin:0;font-size:26px;font-weight:800;color:#111827;">${escapeHtml(s.value)}</p>
              <p style="margin:4px 0 0;font-size:12px;font-weight:600;color:#374151;">${escapeHtml(s.label)}</p>
              ${s.sub ? `<p style="margin:2px 0 0;font-size:11px;color:#9ca3af;">${escapeHtml(s.sub)}</p>` : ""}
            </div>
          </td>`).join("");

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="max-width:600px;margin:0 auto;padding:32px 20px;">
    <div style="background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 16px rgba(0,0,0,0.06);">
      <div style="padding:24px;background:linear-gradient(135deg, ${color}, ${color}dd);color:#fff;">
        <p style="margin:0;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:1px;opacity:0.85;">Rapport mensuel · ${escapeHtml(o.agencyName)}</p>
        <p style="margin:8px 0 0;font-size:22px;font-weight:700;">Ton mois de ${escapeHtml(o.monthLabel)}</p>
      </div>
      <div style="padding:28px 24px;">
        <p style="margin:0 0 18px;color:#111827;font-size:15px;line-height:1.55;">
          Bonjour${o.firstName ? ` ${escapeHtml(o.firstName)}` : ""}, voici le résumé de ton mois de ${escapeHtml(o.monthLabel)}.
        </p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 -6px;"><tr>${statCells}
        </tr></table>
        <div style="margin-top:24px;padding:18px 20px;border-left:3px solid ${color};background:${color}0d;border-radius:8px;">
          <p style="margin:0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:${color};">Le conseil du mois</p>
          <p style="margin:6px 0 0;font-size:16px;font-weight:700;color:#111827;">${escapeHtml(o.tip.title)}</p>
          <p style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#374151;">${escapeHtml(o.tip.body)}</p>
        </div>
        <div style="margin-top:28px;text-align:center;">
          <a href="${escapeHtml(o.portalUrl)}" style="display:inline-block;padding:14px 28px;background:${color};color:#fff;text-decoration:none;border-radius:10px;font-weight:600;font-size:15px;">Voir toutes mes statistiques →</a>
        </div>
        <p style="margin:20px 0 0;color:#6b7280;font-size:13px;line-height:1.5;text-align:center;">
          Connecte-toi à ton centre client avec ton code d'accès pour voir tes chiffres mois par mois.<br/>Une question? Réponds simplement à ce courriel.
        </p>
      </div>
      <div style="padding:16px 24px;background:#fafbfc;border-top:1px solid #eef0f2;">
        <p style="margin:0;color:#9ca3af;font-size:11px;text-align:center;">${escapeHtml(o.agencyName)} · propulsé par Echo</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function sendEmail(apiKey: string, payload: Record<string, unknown>): Promise<string | null> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  return res.ok ? null : `Resend ${res.status}: ${text.slice(0, 200)}`;
}

type Mode = "send" | "preview" | "test";

async function run(opts: { year: number; month: number; mode: Mode; clientFilter?: string }) {
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: agency } = await supabase
    .from("agency_settings")
    .select("name, slug, color, resend_api_key, notification_email")
    .limit(1).maybeSingle();
  if (!agency?.resend_api_key) throw new Error("Clé Resend manquante dans agency_settings");

  const agencyName = agency.name ?? "Mon Agence";
  const color = agency.color ?? "#7c3aed";
  const appBase = Deno.env.get("APP_BASE_URL") ?? APP_BASE_URL_FALLBACK;
  const portalUrl = `${appBase}/clients/${agency.slug}`;
  const from = `${agencyName} <contact@sunafilmsmedia.com>`;
  const monthLabel = `${MONTHS_FR[opts.month - 1]} ${opts.year}`;
  const monthStart = `${opts.year}-${String(opts.month).padStart(2, "0")}-01`;
  const prevYM = opts.month === 1 ? { year: opts.year - 1, month: 12 } : { year: opts.year, month: opts.month - 1 };

  const [{ data: clients, error: cErr }, { data: rows }, { data: sent }] = await Promise.all([
    supabase.from("clients").select("id, name, email, contract_start_date, created_at").eq("status", "active").order("name"),
    supabase.from("kpi_client_month").select("client_id, year, month, leads, views, budget, closed")
      .or(`and(year.eq.${opts.year},month.eq.${opts.month}),and(year.eq.${prevYM.year},month.eq.${prevYM.month})`),
    supabase.from("client_monthly_reports").select("client_id").eq("year", opts.year).eq("month", opts.month),
  ]);
  if (cErr) throw new Error(cErr.message);

  const rowOf = (clientId: string, y: number, m: number): Row | null =>
    ((rows ?? []).find((r) => r.client_id === clientId && r.year === y && r.month === m) as Row | undefined) ?? null;
  const alreadySent = new Set((sent ?? []).map((r) => r.client_id as string));

  const results: Record<string, unknown>[] = [];
  let testDone = false;

  for (const c of clients ?? []) {
    const name = String(c.name ?? "").trim();
    if (opts.clientFilter && !name.toLowerCase().includes(opts.clientFilter.toLowerCase())) continue;

    const email = String(c.email ?? "").trim();
    const start = (c.contract_start_date as string | null) ?? String(c.created_at).slice(0, 10);
    const cur = rowOf(c.id, opts.year, opts.month);

    let skip: string | null = null;
    if (!email) skip = "pas de courriel";
    else if (start > monthStart) skip = `mois incomplet (début ${start})`;
    else if (!cur || (cur.leads == null && cur.views == null)) skip = "aucun chiffre pour ce mois";
    else if (opts.mode === "send" && alreadySent.has(c.id)) skip = "déjà envoyé";
    if (skip) { results.push({ client: name, skipped: skip }); continue; }

    const prev = rowOf(c.id, prevYM.year, prevYM.month);
    const tip = pickTip(cur!, prev, opts.month, name.length);
    const summary = { client: name, leads: cur!.leads, views: cur!.views, closed: cur!.closed, tip: tip.key };

    if (opts.mode === "preview") { results.push({ ...summary, wouldSendTo: email }); continue; }
    if (opts.mode === "test" && testDone) continue;

    const html = buildEmail({ firstName: name.split(" ")[0], agencyName, color, monthLabel, portalUrl, cur: cur!, prev, tip });
    const subject = `📊 Ton rapport de ${monthLabel}`;

    if (opts.mode === "test") {
      if (!agency.notification_email) throw new Error("Adresse de notification de l'agence manquante");
      const err = await sendEmail(agency.resend_api_key, {
        from, to: [agency.notification_email], subject: `[TEST — ${name}] ${subject}`, html,
      });
      testDone = true;
      results.push({ ...summary, testSentTo: agency.notification_email, error: err });
      continue;
    }

    // Réserve d'abord la ligne : si elle existe déjà, un autre passage s'en occupe.
    const { error: lockErr } = await supabase.from("client_monthly_reports")
      .insert({ client_id: c.id, year: opts.year, month: opts.month, sent_to: email, tip_key: tip.key });
    if (lockErr) { results.push({ client: name, skipped: "déjà envoyé" }); continue; }

    const err = await sendEmail(agency.resend_api_key, {
      from, to: [email], reply_to: "contact@sunafilmsmedia.com", subject, html,
    });
    if (err) {
      // L'envoi a échoué : on libère la ligne pour qu'un nouveau passage réessaie.
      await supabase.from("client_monthly_reports").delete()
        .eq("client_id", c.id).eq("year", opts.year).eq("month", opts.month);
      results.push({ ...summary, error: err });
    } else {
      results.push({ ...summary, sentTo: email });
    }
    await new Promise((r) => setTimeout(r, 600)); // limite Resend : 2 envois / seconde
  }

  // Récapitulatif à l'agence après un vrai envoi.
  if (opts.mode === "send" && agency.notification_email) {
    const sentList = results.filter((r) => r.sentTo);
    const failed = results.filter((r) => r.error);
    const skipped = results.filter((r) => r.skipped && r.skipped !== "déjà envoyé");
    if (sentList.length || failed.length) {
      const li = (items: Record<string, unknown>[], f: (r: Record<string, unknown>) => string) =>
        items.map((r) => `<li>${escapeHtml(f(r))}</li>`).join("");
      await sendEmail(agency.resend_api_key, {
        from, to: [agency.notification_email],
        subject: `Rapports de ${monthLabel} : ${sentList.length} envoyés${failed.length ? `, ${failed.length} en échec` : ""}`,
        html: `<div style="font-family:-apple-system,'Segoe UI',sans-serif;font-size:14px;color:#111827;line-height:1.6;">
          <p><b>${sentList.length} rapport(s) de ${escapeHtml(monthLabel)} envoyé(s).</b></p>
          <ul>${li(sentList, (r) => `${r.client} — ${r.leads ?? "—"} leads, ${r.views ?? "—"} vues`)}</ul>
          ${failed.length ? `<p><b>En échec :</b></p><ul>${li(failed, (r) => `${r.client} — ${r.error}`)}</ul>` : ""}
          ${skipped.length ? `<p><b>Non envoyés :</b></p><ul>${li(skipped, (r) => `${r.client} — ${r.skipped}`)}</ul>` : ""}
        </div>`,
      });
    }
  }

  return { ok: true, year: opts.year, month: opts.month, mode: opts.mode, results };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const fallback = previousMonth();
    const year = Number.isInteger(body?.year) ? body.year : fallback.year;
    const month = Number.isInteger(body?.month) && body.month >= 1 && body.month <= 12 ? body.month : fallback.month;
    const mode: Mode = body?.preview === true ? "preview" : body?.test === true ? "test" : "send";
    const opts = { year, month, mode, clientFilter: typeof body?.client === "string" ? body.client : undefined };

    if (mode !== "send") return json(await run(opts));
    // @ts-ignore EdgeRuntime existe dans l'environnement Supabase
    EdgeRuntime.waitUntil(
      run(opts)
        .then((r) => console.log("[monthly-client-report]", JSON.stringify(r)))
        .catch((e) => console.error("[monthly-client-report] échec", e)),
    );
    return json({ ok: true, started: true, year, month });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
