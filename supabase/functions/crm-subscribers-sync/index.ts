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
// POST {}                → synchronise et renvoie le détail
// POST { dryRun: true }  → calcule sans rien écrire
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

type Status = "essai" | "actif" | "en_pause" | "annule" | "installation";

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

  const { dryRun = false } = await req.json().catch(() => ({}));
  const supabase = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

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
            const { error } = await supabase.from("crm_subscribers").insert([{
              name: loc.name ?? "Sous-compte sans nom",
              email: loc.email ?? null,
              phone: loc.phone ?? null,
              client_id: clientByLocation.get(loc.id) ?? null,
              ghl_location_id: loc.id,
              status,
              monthly_price: planPrice ?? 0,
              started_at: typeof loc.dateAdded === "string" ? loc.dateAdded.slice(0, 10) : today,
              cancelled_at: status === "annule" ? today : null,
            }]);
            if (error) throw error;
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
      updated,
      includedWithAgency,
      errors,
    });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});
