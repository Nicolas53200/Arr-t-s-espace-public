import type { ApiResponse, Role } from "@/types";
import { apiClient } from "./api-client";
import type { TenantInfo } from "@/types";

export interface AdminUserRecord {
  id: string;
  nom: string;
  email: string;
  role: Role;
  actif: boolean;
  derniere_connexion?: string | null;
  date_creation: string;
}

export interface InvitationRecord {
  id: string;
  nom: string;
  email: string;
  role: Role;
  expires_at: string;
  created_at: string;
}

export interface CreatedInvitation extends Omit<InvitationRecord, "expires_at" | "created_at"> {
  invitation_url: string;
  email_queued: boolean;
}

export const AdminService = {
  updateTenantConfiguration(updates: Partial<Pick<TenantInfo, "nom" | "logo" | "adresse" | "telephone" | "email_contact" | "devise" | "nom_maire" | "titre_maire" | "tampon">>): Promise<ApiResponse<TenantInfo>> {
    return apiClient.patch<ApiResponse<TenantInfo>>("/admin/tenant-configuration", updates);
  },
  users(): Promise<ApiResponse<AdminUserRecord[]>> {
    return apiClient.get<ApiResponse<AdminUserRecord[]>>("/admin/users");
  },
  invitations(): Promise<ApiResponse<InvitationRecord[]>> {
    return apiClient.get<ApiResponse<InvitationRecord[]>>("/admin/invitations");
  },
  invite(data: { nom: string; email: string; role: Role }): Promise<ApiResponse<CreatedInvitation>> {
    return apiClient.post<ApiResponse<CreatedInvitation>>("/admin/users/invitations", data);
  },
  updateUser(id: string, updates: Partial<Pick<AdminUserRecord, "role" | "actif">>): Promise<ApiResponse<AdminUserRecord>> {
    return apiClient.patch<ApiResponse<AdminUserRecord>>(`/admin/users/${encodeURIComponent(id)}`, updates);
  },
  revokeInvitation(id: string): Promise<ApiResponse<null>> {
    return apiClient.delete<ApiResponse<null>>(`/admin/invitations/${encodeURIComponent(id)}`);
  },
  resetUserPassword(id: string): Promise<ApiResponse<{ reset_url: string; email_queued: boolean }>> {
    return apiClient.post<ApiResponse<{ reset_url: string; email_queued: boolean }>>(`/admin/users/${encodeURIComponent(id)}/password-reset`);
  },
};
