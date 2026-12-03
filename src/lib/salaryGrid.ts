/**
 * PROGRESSION SALARIALE — SUNA FILMS MEDIA
 * Logique de révision sur 36 mois : grille + KPI + croissance de l'entreprise.
 * Source des grilles : Cerveau SFM, docs 03 (marketing) et 04 (montage), v. 2026-10-19.
 * ⚠ PROPOSITION = pas encore validé par René/Josué (grille vidéaste, N6, paliers de croissance).
 *
 * Les 5 règles :
 *  1. Révision aux 6 mois depuis l'entrée dans l'échelon actuel.
 *  2. Piste « niveau » (marketing, vidéaste) : on monte si le temps minimum dans le niveau est fait
 *     ET que la personne fait déjà le niveau suivant depuis 3 mois (KPI).
 *  3. Piste « ancienneté » (montage) : on monte au palier suivant si l'ancienneté est atteinte
 *     ET que les standards ont été tenus. Sinon, la révision est reportée de 3 mois.
 *  4. Croissance SFM : un % s'ajoute à la grille selon le MRR au moment de la révision.
 *     Une fois acquis, il ne redescend jamais (même si le MRR baisse).
 *  5. Un salaire ne baisse jamais : nouveau salaire = max(salaire actuel, grille × (1 + % croissance)).
 */

export type Piste = "marketing" | "montage" | "videaste";
export type Mode = "niveau" | "anciennete";

interface Echelon {
  id: number;          // niveau (1-6) ou palier en mois (0, 6, 12…)
  titre: string;
  annuel: number;      // salaire brut annuel de la grille, $
  minMois?: number;    // mode « niveau » : temps minimum dans le niveau avant de monter
  bandes?: number[];   // progression à l'intérieur du niveau (salaires), 1 bande max par année
}

const H = 2080; // 40 h × 52 sem.

export const GRILLES: Record<Piste, { mode: Mode; echelons: Echelon[] }> = {
  marketing: {
    mode: "niveau",
    echelons: [
      { id: 1, titre: "Assistante marketing",      annuel: 22 * H, minMois: 3 },
      { id: 2, titre: "Coordonnatrice junior",     annuel: 25 * H, minMois: 3 },
      { id: 3, titre: "Coordonnatrice marketing",  annuel: 28 * H, minMois: 3 },
      { id: 4, titre: "Stratège marketing",        annuel: 32 * H, minMois: 6 },
      { id: 5, titre: "Stratège marketing senior", annuel: 36 * H, minMois: 12 },
      { id: 6, titre: "Gestionnaire marketing",    annuel: 41 * H }, // ⚠ PROPOSITION (+ bonus de profit)
    ],
  },
  montage: {
    mode: "anciennete",
    echelons: [
      { id: 0,  titre: "Départ",   annuel: 47840 },
      { id: 6,  titre: "6 mois",   annuel: 50515 },
      { id: 12, titre: "12 mois",  annuel: 52704 },
      { id: 18, titre: "18 mois",  annuel: 54771 },
      { id: 24, titre: "24 mois",  annuel: 56717 },
      { id: 30, titre: "30 mois",  annuel: 58419 },
      { id: 36, titre: "36 mois",  annuel: 60000 }, // plafond : au-delà = changement de rôle
    ],
  },
  // Grille vidéaste (6 paliers) — proposition René, 2026-12-03.
  // Palier 6 = fourchette 85-95 k$ : on y avance par bandes, pas d'un coup.
  // Palier 5 : bande intermédiaire à 78 k$ pour un senior qui performe sans encore faire le palier 6.
  videaste: {
    mode: "niveau",
    echelons: [
      { id: 1, titre: "Assistant vidéaste",      annuel: 45760, minMois: 3 },
      { id: 2, titre: "Vidéaste junior",         annuel: 52000, minMois: 6 },
      { id: 3, titre: "Vidéaste autonome",       annuel: 58240, minMois: 6 },
      { id: 4, titre: "Vidéaste confirmé",       annuel: 64480, minMois: 6 },
      { id: 5, titre: "Vidéaste senior",         annuel: 72000, minMois: 12, bandes: [72000, 78000] },
      { id: 6, titre: "Directeur créatif vidéo", annuel: 85000,              bandes: [85000, 95000] },
    ],
  },
};

