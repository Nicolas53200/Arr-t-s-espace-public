import type { Arrete, Reference, TenantInfo, Troncon } from "@/types";
import { lieuxArretePdf, mesurePrincipalePdf, mesuresVoiesPdf, nomVoiePdf } from "@/lib/pdf-document";

function buildArticleVoiesHtml(troncons: Troncon[], voies: string[]): string {
  if (troncons.length === 0) {
    const items = voies.map((v) => `<li>${escapeHtml(v)}</li>`).join("\n");
    return `<ul>\n${items}\n</ul>`;
  }

  const grouped = mesuresVoiesPdf(troncons, voies).filter((g) => g.impact !== "deviation");
  if (grouped.length === 0) {
    if (troncons.some((t) => t.impact === "deviation")) return "<p>Les voies empruntées par la déviation sont indiquées à l’article correspondant.</p>";
    const items = voies.map((v) => `<li>${escapeHtml(v)}</li>`).join("\n");
    return `<ul>\n${items}\n</ul>`;
  }
  let html = "";
  for (const group of grouped) {
    html += `<p style="margin:6pt 0 2pt;font-weight:bold;">${escapeHtml(group.label)} :</p>\n<ul>\n`;
    for (const lieu of group.lieux) html += `<li>${escapeHtml(lieu)}</li>\n`;
    html += `</ul>\n`;
  }
  const voiesSansTrace = voies.filter((voie) => !troncons.some((t) => nomVoiePdf(t, voies).toLocaleLowerCase("fr-FR") === voie.toLocaleLowerCase("fr-FR")));
  if (voiesSansTrace.length > 0) {
    html += `<p style="margin:6pt 0 2pt;font-weight:bold;">Autres voies concernées :</p>\n<ul>\n${voiesSansTrace.map((voie) => `<li>${escapeHtml(voie)}</li>`).join("\n")}\n</ul>\n`;
  }
  return html;
}

function decrireMesurePrincipale(arrete: Arrete): string {
  return mesurePrincipalePdf(arrete);
}

function decrireLieux(arrete: Arrete): string {
  return lieuxArretePdf(arrete);
}

function buildArticleDeviationHtml(arrete: Arrete): string {
  const deviations = arrete.troncons.filter((t) => t.impact === "deviation");
  const routeDemandee = arrete.donnees_formulaire?.["deviation"] === true;
  const itineraire = routeDemandee ? String(arrete.donnees_formulaire?.["itineraire_deviation"] ?? "").trim() : "";
  if (deviations.length === 0 && !itineraire) return "";

  let html = `<div class="article">
    <p class="article-titre">Article 3 — Itinéraire de déviation</p>
    <div class="article-contenu">`;
  if (itineraire) html += `<p>${escapeHtml(itineraire)}</p>`;
  if (deviations.length > 0) {
    html += `<ul>\n`;
    for (const t of deviations) {
      const voieName = t.label || arrete.voies.find((v) => v.toLowerCase().includes(t.voie_id.toLowerCase())) || "Voie de déviation à préciser";
      html += `<li>${escapeHtml(voieName)}</li>\n`;
    }
    html += `</ul>`;
  }
  html += `</div>
  </div>`;
  return html;
}

