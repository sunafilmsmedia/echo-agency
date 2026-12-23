import {
  LayoutDashboard, Users, UserCircle, TrendingUp, Settings,
  MessagesSquare, Trophy, BarChart3, MapPin, Clapperboard, Scissors, Wallet, PhoneCall, Contact,
} from "lucide-react";

// Onglets du dashboard — partagé entre la sidebar et le choix des accès employés.
export const DEFAULT_SIDEBAR_ITEMS = [
  { id: "overview",  label: "Dashboard",          icon: LayoutDashboard, protected: false },
  { id: "clients",   label: "Client Management",  icon: Users,           protected: true  },
  { id: "secteurs",  label: "Secteurs",           icon: MapPin,          protected: false },
  { id: "equipes_tournage", label: "Équipes de tournage", icon: Clapperboard, protected: false },
  { id: "equipes_montage",  label: "Équipes de montage",  icon: Scissors,     protected: false },
  { id: "center",    label: "Client Center",      icon: UserCircle,      protected: false },
  { id: "revenue",   label: "Revenue & Growth",   icon: TrendingUp,      protected: true  },
  // Retirés pour l'instant (code gardé) : advisors (Marketing Advisors), soumissions (Soumissions)
  { id: "team",      label: "Équipe & Canaux",    icon: MessagesSquare,  protected: false },
  { id: "kpi",       label: "KPI Équipe",         icon: Trophy,          protected: true  },
  { id: "salaires",  label: "Salaires",           icon: Wallet,          protected: true  },
  { id: "resultats", label: "Résultats",          icon: BarChart3,       protected: false },
  { id: "analyse_vente", label: "Analyse de vente", icon: PhoneCall,     protected: false },
  { id: "settings",  label: "Settings",           icon: Settings,        protected: false },
];

// Onglets qu'on peut ouvrir à un employé (Settings reste réservé au propriétaire).
export const EMPLOYEE_TAB_OPTIONS = DEFAULT_SIDEBAR_ITEMS.filter((t) => t.id !== "settings");

// Deux tableaux dans Echo : « Gestionnaire » (l'agence, tout ce qui précède) et
// « CRM » (les abonnés au CRM). Le tableau CRM est réservé au propriétaire.
export type WorkspaceId = "gestionnaire" | "crm";
export const WORKSPACES: { id: WorkspaceId; label: string }[] = [
  { id: "gestionnaire", label: "Gestionnaire" },
  { id: "crm", label: "CRM" },
];

export const CRM_SIDEBAR_ITEMS: typeof DEFAULT_SIDEBAR_ITEMS = [
  { id: "crm_abonnes", label: "Abonnés CRM", icon: Contact, protected: false },
];
