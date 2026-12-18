// Types du domaine métier — Arrêtés & Espace public
// Chaque type reflète une entité métier identifiée dans le prototype.

export type StatutArrete = "brouillon" | "en_relecture" | "valide" | "publie" | "modifie" | "abroge";

export interface Commentaire {
  id: string;
  auteur: string;
  date: string;
  texte: string;
  etape: StatutArrete;
}

export type CodeImpact =
  | "circulation_interdite"
  | "stationnement_interdit"
  | "deviation"
  | "zone_reservee"
  | "passage_maintenu"
  | "alternat";

export type CodeTypeArrete =
  | "circulation_interdite"
  | "stationnement_interdit"
  | "alternat"
  | "travaux"
  | "manifestation"
  | "manifestation_sportive"
  | "marche"
  | "occupation_dp"
  | "demenagement"
  | "nuisances_sonores"
  | "zone_30"
  | "peril"
  | "debit_boissons"
  | "pietonnisation"
  | "autre";

/** Jours de la semaine pour la récurrence */
export type JourSemaine = "lundi" | "mardi" | "mercredi" | "jeudi" | "vendredi" | "samedi" | "dimanche";

/** Récurrence d'un arrêté permanent */
export interface Recurrence {
  /** Type de récurrence */
  type: "permanent" | "hebdomadaire" | "mensuel" | "annuel";
  /** Jours de la semaine concernés (pour hebdomadaire) */
  jours?: JourSemaine[];
  /** Heure de début (ex. "08:00") */
  heure_debut?: string;
  /** Heure de fin (ex. "20:00") */
  heure_fin?: string;
  /** Jour(s) du mois (pour mensuel, ex. [1, 15]) */
  jours_mois?: number[];
  /** Période annuelle: mois de début et fin (pour annuel, ex. "04" à "09") */
  mois_debut?: string;
  mois_fin?: string;
}

export type CategorieReference = "base_legale" | "delegation" | "circulation" | "stationnement";

export interface Troncon {
  voie_id: string;
  impact: CodeImpact;
  segment_debut?: string;
  segment_fin?: string;
  origine?: "auto" | "manuel";
  coordonnees?: [number, number][];
  geometrie_type?: "LineString" | "Polygon";
  label?: string;
  geocodage_statut?: "en_cours" | "a_tracer";
}

export type TypeAnnotationCarte = "sens_course" | "passage_secours" | "traversee_autorisee" | "point_rassemblement" | "point_libre";

export interface AnnotationCarte {
  id: string;
  type: TypeAnnotationCarte;
  label: string;
  coordonnees: [number, number][];
}

export interface Phase {
  id: number;
  label: string;
  date_debut: string;
  date_fin: string;
  localisation: string;
  troncons: Troncon[];
}

export interface VersionArrete {
  version: number;
  date: string;
  auteur: string;
  motif: string;
  titre: string;
}

export interface AbrogationArrete {
  numero: string;
  date: string;
  motif: string;
}

/** Article personnalisé ajouté manuellement à l'arrêté */
export interface ArticlePersonnalise {
  id: string;
  titre: string;
  contenu: string;
}

export interface ReferenceLocaleSnapshot {
  id: string;
  label: string;
  numero: string;
  date: string;
  texte_applicable?: string;
}

export interface Arrete {
  id: string;
  numero: string;
  type_code: CodeTypeArrete;
  type_label: string;
  titre: string;
  statut: StatutArrete;
  cree_par: string;
  date_creation: string;
  date_debut: string;
  date_fin: string;
  /** Données déclarées dans le formulaire, conservées pour justifier et régénérer le projet PDF. */
  donnees_formulaire?: Record<string, string | boolean>;
  commune?: string;
  commune_id?: string;
  voies: string[];
  troncons: Troncon[];
  versions: VersionArrete[];
  arrete_abrogation: AbrogationArrete | null;
  commentaires?: Commentaire[];
  valideur?: string;
  date_validation?: string;
  // ── Arrêté complexe ──
  /** Considérants personnalisés (justifications spécifiques) */
  considerants?: string[];
  /** Dérogations (accès secours, riverains, exposants…) */
  derogations?: string[];
  /** Articles personnalisés ajoutés manuellement */
  articles_personnalises?: ArticlePersonnalise[];
  /** Inclure la clause de mise en fourrière */
  clause_fourriere?: boolean;
  /** Inclure la clause de recours contentieux */
  clause_recours?: boolean;
  /** Texte libre pour le périmètre de la manifestation */
  perimetre?: string;
  /** Récurrence pour les arrêtés permanents */
  recurrence?: Recurrence;
  /** Signature numérique (data URL base64 du canvas) */
  signature?: string;
  /** Pièces jointes */
  pieces_jointes?: PieceJointe[];
  /** Références municipales validées pour cet arrêté */
  references_locales_ids?: string[];
  /** Copie figée des références choisies à la validation de cette version. */
  references_locales_snapshot?: ReferenceLocaleSnapshot[];
  /** Versions des articles nationaux utilisés lors de la rédaction, figées à la validation. */
  references_nationales_snapshot?: { id: string; source_id: string; source_version_id: string; title: string; url: string; version_label: string; content: string; content_sha256: string; effective_from: string | null; fetched_at: string }[];
  /** Parcours fléchés, points de secours, traversées autorisées et annotations libres du plan. */
  annotations_carte?: AnnotationCarte[];
}

/** Modèle d'arrêté réutilisable */
export interface ModeleArrete {
  id: string;
  nom: string;
  type_code: CodeTypeArrete;
  type_label: string;
  valeurs: Record<string, string | boolean>;
  voiesDeclarees: { nom: string; touteRue: boolean; debut: string; fin: string; impact: CodeImpact }[];
  considerants: string[];
  derogations: string[];
  clause_fourriere: boolean;
  clause_recours: boolean;
  recurrence?: Recurrence;
  date_creation: string;
}

/** Pièce jointe (stockée en base64) */
export interface PieceJointe {
  id: string;
  nom: string;
  type: string;
  taille: number;
  data: string; // base64
  date_ajout: string;
}

export interface Voie {
  id: string;
  nom: string;
  path: string;
  cx: number;
  cy: number;
  isZone?: boolean;
}

export interface TypeImpact {
  code: CodeImpact;
  label: string;
  couleur: string;
}

export interface ChampFormulaire {
  id: string;
  label: string;
  type: "select" | "texte" | "adresse" | "datetime" | "bool";
  options?: string[];
  placeholder?: string;
}

export interface TypeArrete {
  code: CodeTypeArrete;
  label: string;
  suffixe: string;
  description: string;
  multi_phases: boolean;
  aide_phases?: string;
  champs: ChampFormulaire[];
}

export interface HistoriqueReference {
  numero: string;
  date: string;
  titulaire: string | null;
  date_fin: string;
}

export interface Reference {
  id: string;
  code: string;
  categorie: CategorieReference;
  label: string;
  titulaire: string | null;
  numero: string;
  date: string;
  actif: boolean;
  date_debut_validite: string;
  date_fin_validite: string;
  historique: HistoriqueReference[];
  /** Extrait ou clause locale utile, saisi et tenu à jour par la commune. */
  texte_applicable?: string;
  /** Copie du texte source municipal pour consultation. */
  document?: PieceJointe | null;
}

export interface CategorieRef {
  code: CategorieReference;
  label: string;
  icon: string;
  couleur: string;
}
