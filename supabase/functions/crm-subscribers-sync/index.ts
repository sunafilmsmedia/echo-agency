// crm-subscribers-sync — ajoute et met à jour tout seul les abonnés CRM d'Echo
// (table crm_subscribers) à partir du compte agence Go High Level.
//
// Qui compte comme abonné CRM : un sous-compte qui a un abonnement SaaS dans
// GHL (un forfait ou un statut d'abonnement). Un sous-compte dont le mode SaaS
// est activé ou en préparation SANS forfait n'est pas ajouté : c'est un client
// d'agence dont le CRM est inclus, ou le sous-compte de l'agence elle-même.
//
// Règles d'écriture :
//   - nouveau sous-compte abonné  → une ligne est créée
//   - ligne déjà là               → seuls le statut et le prix venant de GHL sont
//                                   mis à jour (jamais le nom, les notes, etc.)
//   - sans forfait connu          → prix à 0 : aucun montant n'est inventé
//
// Courriel d'accès : chaque abonné nouvellement créé par la synchronisation
// reçoit son code et le lien vers son centre client (page /abonne), s'il a un
// courriel et qu'il n'est pas déjà client d'agence (ceux-là ont déjà leur
// espace client). Un seul envoi automatique par abonné (access_sent_at).
//
// Les abonnés CRM reçoivent ce courriel aux couleurs d'Echo (vert et noir), pas
// à celles de l'agence. Secrets facultatifs : ECHO_RESEND_API_KEY (clé Resend
// propre à Echo) et ECHO_FROM_EMAIL (adresse d'envoi). Sans eux, l'envoi passe
// par la clé et l'adresse de l'agence.
//
// POST {}                → synchronise et renvoie le détail
// POST { dryRun: true }  → calcule sans rien écrire ni envoyer
// POST { action: "send_access", subscriber_id }
//                        → (r)envoie le courriel d'accès à un abonné
// POST { action: "test_email" }
//                        → envoie un exemple du courriel à l'adresse de
//                          notification de l'agence (aucun abonné touché)
//
// Appelable par la tâche planifiée (en-tête x-cron-secret, vérifié dans la base)
// ou par le propriétaire d'Echo.
// Secret : GHL_AGENCY_TOKEN (clé d'intégration privée du compte agence).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const API = "https://services.leadconnectorhq.com";
const CONCURRENCY = 5;

const AGENCY_CC = "sunafilmsmedia@gmail.com";
const APP_BASE_URL_FALLBACK = "https://echo.sunafilmsmedia.com";
const AGENCY_FROM_EMAIL = "contact@sunafilmsmedia.com";
// Identité Echo pour les abonnés CRM.
const ECHO = { name: "Echo", sender: "Echo - Ton CRM", green: "#00C853", black: "#0A0A0A", offWhite: "#F5F5F0" };

