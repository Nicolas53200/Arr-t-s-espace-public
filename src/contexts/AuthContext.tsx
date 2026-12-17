import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react";
import type { User, Role, Permission } from "@/types";
import { hasPermission } from "@/lib/permissions";
import { authentifier } from "@/lib/registre";
import { ENV } from "@/config/env";
import { AuthService } from "@/services/auth.service";

interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  can: (permission: Permission) => boolean;
  role: Role | null;
}

const AUTH_STORAGE_KEY = "arretes_auth_user";

export function authenticateUser(email: string, password: string): User {
  const user = authentifier(email, password);
  if (!user) {
    throw new Error("Identifiants invalides");
  }
  return user;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadStoredUser(): User | null {
  try {
    const stored = localStorage.getItem(AUTH_STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored) as User;
    }
  } catch {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  }
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Restore the server-validated session in production, or the local demo in mock mode.
  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        if (ENV.USE_MOCK) {
          const stored = loadStoredUser();
          if (stored && active) setUser(stored);
        } else if (localStorage.getItem("auth_token")) {
          const response = await AuthService.profil();
          if (active && response.success) setUser(response.data);
        }
      } catch {
        localStorage.removeItem(AUTH_STORAGE_KEY);
      } finally {
        if (active) setLoading(false);
      }
    }
    void restoreSession();
    return () => { active = false; };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    if (ENV.USE_MOCK) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const found = authenticateUser(email, password);
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(found));
      localStorage.setItem("acces_tenant", found.tenant_id);
      setUser(found);
      return;
    }

    const response = await AuthService.login(email, password);
    if (!response.success || !response.data) {
      throw new Error(response.error || "Identifiants invalides");
    }
    const { user: authenticatedUser, tenant } = response.data;
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authenticatedUser));
    localStorage.setItem("acces_tenant", authenticatedUser.tenant_id);
    localStorage.setItem("tenant_config", JSON.stringify(tenant));
    setUser(authenticatedUser);
  }, []);

  const logout = useCallback(() => {
    if (ENV.USE_MOCK) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem("acces_tenant");
      localStorage.removeItem("tenant_config");
      setUser(null);
      return;
    }
    void AuthService.logout().catch(() => undefined).finally(() => {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem("acces_tenant");
      localStorage.removeItem("tenant_config");
      setUser(null);
    });
  }, []);

  const can = useCallback(
    (permission: Permission) => {
      if (!user) return false;
      return hasPermission(user.role, permission);
    },
    [user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        loading,
        login,
        logout,
        can,
        role: user?.role ?? null,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
