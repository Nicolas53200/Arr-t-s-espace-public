import {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import type { Reference } from "@/types";
import { useTenant } from "@/contexts/TenantContext";
import {
  getReferences,
  sauvegarderReferences,
} from "@/lib/registre";
import { ENV } from "@/config/env";
import { ReferencesService } from "@/services/references.service";
import { useAuth } from "@/contexts/AuthContext";

type ReferencesAction =
  | { type: "ADD"; reference: Reference }
  | { type: "UPDATE"; id: string; updates: Partial<Reference> }
  | { type: "SET_ALL"; references: Reference[] };

function referencesReducer(
  state: Reference[],
  action: ReferencesAction,
): Reference[] {
  switch (action.type) {
    case "ADD":
      return [...state, action.reference];
    case "UPDATE":
      return state.map((r) =>
        r.id === action.id ? { ...r, ...action.updates } : r,
      );
    case "SET_ALL":
      return action.references;
  }
}

interface ReferencesContextValue {
  references: Reference[];
  dispatch: React.Dispatch<ReferencesAction>;
}

const ReferencesContext = createContext<ReferencesContextValue | null>(null);

export function ReferencesProvider({ children }: { children: ReactNode }) {
  const { tenant } = useTenant();
  const tenantId = tenant.id;
  const shouldUseMock = ENV.USE_MOCK;
  const { isAuthenticated } = useAuth();

  const [references, dispatchReducer] = useReducer(
    referencesReducer,
    tenantId,
    (tid) => shouldUseMock ? getReferences(tid) : [],
  );

  // Recharger quand le tenant change
  useEffect(() => {
    dispatchReducer({ type: "SET_ALL", references: shouldUseMock ? getReferences(tenantId) : [] });
  }, [tenantId, shouldUseMock]);

  // Persister dans le registre à chaque modification
  useEffect(() => {
    if (shouldUseMock && tenantId && tenantId !== "aucun") {
      sauvegarderReferences(tenantId, references);
    }
  }, [references, tenantId, shouldUseMock]);

  useEffect(() => {
    if (shouldUseMock || !isAuthenticated) return;
    let active = true;
    void ReferencesService.lister().then((response) => {
      if (active && response.success) dispatchReducer({ type: "SET_ALL", references: response.data });
    }).catch((error: unknown) => {
      console.error("Impossible de charger les références depuis le serveur :", error);
    });
    return () => { active = false; };
  }, [shouldUseMock, isAuthenticated, tenantId]);

  const dispatch = useCallback<React.Dispatch<ReferencesAction>>((action) => {
    dispatchReducer(action);
    if (shouldUseMock || !isAuthenticated || action.type === "SET_ALL") return;
    const operation = action.type === "ADD"
      ? ReferencesService.creer(action.reference)
      : ReferencesService.modifier(action.id, action.updates);
    void operation.then((response) => {
      if (response.success && response.data) {
        const canonical = response.data;
        dispatchReducer(action.type === "ADD"
          ? { type: "UPDATE", id: action.reference.id, updates: canonical }
          : { type: "UPDATE", id: action.id, updates: canonical });
      } else {
        void ReferencesService.lister().then((list) => {
          if (list.success) dispatchReducer({ type: "SET_ALL", references: list.data });
        });
      }
    }).catch((error: unknown) => {
      console.error("Impossible d'enregistrer la référence :", error);
      void ReferencesService.lister().then((list) => {
        if (list.success) dispatchReducer({ type: "SET_ALL", references: list.data });
      });
    });
  }, [shouldUseMock, isAuthenticated]);

  return (
    <ReferencesContext.Provider value={{ references, dispatch }}>
      {children}
    </ReferencesContext.Provider>
  );
}

export function useReferences(): ReferencesContextValue {
  const ctx = useContext(ReferencesContext);
  if (!ctx) throw new Error("useReferences must be used within ReferencesProvider");
  return ctx;
}
