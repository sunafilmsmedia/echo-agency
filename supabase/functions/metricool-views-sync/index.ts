// metricool-views-sync — lit dans Metricool les vues du mois de chaque client
// rattaché à une marque (clients.metricool_blog_id) et les écrit dans
// kpi_client_month.views.
//
// Vues du mois = vues des vidéos PUBLIÉES pendant le mois, lues au moment de
// la synchro : Reels Instagram + vidéos TikTok + Reels Facebook. C'est la même
// méthode que la saisie manuelle qu'elle remplace.
//
// POST {}                         → mois précédent (fuseau America/Toronto),
//                                   en arrière-plan : répond tout de suite
// POST { wait: true }             → attend la fin et renvoie le détail
// POST { year, month }            → un mois précis
// POST { dryRun: true }           → calcule sans rien écrire (attend toujours)
// POST { onlyMissing: true }      → n'écrit que les clients sans vues ce mois-là
// POST { clientId }               → bouton « Mettre à jour » du centre client :
//                                   rafraîchit CE client, mois en cours + mois
//                                   précédent, attend et renvoie le détail
//
// En plus du total, le détail par réseau est gardé dans views_breakdown.
//
// Un réseau non connecté à la marque (403/400) compte pour zéro. Si aucun
// réseau ne répond, le client est sauté et sa ligne n'est pas touchée.
//
// Secret : METRICOOL_API_TOKEN.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const API = "https://app.metricool.com/api";
const USER_ID = Deno.env.get("METRICOOL_USER_ID") ?? "2396872";
const TIMEZONE = "America/Toronto";
const CONCURRENCY = 4;

// Réseau → (chemin, champ qui porte les vues d'une vidéo).
const SOURCES = [
  { key: "instagram", path: "/v2/analytics/reels/instagram", field: "views" },
  { key: "tiktok", path: "/v2/analytics/posts/tiktok", field: "viewCount" },
  { key: "facebook", path: "/v2/analytics/reels/facebook", field: "blueReelsPlayCount" },
] as const;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Mois précédent, vu de Montréal.
function previousMonth(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "numeric" })
    .formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === "year")!.value);
  const month = Number(parts.find((p) => p.type === "month")!.value);
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

async function fetchNetworkViews(
  token: string, blogId: number, source: (typeof SOURCES)[number], from: string, to: string,
): Promise<{ views: number; videos: number } | null> {
  const url = new URL(API + source.path);
  url.searchParams.set("userId", USER_ID);
  url.searchParams.set("blogId", String(blogId));
  url.searchParams.set("from", from);
  url.searchParams.set("to", to);
  url.searchParams.set("timezone", TIMEZONE);
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { headers: { "X-Mc-Auth": token } });
    if (res.ok) {
      const body = await res.json();
      const rows: Record<string, unknown>[] = Array.isArray(body?.data) ? body.data : [];
      const views = rows.reduce((sum, r) => sum + (Number(r[source.field]) || 0), 0);
      return { views: Math.round(views), videos: rows.length };
    }
    await res.body?.cancel();
    // 400/403 : réseau non connecté à cette marque — inutile de réessayer.
    if (res.status === 400 || res.status === 403 || res.status === 404) return null;
  }
  return null;
}

async function run(opts: { year: number; month: number; dryRun: boolean; onlyMissing: boolean; clientId?: string }) {
  const token = Deno.env.get("METRICOOL_API_TOKEN");
  if (!token) throw new Error("METRICOOL_API_TOKEN manquant");
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  let clientQuery = supabase
    .from("clients")
    .select("id, name, metricool_blog_id")
    .eq("status", "active")
    .not("metricool_blog_id", "is", null)
    .order("name");
  if (opts.clientId) clientQuery = clientQuery.eq("id", opts.clientId);
  const { data: clients, error } = await clientQuery;
  if (error) throw new Error(error.message);

  const mm = String(opts.month).padStart(2, "0");
  const lastDay = new Date(Date.UTC(opts.year, opts.month, 0)).getUTCDate();
  const from = `${opts.year}-${mm}-01T00:00:00`;
  const to = `${opts.year}-${mm}-${String(lastDay).padStart(2, "0")}T23:59:59`;

  const { data: existingRows } = await supabase
    .from("kpi_client_month")
    .select("client_id, views")
    .eq("year", opts.year)
    .eq("month", opts.month);
  const existing = new Map((existingRows ?? []).map((r) => [r.client_id as string, r.views as number | null]));

  const results: Record<string, unknown>[] = [];
  const queue = [...(clients ?? [])];
  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const perNetwork: Record<string, number | null> = {};
      let total = 0;
      let answered = 0;
      for (const source of SOURCES) {
        const r = await fetchNetworkViews(token, c.metricool_blog_id as number, source, from, to);
        perNetwork[source.key] = r ? r.views : null;
        if (r) { total += r.views; answered++; }
      }
      const before = existing.get(c.id) ?? null;
      if (answered === 0) {
        results.push({ client: c.name, skipped: "aucun réseau n'a répondu", before });
        continue;
      }
      if (opts.onlyMissing && before !== null) {
        results.push({ client: c.name, kept: before, metricool: total, ...perNetwork });
        continue;
      }
      if (!opts.dryRun) {
        const { error: upsertError } = await supabase
          .from("kpi_client_month")
          .upsert(
            {
              client_id: c.id, year: opts.year, month: opts.month, views: total,
              views_breakdown: perNetwork, views_synced_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { onConflict: "client_id,year,month" },
          );
        if (upsertError) {
          results.push({ client: c.name, error: upsertError.message, before });
          continue;
        }
      }
      results.push({ client: c.name, views: total, before, ...perNetwork });
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  results.sort((a, b) => String(a.client).localeCompare(String(b.client)));
  return { ok: true, year: opts.year, month: opts.month, dryRun: opts.dryRun, clients: results.length, results };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const fallback = previousMonth();
    const year = Number.isInteger(body?.year) ? body.year : fallback.year;
    const month = Number.isInteger(body?.month) && body.month >= 1 && body.month <= 12 ? body.month : fallback.month;
    // Bouton du centre client : un seul client, mois en cours puis mois précédent.
    if (typeof body?.clientId === "string" && /^[0-9a-f-]{36}$/i.test(body.clientId)) {
      const prev = previousMonth();
      const cur = prev.month === 12 ? { year: prev.year + 1, month: 1 } : { year: prev.year, month: prev.month + 1 };
      const base = { dryRun: false, onlyMissing: false, clientId: body.clientId as string };
      const [current, previous] = await Promise.all([run({ ...cur, ...base }), run({ ...prev, ...base })]);
      if (current.clients === 0) return json({ ok: false, error: "Ce client n'est rattaché à aucune marque Metricool." }, 404);
      return json({ ok: true, months: [current, previous] });
    }
    const opts = { year, month, dryRun: body?.dryRun === true, onlyMissing: body?.onlyMissing === true };
    if (body?.wait === true || opts.dryRun) return json(await run(opts));
    // Appel planifié (pg_cron) : l'appelant n'attend pas la minute que ça prend.
    // @ts-ignore EdgeRuntime existe dans l'environnement Supabase
    EdgeRuntime.waitUntil(
      run(opts)
        .then((r) => console.log("[metricool-views-sync]", JSON.stringify(r)))
        .catch((e) => console.error("[metricool-views-sync] échec", e)),
    );
    return json({ ok: true, started: true, year, month });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
