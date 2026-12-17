import { Router } from "express";
import type { Response } from "express";
import { randomUUID } from "node:crypto";
import type { AuthenticatedRequest } from "../types.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { tenantQuery, withTenantTransaction } from "../db/pool.js";
import type { Reference, HistoriqueReference } from "../../src/types/domain.js";

const router = Router();

interface ReferenceRow {
  id: string;
  code: string;
  categorie: Reference["categorie"];
  label: string;
  titulaire: string | null;
  numero: string | null;
  date: string | null;
  actif: boolean;
  date_debut_validite: string | null;
  date_fin_validite: string | null;
  historique: HistoriqueReference[];
  texte_applicable: string | null;
  document: Reference["document"] | null;
}

function fromRow(row: ReferenceRow): Reference {
  return {
    ...row,
    numero: row.numero ?? "",
    date: row.date ?? "",
    date_debut_validite: row.date_debut_validite ?? "",
    date_fin_validite: row.date_fin_validite ?? "",
    historique: row.historique ?? [],
    texte_applicable: row.texte_applicable ?? "",
    document: row.document ?? undefined,
  };
}

function dateOrNull(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function documentValide(document: Reference["document"] | null | undefined): boolean {
  if (!document) return true;
  return document.type === "application/pdf" &&
    document.data.startsWith("data:application/pdf;base64,") &&
    document.data.length <= 2_900_000;
}

router.get("/", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.tenantId!;
    const filters = req.query as { categorie?: string; actif?: string };
    const values: unknown[] = [tenantId];
    const where = ["tenant_id=$1"];
    if (filters.categorie) { values.push(filters.categorie); where.push(`categorie=$${values.length}`); }
    if (filters.actif !== undefined) { values.push(filters.actif === "true"); where.push(`actif=$${values.length}`); }
    const { rows } = await tenantQuery<ReferenceRow>(
      tenantId,
      `SELECT id, code, categorie, label, titulaire, numero, date, actif,
              date_debut_validite, date_fin_validite, historique, texte_applicable, document
       FROM references_permanentes WHERE ${where.join(" AND ")} ORDER BY categorie, code`,
      values,
    );
    res.json({ data: rows.map(fromRow), success: true });
  } catch (error) {
    console.error("Erreur lors de la liste des références :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.post("/", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Partial<Reference>;
  if (!body.code?.trim() || !body.categorie || !body.label?.trim()) {
    res.status(400).json({ data: null, success: false, error: "Code, catégorie et label sont requis" });
    return;
  }
  if (!documentValide(body.document)) {
    res.status(400).json({ data: null, success: false, error: "Le document doit être un PDF de 2 Mo maximum" });
    return;
  }
  try {
    const ref: Reference = {
      id: body.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id) ? body.id : randomUUID(),
      code: body.code.trim(),
      categorie: body.categorie,
      label: body.label.trim(),
      titulaire: body.titulaire?.trim() || null,
      numero: body.numero?.trim() || "",
      date: body.date || new Date().toISOString().slice(0, 10),
      actif: body.actif ?? true,
      date_debut_validite: body.date_debut_validite || new Date().toISOString().slice(0, 10),
      date_fin_validite: body.date_fin_validite || "",
      historique: [],
      texte_applicable: body.texte_applicable?.trim() || "",
      document: body.document,
    };
    await tenantQuery(
      req.tenantId!,
      `INSERT INTO references_permanentes
        (id, tenant_id, code, categorie, label, titulaire, numero, date, actif,
         date_debut_validite, date_fin_validite, historique, texte_applicable, document)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [ref.id, req.tenantId, ref.code, ref.categorie, ref.label, ref.titulaire,
        ref.numero, dateOrNull(ref.date), ref.actif, dateOrNull(ref.date_debut_validite),
        dateOrNull(ref.date_fin_validite), ref.historique, ref.texte_applicable, ref.document ?? null],
    );
    res.status(201).json({ data: ref, success: true });
  } catch (error) {
    console.error("Erreur lors de la création de la référence :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.put("/:id", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Partial<Reference>;
  if (!documentValide(body.document)) {
    res.status(400).json({ data: null, success: false, error: "Le document doit être un PDF de 2 Mo maximum" });
    return;
  }
  try {
    const tenantId = req.tenantId!;
    const updated = await withTenantTransaction(tenantId, async (client) => {
      const { rows } = await client.query<ReferenceRow>(
        `SELECT id, code, categorie, label, titulaire, numero, date, actif,
                date_debut_validite, date_fin_validite, historique, texte_applicable, document
         FROM references_permanentes WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
        [tenantId, req.params.id],
      );
      const row = rows[0];
      if (!row) return null;
      const existing = fromRow(row);
      const titulaireChanged = body.titulaire !== undefined && body.titulaire !== existing.titulaire;
      const historique = titulaireChanged
        ? [...existing.historique, {
            numero: existing.numero,
            date: existing.date,
            titulaire: existing.titulaire,
            date_fin: new Date().toISOString().slice(0, 10),
          }]
        : existing.historique;
      const next: Reference = {
        ...existing,
        ...body,
        id: existing.id,
        code: body.code?.trim() || existing.code,
        label: body.label?.trim() || existing.label,
        titulaire: body.titulaire === undefined ? existing.titulaire : body.titulaire?.trim() || null,
        historique,
      } as Reference;
      await client.query(
        `UPDATE references_permanentes
         SET code=$1, categorie=$2, label=$3, titulaire=$4, numero=$5, date=$6,
             actif=$7, date_debut_validite=$8, date_fin_validite=$9, historique=$10,
             texte_applicable=$11, document=$12
         WHERE tenant_id=$13 AND id=$14`,
        [next.code, next.categorie, next.label, next.titulaire, next.numero,
          dateOrNull(next.date), next.actif, dateOrNull(next.date_debut_validite),
          dateOrNull(next.date_fin_validite), next.historique, next.texte_applicable ?? "",
          next.document ?? null, tenantId, next.id],
      );
      return next;
    });
    if (!updated) {
      res.status(404).json({ data: null, success: false, error: "Référence non trouvée" });
      return;
    }
    res.json({ data: updated, success: true });
  } catch (error) {
    console.error("Erreur lors de la mise à jour de la référence :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.get("/export/csv", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.tenantId!;
    const category = typeof req.query.categorie === "string" ? req.query.categorie : undefined;
    const values: unknown[] = [tenantId];
    const where = ["tenant_id=$1"];
    if (category) { values.push(category); where.push(`categorie=$${values.length}`); }
    const { rows } = await tenantQuery<ReferenceRow>(
      tenantId,
      `SELECT id, code, categorie, label, titulaire, numero, date, actif,
              date_debut_validite, date_fin_validite, historique, texte_applicable, document
       FROM references_permanentes WHERE ${where.join(" AND ")} ORDER BY categorie, code`,
      values,
    );
    const references = rows.map(fromRow);
    const escape = (value: string) => value.includes(",") || value.includes('"') || value.includes("\n") ? `"${value.replace(/"/g, '""')}"` : value;
    const row = (columns: string[]) => columns.map(escape).join(",");
    const header = row(["Numero", "Libelle", "Categorie", "Titulaire", "Date", "Validite"]);
    const lines = references.map((reference) => row([
      reference.numero, reference.label, reference.categorie, reference.titulaire ?? "", reference.date,
      reference.date_fin_validite ? `${reference.date_debut_validite} - ${reference.date_fin_validite}` : `Depuis ${reference.date_debut_validite}`,
    ]));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="references.csv"');
    res.send("\uFEFF" + [header, ...lines].join("\n"));
  } catch (error) {
    console.error("Erreur export CSV références :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

export default router;
