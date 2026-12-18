import { createHash } from "node:crypto";
import { getPool } from "../db/pool.js";
import type { PoolClient } from "pg";

export const TEXTES_NATIONAUX = [
  { id: "cgct-l2212-1", code: "Code général des collectivités territoriales", article: "L. 2212-1", codeId: "LEGITEXT000006070633", title: "CGCT — Article L. 2212-1 (police municipale)", url: "https://www.legifrance.gouv.fr/codes/id/LEGITEXT000006070633" },
  { id: "cgct-l2212-2", code: "Code général des collectivités territoriales", article: "L. 2212-2", codeId: "LEGITEXT000006070633", title: "CGCT — Article L. 2212-2 (ordre, sûreté, sécurité et salubrité publiques)", url: "https://www.legifrance.gouv.fr/codes/id/LEGITEXT000006070633" },
  { id: "cgct-l2212-4", code: "Code général des collectivités territoriales", article: "L. 2212-4", codeId: "LEGITEXT000006070633", title: "CGCT — Article L. 2212-4 (danger grave ou imminent)", url: "https://www.legifrance.gouv.fr/codes/id/LEGITEXT000006070633" },
  { id: "cgct-l2213-1", code: "Code général des collectivités territoriales", article: "L. 2213-1", codeId: "LEGITEXT000006070633", title: "CGCT — Article L. 2213-1 (circulation et stationnement)", url: "https://www.legifrance.gouv.fr/codes/id/LEGITEXT000006070633" },
  { id: "route-r411-8", code: "Code de la route", article: "R. 411-8", codeId: "LEGITEXT000006074228", title: "Code de la route — Article R. 411-8 (police de la circulation)", url: "https://www.legifrance.gouv.fr/codes/id/LEGITEXT000006074228" },
  { id: "route-r411-25", code: "Code de la route", article: "R. 411-25", codeId: "LEGITEXT000006074228", title: "Code de la route — Article R. 411-25 (signalisation routière)", url: "https://www.legifrance.gouv.fr/codes/id/LEGITEXT000006074228" },
  { id: "csi-l211-1", code: "Code de la sécurité intérieure", article: "L. 211-1", codeId: "LEGITEXT000025503132", title: "Code de la sécurité intérieure — Article L. 211-1 (manifestations)", url: "https://www.legifrance.gouv.fr/codes/id/LEGITEXT000025503132" },
] as const;

const REFERENCES_PAR_TYPE: Record<string, string[]> = {
  circulation_interdite: ["cgct-l2212-1", "cgct-l2212-2", "cgct-l2213-1", "route-r411-8", "route-r411-25"],
  stationnement_interdit: ["cgct-l2212-1", "cgct-l2212-2", "cgct-l2213-1", "route-r411-8", "route-r411-25"],
  alternat: ["cgct-l2212-1", "cgct-l2212-2", "cgct-l2213-1", "route-r411-8", "route-r411-25"],
  travaux: ["cgct-l2212-1", "cgct-l2212-2", "cgct-l2213-1", "route-r411-8", "route-r411-25"],
  manifestation: ["cgct-l2212-1", "cgct-l2212-2", "cgct-l2213-1", "route-r411-8", "route-r411-25", "csi-l211-1"],
  manifestation_sportive: ["cgct-l2212-1", "cgct-l2212-2", "cgct-l2213-1", "route-r411-8", "route-r411-25", "csi-l211-1"],
};

export async function figerReferencesNationales(client: PoolClient, typeCode: string) {
  const ids = REFERENCES_PAR_TYPE[typeCode];
  if (!ids?.length) return [];
  const { rows } = await client.query(
    `SELECT t.id, t.source_id, v.source_version_id, t.title, t.url, v.version_label, v.content, v.content_sha256,
            v.effective_from, v.fetched_at
     FROM national_texts t JOIN national_text_versions v ON v.id = t.latest_version_id
     WHERE t.source = 'legifrance' AND t.source_id = ANY($1::text[])
     ORDER BY array_position($1::text[], t.source_id)`,
    [ids],
  );
  return rows;
}