type Status = "essai" | "actif" | "en_pause" | "annule" | "installation";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function generateAccessCode(): string {
  // Même alphabet que les codes des clients d'agence (sans O/0 ni I/1).
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

function accessEmailHtml(o: { firstName: string; code: string; url: string }) {
  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:${ECHO.offWhite};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="max-width:560px;margin:0 auto;padding:32px 20px;">
    <div style="background:${ECHO.black};border-radius:16px;overflow:hidden;">
      <div style="padding:28px 24px 8px;">
        <p style="margin:0;font-size:20px;font-weight:800;letter-spacing:-0.5px;color:#ffffff;">echo<span style="color:${ECHO.green};">.</span></p>
        <p style="margin:22px 0 0;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:1.5px;color:${ECHO.green};">Centre client</p>
        <p style="margin:8px 0 0;font-size:24px;font-weight:700;color:#ffffff;">Bienvenue${o.firstName ? `, ${escapeHtml(o.firstName)}` : ""}</p>
      </div>
      <div style="padding:16px 24px 28px;">
        <p style="margin:0 0 16px;color:#d4d4d0;font-size:15px;line-height:1.55;">
          Ton centre client est prêt et il est relié à ton CRM. Voici ton code d'accès personnel&nbsp;:
        </p>
        <div style="margin:20px 0;padding:20px;text-align:center;border:1px solid ${ECHO.green};border-radius:12px;background:#111111;">
          <p style="margin:0 0 6px;font-size:11px;color:#9a9a95;text-transform:uppercase;letter-spacing:1.5px;font-weight:600;">Ton code d'accès</p>
          <p style="margin:0;font-family:'Menlo','Monaco',monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:${ECHO.green};">${escapeHtml(o.code)}</p>
        </div>
        <div style="margin-top:24px;text-align:center;">
          <a href="${escapeHtml(o.url)}"
             style="display:inline-block;padding:14px 28px;background:${ECHO.green};color:${ECHO.black};text-decoration:none;border-radius:999px;font-weight:700;font-size:15px;">
            Ouvrir mon centre client →
          </a>
        </div>
        <p style="margin:24px 0 0;color:#9a9a95;font-size:13px;line-height:1.5;">
          Garde ce code en sûreté, c'est ta clé personnelle. Si tu as des questions, réponds simplement à ce courriel.
        </p>
      </div>
      <div style="padding:14px 24px;border-top:1px solid #1f1f1f;">
        <p style="margin:0;color:#6b6b66;font-size:11px;text-align:center;">Echo - Ton CRM</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

// Envoie (ou renvoie) le courriel d'accès d'un abonné. Crée son code au besoin.
// `testTo` : envoie un exemple à cette adresse, sans toucher à aucun abonné.
// deno-lint-ignore no-explicit-any
async function sendAccessEmail(supabase: any, subscriberId: string | null, testTo?: string) {
  const { data: agency } = await supabase
    .from("agency_settings").select("resend_api_key").limit(1).maybeSingle();
  // Clé et adresse propres à Echo si elles existent, sinon celles de l'agence.
  const resendKey = Deno.env.get("ECHO_RESEND_API_KEY") || agency?.resend_api_key;
  const fromEmail = Deno.env.get("ECHO_FROM_EMAIL") || AGENCY_FROM_EMAIL;
  if (!resendKey) return { ok: false, reason: "Clé Resend manquante." };

  let sub: { id: string; name: string; email: string | null; access_code: string | null } | null = null;
  let to = testTo ?? "";
  let code = "ABC234";
  if (!testTo) {
    const { data } = await supabase
      .from("crm_subscribers").select("id, name, email, access_code").eq("id", subscriberId).maybeSingle();
    sub = data;
    if (!sub) return { ok: false, reason: "Abonné introuvable." };
    to = (sub.email ?? "").trim();
    if (!to) return { ok: false, reason: "Cet abonné n'a pas de courriel." };

    code = sub.access_code ?? "";
    for (let i = 0; i < 6 && !code; i++) {
      const attempt = generateAccessCode();
      // Un code ne doit exister ni chez les abonnés CRM ni chez les clients d'agence.
      const { data: taken } = await supabase.from("client_portal_codes").select("id").eq("access_code", attempt).maybeSingle();
      if (taken) continue;
      const { error } = await supabase.from("crm_subscribers").update({ access_code: attempt }).eq("id", sub.id);
      if (!error) code = attempt;
      else if (error.code !== "23505") return { ok: false, reason: error.message };
    }
    if (!code) return { ok: false, reason: "Impossible de créer un code d'accès unique." };
  }

  const base = Deno.env.get("APP_BASE_URL") ?? APP_BASE_URL_FALLBACK;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${ECHO.sender} <${fromEmail}>`,
      to: [to],
      ...(testTo ? {} : { cc: [AGENCY_CC] }),
      subject: `${testTo ? "[EXEMPLE] " : ""}Ton centre client ${ECHO.name} est prêt`,
      html: accessEmailHtml({
        firstName: testTo ? "Prénom" : (sub!.name ?? "").trim().split(/\s+/)[0] ?? "",
        code,
        url: `${base}/abonne?code=${code}`,
      }),
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    return { ok: false, reason: `Resend ${res.status} : ${text.slice(0, 200)}` };
  }
  if (!testTo) {
    await supabase.from("crm_subscribers").update({ access_sent_at: new Date().toISOString() }).eq("id", sub!.id);
  }
  return { ok: true, to };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function ghl(path: string, token: string, version = "2021-07-28") {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Version: version, Accept: "application/json" },
    });
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`GHL ${res.status} sur ${path.split("?")[0]} : ${body?.message ?? "erreur"}`);
    return body;
  }
  throw new Error(`GHL ne répond pas sur ${path.split("?")[0]}`);
}

// Statut d'abonnement GHL (calqué sur Stripe) → statut dans Echo.
function mapStatus(subscriptionStatus: string | null, saasMode: string | null): Status {
  const s = (subscriptionStatus ?? "").toLowerCase();
  if (s === "trialing" || s === "trial") return "essai";
  if (s === "active") return "actif";
  if (s === "canceled" || s === "cancelled" || s === "incomplete_expired") return "annule";
  if (s) return "en_pause"; // past_due, unpaid, paused, incomplete…
  return saasMode === "setup_pending" ? "installation" : "actif";
}

function roleOf(authHeader: string): string | null {
  try {
    const payload = authHeader.replace(/^Bearer\s+/i, "").split(".")[1];
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).role ?? null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = Deno.env.get("SUPABASE_URL")!;
  const authHeader = req.headers.get("Authorization") ?? "";

  // Tâche planifiée (secret gardé dans la base) ou propriétaire d'Echo seulement.
  const cronSecret = req.headers.get("x-cron-secret") ?? "";
  let fromCron = false;
  if (cronSecret) {
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data } = await admin.rpc("check_cron_secret", { p_name: "crm-subscribers-sync", p_secret: cronSecret });
    fromCron = data === true;
  }
  if (!fromCron && roleOf(authHeader) !== "service_role") {
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: isOwner } = await asUser.rpc("is_echo_owner");
    if (isOwner !== true) return json({ error: "Réservé au propriétaire d'Echo." }, 403);
  }

  const token = Deno.env.get("GHL_AGENCY_TOKEN");
  if (!token) return json({ error: "Secret GHL_AGENCY_TOKEN manquant." }, 500);

  const { dryRun = false, action = null, subscriber_id = null } = await req.json().catch(() => ({}));
  const supabase = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Courriel d'accès à la demande (bouton dans Echo) ou exemple de test.
  if (action === "send_access" || action === "test_email") {
    try {
      let testTo: string | undefined;
      if (action === "test_email") {
        const { data: a } = await supabase.from("agency_settings").select("notification_email").limit(1).maybeSingle();
        testTo = (a?.notification_email ?? "").trim() || AGENCY_CC;
      }
      const r = await sendAccessEmail(supabase, subscriber_id, testTo);
      return json(r, r.ok ? 200 : 400);
    } catch (e) {
      return json({ ok: false, reason: (e as Error).message }, 500);
    }
  }

  try {
    const [{ data: clients, error: cErr }, { data: existing, error: sErr }] = await Promise.all([
      supabase.from("clients").select("id, ghl_location_id").not("ghl_location_id", "is", null),
      supabase.from("crm_subscribers").select("id, ghl_location_id, status, monthly_price, cancelled_at"),
    ]);
    if (cErr) throw cErr;
    if (sErr) throw sErr;

    // L'identifiant du compte agence se lit sur n'importe quel sous-compte connu.
    let companyId = Deno.env.get("GHL_COMPANY_ID") ?? "";
    if (!companyId) {
      const known = clients?.[0]?.ghl_location_id ?? existing?.find((e) => e.ghl_location_id)?.ghl_location_id;
      if (!known) return json({ error: "Aucun sous-compte connu pour trouver le compte agence (secret GHL_COMPANY_ID)." }, 500);
      const one = await ghl(`/locations/${known}`, token);
      companyId = (one.location ?? one).companyId;
    }

    // Tous les sous-comptes de l'agence.
    const locations: any[] = [];
    for (let skip = 0; skip < 2000; skip += 100) {
      const page = await ghl(`/locations/search?companyId=${companyId}&limit=100&skip=${skip}`, token);
      const rows = page.locations ?? [];
      locations.push(...rows);
      if (rows.length < 100) break;
    }

    // Prix mensuel de chaque prix de forfait (un prix annuel est ramené au mois).
    const monthlyByPriceId = new Map<string, number>();
    const firstMonthlyByPlanId = new Map<string, number>();
    try {
      const plans = await ghl(`/saas/agency-plans/${companyId}`, token, "2021-04-15");
      for (const plan of (Array.isArray(plans.data) ? plans.data : plans.data?.plans ?? [])) {
        for (const price of plan.prices ?? []) {
          const dollars = Number(price.amount) / 100;
          if (!Number.isFinite(dollars)) continue;
          const monthly = price.billingInterval === "year" ? Math.round((dollars / 12) * 100) / 100 : dollars;
          monthlyByPriceId.set(price.id, monthly);
          if (price.billingInterval === "month" && !firstMonthlyByPlanId.has(plan.planId)) firstMonthlyByPlanId.set(plan.planId, monthly);
        }
      }
    } catch (_e) {
      // Sans la liste des forfaits, on synchronise quand même (prix à 0 pour les nouveaux).
    }

    const clientByLocation = new Map((clients ?? []).map((c) => [c.ghl_location_id as string, c.id as string]));
    const rowByLocation = new Map((existing ?? []).filter((e) => e.ghl_location_id).map((e) => [e.ghl_location_id as string, e]));

    const added: string[] = [];
    const emailed: string[] = [];
    const notEmailed: string[] = [];
    const updated: string[] = [];
    const errors: string[] = [];
    let includedWithAgency = 0;
    const today = new Date().toISOString().slice(0, 10);

    const queue = [...locations];
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      for (let loc = queue.shift(); loc; loc = queue.shift()) {
        try {
          const res = await ghl(`/saas/get-saas-subscription/${loc.id}?companyId=${companyId}`, token, "2021-04-15");
          const sub = res.data ?? {};
          const hasPlan = !!(sub.subscriptionStatus || sub.saasPlanId || sub.priceId);
          if (!hasPlan) {
            if (sub.saasMode === "activated") includedWithAgency++;
            continue;
          }

          const status = mapStatus(sub.subscriptionStatus ?? null, sub.saasMode ?? null);
          const planPrice = monthlyByPriceId.get(sub.priceId) ?? firstMonthlyByPlanId.get(sub.saasPlanId) ?? null;
          const row = rowByLocation.get(loc.id);

          if (!row) {
            added.push(loc.name ?? loc.id);
            if (dryRun) continue;
            const linkedClient = clientByLocation.get(loc.id) ?? null;
            const { data: created, error } = await supabase.from("crm_subscribers").insert([{
              name: loc.name ?? "Sous-compte sans nom",
              email: loc.email ?? null,
              phone: loc.phone ?? null,
              client_id: clientByLocation.get(loc.id) ?? null,
              ghl_location_id: loc.id,
              status,
              monthly_price: planPrice ?? 0,
              started_at: typeof loc.dateAdded === "string" ? loc.dateAdded.slice(0, 10) : today,
              cancelled_at: status === "annule" ? today : null,
            }]).select("id").single();
            if (error) throw error;
            // Courriel d'accès automatique (sauf abonnement déjà annulé ou client d'agence).
            if (status !== "annule" && !linkedClient) {
              const mail = await sendAccessEmail(supabase, created.id);
              if (mail.ok) emailed.push(loc.name ?? loc.id);
              else notEmailed.push(`${loc.name ?? loc.id} : ${mail.reason}`);
            }
            continue;
          }

          // Ligne existante : on ne suit GHL que s'il donne une vraie information.
          const patch: Record<string, unknown> = {};
          if (sub.subscriptionStatus && row.status !== status) {
            patch.status = status;
            patch.cancelled_at = status === "annule" ? (row.cancelled_at ?? today) : null;
          }
          if (planPrice != null && Number(row.monthly_price) !== planPrice) patch.monthly_price = planPrice;
          if (Object.keys(patch).length > 0) {
            updated.push(loc.name ?? loc.id);
            if (dryRun) continue;
            const { error } = await supabase.from("crm_subscribers")
              .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", row.id);
            if (error) throw error;
          }
        } catch (e) {
          errors.push(`${loc.name ?? loc.id} : ${(e as Error).message}`);
        }
      }
    }));

    return json({
      ok: errors.length === 0,
      dryRun,
      subAccounts: locations.length,
      added,
      emailed,
      notEmailed,
      updated,
      includedWithAgency,
      errors,
    });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});
