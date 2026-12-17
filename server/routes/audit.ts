import { Router } from "express";
import type { Response } from "express";
import { randomUUID } from "node:crypto";
import type { AuthenticatedRequest } from "../types.js";
import { requireAuth } from "../middleware/auth.js";
import { tenantQuery } from "../db/pool.js";
import type { ActionAudit, EntreeAudit } from "../../src/types/audit.js";

const router = Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface AuditRow {
  id: string;
  action: ActionAudit;
  entite: EntreeAudit["entite"];
  entite_id: string | null;
  details: Record<string, string> | null;
  auteur: string | null;
  date: string;
}

function fromRow(row: AuditRow): EntreeAudit {
  return {
    id: row.id,
    action: row.action,
    entite: row.entite,
    entiteId: row.entite_id ?? "",
    description: typeof row.details?.description === "string" ? row.details.description : row.action,
    auteur: row.auteur ?? "Compte désactivé",
    date: row.date,
    details: row.details ?? undefined,
  };
}

router.get("/", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.tenantId!;
    const filters = req.query as { action?: string; entite?: string; from?: string; to?: string };
    const values: unknown[] = [tenantId];
    const where = ["a.tenant_id=$1"];
    for (const [field, column] of [["action", "a.action"], ["entite", "a.entity_type"]] as const) {
      if (filters[field]) { values.push(filters[field]); where.push(`${column}=$${values.length}`); }
    }
    if (filters.from) { values.push(filters.from); where.push(`a.created_at >= $${values.length}::date`); }
    if (filters.to) { values.push(filters.to); where.push(`a.created_at < ($${values.length}::date + interval '1 day')`); }
    const { rows } = await tenantQuery<AuditRow>(
      tenantId,
      `SELECT a.id, a.action, a.entity_type AS entite, a.entity_id::text AS entite_id,
              a.details, u.nom AS auteur, a.created_at::text AS date
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id AND u.tenant_id = a.tenant_id
       WHERE ${where.join(" AND ")} ORDER BY a.created_at DESC LIMIT 1000`,
      values,
    );
    res.json({ data: rows.map(fromRow), success: true });
  } catch (error) {
    console.error("Erreur lors de la lecture du journal d'audit :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.post("/", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Partial<EntreeAudit>;
  if (!body.action || !body.entite || !body.description) {
    res.status(400).json({ data: null, success: false, error: "Action, entité et description sont requises" });
    return;
  }
  try {
    const tenantId = req.tenantId!;
    const id = randomUUID();
    const details = { ...(body.details ?? {}), description: body.description };
    const entityId = body.entiteId && UUID_PATTERN.test(body.entiteId) ? body.entiteId : null;
    const { rows } = await tenantQuery<AuditRow>(
      tenantId,
      `INSERT INTO audit_log (id, tenant_id, user_id, action, entity_type, entity_id, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, action, entity_type AS entite, entity_id::text AS entite_id,
                 details, now()::text AS date`,
      [id, tenantId, req.user!.id, body.action, body.entite, entityId, details],
    );
    const created = fromRow({ ...rows[0]!, auteur: req.user!.nom });
    res.status(201).json({ data: created, success: true });
  } catch (error) {
    console.error("Erreur lors de l'enregistrement du journal d'audit :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

export default router;
