import type { ApiResponse } from "@/types";
import { apiClient, clearPlatformAuth, setPlatformToken } from "./api-client";

export interface PlatformTenant {
  id: string;
  nom: string;
  code_postal: string;
  siren: string;
  code_acces: string;
  actif: boolean;
  created_at: string;
  utilisateurs: number;
  admin_nom: string | null;
  admin_email: string | null;
}

export interface NewPlatformTenant extends Omit<PlatformTenant, "created_at" | "utilisateurs" | "actif"> {
  admin_email: string;
  invitation_url: string;
  email_queued: boolean;
}

export const PlatformService = {
  async login(email: string, password: string): Promise<void> {
    const response = await apiClient.post<ApiResponse<{ token: string }>>("/platform/auth/login", { email, password });
    if (!response.success || !response.data?.token) throw new Error(response.error || "Identifiants incorrects.");
    clearPlatformAuth();
    setPlatformToken(response.data.token);
  },
  tenants(): Promise<ApiResponse<PlatformTenant[]>> {
    return apiClient.get<ApiResponse<PlatformTenant[]>>("/platform/tenants");
  },
  createTenant(data: { nom: string; code_postal: string; siren: string; admin_nom: string; admin_email: string }): Promise<ApiResponse<NewPlatformTenant>> {
    return apiClient.post<ApiResponse<NewPlatformTenant>>("/platform/tenants", data);
  },
  updateTenant(id: string, data: { nom: string; code_postal: string; siren: string; admin_nom: string; admin_email: string }): Promise<ApiResponse<PlatformTenant & { invitation_url?: string | null; email_queued?: boolean }>> {
    return apiClient.patch<ApiResponse<PlatformTenant & { invitation_url?: string | null; email_queued?: boolean }>>(`/platform/tenants/${encodeURIComponent(id)}`, data);
  },
  resetTenantAdminPassword(id: string): Promise<ApiResponse<{ email: string; reset_url: string; email_queued: boolean }>> {
    return apiClient.post<ApiResponse<{ email: string; reset_url: string; email_queued: boolean }>>(`/platform/tenants/${encodeURIComponent(id)}/admin-password-reset`);
  },
  setTenantStatus(id: string, actif: boolean): Promise<ApiResponse<PlatformTenant>> {
    return apiClient.patch<ApiResponse<PlatformTenant>>(`/platform/tenants/${encodeURIComponent(id)}/status`, { actif });
  },
  deleteTenant(id: string, nom_confirmation: string): Promise<ApiResponse<{ id: string; deleted: boolean }>> {
    return apiClient.delete<ApiResponse<{ id: string; deleted: boolean }>>(`/platform/tenants/${encodeURIComponent(id)}`, { nom_confirmation });
  },
  logout(): void { clearPlatformAuth(); },
};
