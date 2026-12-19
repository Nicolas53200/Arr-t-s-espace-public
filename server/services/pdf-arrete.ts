import PDFDocument from "pdfkit";
import type { Readable } from "stream";
import type { AnnotationCarte, Recurrence } from "../../src/types/domain.js";

interface ArreteData {
  numero: string;
  titre: string;
  type_label: string;
  date_creation: string;
  date_debut: string;
  date_fin: string;
  voies: string[];
  troncons: { voie_id: string; impact: string; label?: string; coordonnees?: [number, number][]; geometrie_type?: "LineString" | "Polygon" }[];
  annotations_carte?: AnnotationCarte[];
  donnees_formulaire?: Record<string, string | boolean>;
  recurrence?: Recurrence;
  cree_par: string;
  statut: string;
}

interface TenantData {
  nom: string;
  code_postal: string;
  logo?: string;
}

interface ReferenceVisa {
  label: string;
  numero: string;
  date: string;
  texte_applicable?: string | null;
  version_label?: string;
}

const COULEURS = {
  primaire: "#1E3A5F",
  texte: "#1C1F1B",
  secondaire: "#6B6A60",
  bordure: "#D8D5C8",
  fond: "#F4F2EC",
};

function formatDateFr(d: string, avecHeure = false): string {
  if (!d) return "—";
  const match = d.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!match) return d;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  const partieDate = date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
  if (!avecHeure || !match[4]) return partieDate;
  return `${partieDate} à ${Number(match[4])} h${match[5] === "00" ? "" : ` ${match[5]}`}`;
}

function heureDepuisDate(date?: string): string | undefined {
  return date?.match(/T(\d{2}:\d{2})/)?.[1];
}

function formaterHeure(v?: string): string {
  return v && /^\d{2}:\d{2}$/.test(v) ? `${Number(v.slice(0, 2))} h${v.slice(3) === "00" ? "" : ` ${v.slice(3)}`}` : "";
}

function recurrenceTexte(recurrence?: Recurrence, dateDebut?: string, dateFin?: string): string {
  if (!recurrence) return "";
  if (recurrence.type === "permanent") return "en permanence";
  if (recurrence.type === "hebdomadaire") {
    const ordre = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"] as const;
    const jours = ordre.filter((jour) => recurrence.jours?.includes(jour));
    const joursTexte = jours.length === 0 ? "les jours hebdomadaires à préciser" : `chaque ${jours.length === 2 ? jours.join(" et ") : jours.length > 2 ? `${jours.slice(0, -1).join(", ")} et ${jours[jours.length - 1]}` : jours[0]}`;
    const debut = formaterHeure(recurrence.heure_debut ?? heureDepuisDate(dateDebut));
    const fin = formaterHeure(recurrence.heure_fin ?? heureDepuisDate(dateFin));
    return debut && fin ? `${joursTexte}, de ${debut} à ${fin}` : joursTexte;
  }
  if (recurrence.type === "mensuel") {
    const jours = [...(recurrence.jours_mois ?? [])].sort((a, b) => a - b).map((jour) => jour === 1 ? "1er" : String(jour));
    const joursTexte = jours.length === 0 ? "les jours du mois à préciser" : `${jours.length > 1 ? "les" : "le"} ${jours.length === 2 ? jours.join(" et ") : jours.length > 2 ? `${jours.slice(0, -1).join(", ")} et ${jours[jours.length - 1]}` : jours[0]} de chaque mois`;
    const debut = formaterHeure(recurrence.heure_debut ?? heureDepuisDate(dateDebut));
    const fin = formaterHeure(recurrence.heure_fin ?? heureDepuisDate(dateFin));
    return debut && fin ? `${joursTexte}, de ${debut} à ${fin}` : joursTexte;
  }
  const mois = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const debut = Number(recurrence.mois_debut), fin = Number(recurrence.mois_fin);
  const periode = debut >= 1 && debut <= 12 && fin >= 1 && fin <= 12 ? `chaque année, de ${mois[debut - 1]} à ${mois[fin - 1]}` : "la période annuelle à préciser";
  const heureDebut = formaterHeure(heureDepuisDate(dateDebut));
  const heureFin = formaterHeure(heureDepuisDate(dateFin));
  return heureDebut && heureFin ? `${periode}, de ${heureDebut} à ${heureFin}` : periode;
}

