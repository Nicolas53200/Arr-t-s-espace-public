import type { Arrete, CodeImpact, Troncon } from "@/types";

export const LIBELLES_IMPACT_PDF: Record<CodeImpact, string> = {
  circulation_interdite: "Circulation interdite",
  stationnement_interdit: "Stationnement interdit",
  deviation: "Déviation",
  zone_reservee: "Zone réservée",
  passage_maintenu: "Passage des secours maintenu",
  alternat: "Circulation alternée",
};

export function nomVoiePdf(troncon: Troncon, voies: string[]): string {
  return troncon.label || voies.find((voie) => voie.toLocaleLowerCase("fr-FR").includes(troncon.voie_id.toLocaleLowerCase("fr-FR"))) || "Voie à préciser";
}

export function lieuTronconPdf(troncon: Troncon, nom = troncon.label || troncon.voie_id): string {
  const numerotation = troncon.segment_debut && troncon.segment_fin
    ? `entre le n° ${troncon.segment_debut} et le n° ${troncon.segment_fin}`
    : "";
  const lieu = troncon.geometrie_type === "Polygon"
    ? `${nom} (zone délimitée sur le plan en annexe)`
    : troncon.geometrie_type === "LineString"
      ? `${nom} (portion${numerotation ? ` ${numerotation}` : " dessinée sur le plan en annexe"})`
      : numerotation ? `${nom}, ${numerotation}` : `${nom}, sur toute la voie`;
  return lieu;
}

export function mesuresVoiesPdf(troncons: Troncon[], voies: string[]): { impact: CodeImpact; label: string; lieux: string[] }[] {
  const groupes = new Map<CodeImpact, string[]>();
  for (const troncon of troncons) {
    const lieux = groupes.get(troncon.impact) ?? [];
    lieux.push(lieuTronconPdf(troncon, nomVoiePdf(troncon, voies)));
    groupes.set(troncon.impact, lieux);
  }
  return [...groupes.entries()].map(([impact, lieux]) => ({
    impact,
    label: LIBELLES_IMPACT_PDF[impact],
    lieux: [...new Set(lieux)],
  }));
}

export function mesurePrincipalePdf(arrete: Pick<Arrete, "type_label" | "troncons" | "donnees_formulaire">): string {
  const impacts = [...new Set(arrete.troncons.map((troncon) => LIBELLES_IMPACT_PDF[troncon.impact]))];
  const portee = String(arrete.donnees_formulaire?.["portee_vehicules"] ?? "").trim();
  return [...(impacts.length ? impacts : [arrete.type_label]), ...(portee ? [portee] : [])].join(" — ");
}

export function lieuxArretePdf(arrete: Pick<Arrete, "troncons" | "voies">): string {
  if (arrete.troncons.length === 0) return arrete.voies.join(" ; ") || "Lieu à préciser";
  return [...new Set(arrete.troncons.map((troncon) => lieuTronconPdf(troncon, nomVoiePdf(troncon, arrete.voies))))].join(" ; ");
}