// ⚠ PROPOSITION — % ajouté à la grille selon le MRR au moment de la révision.
export const PALIERS_CROISSANCE = [
  { mrrMin: 0,      pct: 0 },
  { mrrMin: 100000, pct: 0.02 },
  { mrrMin: 125000, pct: 0.04 },
  { mrrMin: 150000, pct: 0.06 },
];

export const MOIS_ENTRE_REVISIONS = 6;
export const MOIS_REPORT = 3;
export const MOIS_KPI_NIVEAU_SUIVANT = 3;
export const MOIS_ENTRE_BANDES = 12;

export interface Employe {
  id: string;
  nom: string;
  piste: Piste;
  echelon: number;            // niveau ou palier actuel
  salaireAnnuel: number;      // ce qui est payé aujourd'hui
  dateEntree: string;         // AAAA-MM-JJ (pour l'ancienneté)
  dateEchelon: string;        // AAAA-MM-JJ, entrée dans l'échelon actuel
  derniereRevision?: string;  // AAAA-MM-JJ, dernière révision faite (même sans promotion)
  bande?: number;             // index de la bande dans le niveau (0 = première), si le niveau en a
  dateBande?: string;         // AAAA-MM-JJ, dernière montée de bande
  ajustementAcquis: number;   // % de croissance déjà acquis (0 au départ)
  revisionReporteeAu?: string; // AAAA-MM-JJ si la dernière révision a été reportée
}

export interface KPI {
  // Piste « niveau » : nombre de mois consécutifs où la personne fait déjà le niveau suivant
  moisAuNiveauSuivant?: number;
  // Standards du niveau actuel tenus sur la période (délais, qualité, volume).
  // Piste « ancienneté » : condition du palier. Niveaux à bandes : condition pour monter de bande.
  standardsTenus?: boolean;
}

export interface Decision {
  nom: string;
  statut: "pas_encore" | "promotion" | "bande" | "maintien" | "report" | "plafond";
  echelonActuel: number;
  nouvelEchelon: number;
  nouvelleBande: number;
  titre: string;
  salaireActuel: number;
  nouveauSalaire: number;
  hausse: number;
  ajustementAcquis: number;
  prochaineRevision: string;
  raison: string;
}

// ---------- utilitaires ----------
const d = (s: string) => new Date(s + "T12:00:00");
const iso = (x: Date) => x.toISOString().slice(0, 10);
const ajouterMois = (s: string, n: number) => { const x = d(s); x.setMonth(x.getMonth() + n); return iso(x); };
const moisEntre = (a: string, b: string) => {
  const x = d(a), y = d(b);
  let m = (y.getFullYear() - x.getFullYear()) * 12 + (y.getMonth() - x.getMonth());
  if (y.getDate() < x.getDate()) m--;
  return m;
};

export function pctCroissance(mrr: number): number {
  const eligibles = PALIERS_CROISSANCE.filter(p => mrr >= p.mrrMin);
  return eligibles[eligibles.length - 1].pct;
}

export function dateProchaineRevision(e: Employe): string {
  return e.revisionReporteeAu ?? ajouterMois(e.derniereRevision ?? e.dateEchelon, MOIS_ENTRE_REVISIONS);
}

