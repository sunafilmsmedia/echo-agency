import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase, type SalaryEmployee, type SalaryRevisionHistoryRow } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Decision, Employe, Piste } from "@/lib/salaryGrid";

function toEmploye(row: SalaryEmployee): Employe {
  return {
    id: row.id,
    nom: row.nom,
    piste: row.piste,
    echelon: row.echelon,
    bande: row.bande,
    salaireAnnuel: row.salaire_annuel,
    dateEntree: row.date_entree,
    dateEchelon: row.date_echelon,
    dateBande: row.date_bande ?? undefined,
    derniereRevision: row.derniere_revision ?? undefined,
    ajustementAcquis: row.ajustement_acquis,
    revisionReporteeAu: row.revision_reportee_au ?? undefined,
  };
}

async function invalidateAll(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ["salary-employees"] });
  qc.invalidateQueries({ queryKey: ["salary-history"] });
  qc.invalidateQueries({ queryKey: ["salary-history-all"] });
}

export function useSalaryEmployees() {
  return useQuery({
    queryKey: ["salary-employees"],
    queryFn: async () => {
      const { data, error } = await supabase.from("salary_employees").select("*").order("nom");
      if (error) throw error;
      return (data as SalaryEmployee[]).map(toEmploye);
    },
  });
}

export function useCreateSalaryEmployee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { nom: string; piste: Piste; echelon: number; salaireAnnuel: number; dateEntree: string; dateEchelon: string }) => {
      const { error } = await supabase.from("salary_employees").insert([{
        nom: payload.nom,
        piste: payload.piste,
        echelon: payload.echelon,
        salaire_annuel: payload.salaireAnnuel,
        date_entree: payload.dateEntree,
        date_echelon: payload.dateEchelon,
      }]);
      if (error) throw error;
    },
    onSuccess: () => { invalidateAll(qc); toast.success("Employé ajouté"); },
    onError: () => toast.error("Erreur lors de l'ajout"),
  });
}

export function useDeleteSalaryEmployee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("salary_employees").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { invalidateAll(qc); toast.success("Employé retiré"); },
    onError: () => toast.error("Erreur lors de la suppression"),
  });
}

export function useSalaryHistory(employeeId: string | null) {
  return useQuery({
    queryKey: ["salary-history", employeeId],
    enabled: !!employeeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salary_revision_history")
        .select("*")
        .eq("employee_id", employeeId!)
        .order("date", { ascending: false });
      if (error) throw error;
      return data as SalaryRevisionHistoryRow[];
    },
  });
}

// Toutes les révisions, tous employés confondus — pour le graphique de
// progression comparé. Un seul fetch, regroupé par employé côté UI.
export function useAllSalaryHistory() {
  return useQuery({
    queryKey: ["salary-history-all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salary_revision_history")
        .select("*")
        .order("date", { ascending: true });
      if (error) throw error;
      return data as SalaryRevisionHistoryRow[];
    },
  });
}

// Applique une décision (règle 5 incluse) : met à jour la fiche employé et
// journalise la révision, en un seul mutation — voir les règles de mise à
// jour par statut en bas de src/lib/salaryGrid.ts.
export function useApplyRevision() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ employe, decision, aujourdhui }: { employe: Employe; decision: Decision; aujourdhui: string }) => {
      const patch: Record<string, unknown> =
        decision.statut === "report"
          ? { revision_reportee_au: decision.prochaineRevision }
          : {
              salaire_annuel: decision.nouveauSalaire,
              derniere_revision: aujourdhui,
              ajustement_acquis: decision.ajustementAcquis,
              revision_reportee_au: null,
              ...(decision.statut === "promotion"
                ? { echelon: decision.nouvelEchelon, bande: 0, date_echelon: aujourdhui, date_bande: aujourdhui }
                : decision.statut === "bande"
                ? { bande: decision.nouvelleBande, date_bande: aujourdhui }
                : {}),
            };

      const { error: updateError } = await supabase.from("salary_employees").update(patch).eq("id", employe.id);
      if (updateError) throw updateError;

      const { error: historyError } = await supabase.from("salary_revision_history").insert([{
        employee_id: employe.id,
        date: aujourdhui,
        statut: decision.statut,
        titre: decision.titre,
        echelon_avant: decision.echelonActuel,
        echelon_apres: decision.nouvelEchelon,
        bande_avant: employe.bande ?? 0,
        bande_apres: decision.nouvelleBande,
        salaire_avant: decision.salaireActuel,
        salaire_apres: decision.nouveauSalaire,
        hausse: decision.hausse,
        ajustement_acquis: decision.ajustementAcquis,
        raison: decision.raison,
      }]);
      if (historyError) throw historyError;
    },
    onSuccess: () => { invalidateAll(qc); toast.success("Révision appliquée"); },
    onError: () => toast.error("Erreur lors de l'application de la révision"),
  });
}

// Changement de poste manuel (hors révision) : met la fiche sur le nouveau
// poste et journalise le changement pour qu'il apparaisse dans l'historique
// et sur le graphique de progression.
export function useChangePoste() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ employe, nom, piste, echelon, bande, titre, salaireAnnuel, dateEffet }: {
      employe: Employe; nom: string; piste: Piste; echelon: number; bande: number;
      titre: string; salaireAnnuel: number; dateEffet: string;
    }) => {
      const posteChange = piste !== employe.piste || echelon !== employe.echelon || bande !== (employe.bande ?? 0);
      const salaireChange = salaireAnnuel !== employe.salaireAnnuel;

      const patch: Record<string, unknown> = { nom, salaire_annuel: salaireAnnuel };
      if (posteChange) {
        Object.assign(patch, {
          piste, echelon, bande,
          date_echelon: dateEffet, date_bande: dateEffet,
          derniere_revision: dateEffet, revision_reportee_au: null,
        });
      }
      const { error: updateError } = await supabase.from("salary_employees").update(patch).eq("id", employe.id);
      if (updateError) throw updateError;

      if (!posteChange && !salaireChange) return;
      const { error: historyError } = await supabase.from("salary_revision_history").insert([{
        employee_id: employe.id,
        date: dateEffet,
        statut: "changement_poste",
        titre,
        echelon_avant: employe.echelon,
        echelon_apres: echelon,
        bande_avant: employe.bande ?? 0,
        bande_apres: bande,
        salaire_avant: employe.salaireAnnuel,
        salaire_apres: salaireAnnuel,
        hausse: salaireAnnuel - employe.salaireAnnuel,
        ajustement_acquis: employe.ajustementAcquis,
        raison: posteChange ? "Changement de poste (modification manuelle)" : "Salaire ajusté manuellement",
      }]);
      if (historyError) throw historyError;
    },
    onSuccess: () => { invalidateAll(qc); toast.success("Employé mis à jour"); },
    onError: () => toast.error("Erreur lors de la modification"),
  });
}
