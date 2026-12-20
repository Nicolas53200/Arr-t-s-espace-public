import { Router } from "express";
import type { Response } from "express";
import { createHash, randomUUID } from "node:crypto";
import { v4 as uuidv4 } from "uuid";
import type { AuthenticatedRequest } from "../types.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { getPool, tenantQuery, withTenantTransaction } from "../db/pool.js";
import { genererPdfArrete } from "../services/pdf-arrete.js";
import { figerReferencesNationales } from "../services/national-texts.js";
import type { Arrete, StatutArrete, Commentaire } from "../../src/types/domain.js";

const router = Router();

interface ArreteRow {
  id: string;
  numero: string;
  statut: StatutArrete;
  payload: Partial<Arrete>;
  signature_snapshot: Record<string, unknown> | null;
}

function fromRow(row: ArreteRow): Arrete {
  return {
    ...row.payload,
    id: row.id,
    numero: row.numero,
    statut: row.statut,
  } as Arrete;
}

function dateOrNull(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function saveVersion(
  client: import("pg").PoolClient,
  tenantId: string,
  arrete: Arrete,
  userId: string | undefined,
  signed: boolean,
): Promise<void> {
  const { rows } = await client.query<{ next_version: number }>(
    "SELECT COALESCE(MAX(version_number), 0) + 1 AS next_version FROM arrete_versions WHERE tenant_id = $1 AND arrete_id = $2",
    [tenantId, arrete.id],
  );
  const payload = structuredClone(arrete);
  await client.query(
    `INSERT INTO arrete_versions
      (tenant_id, arrete_id, version_number, payload, content_sha256, signed_at, created_by)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN now() ELSE NULL END, $7)`,
    [tenantId, arrete.id, rows[0]!.next_version, payload, digest(payload), signed, userId ?? null],
  );
}

async function getArrete(tenantId: string, id: string): Promise<ArreteRow | undefined> {
  const { rows } = await tenantQuery<ArreteRow>(
    tenantId,
    "SELECT id, numero, statut, payload, signature_snapshot FROM arretes WHERE tenant_id = $1 AND id = $2",
    [tenantId, id],
  );
  return rows[0];
}

router.get("/", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.tenantId!;
    const values: unknown[] = [tenantId];
    const filters = req.query as { statut?: string; type_code?: string; recherche?: string; date_debut?: string; date_fin?: string };
    const where = ["tenant_id = $1"];
    for (const [field, column] of [["statut", "statut"], ["type_code", "type_code"]] as const) {
      const value = filters[field];
      if (value) {
        values.push(value);
        where.push(`${column} = $${values.length}`);
      }
    }
    if (filters.recherche) {
      values.push(`%${filters.recherche.replace(/[\\%_]/g, "\\$&")}%`);
      where.push(`(titre ILIKE $${values.length} ESCAPE '\\' OR numero ILIKE $${values.length} ESCAPE '\\' OR cree_par ILIKE $${values.length} ESCAPE '\\')`);
    }
    if (filters.date_debut) {
      values.push(filters.date_debut);
      where.push(`date_fin >= $${values.length}`);
    }
    if (filters.date_fin) {
      values.push(filters.date_fin);
      where.push(`date_debut <= $${values.length}`);
    }
    const { rows } = await tenantQuery<ArreteRow>(
      tenantId,
      `SELECT id, numero, statut, payload, signature_snapshot FROM arretes WHERE ${where.join(" AND ")} ORDER BY created_at DESC`,
      values,
    );
    res.json({ data: rows.map(fromRow), success: true });
  } catch (error) {
    console.error("Erreur lors de la liste des arrêtés :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.get("/:id", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const row = await getArrete(req.tenantId!, req.params.id);
    if (!row) {
      res.status(404).json({ data: null, success: false, error: "Arrêté non trouvé" });
      return;
    }
    res.json({ data: fromRow(row), success: true });
  } catch (error) {
    console.error("Erreur lors de la récupération de l'arrêté :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.get("/:id/pdf", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const row = await getArrete(req.tenantId!, req.params.id);
    if (!row) {
      res.status(404).json({ data: null, success: false, error: "Arrêté non trouvé" });
      return;
    }
    const arrete = fromRow(row);
    const tenantResult = await getPool().query<{ nom: string; code_postal: string; adresse: string | null; configuration: Record<string, unknown> }>(
      "SELECT nom, code_postal, configuration->>'adresse' AS adresse, configuration FROM tenants WHERE id = $1 AND actif = true",
      [req.tenantId],
    );
    const tenantRow = tenantResult.rows[0];
    if (!tenantRow) {
      res.status(404).json({ data: null, success: false, error: "Collectivité non trouvée" });
      return;
    }
    const idsReferencesLocales = arrete.references_locales_ids ?? [];
    const refs = arrete.references_locales_snapshot
      ? { rows: arrete.references_locales_snapshot }
      : idsReferencesLocales.length > 0
      ? await tenantQuery<{ label: string; numero: string | null; date: string | null; texte_applicable: string | null }>(
          req.tenantId!,
          "SELECT label, numero, date, texte_applicable FROM references_permanentes WHERE tenant_id = $1 AND actif = true AND id = ANY($2::uuid[]) ORDER BY categorie, code",
          [req.tenantId, idsReferencesLocales],
        )
      : { rows: [] as { label: string; numero: string | null; date: string | null; texte_applicable: string | null }[] };
    const tenant = {
      ...tenantRow.configuration,
      nom: tenantRow.nom,
      code_postal: tenantRow.code_postal,
      adresse: tenantRow.adresse,
      logo: typeof tenantRow.configuration.logo === "string" ? tenantRow.configuration.logo : undefined,
      tampon: typeof tenantRow.configuration.tampon === "string" ? tenantRow.configuration.tampon : undefined,
      nom_maire: typeof tenantRow.configuration.nom_maire === "string" ? tenantRow.configuration.nom_maire : undefined,
      titre_maire: typeof tenantRow.configuration.titre_maire === "string" ? tenantRow.configuration.titre_maire : undefined,
    };
    const referencesNationales = (arrete.references_nationales_snapshot ?? []).map((reference) => ({
      label: reference.title,
      numero: reference.source_id,
      date: reference.effective_from ?? reference.fetched_at,
      texte_applicable: null,
      version_label: reference.version_label,
    }));
    const pdfStream = await genererPdfArrete(
      {
        numero: arrete.numero,
        titre: arrete.titre,
        type_code: arrete.type_code,
        type_label: arrete.type_label,
        date_creation: arrete.date_creation,
        date_debut: arrete.date_debut,
        date_fin: arrete.date_fin,
        voies: arrete.voies,
        troncons: arrete.troncons.map((t) => ({ voie_id: t.voie_id, impact: t.impact, label: t.label, segment_debut: t.segment_debut, segment_fin: t.segment_fin, coordonnees: t.coordonnees, geometrie_type: t.geometrie_type })),
        annotations_carte: arrete.annotations_carte,
        donnees_formulaire: arrete.donnees_formulaire,
        signature: arrete.signature,
        considerants: arrete.considerants,
        derogations: arrete.derogations,
        articles_personnalises: arrete.articles_personnalises,
        clause_fourriere: arrete.clause_fourriere,
        clause_recours: arrete.clause_recours,
        perimetre: arrete.perimetre,
        recurrence: arrete.recurrence,
        cree_par: arrete.cree_par,
        statut: arrete.statut,
      },
      tenant,
      [...refs.rows, ...referencesNationales],
    );
    const safeNumero = arrete.numero.replace(/[^a-zA-Z0-9_-]/g, "_");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="arrete-${safeNumero}.pdf"`);
    pdfStream.pipe(res);
  } catch (error) {
    console.error("Erreur lors de la génération du PDF :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.post("/", requireAuth, requireRole("redacteur"), async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Partial<Arrete>;
  if (!body.titre?.trim() || !body.type_code) {
    res.status(400).json({ data: null, success: false, error: "Titre et type_code sont requis" });
    return;
  }
  try {
    const tenantId = req.tenantId!;
    const created = await withTenantTransaction(tenantId, async (client) => {
      const tenantRow = await client.query<{ nom: string }>("SELECT nom FROM tenants WHERE id = $1", [tenantId]);
      if (!tenantRow.rows[0]) throw new Error("Collectivité authentifiée introuvable.");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${tenantId}:${new Date().getFullYear()}`]);
      const count = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM arretes WHERE tenant_id = $1 AND date_creation >= date_trunc('year', CURRENT_DATE)",
        [tenantId],
      );
      const number = body.numero?.trim() || `AR-${new Date().getFullYear()}-${String(Number(count.rows[0]!.count) + 1).padStart(4, "0")}`;
      const referencesNationales = await figerReferencesNationales(client, body.type_code!);
      const arrete: Arrete = {
        ...(body as Arrete),
        id: body.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id) ? body.id : randomUUID(),
        numero: number,
        type_code: body.type_code!,
        type_label: body.type_label || body.type_code!,
        titre: body.titre!.trim(),
        commune: tenantRow.rows[0].nom.replace(/^Ville de /i, ""),
        commune_id: tenantId,
        statut: "brouillon",
        cree_par: req.user!.nom,
        date_creation: new Date().toISOString().slice(0, 10),
        date_debut: body.date_debut || "",
        date_fin: body.date_fin || "",
        voies: body.voies ?? [],
        troncons: body.troncons ?? [],
        versions: body.versions ?? [],
        references_nationales_snapshot: referencesNationales.length ? referencesNationales as Arrete["references_nationales_snapshot"] : body.references_nationales_snapshot,
        arrete_abrogation: null,
      };
      await client.query(
        `INSERT INTO arretes
          (id, tenant_id, numero, type_code, type_label, titre, statut, cree_par,
           date_creation, date_debut, date_fin, voies, troncons, versions, payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [arrete.id, tenantId, arrete.numero, arrete.type_code, arrete.type_label, arrete.titre,
          arrete.statut, arrete.cree_par, arrete.date_creation, dateOrNull(arrete.date_debut),
          dateOrNull(arrete.date_fin), JSON.stringify(arrete.voies), JSON.stringify(arrete.troncons), JSON.stringify(arrete.versions), JSON.stringify(arrete)],
      );
      return arrete;
    });
    res.status(201).json({ data: created, success: true });
  } catch (error) {
    console.error("Erreur lors de la création de l'arrêté :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.put("/:id", requireAuth, requireRole("redacteur"), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.tenantId!;
    const updated = await withTenantTransaction(tenantId, async (client) => {
      const tenantRow = await client.query<{ nom: string }>("SELECT nom FROM tenants WHERE id = $1", [tenantId]);
      if (!tenantRow.rows[0]) throw new Error("Collectivité authentifiée introuvable.");
      const { rows } = await client.query<ArreteRow>(
        "SELECT id, numero, statut, payload, signature_snapshot FROM arretes WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
        [tenantId, req.params.id],
      );
      const existingRow = rows[0];
      if (!existingRow) return null;
      const existing = fromRow(existingRow);
      if (existing.statut === "publie" && !existingRow.signature_snapshot) {
        const snapshot = { ...existing };
        await saveVersion(client, tenantId, snapshot, req.user?.id, true);
        await client.query("UPDATE arretes SET signature_snapshot = $1, date_signature = now() WHERE tenant_id = $2 AND id = $3", [snapshot, tenantId, existing.id]);
      }
      const body = req.body as Partial<Arrete>;
      const previousVersion = {
        version: existing.versions.length + 1,
        date: new Date().toISOString().slice(0, 10),
        auteur: req.user!.nom,
        motif: body.titre !== existing.titre ? "Modification du titre" : "Mise à jour",
        titre: existing.titre,
      };
      const next: Arrete = {
        ...existing,
        ...body,
        id: existing.id,
        commune: tenantRow.rows[0].nom.replace(/^Ville de /i, ""),
        commune_id: tenantId,
        numero: existing.numero,
        cree_par: existing.cree_par,
        statut: existing.statut === "brouillon" ? "brouillon" : "modifie",
        versions: [...existing.versions, previousVersion],
      };
      const referencesNationales = await figerReferencesNationales(client, next.type_code);
      if (referencesNationales.length) next.references_nationales_snapshot = referencesNationales as Arrete["references_nationales_snapshot"];
      await client.query(
        `UPDATE arretes SET type_code=$1, type_label=$2, titre=$3, statut=$4, date_debut=$5,
          date_fin=$6, voies=$7, troncons=$8, versions=$9, payload=$10
         WHERE tenant_id=$11 AND id=$12`,
        [next.type_code, next.type_label, next.titre, next.statut, dateOrNull(next.date_debut),
          dateOrNull(next.date_fin), JSON.stringify(next.voies), JSON.stringify(next.troncons), JSON.stringify(next.versions), JSON.stringify(next), tenantId, next.id],
      );
      return next;
    });
    if (!updated) {
      res.status(404).json({ data: null, success: false, error: "Arrêté non trouvé" });
      return;
    }
    res.json({ data: updated, success: true });
  } catch (error) {
    console.error("Erreur lors de la mise à jour de l'arrêté :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.post("/:id/abroger", requireAuth, requireRole("redacteur"), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.tenantId!;
    const result = await withTenantTransaction(tenantId, async (client) => {
      const { rows } = await client.query<ArreteRow>(
        "SELECT id, numero, statut, payload, signature_snapshot FROM arretes WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
        [tenantId, req.params.id],
      );
      const row = rows[0];
      if (!row) return { error: "missing" as const };
      const existing = fromRow(row);
      if (existing.statut === "abroge") return { error: "already" as const };
      if (existing.statut === "publie" && !row.signature_snapshot) {
        await saveVersion(client, tenantId, existing, req.user?.id, true);
        await client.query("UPDATE arretes SET signature_snapshot = $1, date_signature = now() WHERE tenant_id = $2 AND id = $3", [existing, tenantId, existing.id]);
      }
      const { motif } = req.body as { motif?: string };
      const next: Arrete = {
        ...existing,
        statut: "abroge",
        arrete_abrogation: {
          numero: `${existing.numero}-ABR`,
          date: new Date().toISOString().slice(0, 10),
          motif: motif?.trim() || "Abrogation sans motif spécifié",
        },
      };
      await client.query("UPDATE arretes SET statut='abroge', payload=$1 WHERE tenant_id=$2 AND id=$3", [JSON.stringify(next), tenantId, next.id]);
      return { data: next } as const;
    });
    if ("error" in result) {
      const notFound = result.error === "missing";
      res.status(notFound ? 404 : 400).json({ data: null, success: false, error: notFound ? "Arrêté non trouvé" : "Cet arrêté est déjà abrogé" });
      return;
    }
    res.json({ data: result.data, success: true });
  } catch (error) {
    console.error("Erreur lors de l'abrogation :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

const TRANSITIONS_VALIDES: Record<StatutArrete, StatutArrete[]> = {
  brouillon: ["en_relecture"],
  en_relecture: ["valide", "brouillon"],
  valide: ["publie"],
  publie: ["modifie", "abroge"],
  modifie: ["publie"],
  abroge: [],
};

router.patch("/:id/transition", requireAuth, requireRole("redacteur"), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.tenantId!;
    const result = await withTenantTransaction(tenantId, async (client) => {
      const { rows } = await client.query<ArreteRow>(
        "SELECT id, numero, statut, payload, signature_snapshot FROM arretes WHERE tenant_id=$1 AND id=$2 FOR UPDATE",
        [tenantId, req.params.id],
      );
      const row = rows[0];
      if (!row) return { error: "missing" as const };
      const existing = fromRow(row);
      const { nouveauStatut, commentaire } = req.body as { nouveauStatut?: StatutArrete; commentaire?: string };
      const allowed = nouveauStatut && TRANSITIONS_VALIDES[existing.statut]?.includes(nouveauStatut);
      if (!allowed) return { error: "transition" as const, statut: existing.statut, nouveauStatut };
      const author = req.user!.nom;
      const comments: Commentaire[] = [...(existing.commentaires ?? [])];
      if (commentaire?.trim()) comments.push({ id: uuidv4(), auteur: author, date: new Date().toISOString(), texte: commentaire.trim(), etape: nouveauStatut! });
      const next: Arrete = {
        ...existing,
        statut: nouveauStatut!,
        commentaires: comments,
        ...(nouveauStatut === "valide" ? { valideur: author, date_validation: new Date().toISOString().slice(0, 10) } : {}),
      };
      if (nouveauStatut === "publie") {
        await saveVersion(client, tenantId, next, req.user?.id, true);
        await client.query("UPDATE arretes SET signature_snapshot=$1, date_signature=now() WHERE tenant_id=$2 AND id=$3", [next, tenantId, next.id]);
      }
      await client.query("UPDATE arretes SET statut=$1, payload=$2 WHERE tenant_id=$3 AND id=$4", [next.statut, JSON.stringify(next), tenantId, next.id]);
      return { data: next } as const;
    });
    if ("error" in result) {
      if (result.error === "missing") {
        res.status(404).json({ data: null, success: false, error: "Arrêté non trouvé" });
      } else {
        res.status(400).json({ data: null, success: false, error: `Transition de \"${result.statut}\" vers \"${result.nouveauStatut}\" non autorisée` });
      }
      return;
    }
    res.json({ data: result.data, success: true });
  } catch (error) {
    console.error("Erreur lors de la transition :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

router.get("/export/csv", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tenantId = req.tenantId!;
    const filters = req.query as { statut?: string; type_code?: string };
    const values: unknown[] = [tenantId];
    const where = ["tenant_id=$1"];
    if (filters.statut) { values.push(filters.statut); where.push(`statut=$${values.length}`); }
    if (filters.type_code) { values.push(filters.type_code); where.push(`type_code=$${values.length}`); }
    const { rows } = await tenantQuery<ArreteRow>(tenantId, `SELECT id, numero, statut, payload, signature_snapshot FROM arretes WHERE ${where.join(" AND ")} ORDER BY created_at DESC`, values);
    const result = rows.map(fromRow);
    const escape = (v: string) => v.includes(",") || v.includes('"') || v.includes("\n") ? `"${v.replace(/"/g, '""')}"` : v;
    const row = (columns: string[]) => columns.map(escape).join(",");
    const header = row(["Numero", "Titre", "Type", "Statut", "Date", "Voies concernees", "Date debut", "Date fin"]);
    const lines = result.map((a) => row([a.numero, a.titre, a.type_label, a.statut, a.date_creation, a.voies.join(" ; "), a.date_debut, a.date_fin]));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="arretes.csv"');
    res.send("\uFEFF" + [header, ...lines].join("\n"));
  } catch (error) {
    console.error("Erreur export CSV arrêtés :", error);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  }
});

export default router;

