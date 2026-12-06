// fathom-closing-sync — relit les appels Fathom des ~3 derniers mois, repère
// les appels de vente, puis met à jour :
//   • revenue_metrics.closing_rate du mois courant
//   • lost_deal_reasons (top 10 des raisons de refus)
//
// Chaque enregistrement n'est classé qu'une fois (cache : fathom_call_reviews),
// donc les passages hebdomadaires ne traitent que les nouveaux appels.
//
// POST {}            → lance l'analyse en arrière-plan, répond tout de suite
// POST { wait:true } → attend la fin et renvoie le résultat (tests)
//
// Secrets : FATHOM_API_KEY, ANTHROPIC_API_KEY.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const WINDOW_DAYS = 95;
const BATCH_SIZE = 20;
const CONCURRENCY = 4;
const SUMMARY_MAX_CHARS = 3000;
const CLASSIFY_MODEL = "claude-haiku-5-5";
const AGGREGATE_MODEL = "claude-sonnet-5-5";

const CONTEXT = `Suna Films Media est une agence québécoise qui vend un forfait MENSUEL de contenu vidéo (tournage, montage, publicités), surtout à des courtiers immobiliers et hypothécaires, environ 3 000 $ à 5 000 $ par mois, généralement avec un engagement de 6 mois.`;

// Cas connus que les résumés d'appels ne permettent pas de deviner. À compléter
// quand un prospect est mal classé.
const KNOWN_CASES = `- « Soluto » est l'entreprise de Michael Salesse, qui est client : compte-le comme signé.
- Emma Tremblay-Bilodeau a été refusée par l'agence après son onboarding : non signée, raison « On a dit non nous-mêmes ».
- Steve Francoeur a acheté un forfait site web ponctuel : ignore-le complètement.
- Louis-Philippe (équipe de Manuel Ramos) est déjà client : ignore-le complètement.`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface FathomMeeting {
  recording_id: number;
  title?: string;
  meeting_title?: string;
  created_at: string;
  recording_start_time?: string;
  default_summary?: { markdown_formatted?: string | null } | null;
  calendar_invitees?: { name?: string | null; is_external?: boolean }[];
}

async function fetchMeetings(apiKey: string, sinceIso: string): Promise<FathomMeeting[]> {
  const all: FathomMeeting[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 60; page++) {
    const url = new URL("https://api.fathom.ai/external/v1/meetings");
    url.searchParams.set("created_after", sinceIso);
    url.searchParams.set("include_summary", "true");
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await fetch(url, { headers: { "X-Api-Key": apiKey } });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 5000));
      page--;
      continue;
    }
    if (!res.ok) throw new Error(`Fathom ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    all.push(...(data.items ?? []));
    cursor = data.next_cursor ?? null;
    if (!cursor) break;
  }
  return all;
}

// Appelle Claude avec une sortie structurée (output_config.format) : la réponse
// est un JSON valide conforme au schéma.
async function askClaude<T>(apiKey: string, model: string, effort: string, system: string, user: string, schema: Record<string, unknown>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { effort, format: { type: "json_schema", schema } },
      }),
    });
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    if (data.stop_reason === "refusal" || data.stop_reason === "max_tokens") {
      throw new Error(`Anthropic: réponse incomplète (${data.stop_reason})`);
    }
    const text = (data.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
    return JSON.parse(text) as T;
  }
  throw new Error("Anthropic: trop d'essais échoués");
}

interface Review {
  recording_id: number;
  title: string;
  call_date: string;
  is_sales_call: boolean;
  prospect: string | null;
  outcome: string | null;
  reason: string | null;
}

async function classifyBatch(anthropicKey: string, meetings: FathomMeeting[]): Promise<Review[]> {
  const blocks = meetings.map((m) => {
    const guests = (m.calendar_invitees ?? []).filter((i) => i.is_external && i.name).map((i) => i.name).join(", ");
    const summary = (m.default_summary?.markdown_formatted ?? "").slice(0, SUMMARY_MAX_CHARS) || "(pas de résumé)";
    return `### id ${m.recording_id}\nTitre : ${m.title ?? m.meeting_title ?? ""}\nDate : ${(m.recording_start_time ?? m.created_at).slice(0, 10)}\nInvités externes : ${guests || "—"}\nRésumé :\n${summary}`;
  }).join("\n\n");

  const system = `${CONTEXT}

Tu classes des enregistrements de réunions. Pour chacun, dis si c'est un APPEL DE VENTE : un appel où l'agence présente ou négocie son offre avec un prospect qui n'est pas encore client (découverte, présentation de l'offre, suivi de décision, closing).
Ne sont PAS des appels de vente : onboarding, planification de contenu avec un client existant, réunions internes, coaching, webinaires, appels sans lien avec l'agence.

Donne un objet par enregistrement :
- prospect : nom de la personne (ou de l'entreprise) rencontrée, chaîne vide si ce n'est pas un appel de vente.
- outcome : ce que le résumé montre à la fin de CET appel ; "none" si ce n'est pas un appel de vente.
- reason : en une phrase en français, pourquoi le prospect n'a pas signé ou hésite (prix, liquidités, engagement, concurrent, etc.), chaîne vide si signé ou inconnu.`;

  const { rows } = await askClaude<{ rows: { id: number; sales_call: boolean; prospect?: string | null; outcome?: string | null; reason?: string | null }[] }>(
    anthropicKey, CLASSIFY_MODEL, "low", system, blocks,
    {
      additionalProperties: false,
      type: "object",
      properties: {
        rows: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "integer" },
              sales_call: { type: "boolean" },
              prospect: { type: "string" },
              outcome: { type: "string", enum: ["signed", "declined", "pending", "none"] },
              reason: { type: "string" },
            },
            required: ["id", "sales_call", "prospect", "outcome", "reason"],
            additionalProperties: false,
          },
        },
      },
      required: ["rows"],
    },
  );
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  return meetings.map((m) => {
    const r = byId.get(m.recording_id);
    return {
      recording_id: m.recording_id,
      title: m.title ?? m.meeting_title ?? "",
      call_date: m.recording_start_time ?? m.created_at,
      is_sales_call: !!r?.sales_call,
      prospect: r?.sales_call ? (r.prospect || null) : null,
      outcome: r?.sales_call && r.outcome !== "none" ? (r.outcome || null) : null,
      reason: r?.sales_call ? (r.reason || null) : null,
    };
  });
}

