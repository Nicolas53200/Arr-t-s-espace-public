import type { Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import type { AuthenticatedRequest, AuthenticatedUser } from "../types.js";
import type { Role } from "../../src/types/auth.js";

const DEV_JWT_SECRET = "dev-only-not-for-production";

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET doit être défini en production.");
  }
  return DEV_JWT_SECRET;
}

/**
 * Middleware d'authentification JWT.
 * Extrait le token Bearer, vérifie sa validité,
 * et attache l'utilisateur décodé à la requête.
 */
export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      data: null,
      success: false,
      error: "Token d'authentification manquant",
    });
    return;
  }

  const token = authHeader.slice(7);

  try {
    const decoded = jwt.verify(token, jwtSecret()) as AuthenticatedUser;
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({
      data: null,
      success: false,
      error: "Token invalide ou expiré",
    });
  }
}

/**
 * Middleware de vérification de rôle.
 * Doit être utilisé après requireAuth.
 * Vérifie que l'utilisateur a au moins le rôle requis.
 *
 * Hiérarchie : admin > redacteur > lecteur
 */
export function requireRole(...roles: Role[]) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    if (!req.user) {
      res.status(401).json({
        data: null,
        success: false,
        error: "Utilisateur non authentifié",
      });
      return;
    }

    // L'admin a accès à tout
    if (req.user.role === "admin" || roles.includes(req.user.role)) {
      next();
      return;
    }

    res.status(403).json({
      data: null,
      success: false,
      error: `Rôle insuffisant. Rôle(s) requis : ${roles.join(", ")}`,
    });
  };
}

export function requirePlatformAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.user || req.user.scope !== "platform") {
    res.status(403).json({ data: null, success: false, error: "Accès réservé à l’administration de la plateforme." });
    return;
  }
  void import("../db/pool.js").then(({ getPool }) => getPool().query(
    "SELECT id FROM platform_admins WHERE id = $1 AND actif = true",
    [req.user!.id],
  )).then(({ rows }) => {
    if (!rows.length) {
      res.status(403).json({ data: null, success: false, error: "Compte opérateur désactivé." });
      return;
    }
    next();
  }).catch((error: unknown) => {
    console.error("Erreur de vérification du compte opérateur :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de vérifier les droits opérateur." });
  });
}

/** Signe un JWT pour un utilisateur */
export function signToken(user: AuthenticatedUser): string {
  return jwt.sign(
    {
      id: user.id,
      nom: user.nom,
      email: user.email,
      role: user.role,
      tenant_id: user.tenant_id,
      ...(user.scope ? { scope: user.scope } : {}),
    },
    jwtSecret(),
    { expiresIn: "8h" }
  );
}