function htmlToText(value: string): string {
  return value.replace(/<\/(?:p|div|li|br|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"').replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
}

function getArticleContent(value: unknown): { content: string; effectiveFrom?: string } {
  const contents: string[] = [];
  let effectiveFrom: string | undefined;
  const visit = (node: unknown, key = ""): void => {
    if (Array.isArray(node)) { for (const child of node) visit(child, key); return; }
    if (!node || typeof node !== "object") {
      if (typeof node === "string") {
        if (["texteHtml", "texte", "contenu", "texteArticle"].includes(key)) {
          const text = htmlToText(node);
          if (text.length > 10) contents.push(text);
        }
        if (["dateDebut", "date_debut", "dateEffet"].includes(key) && /^\d{4}-\d{2}-\d{2}/.test(node)) effectiveFrom = node.slice(0, 10);
      }
      return;
    }
    for (const [childKey, child] of Object.entries(node)) visit(child, childKey);
  };
  visit(value);
  const content = [...new Set(contents)].join("\n\n");
  if (!content) throw new Error("Réponse Légifrance reçue sans contenu d’article exploitable.");
  return { content, ...(effectiveFrom ? { effectiveFrom } : {}) };
}

async function pisteToken(): Promise<string> {
  const clientId = process.env.PISTE_CLIENT_ID;
  const clientSecret = process.env.PISTE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Identifiants PISTE absents du serveur.");
  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetch("https://oauth.piste.gouv.fr/api/oauth/token", {
    method: "POST",
    headers: { Authorization: `Basic ${credentials}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: "grant_type=client_credentials&scope=openid",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Authentification PISTE refusée (${response.status}).`);
  const data = await response.json() as { access_token?: string };
  if (!data.access_token) throw new Error("PISTE n’a pas retourné de jeton d’accès.");
  return data.access_token;
}

async function trouverIdentifiantArticle(token: string, text: typeof TEXTES_NATIONAUX[number]): Promise<string> {
  const response = await fetch("https://api.piste.gouv.fr/dila/legifrance/lf-engine-app/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      fond: "CODE_DATE",
      recherche: {
        champs: [{ typeChamp: "NUM_ARTICLE", criteres: [{ typeRecherche: "EXACTE", valeur: text.article, operateur: "ET" }], operateur: "ET" }],
        filtres: [
          { facette: "NOM_CODE", valeurs: [text.code] },
          { facette: "DATE_VERSION", singleDate: Date.now() },
        ],
        pageNumber: 1, pageSize: 10, operateur: "ET", sort: "PERTINENCE", typePagination: "ARTICLE",
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Recherche Légifrance refusée pour ${text.article} (${response.status}).`);
  const data = await response.json();
  let articleId: string | undefined;
  const visit = (node: unknown): void => {
    if (articleId || !node) return;
    if (Array.isArray(node)) { for (const child of node) visit(child); return; }
    if (typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    for (const value of Object.values(record)) {
      if (typeof value === "string" && /^LEGIARTI\d{12}$/.test(value)) { articleId = value; return; }
      visit(value);
      if (articleId) return;
    }
  };
  visit(data);
  if (!articleId) throw new Error(`Article en vigueur introuvable sur Légifrance : ${text.article}.`);
  return articleId;
}

export async function synchroniserTextesNationaux(): Promise<{ misAJour: number; inchanges: number }> {
  const token = await pisteToken();
  const pool = getPool();
  let misAJour = 0;
  let inchanges = 0;
  for (const text of TEXTES_NATIONAUX) {
    const officialId = await trouverIdentifiantArticle(token, text);
    const response = await fetch("https://api.piste.gouv.fr/dila/legifrance/lf-engine-app/consult/getArticle", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ id: officialId }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Légifrance a refusé ${text.id} (${response.status}).`);
    const article = await response.json();
    const parsed = getArticleContent(article);
    const sha256 = createHash("sha256").update(parsed.content, "utf8").digest("hex");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<{ id: string; content_sha256: string | null }>(
        `INSERT INTO national_texts (source, source_id, title, url, last_checked_at)
         VALUES ('legifrance', $1, $2, $3, now())
         ON CONFLICT (source, source_id) DO UPDATE SET title = EXCLUDED.title, url = EXCLUDED.url, last_checked_at = now()
         RETURNING id, (SELECT content_sha256 FROM national_text_versions WHERE id = national_texts.latest_version_id) AS content_sha256`,
        [text.id, text.title, `https://www.legifrance.gouv.fr/codes/article_lc/${officialId}`],
      );
      const current = rows[0]!;
      if (current.content_sha256 === sha256) {
        inchanges++;
      } else {
        const label = parsed.effectiveFrom ? `Version en vigueur au ${parsed.effectiveFrom}` : `Version récupérée le ${new Date().toISOString().slice(0, 10)}`;
        const version = await client.query<{ id: string }>(
          `INSERT INTO national_text_versions (text_id, version_label, content, content_sha256, effective_from, source_version_id)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [current.id, label, parsed.content, sha256, parsed.effectiveFrom ?? null, officialId],
        );
        await client.query("UPDATE national_texts SET latest_version_id = $2, last_checked_at = now() WHERE id = $1", [current.id, version.rows[0]!.id]);
        misAJour++;
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }
  return { misAJour, inchanges };
}

export function demarrerSynchronisationAutomatique(): void {
  if (!process.env.PISTE_CLIENT_ID || !process.env.PISTE_CLIENT_SECRET) {
    console.info("Synchronisation Légifrance inactive : renseigner PISTE_CLIENT_ID et PISTE_CLIENT_SECRET côté serveur.");
    return;
  }
  const run = async () => {
    try {
      const result = await synchroniserTextesNationaux();
      console.info("Synchronisation Légifrance terminée :", result);
    } catch (error) {
      console.error("Échec de la synchronisation Légifrance :", error instanceof Error ? error.message : error);
    }
  };
  setTimeout(() => void run(), 8_000).unref();
  setInterval(() => void run(), 24 * 60 * 60 * 1000).unref();
}