interface Aggregate {
  prospects: { name: string; signed: boolean }[];
  reasons: { label: string; count: number; detail: string; examples: string }[];
}

async function aggregate(anthropicKey: string, sales: Review[], clientNames: string[], knownLabels: string[]): Promise<Aggregate> {
  const lines = sales
    .sort((a, b) => a.call_date.localeCompare(b.call_date))
    .map((s) => `${s.call_date.slice(0, 10)} | ${s.prospect ?? "?"} | ${s.outcome ?? "?"} | ${s.reason ?? ""}`)
    .join("\n");

  const system = `${CONTEXT}

Tu reçois la liste des appels de vente (date | prospect | issue de l'appel | raison) et la liste officielle des clients de l'agence.

1. Regroupe les appels par prospect (une même personne peut avoir plusieurs appels, les noms peuvent varier légèrement).
2. Un prospect est SIGNÉ seulement s'il figure sur la liste officielle des clients. La correspondance est souple : prénom seul, variante d'orthographe, ou nom d'entreprise proche du domaine du courriel du client. Si un appel dit « signé » et que tu ne trouves vraiment aucun client correspondant, compte la personne comme non signée avec la raison « On a dit non nous-mêmes ».
3. Ignore les personnes qui n'ont acheté qu'un produit ponctuel (site web, etc.) : elles ne sont pas des prospects de l'offre mensuelle.
4. Classe chaque prospect NON signé dans UNE seule raison principale, puis donne les 10 raisons les plus fréquentes.
   Réutilise ces libellés quand ils conviennent : ${knownLabels.join(" ; ") || "(aucun)"}.
   Un prospect sans objection claire dont le suivi n'a pas eu lieu va dans « Suivi prévu, plus de nouvelles ».

CAS CONNUS (ils priment sur le reste) :
${KNOWN_CASES}

Donne « prospects » (tous les prospects, signés ou non) et « reasons ».
- reasons : au plus 10, triées par count décroissant ; detail = une phrase en français ; examples = noms des prospects séparés par des virgules.`;

  const user = `LISTE OFFICIELLE DES CLIENTS :\n${clientNames.join(", ")}\n\nAPPELS DE VENTE :\n${lines}`;
  return await askClaude<Aggregate>(anthropicKey, AGGREGATE_MODEL, "medium", system, user, {
    type: "object",
    additionalProperties: false,
    properties: {
      prospects: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string" }, signed: { type: "boolean" } },
          required: ["name", "signed"],
          additionalProperties: false,
        },
      },
      reasons: {
        type: "array",
        items: {
          type: "object",
          properties: {
            label: { type: "string" },
            count: { type: "integer" },
            detail: { type: "string" },
            examples: { type: "string" },
          },
          required: ["label", "count", "detail", "examples"],
          additionalProperties: false,
        },
      },
    },
    required: ["prospects", "reasons"],
  });
}

function fmtDay(d: Date) {
  return d.toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Toronto" });
}

