import type { ApiResponse } from "@/types";
import { apiClient } from "./api-client";

export interface TexteNational {
  id: string;
  source_id: string;
  title: string;
  url: string;
  last_checked_at: string | null;
  source_version_id: string | null;
  version_label: string | null;
  content: string | null;
  effective_from: string | null;
  fetched_at: string | null;
  versions_count: number;
}

export interface VersionTexteNational {
  id: string;
  version_label: string;
  content: string;
  content_sha256: string;
  effective_from: string | null;
  fetched_at: string;
  source_version_id: string | null;
}

export const NationalTextsService = {
  lister(): Promise<ApiResponse<TexteNational[]>> {
    return apiClient.get<ApiResponse<TexteNational[]>>("/national-texts");
  },
  versions(id: string): Promise<ApiResponse<VersionTexteNational[]>> {
    return apiClient.get<ApiResponse<VersionTexteNational[]>>(`/national-texts/${encodeURIComponent(id)}/versions`);
  },
};