// ---------- la logique ----------
export function evaluerRevision(e: Employe, kpi: KPI, mrr: number, aujourdhui: string): Decision {
  const grille = GRILLES[e.piste];
  const i = grille.echelons.findIndex(x => x.id === e.echelon);
  if (i < 0) throw new Error(`${e.nom} : échelon ${e.echelon} absent de la grille ${e.piste}`);
  const actuel = grille.echelons[i];
  const suivant = grille.echelons[i + 1];
  const dateRev = dateProchaineRevision(e);

  const base = {
    nom: e.nom, echelonActuel: e.echelon, salaireActuel: e.salaireAnnuel,
  };

  if (aujourdhui < dateRev) {
    return { ...base, statut: "pas_encore", nouvelEchelon: e.echelon, nouvelleBande: e.bande ?? 0, titre: actuel.titre,
      nouveauSalaire: e.salaireAnnuel, hausse: 0, ajustementAcquis: e.ajustementAcquis,
      prochaineRevision: dateRev, raison: `Prochaine révision le ${dateRev}` };
  }

  // Règle 4 : % de croissance acquis (ne redescend jamais)
  const pct = Math.max(e.ajustementAcquis, pctCroissance(mrr));

  let cible = actuel;
  let statut: Decision["statut"] = "maintien";
  let raison = "";

  let bande = e.bande ?? 0;
  const peutMonterDeBande = () =>
    !!actuel.bandes && bande < actuel.bandes.length - 1 && !!kpi.standardsTenus &&
    moisEntre(e.dateBande ?? e.dateEchelon, aujourdhui) >= MOIS_ENTRE_BANDES;

  if (!suivant && peutMonterDeBande()) {
    bande++; statut = "bande";
    raison = `Standards tenus — bande ${bande + 1}/${actuel.bandes!.length} du niveau ${actuel.id}`;
  } else if (!suivant) {
    statut = "plafond";
    raison = "Plafond de la grille — prochaine étape = changement de rôle";
  } else if (grille.mode === "anciennete") {
    const anciennete = moisEntre(e.dateEntree, aujourdhui);
    if (anciennete >= suivant.id && kpi.standardsTenus) {
      cible = suivant; statut = "promotion";
      raison = `${anciennete} mois d'ancienneté + standards tenus`;
    } else if (!kpi.standardsTenus) {
      statut = "report";
      raison = `Standards non tenus — révision reportée de ${MOIS_REPORT} mois`;
    } else {
      raison = `Ancienneté ${anciennete} mois < ${suivant.id} mois requis`;
    }
  } else {
    const moisDansNiveau = moisEntre(e.dateEchelon, aujourdhui);
    const okTemps = moisDansNiveau >= (actuel.minMois ?? 0);
    const okKpi = (kpi.moisAuNiveauSuivant ?? 0) >= MOIS_KPI_NIVEAU_SUIVANT;
    if (okTemps && okKpi) {
      cible = suivant; statut = "promotion"; bande = 0;
      raison = `Fait le niveau ${suivant.id} depuis ${kpi.moisAuNiveauSuivant} mois`;
    } else if (peutMonterDeBande()) {
      bande++; statut = "bande";
      raison = `Standards tenus — bande ${bande + 1}/${actuel.bandes!.length} du niveau ${actuel.id}`;
    } else {
      raison = !okTemps
        ? `${moisDansNiveau} mois dans le niveau < ${actuel.minMois} minimum`
        : `Fait le niveau suivant depuis ${kpi.moisAuNiveauSuivant ?? 0} mois (3 requis)`;
    }
  }

  // Règle 5 : jamais de baisse
  const salaireGrille = cible.bandes ? cible.bandes[cible === actuel ? bande : 0] : cible.annuel;
  const grilleAjustee = Math.round(salaireGrille * (1 + pct));
  const nouveauSalaire = Math.max(e.salaireAnnuel, grilleAjustee);

  const prochaineRevision = statut === "report"
    ? ajouterMois(aujourdhui, MOIS_REPORT)
    : ajouterMois(aujourdhui, MOIS_ENTRE_REVISIONS);

  return {
    ...base, statut, nouvelEchelon: cible.id, nouvelleBande: cible === actuel ? bande : 0, titre: cible.titre,
    nouveauSalaire, hausse: nouveauSalaire - e.salaireAnnuel,
    ajustementAcquis: pct, prochaineRevision, raison,
  };
}

/* ---------- Après chaque décision, mettre à jour la fiche :
   promotion → echelon = nouvelEchelon, salaireAnnuel = nouveauSalaire,
               dateEchelon = date de la révision, ajustementAcquis = ajustementAcquis
   promotion → aussi bande = 0, dateBande = date de la révision
   bande     → bande = nouvelleBande, dateBande = date de la révision, salaireAnnuel = nouveauSalaire,
               derniereRevision = date de la révision, ajustementAcquis = ajustementAcquis
   promotion → aussi derniereRevision = date de la révision, revisionReporteeAu = null
   maintien  → salaireAnnuel = nouveauSalaire (si le % de croissance l'a fait monter),
               derniereRevision = date de la révision, ajustementAcquis = ajustementAcquis,
               revisionReporteeAu = null (dateEchelon ne bouge pas)
   report    → revisionReporteeAu = prochaineRevision (rien d'autre ne change)
   Et ajouter une ligne d'historique : date, avant, après, salaire avant/après, raison. */