export async function genererPdfArrete(
  arrete: ArreteData,
  tenant: TenantData,
  references: ReferenceVisa[],
): Promise<Readable> {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 60, bottom: 60, left: 60, right: 60 },
    info: {
      Title: `${arrete.numero} — ${arrete.titre}`,
      Author: tenant.nom,
      Subject: "Arrêté municipal",
    },
  });

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  // En-tête : collectivité
  const logoMatch = tenant.logo?.match(/^data:image\/(?:png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
  if (logoMatch?.[1]) {
    try {
      const logoBuffer = Buffer.from(logoMatch[1], "base64");
      doc.image(logoBuffer, doc.page.margins.left + pageWidth / 2 - 30, 42, { fit: [60, 42], align: "center" });
      doc.moveDown(3.2);
    } catch {
      // Ignore unsupported/corrupt logo data and retain a readable text header.
    }
  }
  doc
    .fontSize(10)
    .fillColor(COULEURS.secondaire)
    .text("RÉPUBLIQUE FRANÇAISE", { align: "center" })
    .moveDown(0.3)
    .fontSize(14)
    .fillColor(COULEURS.primaire)
    .text(tenant.nom.toUpperCase(), { align: "center" })
    .moveDown(0.2)
    .fontSize(9)
    .fillColor(COULEURS.secondaire)
    .text(`Code postal : ${tenant.code_postal}`, { align: "center" })
    .moveDown(1.5);

  // Ligne de séparation
  doc
    .moveTo(doc.page.margins.left, doc.y)
    .lineTo(doc.page.margins.left + pageWidth, doc.y)
    .strokeColor(COULEURS.bordure)
    .lineWidth(1)
    .stroke()
    .moveDown(1);

  // Titre de l'arrêté
  doc
    .fontSize(8)
    .fillColor(COULEURS.secondaire)
    .text("ARRÊTÉ MUNICIPAL", { align: "center" })
    .moveDown(0.3)
    .fontSize(11)
    .fillColor(COULEURS.primaire)
    .text(arrete.numero, { align: "center" })
    .moveDown(0.5)
    .fontSize(13)
    .fillColor(COULEURS.texte)
    .text(arrete.titre, { align: "center" })
    .moveDown(0.3)
    .fontSize(9)
    .fillColor(COULEURS.secondaire)
    .text(`Type : ${arrete.type_label}`, { align: "center" })
    .moveDown(1.5);

  // Visas (références permanentes)
  if (references.length > 0) {
    doc
      .fontSize(10)
      .fillColor(COULEURS.texte)
      .text("VU :", { underline: true })
      .moveDown(0.3);

    for (const ref of references) {
      doc
        .fontSize(9)
        .fillColor(COULEURS.texte)
        .text(ref.version_label
          ? `• ${ref.label} — ${ref.version_label}`
          : `• ${ref.label} (n° ${ref.numero} du ${formatDateFr(ref.date)})`, {
          indent: 20,
        })
        .moveDown(0.2);
      if (ref.texte_applicable?.trim()) {
        doc.fontSize(8).fillColor(COULEURS.secondaire)
          .text(`Disposition locale renseignée par la commune — à vérifier : ${ref.texte_applicable}`, { indent: 34 })
          .moveDown(0.2);
      }
    }
    doc.moveDown(0.8);
  }

  // Considérants
  doc
    .fontSize(10)
    .fillColor(COULEURS.texte)
    .text("CONSIDÉRANT :", { underline: true })
    .moveDown(0.3)
    .fontSize(9)
    .text(
      `• La nécessité de réglementer la circulation et/ou le stationnement sur la voie publique ;`,
      { indent: 20 },
    )
    .moveDown(0.2)
    .text(`• Les impératifs de sécurité et de commodité de passage ;`, {
      indent: 20,
    })
    .moveDown(1);

  // ARRÊTE
  doc
    .fontSize(12)
    .fillColor(COULEURS.primaire)
    .text("ARRÊTE", { align: "center" })
    .moveDown(0.8);

  // Article 1 : Période
  doc
    .fontSize(10)
    .fillColor(COULEURS.texte)
    .text("Article 1 — Période d'application", { underline: true })
    .moveDown(0.3)
    .fontSize(9)
    .text(
      `Du ${formatDateFr(arrete.date_debut, !arrete.recurrence)} au ${formatDateFr(arrete.date_fin, !arrete.recurrence)}.`,
      { indent: 20 },
    )
    .moveDown(0.3);

  if (arrete.recurrence) {
    doc.fontSize(9).fillColor(COULEURS.texte)
      .text(`Les mesures prévues par le présent arrêté s'appliquent ${recurrenceTexte(arrete.recurrence)}.`, { indent: 20 })
      .moveDown(0.8);
  } else {
    doc.moveDown(0.5);
  }

  // Article 2 : Voies concernées
  doc
    .fontSize(10)
    .text("Article 2 — Voies concernées", { underline: true })
    .moveDown(0.3);

  for (const voie of arrete.voies) {
    doc.fontSize(9).text(`• ${voie}`, { indent: 20 }).moveDown(0.15);
  }
  doc.moveDown(0.8);

  const libellesFormulaire: Record<string, string> = {
    motif: "Motif",
    localisation: "Localisation déclarée",
    portee_vehicules: "Véhicules concernés par l’interdiction",
    acces_derogatoire: "Accès dérogatoires",
    justification_fermeture: "Justification de la fermeture",
    responsable_signalisation: "Responsable de la signalisation temporaire",
    itineraire_deviation: "Itinéraire de déviation",
    nature: "Nature des travaux",
    entreprise: "Entreprise intervenante",
    impact_circulation: "Impact sur la circulation",
    nom_evenement: "Manifestation",
    organisateur: "Organisateur",
    frequentation: "Fréquentation estimée",
    type_gestion: "Mode de gestion de la circulation",
    enlevement: "Enlèvement des véhicules",
    perimetre: "Périmètre",
  };
  const informations = Object.entries(arrete.donnees_formulaire ?? {})
    .filter(([key, value]) => key !== "deviation" && value !== "" && value !== false && value !== undefined)
    .map(([key, value]) => [libellesFormulaire[key] ?? key.replaceAll("_", " "), value === true ? "Oui" : String(value)] as const);
  if (informations.length > 0) {
    doc.fontSize(10).fillColor(COULEURS.texte).text("Informations de l’arrêté", { underline: true }).moveDown(0.3);
    for (const [label, value] of informations) {
      doc.fontSize(9).fillColor(COULEURS.texte).text(`${label} : ${value}`, { indent: 20 }).moveDown(0.15);
    }
    doc.moveDown(0.8);
  }

  // Article 3 : Mesures
  doc
    .fontSize(10)
    .text("Article 3 — Mesures de police", { underline: true })
    .moveDown(0.3)
    .fontSize(9)
    .text(
      "Les mesures de restriction de circulation et/ou de stationnement sont applicables conformément à la signalisation mise en place.",
      { indent: 20 },
    )
    .moveDown(0.8);

  // Article 4 : Exécution
  doc
    .fontSize(10)
    .text("Article 4 — Exécution", { underline: true })
    .moveDown(0.3)
    .fontSize(9)
    .text(
      "Le présent arrêté sera notifié aux services de police municipale, aux services techniques et à toute personne intéressée.",
      { indent: 20 },
    )
    .moveDown(1.5);

  // Signature
  doc
    .moveTo(doc.page.margins.left, doc.y)
    .lineTo(doc.page.margins.left + pageWidth, doc.y)
    .strokeColor(COULEURS.bordure)
    .lineWidth(0.5)
    .stroke()
    .moveDown(1);

  doc
    .fontSize(9)
    .fillColor(COULEURS.secondaire)
    .text(`Fait à ${tenant.nom.replace(/^Ville de /, "")}, le ${formatDateFr(arrete.date_creation)}`, {
      align: "right",
    })
    .moveDown(0.5)
    .fontSize(10)
    .fillColor(COULEURS.texte)
    .text(arrete.cree_par, { align: "right" })
    .moveDown(0.2)
    .fontSize(8)
    .fillColor(COULEURS.secondaire)
    .text("Par délégation du Maire", { align: "right" });

  const traces = arrete.troncons.filter((t) => t.coordonnees && t.coordonnees.length >= 2 &&
    t.coordonnees.every(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat)));
  const annotations = (arrete.annotations_carte ?? []).filter((annotation) => annotation.coordonnees.length >= (annotation.type === "sens_course" ? 2 : 1));
  if (traces.length > 0 || annotations.length > 0) {
    doc.addPage({ margins: { top: 54, bottom: 52, left: 48, right: 48 } });
    const mapX = doc.page.margins.left;
    const mapY = 112;
    const mapWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const mapHeight = 430;
    doc.font("Helvetica-Bold").fontSize(15).fillColor(COULEURS.primaire)
      .text("ANNEXE — PLAN DES VOIES ET ZONES CONCERNÉES", mapX, 52, { width: mapWidth });
    doc.font("Helvetica").fontSize(9).fillColor(COULEURS.secondaire)
      .text(`${tenant.nom} — ${arrete.titre}`, mapX, 76, { width: mapWidth });
    doc.roundedRect(mapX, mapY, mapWidth, mapHeight, 6).fillAndStroke("#F7F8F5", COULEURS.bordure);

    const allCoords = [...traces.flatMap((t) => t.coordonnees!), ...annotations.flatMap((a) => a.coordonnees)];
    const tileSize = 256;
    const mercator = (lng: number, lat: number, zoom: number): [number, number] => {
      const world = tileSize * 2 ** zoom;
      const safeLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
      const sinLat = Math.sin(safeLat * Math.PI / 180);
      return [world * (lng + 180) / 360, world * (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI))];
    };
    const zoomLimit = 19;
    const atMaxZoom = allCoords.map(([lng, lat]) => mercator(lng, lat, zoomLimit));
    const spanXAtMax = Math.max(...atMaxZoom.map((p) => p[0])) - Math.min(...atMaxZoom.map((p) => p[0]));
    const spanYAtMax = Math.max(...atMaxZoom.map((p) => p[1])) - Math.min(...atMaxZoom.map((p) => p[1]));
    const usableWidth = mapWidth - 36;
    const usableHeight = mapHeight - 36;
    let zoom = Math.max(2, Math.min(zoomLimit, Math.floor(zoomLimit + Math.log2(Math.min(usableWidth / Math.max(spanXAtMax, 1), usableHeight / Math.max(spanYAtMax, 1))) - 2)));
    while (zoom > 2) {
      const sample = allCoords.map(([lng, lat]) => mercator(lng, lat, zoom));
      const cols = Math.floor(Math.max(...sample.map((p) => p[0])) / tileSize) - Math.floor(Math.min(...sample.map((p) => p[0])) / tileSize) + 1;
      const rows = Math.floor(Math.max(...sample.map((p) => p[1])) / tileSize) - Math.floor(Math.min(...sample.map((p) => p[1])) / tileSize) + 1;
      if (cols * rows <= 16) break;
      zoom--;
    }
    const projected = allCoords.map(([lng, lat]) => mercator(lng, lat, zoom));
    let minX = Math.min(...projected.map((p) => p[0]));
    let maxX = Math.max(...projected.map((p) => p[0]));
    let minY = Math.min(...projected.map((p) => p[1]));
    let maxY = Math.max(...projected.map((p) => p[1]));
    const sourceWidth = Math.max(maxX - minX, 32);
    const sourceHeight = Math.max(maxY - minY, 32);
    const targetAspect = usableWidth / usableHeight;
    const sourceAspect = sourceWidth / sourceHeight;
    if (sourceAspect < targetAspect) {
      const expanded = sourceHeight * targetAspect;
      const extra = (expanded - sourceWidth) / 2;
      minX -= extra; maxX += extra;
    } else {
      const expanded = sourceWidth / targetAspect;
      const extra = (expanded - sourceHeight) / 2;
      minY -= extra; maxY += extra;
    }
    const scale = Math.min(usableWidth / (maxX - minX), usableHeight / (maxY - minY));
    const offsetX = mapX + (mapWidth - (maxX - minX) * scale) / 2;
    const offsetY = mapY + (mapHeight - (maxY - minY) * scale) / 2;
    const px = (lng: number, lat: number) => offsetX + (mercator(lng, lat, zoom)[0] - minX) * scale;
    const py = (lng: number, lat: number) => offsetY + (mercator(lng, lat, zoom)[1] - minY) * scale;

    // Fond IGN avec contexte routier. Une indisponibilité du service ne bloque pas le PDF.
    const firstTileX = Math.floor(minX / tileSize);
    const lastTileX = Math.floor(maxX / tileSize);
    const firstTileY = Math.floor(minY / tileSize);
    const lastTileY = Math.floor(maxY / tileSize);
    const tileJobs: Array<Promise<{ x: number; y: number; image: Buffer } | null>> = [];
    for (let tileY = firstTileY; tileY <= lastTileY; tileY++) {
      for (let tileX = firstTileX; tileX <= lastTileX; tileX++) {
        if (tileJobs.length >= 16) break;
        const url = `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${zoom}&TILEROW=${tileY}&TILECOL=${tileX}&FORMAT=image/png`;
        tileJobs.push(fetch(url, { signal: AbortSignal.timeout(6000) })
          .then(async (response) => response.ok ? { x: tileX, y: tileY, image: Buffer.from(await response.arrayBuffer()) } : null)
          .catch(() => null));
      }
    }
    const mapTiles = await Promise.all(tileJobs);
    doc.save().roundedRect(mapX, mapY, mapWidth, mapHeight, 6).clip();
    for (const tile of mapTiles) {
      if (!tile) continue;
      try {
        doc.image(tile.image, offsetX + (tile.x * tileSize - minX) * scale, offsetY + (tile.y * tileSize - minY) * scale, { width: tileSize * scale, height: tileSize * scale });
      } catch { /* Continue with the remaining tiles and overlays. */ }
    }
    doc.restore();
    doc.roundedRect(mapX, mapY, mapWidth, mapHeight, 6).strokeColor(COULEURS.bordure).lineWidth(0.7).stroke();
    const colors: Record<string, string> = {
      circulation_interdite: "#B91C1C", stationnement_interdit: "#D9730D", deviation: "#7C3AED",
      zone_reservee: "#0369A1", passage_maintenu: "#2F6B4F", alternat: "#92400E",
    };
    for (const trace of traces) {
      const points = trace.coordonnees!;
      const color = colors[trace.impact] ?? "#475569";
      if (trace.geometrie_type === "Polygon") {
        doc.save().fillColor(color, 0.2).strokeColor(color).lineWidth(2)
          .polygon(points.map(([lng, lat]) => [px(lng, lat), py(lng, lat)])).fillAndStroke().restore();
      } else {
        const [first, ...rest] = points;
        doc.lineWidth(9).strokeColor("#FFFFFF").moveTo(px(first![0], first![1]), py(first![0], first![1]));
        for (const point of rest) doc.lineTo(px(point[0], point[1]), py(point[0], point[1]));
        doc.stroke();
        doc.lineWidth(5).strokeColor(color).moveTo(px(first![0], first![1]), py(first![0], first![1]));
        for (const point of rest) doc.lineTo(px(point[0], point[1]), py(point[0], point[1]));
        doc.stroke();
      }
      const middle = points[Math.floor((points.length - 1) / 2)]!;
      doc.font("Helvetica-Bold").fontSize(8).fillColor(COULEURS.texte)
        .text(trace.label || trace.voie_id, px(middle[0], middle[1]) + 3, py(middle[0], middle[1]) - 13, { width: 140, lineBreak: false });
    }
    const annotationStyles: Record<AnnotationCarte["type"], { label: string; symbol: string; color: string }> = {
      sens_course: { label: "Sens de la course", symbol: "➤", color: "#7C3AED" },
      passage_secours: { label: "Passage secours", symbol: "S", color: "#047857" },
      traversee_autorisee: { label: "Traversée autorisée", symbol: "T", color: "#0369A1" },
      point_rassemblement: { label: "Point de rassemblement", symbol: "R", color: "#D97706" },
      point_libre: { label: "Annotation libre", symbol: "•", color: "#334155" },
    };
    for (const annotation of annotations) {
      const style = annotationStyles[annotation.type];
      const points = annotation.coordonnees;
      if (annotation.type === "sens_course") {
        doc.save().lineWidth(6).strokeColor(style.color).dash(8, { space: 4 }).moveTo(px(points[0]![0], points[0]![1]), py(points[0]![0], points[0]![1]));
        for (const point of points.slice(1)) doc.lineTo(px(point[0], point[1]), py(point[0], point[1]));
        doc.stroke().undash().restore();
        const from = points[points.length - 2]!;
        const to = points[points.length - 1]!;
        const ax = px(to[0], to[1]); const ay = py(to[0], to[1]);
        const angle = Math.atan2(py(to[0], to[1]) - py(from[0], from[1]), px(to[0], to[1]) - px(from[0], from[1]));
        doc.save().fillColor(style.color).translate(ax, ay).rotate(angle * 180 / Math.PI)
          .polygon([[0, 0], [-12, -6], [-12, 6]]).fill().restore();
        const mid = points[Math.floor((points.length - 1) / 2)]!;
        doc.font("Helvetica-Bold").fontSize(8).fillColor(style.color).text(annotation.label, px(mid[0], mid[1]) + 3, py(mid[0], mid[1]) - 14, { width: 150 });
      } else {
        const [lng, lat] = points[0]!;
        const x = px(lng, lat); const y = py(lng, lat);
        doc.circle(x, y, 11).fillAndStroke(style.color, "#FFFFFF");
        doc.font("Helvetica-Bold").fontSize(9).fillColor("#FFFFFF").text(style.symbol, x - 6, y - 5, { width: 12, align: "center" });
        doc.font("Helvetica-Bold").fontSize(8).fillColor(COULEURS.texte).text(annotation.label, x + 14, y - 4, { width: 150, lineBreak: false });
      }
    }
    const impacts = [...new Set(traces.map((t) => t.impact))];
    let legendX = mapX;
    const legendY = mapY + mapHeight + 20;
    for (const impact of impacts) {
      const color = colors[impact] ?? "#475569";
      doc.roundedRect(legendX, legendY, 20, 6, 2).fill(color);
      const label = impact.replaceAll("_", " ");
      doc.font("Helvetica").fontSize(8).fillColor(COULEURS.texte).text(label, legendX + 25, legendY - 2, { lineBreak: false });
      legendX += 25 + doc.widthOfString(label) + 18;
    }
    for (const type of [...new Set(annotations.map((annotation) => annotation.type))]) {
      const style = annotationStyles[type];
      doc.circle(legendX + 6, legendY + 3, 5).fill(style.color);
      doc.font("Helvetica").fontSize(8).fillColor(COULEURS.texte).text(style.label, legendX + 14, legendY - 2, { lineBreak: false });
      legendX += 18 + doc.widthOfString(style.label) + 18;
    }
    doc.font("Helvetica-Oblique").fontSize(8).fillColor(COULEURS.secondaire)
      .text("Schéma généré à partir des tracés géographiques saisis dans Actes360. Vérifier la concordance avec le terrain avant signature.", mapX, legendY + 22, { width: mapWidth });
    doc.font("Helvetica").fontSize(7).fillColor(COULEURS.secondaire)
      .text("Fond cartographique : © IGN – Géoplateforme", mapX, legendY + 34, { width: mapWidth, align: "right" });
  } else if (arrete.troncons.length > 0) {
    doc.addPage({ margins: { top: 54, bottom: 52, left: 48, right: 48 } });
    doc.font("Helvetica-Bold").fontSize(14).fillColor(COULEURS.primaire)
      .text("ANNEXE — PLAN DES VOIES ET ZONES CONCERNÉES", 48, 52);
    doc.font("Helvetica").fontSize(10).fillColor("#7C2D12")
      .text("Le plan ne peut pas être généré car les tracés géographiques ne sont pas enregistrés. Ajoutez-les sur la carte avant de produire le PDF à signer.", 48, 92, { width: 500 });
  }

  // Pied de page
  const bottomY = doc.page.height - doc.page.margins.bottom - 20;
  doc
    .fontSize(7)
    .fillColor(COULEURS.secondaire)
    .text(
      `Document généré automatiquement — ${tenant.nom} — ${arrete.numero}`,
      doc.page.margins.left,
      bottomY,
      { align: "center", width: pageWidth },
    );

  doc.end();
  return doc as unknown as Readable;
}
