import { Router } from "express";
import { getPool } from "../db/pool.js";

const router = Router();

router.get("/tenant", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code.trim().toUpperCase() : "";
  if (!code) {
    res.status(400).json({ data: null, success: false, error: "Code d'accès requis" });
    return;
  }

  try {
    const { rows } = await getPool().query<{
      id: string;
      nom: string;
      code_postal: string;
      siren: string;
      configuration: Record<string, unknown>;
    }>(
      `SELECT id, nom, code_postal, siren, configuration
       FROM tenants
       WHERE upper(code_acces) = $1 AND actif = true
       LIMIT 1`,
      [code],
    );
    const tenant = rows[0];
    if (!tenant) {
      res.status(404).json({ data: null, success: false, error: "Code d'accès invalide" });
      return;
    }
    res.json({
      data: { ...(tenant.configuration ?? {}), id: tenant.id, nom: tenant.nom, code_postal: tenant.code_postal, siren: tenant.siren },
      success: true,
    });
  } catch (error) {
    console.error("Erreur de résolution du code d'accès :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

export default router;
