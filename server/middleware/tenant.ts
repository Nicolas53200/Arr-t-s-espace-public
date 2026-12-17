import type { Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "../types.js";

/**
 * Middleware d'extraction du tenant.
 * Le tenant provient du jeton signé. L'en-tête peut seulement confirmer
 * ce tenant ; le client ne peut pas sélectionner une autre collectivité.
 */
export function extractTenant(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authenticatedTenantId = req.user?.tenant_id;
  if (!authenticatedTenantId) {
    res.status(400).json({
      data: null,
      success: false,
      error: "Collectivité absente du jeton d'authentification",
    });
    return;
  }

  const requestedTenantId = req.headers["x-tenant-id"] as string | undefined;
  if (requestedTenantId && requestedTenantId !== authenticatedTenantId) {
    res.status(403).json({
      data: null,
      success: false,
      error: "Accès interdit à cette collectivité",
    });
    return;
  }

  req.tenantId = authenticatedTenantId;
  next();
}