function buildAnnexeHtml(arrete: Arrete): string {
  const traces = arrete.troncons.filter((t) => t.coordonnees && t.coordonnees.length >= 2 &&
    t.coordonnees.every(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat)));
  const annotations = (arrete.annotations_carte ?? []).filter((a) => a.coordonnees.length >= (a.type === "sens_course" ? 2 : 1));
  if (traces.length === 0 && annotations.length === 0) return "";

  const coordinates = [...traces.flatMap((t) => t.coordonnees ?? []), ...annotations.flatMap((a) => a.coordonnees)];
  // Use the same IGN WMTS road map and Web Mercator projection as the server PDF.
  // Keep the affected geometry to about 60% of the panel so the surrounding streets
  // and the location within the town remain visible in the printed annex.
  const tileSize = 256;
  const mapBox = { x: 8, y: 8, width: 784, height: 504 };
  const mercator = (lng: number, lat: number, zoom: number): [number, number] => {
    const world = tileSize * 2 ** zoom;
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const sinLat = Math.sin(safeLat * Math.PI / 180);
    return [world * (lng + 180) / 360, world * (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI))];
  };
  const maxZoom = 19;
  const atMaxZoom = coordinates.map(([lng, lat]) => mercator(lng, lat, maxZoom));
  const spanXAtMax = Math.max(...atMaxZoom.map((p) => p[0])) - Math.min(...atMaxZoom.map((p) => p[0]));
  const spanYAtMax = Math.max(...atMaxZoom.map((p) => p[1])) - Math.min(...atMaxZoom.map((p) => p[1]));
  const zoomForContext = Math.floor(maxZoom + Math.log2(Math.min(
    mapBox.width * 0.6 / Math.max(spanXAtMax, 1),
    mapBox.height * 0.6 / Math.max(spanYAtMax, 1),
  )));
  let zoom = Math.max(2, Math.min(maxZoom, zoomForContext));
  let projected = coordinates.map(([lng, lat]) => mercator(lng, lat, zoom));
  let tileCount = (points: [number, number][]) =>
    (Math.floor(Math.max(...points.map((p) => p[0])) / tileSize) - Math.floor(Math.min(...points.map((p) => p[0])) / tileSize) + 1) *
    (Math.floor(Math.max(...points.map((p) => p[1])) / tileSize) - Math.floor(Math.min(...points.map((p) => p[1])) / tileSize) + 1);
  while (zoom > 2 && tileCount(projected) > 16) {
    zoom--;
    projected = coordinates.map(([lng, lat]) => mercator(lng, lat, zoom));
  }
  const centerX = (Math.min(...projected.map((p) => p[0])) + Math.max(...projected.map((p) => p[0]))) / 2;
  const centerY = (Math.min(...projected.map((p) => p[1])) + Math.max(...projected.map((p) => p[1]))) / 2;
  const viewWidth = Math.max((Math.max(...projected.map((p) => p[0])) - Math.min(...projected.map((p) => p[0]))) / 0.6, 48);
  const viewHeight = Math.max((Math.max(...projected.map((p) => p[1])) - Math.min(...projected.map((p) => p[1]))) / 0.6, 48);
  const viewAspect = mapBox.width / mapBox.height;
  const boundsWidth = Math.max(viewWidth, viewHeight * viewAspect);
  const boundsHeight = boundsWidth / viewAspect;
  const minX = centerX - boundsWidth / 2;
  const maxX = centerX + boundsWidth / 2;
  const minY = centerY - boundsHeight / 2;
  const maxY = centerY + boundsHeight / 2;
  const scale = mapBox.width / boundsWidth;
  const x = (lng: number, lat: number) => mapBox.x + (mercator(lng, lat, zoom)[0] - minX) * scale;
  const y = (lng: number, lat: number) => mapBox.y + (mercator(lng, lat, zoom)[1] - minY) * scale;
  const firstTileX = Math.floor(minX / tileSize);
  const lastTileX = Math.floor(maxX / tileSize);
  const firstTileY = Math.floor(minY / tileSize);
  const lastTileY = Math.floor(maxY / tileSize);
  const mapTiles: string[] = [];
  for (let tileY = firstTileY; tileY <= lastTileY; tileY++) {
    for (let tileX = firstTileX; tileX <= lastTileX; tileX++) {
      const tileLeft = mapBox.x + (tileX * tileSize - minX) * scale;
      const tileTop = mapBox.y + (tileY * tileSize - minY) * scale;
      const url = `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${zoom}&TILEROW=${tileY}&TILECOL=${tileX}&FORMAT=image/png`;
      mapTiles.push(`<image href="${url}" x="${tileLeft.toFixed(2)}" y="${tileTop.toFixed(2)}" width="${(tileSize * scale).toFixed(2)}" height="${(tileSize * scale).toFixed(2)}" preserveAspectRatio="none"/>`);
    }
  }
  const colors: Record<string, string> = {
    circulation_interdite: "#B91C1C", stationnement_interdit: "#D9730D", deviation: "#7C3AED",
    zone_reservee: "#0369A1", passage_maintenu: "#2F6B4F", alternat: "#92400E",
  };
  const traceSvg = traces.map((trace) => {
    const points = trace.coordonnees ?? [];
    const d = points.map(([lng, lat], index) => `${index === 0 ? "M" : "L"} ${x(lng, lat).toFixed(1)} ${y(lng, lat).toFixed(1)}`).join(" ");
    const color = colors[trace.impact] ?? "#475569";
    const shape = trace.geometrie_type === "Polygon"
      ? `<path d="${d} Z" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="3"/>`
      : `<path d="${d}" fill="none" stroke="white" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
    const middle = points[Math.floor((points.length - 1) / 2)]!;
    return `${shape}<text x="${x(middle[0], middle[1]) + 7}" y="${y(middle[0], middle[1]) - 10}" font-family="Arial,sans-serif" font-size="13" font-weight="bold" fill="#17212B" stroke="white" stroke-width="4" paint-order="stroke">${escapeHtml(trace.label || trace.voie_id)}</text>`;
  }).join("");
  const symbols: Record<string, { label: string; symbol: string; color: string }> = {
    sens_course: { label: "Sens de course", symbol: "➤", color: "#7C3AED" },
    passage_secours: { label: "Passage secours", symbol: "S", color: "#047857" },
    traversee_autorisee: { label: "Traversée autorisée", symbol: "T", color: "#0369A1" },
    point_rassemblement: { label: "Point de rassemblement", symbol: "R", color: "#D97706" },
    point_libre: { label: "Annotation", symbol: "•", color: "#334155" },
  };
  const annotationSvg = annotations.map((annotation) => {
    const style = symbols[annotation.type] ?? symbols.point_libre!;
    if (annotation.type === "sens_course") {
      const d = annotation.coordonnees.map(([lng, lat], index) => `${index === 0 ? "M" : "L"} ${x(lng, lat).toFixed(1)} ${y(lng, lat).toFixed(1)}`).join(" ");
      const [lng, lat] = annotation.coordonnees[annotation.coordonnees.length - 1]!;
      return `<path d="${d}" fill="none" stroke="${style.color}" stroke-width="5" stroke-dasharray="9 5" marker-end="url(#arrow)"/><text x="${x(lng, lat) + 8}" y="${y(lng, lat) - 8}" font-family="Arial,sans-serif" font-size="12" font-weight="bold" fill="${style.color}" stroke="white" stroke-width="4" paint-order="stroke">${escapeHtml(annotation.label || style.label)}</text>`;
    }
    const [lng, lat] = annotation.coordonnees[0]!;
    return `<circle cx="${x(lng, lat)}" cy="${y(lng, lat)}" r="13" fill="${style.color}" stroke="white" stroke-width="2"/><text x="${x(lng, lat)}" y="${y(lng, lat) + 4}" text-anchor="middle" font-size="12" font-weight="bold" fill="white">${style.symbol}</text><text x="${x(lng, lat) + 17}" y="${y(lng, lat) + 4}" font-family="Arial,sans-serif" font-size="12" font-weight="bold" fill="#17212B" stroke="white" stroke-width="4" paint-order="stroke">${escapeHtml(annotation.label || style.label)}</text>`;
  }).join("");
  return `<section class="annexe-plan">
    <h2>ANNEXE — PLAN DES VOIES ET ZONES CONCERNÉES</h2>
    <p>${escapeHtml(arrete.commune ?? "Commune")} — ${escapeHtml(arrete.titre)}</p>
    <svg viewBox="0 0 800 520" role="img" aria-label="Plan cartographique des voies concernées">
      <defs><marker id="arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="#7C3AED"/></marker><clipPath id="mapClip"><rect x="1" y="1" width="798" height="518" rx="8"/></clipPath></defs>
      <rect x="1" y="1" width="798" height="518" rx="8" fill="#F7F8F5" stroke="#D8D5C8"/>
      <g clip-path="url(#mapClip)">${mapTiles.join("")}${traceSvg}${annotationSvg}</g>
      <rect x="1" y="1" width="798" height="518" rx="8" fill="none" stroke="#D8D5C8"/>
      <text x="768" y="34" text-anchor="middle" font-size="18" font-weight="bold" fill="#1E3A5F">N</text>
      <path d="M768 42 L760 62 L768 56 L776 62 Z" fill="#1E3A5F"/>
      <text x="16" y="502" font-family="Arial,sans-serif" font-size="9" fill="#334155" stroke="white" stroke-width="3" paint-order="stroke">Fond cartographique : © IGN – Géoplateforme</text>
    </svg>
    <p class="annexe-note">Fond cartographique IGN et tracés saisis dans l’application. Vérifier la lisibilité et la concordance avec le terrain avant signature.</p>
  </section>`;
}

function buildAvantSignatureAlert(arrete: Arrete): string {
  const donnees = arrete.donnees_formulaire ?? {};
  const aCompleter: string[] = [];
  if (arrete.type_code === "circulation_interdite") {
    if (!String(donnees["portee_vehicules"] ?? "").trim()) {
      aCompleter.push("préciser les catégories de véhicules interdites (par exemple : tous véhicules, dans les deux sens)");
    }
    if (!String(donnees["justification_fermeture"] ?? "").trim()) {
      aCompleter.push("motiver concrètement la nécessité de la fermeture totale");
    }
    if (!String(donnees["acces_derogatoire"] ?? "").trim()) {
      aCompleter.push("préciser les éventuelles dérogations d’accès");
    }
    if (!String(donnees["responsable_signalisation"] ?? "").trim()) {
      aCompleter.push("désigner le responsable de la signalisation temporaire");
    }
    if (arrete.troncons.some((t) => {
      const nomVoie = t.label || arrete.voies.find((v) => v.toLowerCase().includes(t.voie_id.toLowerCase())) || "";
      return !nomVoie.trim() || /^(voie|tronçon|segment)(?:\s+\d+)?$/i.test(nomVoie.trim());
    })) {
      aCompleter.push("nommer précisément chaque voie ou tronçon concerné");
    }
    if (donnees["deviation"] === true && !String(donnees["itineraire_deviation"] ?? "").trim() &&
        !arrete.troncons.some((t) => t.impact === "deviation")) {
      aCompleter.push("décrire l'itinéraire de déviation");
    }
  }
  if (arrete.type_code === "marche" && !String(donnees["modalites_acces"] ?? "").trim()) {
    aCompleter.push("préciser la règle de circulation et d’accès applicable au marché");
  }

  if (aCompleter.length === 0) return "";
  return `<div class="alerte-complements">
    <strong>Projet incomplet — à compléter avant signature et mise en œuvre</strong>
    <ul>${aCompleter.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
  </div>`;
}

function formatDateFr(d: string, avecHeure = false): string {
  if (!d) return "—";
  const match = d.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!match) return d;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  const partieDate = date.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
  if (!avecHeure || !match[4]) return partieDate;
  return `${partieDate} à ${Number(match[4])} h${match[5] === "00" ? "" : ` ${match[5]}`}`;
}

const MOIS_RECURRENCE = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function joindreEnFrancais(elements: string[]): string {
  if (elements.length < 2) return elements[0] ?? "";
  if (elements.length === 2) return `${elements[0]} et ${elements[1]}`;
  return `${elements.slice(0, -1).join(", ")} et ${elements[elements.length - 1]}`;
}

function formatHeureRecurrence(heure?: string): string {
  if (!heure || !/^\d{2}:\d{2}$/.test(heure)) return "";
  const [h, m] = heure.split(":");
  return `${Number(h)} h${m === "00" ? "" : ` ${m}`}`;
}

function heureDepuisDate(date?: string): string | undefined {
  return date?.match(/T(\d{2}:\d{2})/)?.[1];
}

function buildRecurrenceText(arrete: Arrete): string {
  const recurrence = arrete.recurrence;
  if (!recurrence) return "";

  if (recurrence.type === "permanent") return "En permanence pendant la période de validité de l’arrêté.";

  if (recurrence.type === "hebdomadaire") {
    const ordre = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
    const jours = ordre.filter((jour) => recurrence.jours?.includes(jour as NonNullable<typeof recurrence.jours>[number]));
    const periode = jours.length > 0 ? `Chaque ${joindreEnFrancais(jours)}` : "Jours hebdomadaires à préciser";
    const debut = formatHeureRecurrence(recurrence.heure_debut ?? heureDepuisDate(arrete.date_debut));
    const fin = formatHeureRecurrence(recurrence.heure_fin ?? heureDepuisDate(arrete.date_fin));
    return debut && fin ? `${periode}, de ${debut} à ${fin}.` : `${periode} ; horaires à préciser.`;
  }

  if (recurrence.type === "mensuel") {
    const jours = [...(recurrence.jours_mois ?? [])].sort((a, b) => a - b).map((jour) => jour === 1 ? "1er" : String(jour));
    const periode = jours.length > 0 ? `${jours.length > 1 ? "Les" : "Le"} ${joindreEnFrancais(jours)} de chaque mois` : "Jours du mois à préciser";
    const debut = formatHeureRecurrence(recurrence.heure_debut ?? heureDepuisDate(arrete.date_debut));
    const fin = formatHeureRecurrence(recurrence.heure_fin ?? heureDepuisDate(arrete.date_fin));
    return debut && fin ? `${periode}, de ${debut} à ${fin}.` : `${periode} ; horaires à préciser.`;
  }

  const moisDebut = Number(recurrence.mois_debut);
  const moisFin = Number(recurrence.mois_fin);
  if (moisDebut >= 1 && moisDebut <= 12 && moisFin >= 1 && moisFin <= 12) {
    return `Chaque année, de ${MOIS_RECURRENCE[moisDebut - 1]} à ${MOIS_RECURRENCE[moisFin - 1]}.`;
  }
  return "Période annuelle à préciser.";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function extraireNomCommune(nomTenant: string): string {
  return nomTenant.replace(/^Ville de /, "");
}

function titrePrincipalPdf(arrete: Arrete): string {
  if (["circulation_interdite", "travaux", "alternat"].includes(arrete.type_code)) return "Réglementation temporaire de la circulation";
  if (arrete.type_code === "stationnement_interdit") return "Réglementation temporaire du stationnement";
  if (["manifestation", "manifestation_sportive", "marche"].includes(arrete.type_code)) return "Réglementation temporaire de la circulation";
  return arrete.type_label;
}

function buildConsiderantsHtml(arrete: Arrete): string {
  const custom = arrete.considerants?.filter((c) => c.trim().length > 0) ?? [];
  const donnees = arrete.donnees_formulaire ?? {};
  const considerants = custom.length > 0
    ? [...custom]
    : [
        "la nécessité de réglementer la circulation et/ou le stationnement sur la voie publique",
        "les impératifs de sécurité et de commodité de passage",
      ];
  const motif = String(donnees["motif"] ?? "").trim();
  const justification = String(donnees["justification_fermeture"] ?? "").trim();
  const ajouts = [
    motif ? `que la mesure répond au motif suivant : ${motif}` : "",
    justification ? `que la fermeture est rendue nécessaire par les éléments suivants : ${justification}` : "",
  ].filter(Boolean);

  for (const ajout of ajouts) {
    const contenu = ajout.toLocaleLowerCase("fr-FR");
    if (!considerants.some((c) => c.toLocaleLowerCase("fr-FR").includes(contenu))) {
      considerants.push(ajout);
    }
  }

  return considerants
    .map((c) => `<p class="considerant">CONSIDÉRANT ${escapeHtml(c)} ;</p>`)
    .join("\n");
}

function buildResumeHtml(arrete: Arrete): string {
  const donnees = arrete.donnees_formulaire ?? {};
  const motif = String(donnees["motif"] ?? donnees["nature"] ?? donnees["nom_evenement"] ?? "").trim();
  const justification = String(donnees["justification_fermeture"] ?? "").trim();
  const pourquoi = [motif, justification].filter(Boolean).join(" — ") || arrete.titre;
  const modalitesAcces = String(donnees["modalites_acces"] ?? "").trim();
  const quoi = [decrireMesurePrincipale(arrete), modalitesAcces].filter(Boolean).join(" — ");
  const voies = decrireLieux(arrete);
  const recurrence = buildRecurrenceText(arrete);
  const periode = recurrence
    ? `Du ${formatDateFr(arrete.date_debut)} au ${formatDateFr(arrete.date_fin)}${recurrence ? ` — ${recurrence}` : ""}`
    : `${formatDateFr(arrete.date_debut, true)}${arrete.date_fin ? ` au ${formatDateFr(arrete.date_fin, true)}` : ""}`;

  return `<section class="resume-faits" aria-label="Résumé de la mesure">
    <h2>EN BREF — POUR COMPRENDRE IMMÉDIATEMENT LA MESURE</h2>
    <p><strong>MESURE</strong><span>${escapeHtml(quoi || arrete.titre)}</span></p>
    <p><strong>LIEU CONCERNÉ</strong><span>${escapeHtml(voies)}</span></p>
    <p><strong>PÉRIODE D’APPLICATION</strong><span>${escapeHtml(periode)}</span></p>
    <p><strong>MOTIF</strong><span>${escapeHtml(pourquoi || arrete.titre)}</span></p>
  </section>`;
}

function buildArticlesHtml(
  arrete: Arrete,
  voiesDetailHtml: string,
  deviationHtml: string,
  annexeHtml: string,
): string {
  let articleNum = 1;
  let html = "";

  // Article — Période d'application
  const recurrence = buildRecurrenceText(arrete);
  const periode = recurrence
    ? `Du ${formatDateFr(arrete.date_debut)} au ${formatDateFr(arrete.date_fin)}.`
    : `Du ${formatDateFr(arrete.date_debut, true)} au ${formatDateFr(arrete.date_fin, true)}.`;
  html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — Période d’application</p>
    <p class="article-contenu">${escapeHtml(periode)}</p>
    ${recurrence ? `<p class="article-contenu">Les mesures prévues par le présent arrêté s’appliquent ${escapeHtml(recurrence.charAt(0).toLocaleLowerCase("fr-FR") + recurrence.slice(1))}</p>` : ""}
  </div>\n`;
  articleNum++;

  // Article — Mesures précises, avec détail par voie ou zone
  html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — Mesures par voie et par zone</p>
    <div class="article-contenu">
      ${voiesDetailHtml}
    </div>
  </div>\n`;
  articleNum++;

  if (arrete.type_code === "circulation_interdite") {
    const portee = String(arrete.donnees_formulaire?.["portee_vehicules"] ?? "").trim();
    if (portee) {
      html += `<div class="article">
        <p class="article-titre">Article ${articleNum} — Portée de l’interdiction</p>
        <p class="article-contenu">La circulation est interdite ${escapeHtml(portee)}.</p>
      </div>\n`;
      articleNum++;
    }

  }

  if (arrete.type_code === "marche") {
    const modalitesAcces = String(arrete.donnees_formulaire?.["modalites_acces"] ?? "").trim();
    if (modalitesAcces) {
      html += `<div class="article">
        <p class="article-titre">Article ${articleNum} — Règle de circulation et d’accès</p>
        <p class="article-contenu">${escapeHtml(modalitesAcces)}</p>
      </div>\n`;
      articleNum++;
    }
  }

  // Article — Déviation (si applicable)
  const hasDeviation = Boolean(deviationHtml);
  if (hasDeviation) {
    // Le deviationHtml contient déjà son propre titre, on remplace le numéro
    html += deviationHtml.replace(
      /Article \d+ —/,
      `Article ${articleNum} —`,
    ) + "\n";
    articleNum++;
  }

  // Article — Dérogations (si renseignées)
  const accesChoisi = String(arrete.donnees_formulaire?.["acces_derogatoire"] ?? "").trim();
  const derogationsSaisies = arrete.derogations?.filter((d) => d.trim().length > 0) ?? [];
  const derogationsValides = [...new Set([
    ...derogationsSaisies,
    ...(accesChoisi && accesChoisi !== "Aucune dérogation" ? [accesChoisi] : []),
  ])];
  if (derogationsValides.length > 0 || accesChoisi === "Aucune dérogation") {
    html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — Acces derogatoire</p>
    <div class="article-contenu">
      ${derogationsValides.length > 0
        ? `<p>Par dérogation aux articles précédents, l’accès au périmètre réglementé reste autorisé aux :</p>
           <ul>${derogationsValides.map((d) => `<li>${escapeHtml(d)}</li>`).join("\n           ")}</ul>`
        : "<p>Aucune dérogation d’accès n’est prévue.</p>"}
    </div>
  </div>\n`;
    articleNum++;
  }

  // Article — Périmètre (si renseigné)
  if (arrete.perimetre?.trim()) {
    html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — Perimetre de la manifestation</p>
    <p class="article-contenu">${escapeHtml(arrete.perimetre)}</p>
  </div>\n`;
    articleNum++;
  }

  // Articles personnalisés
  const articlesPerso = arrete.articles_personnalises?.filter(
    (a) => a.titre.trim().length > 0 || a.contenu.trim().length > 0,
  ) ?? [];
  for (const art of articlesPerso) {
    const titre = art.titre.trim() || "Dispositions complementaires";
    html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — ${escapeHtml(titre)}</p>
    <p class="article-contenu">${escapeHtml(art.contenu)}</p>
  </div>\n`;
    articleNum++;
  }

  // Clause — Mise en fourrière
  if (arrete.clause_fourriere) {
    html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — Stationnement gênant</p>
    <p class="article-contenu">Les véhicules en stationnement gênant pourront faire l’objet d’un enlèvement dans les conditions prévues par le Code de la route.</p>
  </div>\n`;
    articleNum++;
  }

  // Article — Mise en place et entrée en vigueur
  const responsableSignalisation = String(arrete.donnees_formulaire?.["responsable_signalisation"] ?? "").trim();
  const demandeur = String(arrete.donnees_formulaire?.["demandeur"] ?? arrete.donnees_formulaire?.["entreprise"] ?? "").trim();
  const delaiSignalisation = String(arrete.donnees_formulaire?.["delai_signalisation"] ?? "").trim();
  const responsable = responsableSignalisation || demandeur;
  const texteSignalisation = [
    responsable
      ? `${responsable} assure la mise en place, le maintien et le retrait de la signalisation temporaire, conformément aux mesures du présent arrêté.`
      : "La signalisation temporaire correspondant aux mesures du présent arrêté est mise en place avant leur entrée en vigueur et maintenue pendant toute leur application.",
    delaiSignalisation ? `La signalisation est installée ${delaiSignalisation}.` : "",
  ].filter(Boolean).join(" ");
  html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — Signalisation et entrée en vigueur</p>
    <p class="article-contenu">${escapeHtml(texteSignalisation)}</p>
  </div>\n`;
  articleNum++;

  // Article — Exécution (toujours présent)
  html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — Exécution</p>
    <p class="article-contenu">Les autorités et services compétents sont chargés, chacun pour ce qui le concerne, de l’exécution du présent arrêté.</p>
  </div>\n`;
  articleNum++;

  // Clause — Recours contentieux
  if (arrete.clause_recours) {
    html += `<div class="article">
    <p class="article-titre">Article ${articleNum} — Voies et délais de recours</p>
    <p class="article-contenu">Le présent arrêté peut être contesté devant le tribunal administratif territorialement compétent, dans les délais et conditions prévus par les textes en vigueur. Les coordonnées du tribunal compétent sont à vérifier avant signature.</p>
  </div>\n`;
    articleNum++;
  }

  // Annexe (plan de déviation)
  html += annexeHtml;

  return html;
}

export function genererHtmlApercuPdf(
  arrete: Arrete,
  references: Reference[],
  nomCommune: string,
  codePostal: string,
  tenant?: TenantInfo,
): string {
  const commune = extraireNomCommune(nomCommune);
  const refsActives = references.filter((r) => r.actif);
  const referencesLocales = arrete.references_locales_snapshot?.length
    ? arrete.references_locales_snapshot
    : refsActives.filter((r) => r.categorie !== "base_legale" &&
        (!arrete.references_locales_ids || arrete.references_locales_ids.includes(r.id)));
  const arretePoliceCirculation = ["circulation_interdite", "travaux", "alternat"].includes(arrete.type_code) &&
    arrete.troncons.some((t) => ["circulation_interdite", "alternat"].includes(t.impact));
  const motifTravaux = arrete.type_code === "travaux" ||
    String(arrete.donnees_formulaire?.["motif"] ?? "").toLowerCase().includes("travaux");

  const visasNationaux = arrete.references_nationales_snapshot?.length
    ? arrete.references_nationales_snapshot.map((reference) =>
        `<p class="visa">VU ${escapeHtml(reference.title)} — ${escapeHtml(reference.version_label)} ;</p>`,
      )
    : arretePoliceCirculation
    ? [
        "Code général des collectivités territoriales, art. L. 2212-2",
        "Code général des collectivités territoriales, art. L. 2213-1",
        "Code général des collectivités territoriales, art. L. 2213-2",
        ...(motifTravaux ? ["Code de la route, art. R. 411-21-1"] : []),
        "Code de la route, art. R. 411-25",
        "Arrêté du 24 novembre 1967 relatif à la signalisation des routes et des autoroutes, art. 4",
      ].map((label) => `<p class="visa">VU ${escapeHtml(label)} ;</p>`)
    : refsActives
        .filter((r) => r.categorie === "base_legale")
        .filter((r) => r.code !== "cgct_l2212_4")
        .filter((r) => r.code !== "cspi_l211_1" || ["manifestation", "manifestation_sportive", "marche"].includes(arrete.type_code))
        .map((r) => {
          const label = r.code === "cr_r411_25"
            ? "Code de la route — art. R. 411-25 (signalisation des prescriptions)"
            : r.label;
          return `<p class="visa">VU ${escapeHtml(label)} ;</p>`;
        });

  const visasHtml = [
    ...visasNationaux,
    ...referencesLocales.map((r) => `<p class="visa">VU ${escapeHtml(r.label)} (n° ${escapeHtml(r.numero)} du ${formatDateFr(r.date)})${r.texte_applicable ? ` — ${escapeHtml(r.texte_applicable)}` : ""} ;</p>`),
  ].join("\n");

  const voiesDetailHtml = buildArticleVoiesHtml(arrete.troncons, arrete.voies);
  const deviationHtml = buildArticleDeviationHtml(arrete);
  const annexeHtml = buildAnnexeHtml(arrete);
  const alerteComplementsHtml = buildAvantSignatureAlert(arrete);

  const logoHtml = tenant?.logo
    ? `<img src="${tenant.logo}" alt="" class="logo-mairie" />`
    : `<div class="logo-placeholder">LOGO<br>À CONFIGURER</div>`;

  const adresseHtml = tenant?.adresse
    ? `<div class="adresse-mairie">${escapeHtml(tenant.adresse)}</div>`
    : "";

  const contactHtml = [
    tenant?.telephone ? `Tel. ${escapeHtml(tenant.telephone)}` : "",
    tenant?.email_contact ? escapeHtml(tenant.email_contact) : "",
  ].filter(Boolean).join(" — ");

  const titreMaire = tenant?.titre_maire ?? "Le Maire";
  const nomMaire = tenant?.nom_maire ?? arrete.cree_par;
  const codeDepartement = codePostal.match(/^(\d{2,3})/)?.[1] ?? "";
  const enteteDepartement = codeDepartement === "53" ? "Département de la Mayenne" : codeDepartement ? `Département n° ${codeDepartement}` : "";
  const titrePrincipal = titrePrincipalPdf(arrete);
  const lieux = [...new Set(arrete.troncons.map((t) => t.label?.trim()).filter((v): v is string => !!v))];
  const sousTitre = [arrete.titre, lieux.length ? lieux.join(", ") : ""].filter(Boolean).join(" — ");
  const tamponHtml = tenant?.tampon
    ? `<img src="${tenant.tampon}" alt="Cachet officiel" class="tampon-mairie" />`
    : "";

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>${escapeHtml(arrete.numero)} — ${escapeHtml(arrete.titre)}</title>
<style>
  @page {
    size: A4;
    margin: 16mm 18mm 16mm 18mm;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: "Times New Roman", "Liberation Serif", Times, serif;
    font-size: 11pt;
    line-height: 1.34;
    color: #1C1F1B;
    max-width: 174mm;
    margin: 0 auto;
    padding: 10mm;
  }
  @media print {
    body { padding: 0; max-width: none; }
  }
  .header { display: grid; grid-template-columns: 17mm minmax(0, 1fr) 54mm; align-items: center; gap: 4mm; text-align: left; margin-bottom: 12pt; padding-bottom: 8pt; border-bottom: 1px solid #D8D5C8; }
  .header-infos { min-width: 0; }
  .header-authority { text-align: right; font: 8.5pt/1.45 Arial, sans-serif; color: #6B6A60; letter-spacing: 0.06em; text-transform: uppercase; }
  .logo-placeholder { width: 17mm; height: 15mm; border: 1px dashed #9AAFC4; color: #6B6A60; display: flex; align-items: center; justify-content: center; text-align: center; font: bold 6.5pt/1.15 Arial, sans-serif; }
  .logo-mairie {
    width: 17mm;
    height: 15mm;
    object-fit: contain;
  }
  .header.has-logo .logo-mairie {
    max-width: 17mm;
    max-height: 15mm;
    margin: 0;
  }
  .header .republique {
    display: none;
    font-size: 8pt;
    color: #6B6A60;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .header .devise {
    font-size: 9pt;
    color: #6B6A60;
    font-style: italic;
    margin: 2pt 0 4pt;
  }
  .header .commune {
    font: bold 15pt Arial, sans-serif;
    font-weight: bold;
    color: #1E3A5F;
    text-transform: uppercase;
    margin: 0 0 3pt;
  }
  .header .adresse-mairie {
    font-size: 9pt;
    color: #6B6A60;
  }
  .header .code-postal {
    font-size: 9pt;
    color: #6B6A60;
  }
  .header .contact-mairie {
    font-size: 8pt;
    color: #A6A399;
    margin-top: 2pt;
  }
  .separator {
    border: none;
    border-top: 1px solid #D8D5C8;
    margin: 14pt 0;
  }
  .titre-arrete {
    text-align: center;
    margin: 10pt 0 12pt;
  }
  .titre-arrete .label-arrete {
    font-size: 9pt;
    color: #6B6A60;
    text-transform: uppercase;
    letter-spacing: 0.15em;
  }
  .titre-arrete .numero {
    font-size: 11pt;
    font-weight: bold;
    color: #1E3A5F;
    margin: 4pt 0;
    font-family: "Courier New", Courier, monospace;
  }
  .titre-arrete .titre {
    font-size: 15pt;
    font-weight: bold;
    margin: 4pt 0;
  }
  .titre-arrete .type-label {
    font-size: 10pt;
    color: #6B6A60;
  }
  .maire {
    text-align: center;
    font-weight: bold;
    font-size: 12pt;
    margin: 9pt 0;
  }
  .visa {
    font-size: 10.5pt;
    margin: 1pt 0 1pt 20pt;
    text-indent: -20pt;
    padding-left: 20pt;
  }
  .section-titre {
    font-size: 11pt;
    font-weight: bold;
    text-decoration: underline;
    margin: 8pt 0 4pt;
  }
  .considerant {
    font-size: 10.5pt;
    margin: 1pt 0 1pt 20pt;
  }
  .arrete-header {
    text-align: center;
    font-size: 14pt;
    font-weight: bold;
    color: #1E3A5F;
    margin: 12pt 0 8pt;
    letter-spacing: 0.2em;
  }
  .article {
    margin-bottom: 8pt;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .article-titre {
    font-size: 10.5pt;
    font-weight: bold;
    text-decoration: underline;
    margin-bottom: 4pt;
  }
  .article-contenu {
    font-size: 11pt;
    margin-left: 20pt;
  }
  .article-contenu ul {
    margin: 4pt 0;
    padding-left: 16pt;
  }
  .article-contenu li {
    margin: 2pt 0;
  }
  .annexe-plan {
    margin-top: 20pt;
    break-before: page;
    page-break-before: always;
  }
  .annexe-plan h2 {
    color: #1E3A5F;
    font: bold 14pt Arial, sans-serif;
    margin-bottom: 5pt;
  }
  .annexe-plan > p { font: 9pt Arial, sans-serif; color: #6B6A60; margin-bottom: 8pt; }
  .annexe-plan svg { display: block; width: 100%; max-height: 225mm; }
  .annexe-plan .annexe-note { margin-top: 8pt; font-style: italic; }
  .resume-faits {
    margin: 7pt 0 12pt;
    padding: 8pt 10pt;
    border: 1px solid #C8D6E5;
    border-left: 4px solid #1E3A5F;
    background: #F4F7FA;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .statut-projet {
    margin: 10pt 0 14pt;
    padding: 8pt 10pt;
    border: 1px solid #D97706;
    border-radius: 4pt;
    background: #FFFBEB;
    color: #92400E;
    font: bold 10pt Arial, sans-serif;
    text-align: center;
  }
  .resume-faits h2 {
    margin: 0 0 6pt;
    color: #1E3A5F;
    font: bold 9pt Arial, sans-serif;
    letter-spacing: 0.1em;
  }
  .resume-faits p {
    display: flex;
    gap: 8pt;
    margin: 3pt 0;
    font-size: 10pt;
  }
  .resume-faits strong {
    flex: 0 0 34mm;
    color: #1E3A5F;
    font: bold 8pt Arial, sans-serif;
  }
  .signature {
    text-align: right;
  }
  .signature .lieu-date {
    font-size: 10pt;
    color: #6B6A60;
  }
  .signature .titre-signataire {
    font-size: 10pt;
    color: #6B6A60;
    margin-top: 4pt;
  }
  .signature .auteur {
    font-size: 11pt;
    font-weight: bold;
    margin-top: 6pt;
  }
  .signature .delegation {
    font-size: 9pt;
    color: #6B6A60;
  }
  .signature .signature-image {
    max-height: 60pt;
    margin: 8pt 0;
    opacity: 0.85;
  }
  .signature-bloc {
    display: flex;
    justify-content: flex-end;
    align-items: flex-start;
    gap: 20pt;
    margin-top: 16pt;
  }
  .tampon-mairie {
    max-height: 90pt;
    max-width: 90pt;
    opacity: 0.75;
    object-fit: contain;
    margin-top: 8pt;
  }
  .alerte-complements {
    margin: 12pt 0 16pt;
    padding: 9pt 12pt;
    border: 1px solid #B42318;
    background: #FEF3F2;
    color: #7A271A;
    font-size: 10pt;
  }
  .alerte-complements ul {
    margin: 5pt 0 0;
    padding-left: 18pt;
  }
  .pieces-jointes {
    margin-top: 12pt;
    font-size: 10pt;
    color: #6B6A60;
  }
  .pieces-jointes .pj-titre {
    font-weight: bold;
    font-size: 10pt;
    margin-bottom: 4pt;
  }
  .pieces-jointes li {
    margin: 2pt 0;
    font-size: 9pt;
  }
  .footer {
    margin-top: 20pt;
    padding-top: 8pt;
    border-top: 1px solid #D8D5C8;
    font-size: 8pt;
    color: #6B6A60;
    text-align: center;
  }
  @media screen {
    body {
      background: #f5f5f0;
    }
    .page {
      background: white;
      padding: 25mm 20mm;
      max-width: 210mm;
      margin: 10mm auto;
      box-shadow: 0 2px 8px rgba(0,0,0,0.1);
    }
    .print-hint {
      text-align: center;
      padding: 8pt 12pt;
      background: #1E3A5F;
      color: white;
      font-family: system-ui, sans-serif;
      font-size: 11pt;
      margin-bottom: 10mm;
      border-radius: 4pt;
      max-width: 210mm;
      margin-left: auto;
      margin-right: auto;
    }
    .print-hint button {
      background: white;
      color: #1E3A5F;
      border: none;
      padding: 4pt 14pt;
      border-radius: 3pt;
      font-weight: bold;
      cursor: pointer;
      margin-left: 8pt;
      font-size: 11pt;
    }
  }
  @media print {
    .print-hint { display: none; }
    .page { box-shadow: none; margin: 0; padding: 0; max-width: none; }
  }
</style>
</head>
<body>
<div class="print-hint">
  Utilisez Ctrl+P ou Cmd+P pour enregistrer en PDF
  <button onclick="window.print()">Imprimer</button>
</div>
<div class="page">
  <div class="header">
    ${logoHtml}
    <div class="header-infos">
      <div class="commune">Mairie de ${escapeHtml(commune)}</div>
      <div class="devise">Acte de police de la circulation</div>
      ${adresseHtml}
      ${contactHtml ? `<div class="contact-mairie">${contactHtml}</div>` : ""}
    </div>
    <div class="header-authority">République française<br>${enteteDepartement ? `${escapeHtml(enteteDepartement)}<br>` : ""}Arrêté municipal</div>
  </div>

  <hr class="separator">

  <div class="titre-arrete">
    <div class="label-arrete">Arrêté municipal</div>
    <div class="numero">${escapeHtml(arrete.numero)}</div>
    <div class="titre">${escapeHtml(titrePrincipal)}</div>
    <div class="type-label">${escapeHtml(sousTitre)}</div>
  </div>

  ${buildResumeHtml(arrete)}

  ${arrete.statut === "publie" ? "" : `<div class="statut-projet">PROJET — NON PUBLIÉ — NON SIGNÉ</div>`}

  <p class="maire">${escapeHtml(titreMaire.toUpperCase())} DE ${escapeHtml(commune.toUpperCase())},</p>

  ${
    visasHtml.length > 0
      ? `<p class="section-titre">VU :</p>\n${visasHtml}`
      : ""
  }

  <p class="section-titre">CONSIDERANT :</p>
  ${buildConsiderantsHtml(arrete)}

  <div class="arrete-header">ARRÊTÉ</div>

  ${alerteComplementsHtml}

  ${buildArticlesHtml(arrete, voiesDetailHtml, deviationHtml, annexeHtml)}

  <hr class="separator">

  <div class="signature-bloc">
    ${tamponHtml}
    <div class="signature">
      <p class="lieu-date">Fait a ${escapeHtml(commune)}, le ${formatDateFr(arrete.date_creation)}</p>
      <p class="titre-signataire">${escapeHtml(titreMaire)}</p>
      <p class="auteur">${escapeHtml(nomMaire)}</p>
    </div>
  </div>

  ${arrete.pieces_jointes && arrete.pieces_jointes.length > 0 ? `
  <div class="pieces-jointes">
    <p class="pj-titre">Pieces jointes (${arrete.pieces_jointes.length}) :</p>
    <ul>
      ${arrete.pieces_jointes.map((pj) => `<li>${escapeHtml(pj.nom)}</li>`).join("\n      ")}
    </ul>
  </div>` : ""}

  <div class="footer">
    Document genere automatiquement — Mairie de ${escapeHtml(commune)} — ${escapeHtml(arrete.numero)}
  </div>
</div>
</body>
</html>`;

  return html;
}

export function ouvrirApercuPdf(
  arrete: Arrete,
  references: Reference[],
  nomCommune: string,
  codePostal: string,
  tenant?: TenantInfo,
): void {
  const html = genererHtmlApercuPdf(arrete, references, nomCommune, codePostal, tenant);
  const fenetre = window.open("", "_blank");
  if (fenetre) {
    fenetre.document.write(html);
    fenetre.document.close();
  }
}


