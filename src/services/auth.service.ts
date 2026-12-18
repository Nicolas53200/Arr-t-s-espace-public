// Service d'authentification — login, logout, profil

import type { User, ApiResponse, TenantInfo } from "@/types";
import { apiClient, setToken, setTenantId, clearAuth } from "./api-client";

interface LoginResponse {
  token: string;
  user: User;
  tenant: TenantInfo;
}

export const AuthService = {
  /** Connexion par email et mot de passe */
  async login(
    email: string,
    password: string,
  ): Promise<ApiResponse<LoginResponse>> {
    const response = await apiClient.post<ApiResponse<LoginResponse>>(
      "/auth/login",
      { email, password },
    );
    if (response.success && response.data) {
      setToken(response.data.token);
      setTenantId(response.data.user.tenant_id);
    }
    return response;
  },

  /** Déconnexion — supprime le token local */
  async logout(): Promise<void> {
    try {
      await apiClient.post<ApiResponse<null>>("/auth/logout");
    } finally {
      clearAuth();
    }
  },

  /** Profil de l'utilisateur connecté */
  profil(): Promise<ApiResponse<User>> {
    return apiClient.get<ApiResponse<User>>("/auth/me");
  },
  accepterInvitation(token: string, password: string): Promise<ApiResponse<{ id: string; email: string }>> {
    return apiClient.post<ApiResponse<{ id: string; email: string }>>("/auth/accept-invitation", { token, password });
  },
  demanderReinitialisation(email: string): Promise<ApiResponse<{ message: string }>> {
    return apiClient.post<ApiResponse<{ message: string }>>("/auth/forgot-password", { email });
  },
  reinitialiserMotDePasse(token: string, password: string): Promise<ApiResponse<null>> {
    return apiClient.post<ApiResponse<null>>("/auth/reset-password", { token, password });
  },
  changerMotDePasse(currentPassword: string, newPassword: string): Promise<ApiResponse<null>> {
    return apiClient.post<ApiResponse<null>>("/auth/change-password", { currentPassword, newPassword });
  },
};
