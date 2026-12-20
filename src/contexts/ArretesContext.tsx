import {
  createContext,
  useContext,
  useReducer,
  useMemo,
  useEffect,
  useCallback,
  useState,
  type ReactNode,
} from "react";
import type { Arrete, StatutArrete } from "@/types";
import { estActif, estEnHistorique } from "@/lib/arrete";
import { peutTransitionner } from "@/lib/workflow";
import { useTenant } from "@/contexts/TenantContext";
import {
  getArretes as getArretesRegistre,
  sauvegarderArretes,
} from "@/lib/registre";
import { ENV } from "@/config/env";
import { ArretesService } from "@/services/arretes.service";
import { useAuth } from "@/contexts/AuthContext";

type ArretesAction =
  | { type: "ADD"; arrete: Arrete }
  | { type: "UPDATE"; id: string; updates: Partial<Arrete> }
  | { type: "SET_ALL"; arretes: Arrete[] }
  | { type: "TRANSITION"; id: string; nouveauStatut: StatutArrete; commentaire?: string; auteur: string };

function arretesReducer(state: Arrete[], action: ArretesAction): Arrete[] {
  switch (action.type) {
    case "ADD":
      return [action.arrete, ...state];
    case "UPDATE":
      return state.map((a) =>
        a.id === action.id ? { ...a, ...action.updates } : a,
      );
    case "SET_ALL":
      return action.arretes;
    case "TRANSITION":
      return state.map((a) => {
        if (a.id !== action.id) return a;
        if (!peutTransitionner(a.statut, action.nouveauStatut)) return a;
        const commentaires = [...(a.commentaires ?? [])];
        if (action.commentaire) {
          commentaires.push({
            id: crypto.randomUUID(),
            auteur: action.auteur,
            date: new Date().toISOString(),
            texte: action.commentaire,
            etape: action.nouveauStatut,
          });
        }
        const updates: Partial<Arrete> = {
          statut: action.nouveauStatut,
          commentaires,
        };
        if (action.nouveauStatut === "valide") {
          updates.valideur = action.auteur;
          updates.date_validation = new Date().toISOString().slice(0, 10);
        }
        return { ...a, ...updates };
      });
  }
}

interface ArretesContextValue {
  arretes: Arrete[];
  actifs: Arrete[];
  historique: Arrete[];
  dispatch: React.Dispatch<ArretesAction>;
  persister: (action: ArretesAction) => Promise<{ success: boolean; error?: string }>;
  loading: boolean;
  error: string | null;
  recharger: () => void;
}

const ArretesContext = createContext<ArretesContextValue | null>(null);

interface ArretesProviderProps {
  children: ReactNode;
  /** Force l'utilisation des données mock (par défaut : basé sur ENV.USE_MOCK) */
  useMock?: boolean;
}

export function ArretesProvider({ children, useMock }: ArretesProviderProps) {
  const shouldUseMock = useMock ?? ENV.USE_MOCK;
  const { tenant } = useTenant();
  const { isAuthenticated } = useAuth();
  const tenantId = tenant.id;

  const [arretes, dispatchReducer] = useReducer(
    arretesReducer,
    tenantId,
    (tid) => getArretesRegistre(tid),
  );
  const [loading, setLoading] = useState(!shouldUseMock);
  const [error, setError] = useState<string | null>(null);

  // Recharger quand le tenant change
  useEffect(() => {
    dispatchReducer({ type: "SET_ALL", arretes: shouldUseMock ? getArretesRegistre(tenantId) : [] });
  }, [tenantId, shouldUseMock]);

  // Persister dans le registre à chaque modification
  useEffect(() => {
    if (shouldUseMock && tenantId && tenantId !== "aucun") {
      sauvegarderArretes(tenantId, arretes);
    }
  }, [arretes, tenantId, shouldUseMock]);

  const chargerDepuisApi = useCallback(async () => {
    if (shouldUseMock || !isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const response = await ArretesService.lister();
      if (response.success) {
        const nomCommune = tenant.nom.replace(/^Ville de /i, "");
        dispatchReducer({ type: "SET_ALL", arretes: response.data.map((arrete) => ({
          ...arrete,
          commune: nomCommune,
          commune_id: tenantId,
        })) });
      } else {
        setError(response.error ?? "Erreur lors du chargement des arretes");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erreur lors du chargement",
      );
    } finally {
      setLoading(false);
    }
  }, [shouldUseMock, isAuthenticated, tenant.nom, tenantId]);

  const persister = useCallback(async (action: ArretesAction): Promise<{ success: boolean; error?: string }> => {
    if (action.type === "SET_ALL" || shouldUseMock) {
      dispatchReducer(action);
      return { success: true };
    }
    if (!isAuthenticated) {
      const message = "Session expirée : reconnectez-vous avant d’enregistrer.";
      setError(message);
      return { success: false, error: message };
    }
    const operation = action.type === "ADD"
      ? ArretesService.creer(action.arrete)
      : action.type === "UPDATE" && action.updates.statut === "abroge"
        ? ArretesService.abroger(action.id, action.updates.arrete_abrogation?.motif ?? "Abrogation")
        : action.type === "UPDATE"
          ? ArretesService.modifier(action.id, action.updates)
          : ArretesService.transition(action.id, action.nouveauStatut, action.auteur, action.commentaire);
    try {
      const response = await operation;
      if (response.success && response.data) {
        const canonical = {
          ...response.data,
          commune: tenant.nom.replace(/^Ville de /i, ""),
          commune_id: tenantId,
        };
        if (action.type === "ADD") {
          dispatchReducer({ type: "ADD", arrete: canonical });
        } else {
          dispatchReducer({ type: "UPDATE", id: action.id, updates: canonical });
        }
        setError(null);
        return { success: true };
      } else {
        const message = response.error ?? "Le serveur a refusé l’enregistrement.";
        setError(message);
        return { success: false, error: message };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur de connexion au serveur.";
      setError(message);
      return { success: false, error: message };
    }
  }, [shouldUseMock, isAuthenticated, chargerDepuisApi, tenant.nom, tenantId]);

  const dispatch = useCallback<React.Dispatch<ArretesAction>>((action) => {
    void persister(action);
  }, [persister]);

  useEffect(() => {
    void chargerDepuisApi();
  }, [chargerDepuisApi]);

  const actifs = useMemo(() => arretes.filter(estActif), [arretes]);
  const historique = useMemo(() => arretes.filter(estEnHistorique), [arretes]);

  return (
    <ArretesContext.Provider
      value={{ arretes, actifs, historique, dispatch, persister, loading, error, recharger: chargerDepuisApi }}
    >
      {children}
    </ArretesContext.Provider>
  );
}

export function useArretes(): ArretesContextValue {
  const ctx = useContext(ArretesContext);
  if (!ctx) throw new Error("useArretes must be used within ArretesProvider");
  return ctx;
}
