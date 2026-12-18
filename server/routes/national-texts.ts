import { Router } from "express";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../types.js";
import { requireAuth } from "../middleware/auth.js";
import { getPool } from "../db/pool.js";
import { TEXTES_NATIONAUX } from "../services/national-texts.js";

const router = Router();

router.get("/", requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const { rows } = await getPool().query<{
      id: string; source_id: string; title: string; url: string; last_checked_at: string | null; source_version_id: string | null;
      version_label: string | null; content: string | null; effective_from: string | null; fetched_at: string | null; versions_count: number;
    }>(
      `SELECT t.id, t.source_id, t.title, t.url, t.last_checked_at, v.source_version_id,
              v.version_label, v.content, v.effective_from, v.fetched_at,
              (SELECT count(*)::int FROM national_text_versions all_versions WHERE all_versions.text_id = t.id) AS versions_count
       FROM national_texts t
       LEFT JOIN national_text_versions v ON v.id = t.latest_version_id
       WHERE t.source = 'legifrance'`,
    );
    const byId = new Map(rows.map((row) => [row.source_id, row]));
    const data = TEXTES_NATIONAUX.map((text) => byId.get(text.id) ?? {
      id: "", source_id: text.id, title: text.title, url: text.url, last_checked_at: null, source_version_id: null,
      version_label: null, content: null, effective_from: null, fetched_at: null, versions_count: 0,
    });
    res.json({ data, success: true });
  } catch (error) {
    console.error("Erreur de lecture des textes nationaux :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de charger les textes nationaux." });
  }
});

router.get("/:id/versions", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { rows } = await getPool().query(
      `SELECT v.id, v.version_label, v.content, v.content_sha256, v.effective_from, v.fetched_at, v.source_version_id
       FROM national_text_versions v JOIN national_texts t ON t.id = v.text_id
       WHERE t.id = $1 ORDER BY v.fetched_at DESC`,
      [req.params.id],
    );
    res.json({ data: rows, success: true });
  } catch (error) {
    console.error("Erreur de lecture de l’historique juridique :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de charger les versions du texte." });
  }
});

export default router;