async function runSync() {
  const fathomKey = Deno.env.get("FATHOM_API_KEY");
  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!fathomKey || !anthropicKey) throw new Error("FATHOM_API_KEY ou ANTHROPIC_API_KEY manquant");
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const now = new Date();
  const since = new Date(now.getTime() - WINDOW_DAYS * 86400000);
  const meetings = await fetchMeetings(fathomKey, since.toISOString());

  // 1. Classer seulement les enregistrements jamais vus.
  const { data: cached, error: cacheErr } = await supabase
    .from("fathom_call_reviews").select("*").gte("call_date", since.toISOString());
  if (cacheErr) throw cacheErr;
  const known = new Set((cached ?? []).map((r) => Number(r.recording_id)));
  const fresh = meetings.filter((m) => !known.has(m.recording_id));

  const batches: FathomMeeting[][] = [];
  for (let i = 0; i < fresh.length; i += BATCH_SIZE) batches.push(fresh.slice(i, i + BATCH_SIZE));
  const newReviews: Review[] = [];
  for (let i = 0; i < batches.length; i += CONCURRENCY) {
    // Un lot qui échoue est sauté : ses appels seront repris au prochain passage.
    const results = await Promise.all(batches.slice(i, i + CONCURRENCY).map((b) =>
      classifyBatch(anthropicKey, b).catch((e) => { console.error("lot ignoré", e); return [] as Review[]; })));
    const done = results.flat();
    if (done.length > 0) {
      const { error } = await supabase.from("fathom_call_reviews").upsert(done);
      if (error) throw error;
      newReviews.push(...done);
    }
  }

  // 2. Agréger tous les appels de vente de la fenêtre.
  const all: Review[] = [...((cached ?? []) as Review[]), ...newReviews];
  const sales = all.filter((r) => r.is_sales_call);
  if (sales.length === 0) return { meetings: meetings.length, classified: newReviews.length, sales: 0, note: "aucun appel de vente" };

  const { data: clients } = await supabase.from("clients").select("name,email,status").neq("status", "pipeline");
  const { data: oldReasons } = await supabase.from("lost_deal_reasons").select("id,label");
  const agg = await aggregate(
    anthropicKey,
    sales,
    (clients ?? []).map((c) => {
      const domain = (c.email ?? "").split("@")[1];
      return domain && !/gmail|hotmail|outlook|yahoo|icloud|live\./.test(domain) ? `${c.name} (${domain})` : c.name;
    }),
    (oldReasons ?? []).map((r) => r.label),
  );

  const total = agg.prospects.length;
  const signed = agg.prospects.filter((p) => p.signed).length;
  if (total === 0) throw new Error("Agrégation vide");
  const closingRate = Math.round((signed / total) * 100);

  // 3. Écrire le taux de closing du mois courant (heure de Montréal).
  const ym = now.toLocaleDateString("en-CA", { timeZone: "America/Toronto" }).slice(0, 7);
  await supabase.from("revenue_metrics").update({ closing_rate: closingRate }).eq("period_start", `${ym}-01`);

  // 4. Remplacer le top 10 des raisons.
  const periodLabel = `${fmtDay(since)} au ${fmtDay(now)}`;
  const rows = agg.reasons.slice(0, 10).map((r, i) => ({
    position: i + 1,
    label: r.label,
    count: r.count,
    detail: r.detail,
    examples: r.examples,
    period_label: periodLabel,
    total_lost: total - signed,
    total_prospects: total,
    synced_at: now.toISOString(),
  }));
  if (rows.length > 0) {
    const { error: insErr } = await supabase.from("lost_deal_reasons").insert(rows);
    if (insErr) throw insErr;
    const oldIds = (oldReasons ?? []).map((r) => r.id);
    if (oldIds.length > 0) await supabase.from("lost_deal_reasons").delete().in("id", oldIds);
  }

  return { meetings: meetings.length, classified: newReviews.length, sales: sales.length, prospects: total, signed, closingRate };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  let wait = false;
  try {
    const body = await req.json();
    wait = !!body?.wait;
  } catch { /* corps vide */ }

  if (wait) {
    try {
      return json({ ok: true, ...(await runSync()) });
    } catch (e) {
      console.error("fathom-closing-sync", e);
      return json({ ok: false, error: String((e as Error).message ?? e) }, 500);
    }
  }

  // @ts-ignore EdgeRuntime existe dans l'environnement Supabase
  EdgeRuntime.waitUntil(
    runSync()
      .then((r) => console.log("fathom-closing-sync terminé", JSON.stringify(r)))
      .catch((e) => console.error("fathom-closing-sync échec", e)),
  );
  return json({ ok: true, started: true });
});
