import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { MapContainer, TileLayer, Polyline, Polygon, Marker, Popup, useMapEvents, useMap } from "react-leaflet";
import L from "leaflet";
import { FOND_CARTE_ATTRIBUTION, FOND_CARTE_URL } from "@/config/map";
import { Pencil, Pentagon, MousePointer, Trash2, Check, Search, X, MapPin, Undo2, Zap, AlertTriangle, ArrowRightLeft } from "lucide-react";
import { TYPES_IMPACT } from "@/data/types-impact";
import { rechercherRues, type ResultatGeocodage } from "@/lib/geocodage";
import type { CodeImpact, Troncon, AnnotationCarte, TypeAnnotationCarte } from "@/types";

interface NominatimResult {
  display_name: string;
  lat: string;
  lon: string;
  osm_type?: string;
  geojson?: {
    type: string;
    coordinates: number[] | number[][] | number[][][];
  };
}

interface AlerteAdjacente {
  rue: string;
  sensUnique: boolean;
  direction?: string;
  distance: number;
}

type DrawMode = "select" | "identify" | "line" | "polygon" | "annotation";

interface IdentificationRue { lat: number; lng: number; nom?: string; precision?: string; erreur?: string; chargement: boolean; }

interface Props {
  troncons: Troncon[];
  onAdd: (t: Troncon) => void;
  onRemove: (idx: number) => void;
  onUpdateImpact: (idx: number, impact: CodeImpact) => void;
  onUpdateLabel?: (idx: number, label: string) => void;
  onUpdateCoords?: (idx: number, coords: [number, number][]) => void;
  centre?: [number, number];
  rueInitiale?: string;
  voiesInitiales?: { id: number; nom: string; impact: CodeImpact; touteRue: boolean; debut: string; fin: string }[];
  /** Code postal de la commune pour scoper la recherche de rues */
  communeCodePostal?: string;
  /** Nom de la commune pour les recherches */
  communeNom?: string;
  annotations?: AnnotationCarte[];
  onAddAnnotation?: (annotation: AnnotationCarte) => void;
  onRemoveAnnotation?: (id: string) => void;
}

const IMPACT_COULEURS: Record<string, string> = {};
for (const t of TYPES_IMPACT) IMPACT_COULEURS[t.code] = t.couleur;

function couleur(impact: string): string {
  return IMPACT_COULEURS[impact] ?? "#6B6A60";
}

function vertexIcon(color: string) {
  return L.divIcon({
    className: "",
    html: `<div style="width:10px;height:10px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.3);"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

function editVertexIcon(color: string) {
  return L.divIcon({
    className: "",
    html: `<div style="width:12px;height:12px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);cursor:move;"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

function midpointIcon() {
  return L.divIcon({
    className: "",
    html: `<div style="width:8px;height:8px;border-radius:50%;background:rgba(37,99,235,0.5);border:1.5px solid #2563EB;cursor:pointer;"></div>`,
    iconSize: [11, 11],
    iconAnchor: [5, 5],
  });
}

const ANNOTATION_INFO: Record<TypeAnnotationCarte, { label: string; symbole: string; couleur: string; forme: "point" | "ligne" }> = {
  sens_course: { label: "Sens de la course", symbole: "➤", couleur: "#7C3AED", forme: "ligne" },
  passage_secours: { label: "Passage secours", symbole: "S", couleur: "#047857", forme: "point" },
  traversee_autorisee: { label: "Traversée autorisée", symbole: "T", couleur: "#0369A1", forme: "point" },
  point_rassemblement: { label: "Point de rassemblement", symbole: "R", couleur: "#D97706", forme: "point" },
  point_libre: { label: "Annotation libre", symbole: "•", couleur: "#334155", forme: "point" },
};

function getAnnotationInfo(type: TypeAnnotationCarte) { return ANNOTATION_INFO[type]!; }

function annotationIcon(type: TypeAnnotationCarte, angle = 0) {
  const info = getAnnotationInfo(type);
  return L.divIcon({
    className: "",
    html: `<div title="${info.label}" style="width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${info.couleur};color:#fff;border:2px solid #fff;box-shadow:0 1px 5px #0006;font:bold 14px Arial;transform:rotate(${angle}deg)">${info.symbole}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function MapFlyTo({ position, zoom }: { position: [number, number] | null; zoom?: number }) {
  const map = useMap();
  useEffect(() => {
    if (position) map.flyTo(position, zoom ?? 17, { duration: 1 });
  }, [map, position, zoom]);
  return null;
}

function DrawHandler({
  mode,
  points,
  setPoints,
  impact,
  annotationType,
  onFinish,
  onFinishAnnotation,
}: {
  mode: DrawMode;
  points: [number, number][];
  setPoints: (p: [number, number][]) => void;
  impact: CodeImpact;
  annotationType: TypeAnnotationCarte;
  onFinish: (pts: [number, number][], type: "LineString" | "Polygon") => void;
  onFinishAnnotation: (type: TypeAnnotationCarte, pts: [number, number][]) => void;
}) {
  useMapEvents({
    click(e) {
      if (mode === "select" || mode === "identify") return;
      const pt: [number, number] = [e.latlng.lng, e.latlng.lat];
      if (mode === "annotation" && getAnnotationInfo(annotationType).forme === "point") {
        onFinishAnnotation(annotationType, [pt]);
        return;
      }
      setPoints([...points, pt]);
    },
    dblclick(e) {
      if (mode === "select" || mode === "identify" || points.length < 2) return;
      e.originalEvent.preventDefault();
      if (mode === "annotation") {
        onFinishAnnotation(annotationType, points);
        return;
      }
      const geoType = mode === "polygon" ? "Polygon" : "LineString";
      let finalPts = [...points];
      if (mode === "polygon" && finalPts.length >= 3) {
        finalPts = [...finalPts, finalPts[0]!];
      }
      onFinish(finalPts, geoType);
    },
  });

  const col = mode === "annotation" ? getAnnotationInfo(annotationType).couleur : couleur(impact);
  const latLngs = points.map((p) => [p[1], p[0]] as [number, number]);

  return (
    <>
      {points.length >= 2 && (mode === "line" || (mode === "annotation" && annotationType === "sens_course")) && (
        <Polyline positions={latLngs} pathOptions={{ color: col, weight: 5, opacity: 0.8, dashArray: "8 6" }} />
      )}
      {points.length >= 3 && mode === "polygon" && (
        <Polygon positions={latLngs} pathOptions={{ color: col, weight: 4, opacity: 0.8, fillColor: col, fillOpacity: 0.2, dashArray: "8 6" }} />
      )}
      {points.map((p, i) => (
        <Marker key={i} position={[p[1], p[0]]} icon={vertexIcon(col)} />
      ))}
    </>
  );
}

function IdentifyHandler({ mode, onIdentify }: { mode: DrawMode; onIdentify: (lat: number, lng: number) => void }) {
  useMapEvents({ click(event) { if (mode === "identify") onIdentify(event.latlng.lat, event.latlng.lng); } });
  return null;
}

function distSq(a: number[], b: number[]): number {
  return (a[0]! - b[0]!) ** 2 + (a[1]! - b[1]!) ** 2;
}

function orderMultiLineSegments(segments: number[][][]): number[][] {
  if (segments.length <= 1) return segments[0] ?? [];
  const used = new Array(segments.length).fill(false) as boolean[];
  const ordered: number[][] = [...segments[0]!];
  used[0] = true;

  for (let step = 1; step < segments.length; step++) {
    let bestIdx = -1;
    let bestDist = Infinity;
    let bestReverse = false;
    const tail = ordered[ordered.length - 1]!;

    for (let i = 0; i < segments.length; i++) {
      if (used[i]) continue;
      const seg = segments[i]!;
      const dStart = distSq(tail, seg[0]!);
      const dEnd = distSq(tail, seg[seg.length - 1]!);
      if (dStart < bestDist) { bestDist = dStart; bestIdx = i; bestReverse = false; }
      if (dEnd < bestDist) { bestDist = dEnd; bestIdx = i; bestReverse = true; }
    }

    if (bestIdx === -1) break;
    used[bestIdx] = true;
    const seg = bestReverse ? [...segments[bestIdx]!].reverse() : segments[bestIdx]!;
    const skip = distSq(tail, seg[0]!) < 0.000001 ? 1 : 0;
    ordered.push(...seg.slice(skip));
  }

  return ordered;
}

function extractLineCoords(geojson: NominatimResult["geojson"]): [number, number][] | null {
  if (!geojson) return null;
  if (geojson.type === "LineString") {
    return (geojson.coordinates as number[][]).map((c) => [c[0]!, c[1]!] as [number, number]);
  }
  if (geojson.type === "MultiLineString") {
    const lines = geojson.coordinates as number[][][];
    if (lines.length === 0) return null;
    const ordered = orderMultiLineSegments(lines);
    return ordered.map((c) => [c[0]!, c[1]!] as [number, number]);
  }
  if (geojson.type === "Point") {
    const c = geojson.coordinates as number[];
    return [[c[0]!, c[1]!]];
  }
  return null;
}

async function fetchRuesProches(lng: number, lat: number, rueBloquee: string): Promise<AlerteAdjacente[]> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=17`);
    const data = await res.json();
    const rueName = data?.address?.road || data?.address?.pedestrian || "";
    if (!rueName || rueName === rueBloquee) return [];
    return [{ rue: rueName, sensUnique: false, direction: undefined, distance: 0 }];
  } catch {
    return [];
  }
}

async function detectAlertesAsync(troncons: Troncon[]): Promise<AlerteAdjacente[]> {
  const blocked = troncons.filter((t) =>
    t.impact === "circulation_interdite" && t.coordonnees && t.coordonnees.length >= 2
  );
  if (blocked.length === 0) return [];

  const alertes: AlerteAdjacente[] = [];
  const seen = new Set<string>();

  for (const t of blocked) {
    const coords = t.coordonnees!;
    const rueBloquee = t.label || t.voie_id;
    const start = coords[0]!;
    const end = coords[coords.length - 1]!;

    const offsets = [
      { lng: start[0] + 0.0004, lat: start[1] },
      { lng: start[0] - 0.0004, lat: start[1] },
      { lng: start[0], lat: start[1] + 0.0003 },
      { lng: start[0], lat: start[1] - 0.0003 },
      { lng: end[0] + 0.0004, lat: end[1] },
      { lng: end[0] - 0.0004, lat: end[1] },
      { lng: end[0], lat: end[1] + 0.0003 },
      { lng: end[0], lat: end[1] - 0.0003 },
    ];

    for (let i = 0; i < offsets.length; i++) {
      const o = offsets[i]!;
      await new Promise((r) => setTimeout(r, i * 250));
      const rues = await fetchRuesProches(o.lng, o.lat, rueBloquee);
      for (const a of rues) {
        if (!seen.has(a.rue)) {
          seen.add(a.rue);
          const position = i < 4 ? "debut" : "fin";
          alertes.push({ ...a, direction: `Intersection ${position}` });
        }
      }
    }
  }

  return alertes;
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax, aby = by - ay;
  const apx = px - ax, apy = py - ay;
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / (abx * abx + aby * aby || 1)));
  const cx = ax + t * abx, cy = ay + t * aby;
  return Math.sqrt((px - cx) ** 2 + (py - cy) ** 2);
}

function routePassesDansRue(route: [number, number][], blocked: [number, number][]): boolean {
  if (blocked.length === 0) return false;
  const seuil = 0.0003;
  let nbProches = 0;
  if (blocked.length === 1) {
    for (const rp of route) {
      const d = Math.sqrt((rp[0] - blocked[0]![0]) ** 2 + (rp[1] - blocked[0]![1]) ** 2);
      if (d < seuil) nbProches++;
    }
    return nbProches > 2;
  }
  for (const rp of route) {
    for (let i = 0; i < blocked.length - 1; i++) {
      const dist = pointToSegmentDist(rp[0], rp[1], blocked[i]![0], blocked[i]![1], blocked[i + 1]![0], blocked[i + 1]![1]);
      if (dist < seuil) { nbProches++; break; }
    }
  }
  return nbProches > 2;
}

async function calculerDeviation(troncons: Troncon[]): Promise<[number, number][] | null> {
  const blocked = troncons.filter((t) =>
    t.impact === "circulation_interdite" && t.coordonnees && t.coordonnees.length >= 2
  );
  if (blocked.length === 0) return null;

  const coords = blocked[0]!.coordonnees!;
  const start = coords[0]!;
  const end = coords[coords.length - 1]!;
  const blockedInterior = coords.length > 4
    ? coords.slice(Math.floor(coords.length * 0.2), Math.ceil(coords.length * 0.8))
    : coords.length > 2
      ? coords.slice(1, -1)
      : [];

  try {
    const altUrl = `https://router.project-osrm.org/route/v1/driving/${start[0]},${start[1]};${end[0]},${end[1]}?overview=full&geometries=geojson&alternatives=3`;
    const res = await fetch(altUrl);
    const data = await res.json();
    if (data.routes && data.routes.length > 0) {
      const candidates = data.routes
        .map((r: { geometry: { coordinates: number[][] }; distance: number }) => ({
          coords: r.geometry.coordinates.map((c: number[]) => [c[0], c[1]] as [number, number]),
          distance: r.distance,
        }))
        .filter((r: { coords: [number, number][] }) => !routePassesDansRue(r.coords, blockedInterior));

      if (candidates.length > 0) {
        candidates.sort((a: { distance: number }, b: { distance: number }) => a.distance - b.distance);
        return candidates[0].coords;
      }
    }
  } catch {
    // continue to waypoint approach
  }

  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len === 0) return null;

  const midLng = (start[0] + end[0]) / 2;
  const midLat = (start[1] + end[1]) / 2;
  const distances = [0.005, 0.008, 0.012];
  const sides = [1, -1];

  for (const d of distances) {
    for (const side of sides) {
      const wpLng = midLng + (-dy / len) * d * side;
      const wpLat = midLat + (dx / len) * d * side;
      try {
        const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${start[0]},${start[1]};${wpLng},${wpLat};${end[0]},${end[1]}?overview=full&geometries=geojson`;
        const res = await fetch(osrmUrl);
        const data = await res.json();
        if (data.routes && data.routes[0]?.geometry?.coordinates) {
          const route = data.routes[0].geometry.coordinates.map((c: number[]) => [c[0], c[1]] as [number, number]);
          if (!routePassesDansRue(route, blockedInterior)) return route;
        }
      } catch {
        continue;
      }
    }
  }

  return null;
}

/**
 * Trace une rue via Overpass API (tous les tronçons) puis fallback Nominatim.
 * Retourne un tableau de segments [[lat,lng][], …] ou null.
 */
async function tracerRueOverpass(
  nomRue: string,
  communeNom: string | undefined,
): Promise<{ segments: [number, number][][]; label: string; lat: number; lng: number } | null> {
  // Helpers locaux
  const normaliser = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const STOP = new Set(["rue","avenue","av","boulevard","bd","place","pl","allee","impasse","chemin","passage","square","cours","route","rte","du","de","la","le","les","des","l","d","au","aux","et","a","en","sur"]);
  const motsCles = (nom: string) => normaliser(nom).split(" ").filter((m) => m.length > 1 && !STOP.has(m));
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

  try {
    const communeEsc = communeNom ? esc(communeNom) : "";
    const areaLine = communeEsc
      ? `area["name"~"^${communeEsc}$",i]["admin_level"~"^[78]$"]->.a;`
      : "";
    const inArea = communeEsc ? "(area.a)" : "";
    const mots = motsCles(nomRue);
    const kw = mots.length > 0 ? mots.join(".*") : esc(normaliser(nomRue));

    const query = `[out:json][timeout:15];\n${areaLine}\n(\n  way["name"~"${esc(kw)}",i]${inArea};\n);\nout geom;`;
    const resp = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      body: `data=${encodeURIComponent(query)}`,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(18_000),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!data.elements || data.elements.length === 0) return null;

    // Grouper par nom OSM, trouver le meilleur match
    const waysByName = new Map<string, { lat: number; lon: number }[][]>();
    for (const el of data.elements) {
      if (el.type === "way" && el.tags?.name && el.geometry?.length > 1) {
        const name = el.tags.name as string;
        if (!waysByName.has(name)) waysByName.set(name, []);
        waysByName.get(name)!.push(el.geometry);
      }
    }

    const inputMots = motsCles(nomRue);
    const nomNorm = normaliser(nomRue);
    let bestName: string | null = null;
    let bestScore = 0;
    for (const [osmName] of waysByName) {
      const osmNorm = normaliser(osmName);
      let score = 0;
      if (osmNorm === nomNorm) score = 10;
      else if (osmNorm.includes(nomNorm) || nomNorm.includes(osmNorm)) score = 5;
      else {
        const osmMots = motsCles(osmName);
        const communs = inputMots.filter((m) => osmMots.some((om) => om.includes(m) || m.includes(om)));
        score = communs.length > 0 ? communs.length * 2 : 0;
      }
      if (score > bestScore) { bestScore = score; bestName = osmName; }
    }

    if (!bestName || bestScore < 2) return null;

    const ways = waysByName.get(bestName)!;
    const segments: [number, number][][] = ways.map((geom) =>
      geom.map((p: { lat: number; lon: number }) => [p.lat, p.lon] as [number, number]),
    );
    let totalLat = 0, totalLng = 0, count = 0;
    for (const seg of segments) for (const [lat, lng] of seg) { totalLat += lat; totalLng += lng; count++; }

    return {
      segments,
      label: bestName,
      lat: totalLat / count,
      lng: totalLng / count,
    };
  } catch {
    return null;
  }
}

function SearchBarAuto({ onSelect, onAutoTrace, codePostal, communeNom, identifiedRequest }: {
  onSelect: (lat: number, lng: number) => void;
  onAutoTrace: (coords: [number, number][], label: string) => void;
  codePostal?: string;
  communeNom?: string;
  identifiedRequest: { id: number; nom: string } | null;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [resultatsAdresse, setResultatsAdresse] = useState<ResultatGeocodage[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const [autoLoading, setAutoLoading] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function doSearch(q: string) {
    if (q.length < 2) { setResults([]); setResultatsAdresse([]); setOpen(false); return; }
    setSearching(true);

    if (codePostal) {
      // API Adresse (scopée par code postal) + fallback Nominatim si 0 résultats
      rechercherRues(q, codePostal, 6)
        .then((data) => {
          if (data.length > 0) {
            setResultatsAdresse(data); setResults([]); setOpen(true);
            setSearching(false);
          } else {
            // Fallback Nominatim avec nom de commune
            const nomQuery = communeNom ? `${q}, ${communeNom}, France` : `${q}, France`;
            return fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&polygon_geojson=1&q=${encodeURIComponent(nomQuery)}`)
              .then((r) => r.json())
              .then((d: NominatimResult[]) => {
                setResults(d); setResultatsAdresse([]); setOpen(d.length > 0);
                setSearching(false);
              });
          }
        })
        .catch(() => { setResultatsAdresse([]); setSearching(false); });
    } else {
      const nomQuery = communeNom ? `${q}, ${communeNom}, France` : `${q}, France`;
      fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&polygon_geojson=1&q=${encodeURIComponent(nomQuery)}`)
        .then((r) => r.json())
        .then((data: NominatimResult[]) => { setResults(data); setResultatsAdresse([]); setOpen(data.length > 0); })
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }
  }

  function handleChange(value: string) {
    setQuery(value);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => doSearch(value), 300);
  }

  useEffect(() => {
    if (!identifiedRequest) return;
    setQuery(identifiedRequest.nom);
    setResults([]);
    setResultatsAdresse([]);
    doSearch(identifiedRequest.nom);
  }, [identifiedRequest?.id]);

  function pickCenter(r: NominatimResult) {
    onSelect(parseFloat(r.lat), parseFloat(r.lon));
    setQuery(r.display_name.split(",")[0] ?? "");
    setOpen(false);
  }

  /** Trace via Overpass, fallback Nominatim */
  async function traceEtCentre(nomRue: string, latFallback: number, lngFallback: number, geojsonFallback?: NominatimResult["geojson"]) {
    setAutoLoading(true);
    setOpen(false);
    setQuery(nomRue.split(",")[0] ?? nomRue);

    // 1) Overpass — tracé complet
    const overpass = await tracerRueOverpass(nomRue, communeNom);
    if (overpass) {
      // Ajouter chaque segment comme tronçon
      const allCoords: [number, number][] = overpass.segments.flat();
      onAutoTrace(allCoords, overpass.label);
      onSelect(overpass.lat, overpass.lng);
      setAutoLoading(false);
      return;
    }

    // 2) Nominatim geojson déjà présent
    if (geojsonFallback) {
      const coords = extractLineCoords(geojsonFallback);
      if (coords && coords.length >= 2) {
        onAutoTrace(coords, nomRue);
        onSelect(latFallback, lngFallback);
        setAutoLoading(false);
        return;
      }
    }

    // 3) Nominatim détaillé
    try {
      const searchQ = communeNom ? `${nomRue}, ${communeNom}, France` : `${nomRue}, France`;
      const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&polygon_geojson=1&q=${encodeURIComponent(searchQ)}`);
      const data: NominatimResult[] = await resp.json();
      if (data[0]?.geojson) {
        const coords = extractLineCoords(data[0].geojson);
        if (coords && coords.length >= 2) {
          onAutoTrace(coords, nomRue);
          onSelect(parseFloat(data[0].lat), parseFloat(data[0].lon));
          setAutoLoading(false);
          return;
        }
      }
    } catch { /* ignore */ }

    // 4) Aucun tracé → centrer seulement
    onSelect(latFallback, lngFallback);
    setAutoLoading(false);
  }

  function pickAutoTrace(r: NominatimResult) {
    const label = r.display_name.split(",")[0] ?? "Rue";
    traceEtCentre(label, parseFloat(r.lat), parseFloat(r.lon), r.geojson);
  }

  function pickAdresseResult(r: ResultatGeocodage) {
    traceEtCentre(r.nom, r.lat, r.lng);
  }

  const placeholder = communeNom
    ? `Rechercher une rue a ${communeNom}...`
    : "Rechercher une rue pour tracer automatiquement...";

  return (
    <div style={{ position: "relative", marginBottom: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, background: "#FAFAF7", border: "1px solid #E4E1D6", borderRadius: 6, padding: "6px 10px" }}>
        <Search size={13} color="#6B6A60" />
        <input type="text" value={query} onChange={(e) => handleChange(e.target.value)} placeholder={placeholder} style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 11, color: "#1C1F1B", fontFamily: "'IBM Plex Sans', sans-serif" }} />
        {query && <button onClick={() => { setQuery(""); setResults([]); setResultatsAdresse([]); setOpen(false); }} style={{ border: "none", background: "none", cursor: "pointer", padding: 0, display: "flex" }}><X size={11} color="#6B6A60" /></button>}
        {(searching || autoLoading) && <span style={{ fontSize: 9, color: "#6B6A60" }}>...</span>}
      </div>
      {open && (resultatsAdresse.length > 0 || results.length > 0) && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 50, background: "#fff", border: "1px solid #E4E1D6", borderTop: "none", borderRadius: "0 0 6px 6px", boxShadow: "0 4px 12px rgba(0,0,0,0.1)", maxHeight: 240, overflowY: "auto" }}>
          {/* Résultats API adresse (scopés à la commune) */}
          {resultatsAdresse.map((r, i) => (
            <div key={`adr-${i}`} style={{ borderBottom: "1px solid #F0EDE4", padding: "8px 10px", cursor: "pointer" }} onClick={() => pickAdresseResult(r)}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <MapPin size={12} color="#2F6B4F" />
                <div style={{ flex: 1 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: "#1C1F1B" }}>{r.nom}</span>
                  <span style={{ fontSize: 10, color: "#6B6A60", marginLeft: 6 }}>{r.commune}</span>
                </div>
                <span style={{ fontSize: 9, padding: "2px 6px", borderRadius: 3, background: "#D1FAE5", color: "#065F46", fontWeight: 600 }}>
                  <Zap size={8} style={{ verticalAlign: "middle", marginRight: 2 }} />Tracer
                </span>
              </div>
            </div>
          ))}
          {/* Résultats Nominatim (fallback) */}
          {results.map((r, i) => {
            const hasGeo = !!r.geojson && (r.geojson.type === "LineString" || r.geojson.type === "MultiLineString");
            return (
              <div key={i} style={{ borderBottom: "1px solid #F0EDE4", padding: "6px 10px" }}>
                <div style={{ fontSize: 10, color: "#1C1F1B", lineHeight: 1.3, marginBottom: 4 }}>
                  <MapPin size={10} color="#1E3A5F" style={{ marginRight: 4, verticalAlign: "middle" }} />
                  {r.display_name}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={() => pickCenter(r)} style={{
                    display: "flex", alignItems: "center", gap: 3,
                    padding: "3px 8px", borderRadius: 4, fontSize: 9,
                    background: "#FFFFFF", border: "1px solid #E4E1D6",
                    cursor: "pointer", color: "#1E3A5F", fontFamily: "'IBM Plex Sans', sans-serif",
                  }}>
                    <Search size={9} /> Centrer
                  </button>
                  <button onClick={() => pickAutoTrace(r)} style={{
                    display: "flex", alignItems: "center", gap: 3,
                    padding: "3px 8px", borderRadius: 4, fontSize: 9,
                    background: hasGeo ? "#2F6B4F" : "#1E3A5F",
                    border: "none", cursor: "pointer", color: "#fff", fontWeight: 600,
                    fontFamily: "'IBM Plex Sans', sans-serif",
                  }}>
                    <Zap size={9} /> Tracer auto
                    {hasGeo && <span style={{ fontSize: 8, opacity: 0.8 }}>(geo)</span>}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AlertesPanel({ troncons }: { troncons: Troncon[] }) {
  const [alertes, setAlertes] = useState<AlerteAdjacente[]>([]);
  const [loading, setLoading] = useState(false);
  const hasBlocked = troncons.some((t) => t.impact === "circulation_interdite" && t.coordonnees);
  const blockedKey = troncons
    .filter((t) => t.impact === "circulation_interdite" && t.coordonnees)
    .map((t) => t.voie_id)
    .join(",");

  useEffect(() => {
    if (!hasBlocked) { setAlertes([]); return; }
    let cancelled = false;
    setLoading(true);
    detectAlertesAsync(troncons).then((result) => {
      if (!cancelled) { setAlertes(result); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [blockedKey, hasBlocked]);

  if (!hasBlocked) return null;

  return (
    <div style={{
      marginTop: 10, padding: "10px 12px",
      background: "#FEF3C7", borderRadius: 7,
      border: "1px solid #F59E0B",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
        <AlertTriangle size={13} color="#92400E" />
        <span style={{ fontSize: 11, fontWeight: 600, color: "#92400E" }}>
          Rues adjacentes impactees
        </span>
      </div>
      <p style={{ fontSize: 10, color: "#78350F", margin: "0 0 8px", lineHeight: 1.4 }}>
        Les rues suivantes debouchent sur un troncon en circulation interdite.
        Verifiez les sens uniques et prevoyez la signalisation.
      </p>
      {loading ? (
        <p style={{ fontSize: 10, color: "#92400E", margin: 0, fontStyle: "italic" }}>
          Recherche des rues adjacentes en cours...
        </p>
      ) : alertes.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {alertes.map((a, i) => (
            <div key={i} style={{
              display: "flex", alignItems: "center", gap: 6,
              padding: "5px 8px", background: "#FFFBEB", borderRadius: 5,
              border: "1px solid #FDE68A",
            }}>
              <ArrowRightLeft size={10} color="#92400E" />
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: 10, fontWeight: 500, color: "#78350F" }}>{a.rue}</span>
                {a.direction && a.direction !== "a verifier" && (
                  <span style={{ fontSize: 9, color: "#92400E", marginLeft: 6 }}>({a.direction})</span>
                )}
              </div>
              {a.sensUnique && (
                <span style={{
                  fontSize: 8, padding: "1px 5px", borderRadius: 3,
                  background: "#DC2626", color: "#fff", fontWeight: 700,
                }}>
                  SENS UNIQUE
                </span>
              )}
              {a.distance > 0 && (
                <span style={{ fontSize: 8, color: "#92400E" }}>{a.distance}m</span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p style={{ fontSize: 10, color: "#92400E", margin: 0, fontStyle: "italic" }}>
          Aucune rue adjacente detectee — verifiez manuellement les intersections.
        </p>
      )}
      <p style={{ fontSize: 9, color: "#A16207", margin: "6px 0 0", fontStyle: "italic" }}>
        Les donnees de sens unique seront disponibles via l'integration OpenStreetMap.
      </p>
    </div>
  );
}

export default function CarteDessin({ troncons, onAdd, onRemove, onUpdateImpact, onUpdateLabel, onUpdateCoords, centre, rueInitiale, voiesInitiales, communeCodePostal, communeNom, annotations = [], onAddAnnotation, onRemoveAnnotation }: Props) {
  const [mode, setMode] = useState<DrawMode>("select");
  const [currentImpact, setCurrentImpact] = useState<CodeImpact>("circulation_interdite");
  const [annotationType, setAnnotationType] = useState<TypeAnnotationCarte>("passage_secours");
  const [drawPoints, setDrawPoints] = useState<[number, number][]>([]);
  const [searchTarget, setSearchTarget] = useState<[number, number] | null>(null);
  const [labelInput, setLabelInput] = useState("");
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [deviationLoading, setDeviationLoading] = useState(false);
  const [deviationError, setDeviationError] = useState("");
  const [communeCentre, setCommuneCentre] = useState<[number, number] | null>(null);
  const [identificationRue, setIdentificationRue] = useState<IdentificationRue | null>(null);
  const [identifiedRequest, setIdentifiedRequest] = useState<{ id: number; nom: string } | null>(null);
  const [initialTraceProgress, setInitialTraceProgress] = useState<{ done: number; total: number } | null>(null);
  const cancelledInitialTraces = useRef(new Set<string>());
  const onAddRef = useRef(onAdd);
  useEffect(() => { onAddRef.current = onAdd; }, [onAdd]);

  // Géocoder la commune pour centrer la carte si pas de centre_geo
  useEffect(() => {
    if (centre || !communeNom) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      q: communeNom,
      format: "json",
      limit: "1",
      countrycodes: "fr",
    });
    fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (data?.[0]) {
          setCommuneCentre([parseFloat(data[0].lat), parseFloat(data[0].lon)]);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [centre, communeNom]);

  const identifyRoadAt = useCallback(async (lat: number, lng: number) => {
    setIdentificationRue({ lat, lng, chargement: true });
    setSearchTarget([lat, lng]);
    try {
      const params = new URLSearchParams({ lon: String(lng), lat: String(lat), limit: "1" });
      const response = await fetch(`https://api-adresse.data.gouv.fr/reverse/?${params}`, { signal: AbortSignal.timeout(8_000) });
      if (response.ok) {
        const data = await response.json() as { features?: { properties?: { name?: string; city?: string } }[] };
        const props = data.features?.[0]?.properties;
        if (props?.name?.trim()) {
          setIdentificationRue({ lat, lng, nom: props.name.trim(), precision: props.city ? `${props.city} · nom proposé par la Base Adresse Nationale` : "Nom proposé par la Base Adresse Nationale", chargement: false });
          return;
        }
      }
    } catch { /* Recours OpenStreetMap ci-dessous. */ }
    try {
      const params = new URLSearchParams({ format: "jsonv2", lat: String(lat), lon: String(lng), zoom: "18", addressdetails: "1" });
      const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, { signal: AbortSignal.timeout(8_000) });
      if (response.ok) {
        const data = await response.json() as { display_name?: string; address?: Record<string, string> };
        const address = data.address ?? {};
        const nom = address.road || address.pedestrian || address.path || address.cycleway || address.footway || address.residential || address.service || address.track;
        if (nom) {
          setIdentificationRue({ lat, lng, nom, precision: "Nom proposé par OpenStreetMap · à vérifier sur place", chargement: false });
          return;
        }
        setIdentificationRue({ lat, lng, precision: data.display_name, erreur: "Aucun nom de voie n’a été trouvé à cet endroit.", chargement: false });
        return;
      }
    } catch { /* Le tracé manuel reste possible. */ }
    setIdentificationRue({ lat, lng, erreur: "Impossible d’obtenir un nom ici. Vous pouvez tracer la voie et la nommer manuellement.", chargement: false });
  }, []);

  const mapCentre = centre ?? communeCentre ?? [46.6, 2.2];

  function finishDraw(pts: [number, number][], geoType: "LineString" | "Polygon") {
    const t: Troncon = {
      voie_id: `draw_${Date.now()}`,
      impact: currentImpact,
      origine: "manuel",
      coordonnees: pts,
      geometrie_type: geoType,
      label: labelInput || (geoType === "Polygon" ? "Zone" : "Troncon"),
    };
    onAdd(t);
    setDrawPoints([]);
    setLabelInput("");
    setMode("select");
  }

  function finishAnnotation(type: TypeAnnotationCarte, coords: [number, number][]) {
    const defaultLabel = getAnnotationInfo(type).label;
    onAddAnnotation?.({
      id: `annotation_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      label: labelInput.trim() || defaultLabel,
      coordonnees: coords,
    });
    setDrawPoints([]);
    setLabelInput("");
    setMode("select");
  }

  function cancelDraw() {
    setDrawPoints([]);
    setMode("select");
  }

  function undoPoint() {
    if (drawPoints.length > 0) setDrawPoints(drawPoints.slice(0, -1));
  }

  const handleSearch = useCallback((lat: number, lng: number) => {
    setSearchTarget([lat, lng]);
  }, []);

  const handleAutoTrace = useCallback((coords: [number, number][], label: string) => {
    const t: Troncon = {
      voie_id: `auto_${Date.now()}`,
      impact: currentImpact,
      origine: "auto",
      coordonnees: coords,
      geometrie_type: "LineString",
      label,
    };
    onAdd(t);
  }, [currentImpact, onAdd]);

  const initialTraceDone = useRef(false);
  const voiesInitialesKey = JSON.stringify(voiesInitiales ?? []);
  useEffect(() => {
    if (initialTraceDone.current) return;

    const rues = voiesInitiales && voiesInitiales.length > 0
      ? voiesInitiales.filter((v) => v.nom.length >= 3)
      : rueInitiale && rueInitiale.length >= 3
        ? [{ id: 1, nom: rueInitiale, impact: "circulation_interdite" as CodeImpact, touteRue: true, debut: "", fin: "" }]
        : [];

    if (rues.length === 0) return;
    initialTraceDone.current = true;

    let cancelled = false;
    const alreadyDrawn = new Set(troncons.filter((t) => t.coordonnees?.length).map((t) => (t.label ?? "").trim().toLocaleLowerCase("fr")));
    const aGeocoder = rues.filter((rue) => !alreadyDrawn.has(rue.nom.trim().toLocaleLowerCase("fr")));
    if (aGeocoder.length === 0) return;

    for (const rue of aGeocoder) {
      const voieId = `auto_init_${rue.id}`;
      cancelledInitialTraces.current.delete(voieId);
      onAddRef.current({ voie_id: voieId, impact: rue.impact, origine: "auto", label: rue.nom, segment_debut: rue.touteRue ? "" : rue.debut, segment_fin: rue.touteRue ? "" : rue.fin, geocodage_statut: "en_cours" });
    }
    setInitialTraceProgress({ done: 0, total: aGeocoder.length });

    (async () => {
      const sansTrace: { rue: typeof aGeocoder[number]; index: number }[] = [];
      let nextIndex = 0;
      let done = 0;
      const workers = Array.from({ length: Math.min(3, aGeocoder.length) }, async () => {
        while (!cancelled) {
          const index = nextIndex++;
          if (index >= aGeocoder.length) return;
          const rue = aGeocoder[index]!;
          const voieId = `auto_init_${rue.id}`;
          const overpass = await tracerRueOverpass(rue.nom, communeNom);
          if (cancelled) return;
          if (cancelledInitialTraces.current.has(voieId)) { done++; setInitialTraceProgress({ done, total: aGeocoder.length }); continue; }
          if (overpass) {
            onAddRef.current({ voie_id: voieId, impact: rue.impact, origine: "auto", coordonnees: overpass.segments.flat(), geometrie_type: "LineString", label: overpass.label, segment_debut: rue.touteRue ? "" : rue.debut, segment_fin: rue.touteRue ? "" : rue.fin });
            if (index === 0) setSearchTarget([overpass.lat, overpass.lng]);
            done++;
            setInitialTraceProgress({ done, total: aGeocoder.length });
          } else sansTrace.push({ rue, index });
        }
      });
      await Promise.all(workers);

      // Nominatim sert de recours, une rue à la fois pour respecter sa limite d’usage.
      for (let fallbackIndex = 0; fallbackIndex < sansTrace.length && !cancelled; fallbackIndex++) {
        const { rue, index } = sansTrace[fallbackIndex]!;
        const voieId = `auto_init_${rue.id}`;
        if (fallbackIndex > 0) await new Promise((resolve) => setTimeout(resolve, 1100));
        if (cancelled) break;
        if (cancelledInitialTraces.current.has(voieId)) { done++; setInitialTraceProgress({ done, total: aGeocoder.length }); continue; }
        try {
          const searchQuery = communeNom ? `${rue.nom}, ${communeNom}, France` : `${rue.nom}, France`;
          const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&polygon_geojson=1&q=${encodeURIComponent(searchQuery)}`, { signal: AbortSignal.timeout(10_000) });
          const data: NominatimResult[] = await resp.json();
          if (cancelled) break;
          const result = data[0];
          const coords = result ? extractLineCoords(result.geojson) : null;
          if (result && coords && coords.length >= 2) {
            onAddRef.current({ voie_id: voieId, impact: rue.impact, origine: "auto", coordonnees: coords, geometrie_type: "LineString", label: result.display_name.split(",")[0] ?? rue.nom, segment_debut: rue.touteRue ? "" : rue.debut, segment_fin: rue.touteRue ? "" : rue.fin });
          } else {
            onAddRef.current({ voie_id: voieId, impact: rue.impact, origine: "auto", label: rue.nom, segment_debut: rue.touteRue ? "" : rue.debut, segment_fin: rue.touteRue ? "" : rue.fin, geocodage_statut: "a_tracer" });
          }
          if (index === 0 && result) setSearchTarget([parseFloat(result.lat), parseFloat(result.lon)]);
        } catch {
          onAddRef.current({ voie_id: voieId, impact: rue.impact, origine: "auto", label: rue.nom, segment_debut: rue.touteRue ? "" : rue.debut, segment_fin: rue.touteRue ? "" : rue.fin, geocodage_statut: "a_tracer" });
        }
        done++;
        setInitialTraceProgress({ done, total: aGeocoder.length });
      }
      if (!cancelled) setInitialTraceProgress(null);
    })();

    return () => { cancelled = true; };
  }, [voiesInitialesKey, rueInitiale, communeNom]);

  const handleVertexDrag = useCallback((tIdx: number, ptIdx: number, lat: number, lng: number) => {
    if (!onUpdateCoords) return;
    const t = troncons[tIdx];
    if (!t?.coordonnees) return;
    const newCoords = t.coordonnees.map((c, i) => i === ptIdx ? [lng, lat] as [number, number] : c);
    if (t.geometrie_type === "Polygon" && ptIdx === 0 && newCoords.length > 1) {
      newCoords[newCoords.length - 1] = [lng, lat];
    }
    onUpdateCoords(tIdx, newCoords);
  }, [troncons, onUpdateCoords]);

  const handleVertexDelete = useCallback((tIdx: number, ptIdx: number) => {
    if (!onUpdateCoords) return;
    const t = troncons[tIdx];
    if (!t?.coordonnees) return;
    const minPts = t.geometrie_type === "Polygon" ? 4 : 2;
    if (t.coordonnees.length <= minPts) return;
    const newCoords = t.coordonnees.filter((_, i) => i !== ptIdx);
    if (t.geometrie_type === "Polygon" && ptIdx === 0 && newCoords.length > 1) {
      newCoords[newCoords.length - 1] = newCoords[0]!;
    }
    onUpdateCoords(tIdx, newCoords);
  }, [troncons, onUpdateCoords]);

  const handleAddVertex = useCallback((tIdx: number, afterIdx: number, lat: number, lng: number) => {
    if (!onUpdateCoords) return;
    const t = troncons[tIdx];
    if (!t?.coordonnees) return;
    const newCoords = [...t.coordonnees];
    newCoords.splice(afterIdx + 1, 0, [lng, lat] as [number, number]);
    onUpdateCoords(tIdx, newCoords);
  }, [troncons, onUpdateCoords]);

  const existingShapes = useMemo(() => {
    return troncons.filter((t) => t.coordonnees && t.coordonnees.length >= 2);
  }, [troncons]);

  const isDrawing = mode === "line" || mode === "polygon" || mode === "annotation";

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 280px", gap: 14, alignItems: "start" }}>
      <div>
        {/* Toolbar */}
        <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button
            onClick={() => { setMode("select"); setDrawPoints([]); }}
            style={{
              display: "flex", alignItems: "center", gap: 4, padding: "6px 12px",
              borderRadius: 6, fontSize: 11, fontWeight: 500, cursor: "pointer",
              background: mode === "select" ? "#1E3A5F" : "#FFFFFF",
              color: mode === "select" ? "#FAFAF7" : "#1C1F1B",
              border: `1px solid ${mode === "select" ? "#1E3A5F" : "#E4E1D6"}`,
              fontFamily: "'IBM Plex Sans', sans-serif",
            }}
          >
            <MousePointer size={12} /> Selection
          </button>
          <button
            onClick={() => { setMode("identify"); setDrawPoints([]); setIdentificationRue(null); }}
            style={{
              display: "flex", alignItems: "center", gap: 4, padding: "6px 12px",
              borderRadius: 6, fontSize: 11, fontWeight: 500, cursor: "pointer",
              background: mode === "identify" ? "#1E3A5F" : "#FFFFFF",
              color: mode === "identify" ? "#FAFAF7" : "#1C1F1B",
              border: `1px solid ${mode === "identify" ? "#1E3A5F" : "#E4E1D6"}`,
              fontFamily: "'IBM Plex Sans', sans-serif",
            }}
          >
            <MapPin size={12} /> Identifier une rue
          </button>
          <button
            onClick={() => { setMode("line"); setDrawPoints([]); }}
            style={{
              display: "flex", alignItems: "center", gap: 4, padding: "6px 12px",
              borderRadius: 6, fontSize: 11, fontWeight: 500, cursor: "pointer",
              background: mode === "line" ? "#1E3A5F" : "#FFFFFF",
              color: mode === "line" ? "#FAFAF7" : "#1C1F1B",
              border: `1px solid ${mode === "line" ? "#1E3A5F" : "#E4E1D6"}`,
              fontFamily: "'IBM Plex Sans', sans-serif",
            }}
          >
            <Pencil size={12} /> Tracer une rue
          </button>
          <button
            onClick={() => { setMode("polygon"); setDrawPoints([]); }}
            style={{
              display: "flex", alignItems: "center", gap: 4, padding: "6px 12px",
              borderRadius: 6, fontSize: 11, fontWeight: 500, cursor: "pointer",
              background: mode === "polygon" ? "#1E3A5F" : "#FFFFFF",
              color: mode === "polygon" ? "#FAFAF7" : "#1C1F1B",
              border: `1px solid ${mode === "polygon" ? "#1E3A5F" : "#E4E1D6"}`,
              fontFamily: "'IBM Plex Sans', sans-serif",
            }}
          >
            <Pentagon size={12} /> Dessiner une zone
          </button>
          <button
            onClick={() => { setMode("annotation"); setDrawPoints([]); }}
            style={{
              display: "flex", alignItems: "center", gap: 4, padding: "6px 12px",
              borderRadius: 6, fontSize: 11, fontWeight: 500, cursor: "pointer",
              background: mode === "annotation" ? "#1E3A5F" : "#FFFFFF",
              color: mode === "annotation" ? "#FAFAF7" : "#1C1F1B",
              border: `1px solid ${mode === "annotation" ? "#1E3A5F" : "#E4E1D6"}`,
              fontFamily: "'IBM Plex Sans', sans-serif",
            }}
          >
            <MapPin size={12} /> Annoter le plan
          </button>
        </div>

        {mode === "identify" && (
          <div style={{ marginBottom: 10, padding: "8px 12px", background: "#EBF0F7", borderRadius: 7, border: "1px solid #C8D6E5", fontSize: 11, color: "#1E3A5F" }}>
            Cliquez sur la voie à identifier. Le nom proposé est indicatif : vérifiez-le avant de l’utiliser dans l’arrêté.
            <button onClick={() => setMode("select")} style={{ marginLeft: 8, border: 0, background: "transparent", color: "#1E3A5F", textDecoration: "underline", cursor: "pointer" }}>Terminer</button>
          </div>
        )}

        {/* Drawing controls */}
        {isDrawing && (
          <div style={{
            display: "flex", gap: 8, alignItems: "center", marginBottom: 10,
            padding: "8px 12px", background: "#EBF0F7", borderRadius: 7,
            border: "1px solid #C8D6E5", flexWrap: "wrap",
          }}>
            <span style={{ fontSize: 11, color: "#1E3A5F", fontWeight: 500 }}>
              {mode === "annotation"
                ? (getAnnotationInfo(annotationType).forme === "ligne" ? "Cliquez pour tracer le parcours dans le sens de la course · Double-clic pour terminer" : "Cliquez sur la carte pour placer le repère")
                : mode === "line" ? "Cliquez pour tracer · Double-clic pour terminer" : "Cliquez les sommets · Double-clic pour fermer"}
            </span>
            <span style={{ fontSize: 11, color: "#6B6A60" }}>({drawPoints.length} point{drawPoints.length !== 1 ? "s" : ""})</span>
            <div style={{ marginLeft: "auto", display: "flex", gap: 5 }}>
              {drawPoints.length > 0 && (
                <button onClick={undoPoint} style={{ display: "flex", alignItems: "center", gap: 3, padding: "3px 8px", borderRadius: 4, fontSize: 10, background: "#FFFFFF", border: "1px solid #E4E1D6", cursor: "pointer", color: "#6B6A60", fontFamily: "'IBM Plex Sans', sans-serif" }}>
                  <Undo2 size={10} /> Annuler
                </button>
              )}
              {drawPoints.length >= 2 && (mode !== "annotation" || getAnnotationInfo(annotationType).forme === "ligne") && (
                <button onClick={() => {
                  let finalPts = [...drawPoints];
                  if (mode === "polygon" && finalPts.length >= 3) finalPts = [...finalPts, finalPts[0]!];
                  if (mode === "annotation") finishAnnotation(annotationType, finalPts);
                  else finishDraw(finalPts, mode === "polygon" ? "Polygon" : "LineString");
                }} style={{ display: "flex", alignItems: "center", gap: 3, padding: "3px 8px", borderRadius: 4, fontSize: 10, background: "#2F6B4F", border: "none", cursor: "pointer", color: "#fff", fontWeight: 600, fontFamily: "'IBM Plex Sans', sans-serif" }}>
                  <Check size={10} /> Valider
                </button>
              )}
              <button onClick={cancelDraw} style={{ display: "flex", alignItems: "center", gap: 3, padding: "3px 8px", borderRadius: 4, fontSize: 10, background: "#FFFFFF", border: "1px solid #DC2626", cursor: "pointer", color: "#DC2626", fontFamily: "'IBM Plex Sans', sans-serif" }}>
                <X size={10} /> Annuler
              </button>
            </div>
          </div>
        )}

        {/* Drawing settings */}
        {isDrawing && mode !== "annotation" && (
          <div style={{ display: "flex", gap: 8, marginBottom: 10, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <label style={{ fontSize: 10, color: "#6B6A60" }}>Impact :</label>
              <select
                value={currentImpact}
                onChange={(e) => setCurrentImpact(e.target.value as CodeImpact)}
                style={{ fontSize: 11, padding: "4px 8px", borderRadius: 4, border: "1px solid #E4E1D6", fontFamily: "'IBM Plex Sans', sans-serif" }}
              >
                {TYPES_IMPACT.map((ti) => (
                  <option key={ti.code} value={ti.code}>{ti.label}</option>
                ))}
              </select>
              <span style={{ width: 12, height: 12, borderRadius: "50%", background: couleur(currentImpact), display: "inline-block" }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <label style={{ fontSize: 10, color: "#6B6A60" }}>Nom :</label>
              <input
                type="text"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder={mode === "polygon" ? "Ex. Place du Marche" : "Ex. Rue Victor Hugo"}
                style={{ fontSize: 11, padding: "4px 8px", borderRadius: 4, border: "1px solid #E4E1D6", width: 180, fontFamily: "'IBM Plex Sans', sans-serif" }}
              />
            </div>
          </div>
        )}

        {mode === "annotation" && (
          <div style={{ display: "flex", gap: 8, marginBottom: 10, alignItems: "center", flexWrap: "wrap" }}>
            <label style={{ fontSize: 10, color: "#6B6A60" }}>Symbole :</label>
            <select value={annotationType} onChange={(event) => { setAnnotationType(event.target.value as TypeAnnotationCarte); setDrawPoints([]); }} style={{ fontSize: 11, padding: "4px 8px", borderRadius: 4, border: "1px solid #E4E1D6", fontFamily: "'IBM Plex Sans', sans-serif" }}>
              {Object.entries(ANNOTATION_INFO).map(([type, info]) => <option key={type} value={type}>{info.label}</option>)}
            </select>
            <label style={{ fontSize: 10, color: "#6B6A60" }}>Libellé :</label>
            <input type="text" value={labelInput} onChange={(event) => setLabelInput(event.target.value)} placeholder={annotationType === "sens_course" ? "Ex. Parcours 5 km" : "Ex. Accès ambulance rue X"} style={{ fontSize: 11, padding: "4px 8px", borderRadius: 4, border: "1px solid #E4E1D6", width: 220, fontFamily: "'IBM Plex Sans', sans-serif" }} />
          </div>
        )}

        {/* Map */}
        <div style={{ border: "1px solid #E4E1D6", borderRadius: 8, overflow: "hidden", height: 420 }}>
          <MapContainer
            key={`${mapCentre[0]}-${mapCentre[1]}`}
            center={mapCentre}
            zoom={16}
            style={{ height: "100%", width: "100%", cursor: isDrawing || mode === "identify" ? "crosshair" : "grab" }}
            scrollWheelZoom={true}
            doubleClickZoom={false}
          >
            <TileLayer
              attribution={FOND_CARTE_ATTRIBUTION}
              url={FOND_CARTE_URL}
              maxZoom={19}
            />

            <MapFlyTo position={searchTarget} />

            <DrawHandler
              mode={mode}
              points={drawPoints}
              setPoints={setDrawPoints}
              impact={currentImpact}
              annotationType={annotationType}
              onFinish={finishDraw}
              onFinishAnnotation={finishAnnotation}
            />
            <IdentifyHandler mode={mode} onIdentify={identifyRoadAt} />
            {identificationRue && <Marker position={[identificationRue.lat, identificationRue.lng]}>
              <Popup>{identificationRue.nom ? <><strong>{identificationRue.nom}</strong><br />Nom indicatif à vérifier</> : "Point sélectionné pour identification"}</Popup>
            </Marker>}

            {annotations.map((annotation) => {
              const info = getAnnotationInfo(annotation.type);
              const positions = annotation.coordonnees.map(([lng, lat]) => [lat, lng] as [number, number]);
              if (info.forme === "ligne" && positions.length >= 2) {
                const arrowIndex = Math.floor((positions.length - 2) / 2);
                const a = positions[arrowIndex]!;
                const b = positions[arrowIndex + 1]!;
                const angle = Math.atan2(-(b[0] - a[0]), b[1] - a[1]) * 180 / Math.PI;
                return <span key={annotation.id}>
                  <Polyline positions={positions} pathOptions={{ color: info.couleur, weight: 5, opacity: 0.9, dashArray: "10 5", lineCap: "round" }}>
                    <Popup><strong>{annotation.label}</strong><br />{info.label}</Popup>
                  </Polyline>
                  <Marker position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]} icon={annotationIcon(annotation.type, angle)} />
                </span>;
              }
              const [lng, lat] = annotation.coordonnees[0]!;
              return <Marker key={annotation.id} position={[lat, lng]} icon={annotationIcon(annotation.type)}>
                <Popup><strong>{annotation.label}</strong><br />{info.label}</Popup>
              </Marker>;
            })}

            {/* Existing drawn shapes */}
            {existingShapes.map((t) => {
              const tIdx = troncons.indexOf(t);
              const col = couleur(t.impact);
              const latLngs = t.coordonnees!.map((p) => [p[1], p[0]] as [number, number]);
              const impLabel = TYPES_IMPACT.find((x) => x.code === t.impact)?.label;
              const isEditing = editingIdx === tIdx;
              const shapeEvents = {
                click: () => { if (mode === "select" && onUpdateCoords) setEditingIdx(isEditing ? null : tIdx); },
              };
              if (t.geometrie_type === "Polygon") {
                return (
                  <span key={t.voie_id}>
                    <Polygon positions={latLngs} pathOptions={{ color: col, weight: isEditing ? 3 : 4, fillColor: col, fillOpacity: isEditing ? 0.15 : 0.25, dashArray: isEditing ? "6 4" : undefined }} eventHandlers={shapeEvents}>
                      {!isEditing && <Popup><div style={{ fontFamily: "'IBM Plex Sans',sans-serif", fontSize: 12 }}><strong>{t.label}</strong><br />{impLabel}<br /><span style={{ fontSize: 10, color: "#6B6A60" }}>Cliquez pour modifier</span></div></Popup>}
                    </Polygon>
                  </span>
                );
              }
              return (
                <span key={t.voie_id}>
                  <Polyline positions={latLngs} pathOptions={{ color: col, weight: isEditing ? 4 : 5, opacity: 0.85, lineCap: "round", lineJoin: "round", dashArray: isEditing ? "8 5" : undefined }} eventHandlers={shapeEvents}>
                    {!isEditing && <Popup><div style={{ fontFamily: "'IBM Plex Sans',sans-serif", fontSize: 12 }}><strong>{t.label}</strong><br />{impLabel}<br /><span style={{ fontSize: 10, color: "#6B6A60" }}>Cliquez pour modifier</span></div></Popup>}
                  </Polyline>
                </span>
              );
            })}

            {/* Editable vertices */}
            {editingIdx !== null && troncons[editingIdx]?.coordonnees && (() => {
              const t = troncons[editingIdx]!;
              const coords = t.coordonnees!;
              const col = couleur(t.impact);
              const skipLast = t.geometrie_type === "Polygon" ? 1 : 0;
              const editableCoords = coords.slice(0, coords.length - skipLast);
              return (
                <>
                  {editableCoords.map((c, ptIdx) => (
                    <Marker
                      key={`ev-${ptIdx}`}
                      position={[c[1], c[0]]}
                      icon={editVertexIcon(col)}
                      draggable
                      eventHandlers={{
                        dragend: (e) => {
                          const latlng = e.target.getLatLng();
                          handleVertexDrag(editingIdx, ptIdx, latlng.lat, latlng.lng);
                        },
                        contextmenu: (e) => {
                          e.originalEvent.preventDefault();
                          handleVertexDelete(editingIdx, ptIdx);
                        },
                      }}
                    >
                      <Popup><div style={{ fontFamily: "'IBM Plex Sans',sans-serif", fontSize: 11 }}>
                        Point {ptIdx + 1}
                        <br /><span style={{ fontSize: 10, color: "#6B6A60" }}>Glisser pour deplacer</span>
                        <br />
                        <button
                          onClick={() => handleVertexDelete(editingIdx, ptIdx)}
                          style={{
                            marginTop: 4, display: "flex", alignItems: "center", gap: 3,
                            padding: "3px 8px", borderRadius: 4, fontSize: 10, fontWeight: 600,
                            background: "#DC2626", color: "#fff", border: "none",
                            cursor: "pointer", fontFamily: "'IBM Plex Sans', sans-serif",
                          }}
                        >
                          <Trash2 size={10} /> Supprimer ce point
                        </button>
                      </div></Popup>
                    </Marker>
                  ))}
                  {editableCoords.length >= 2 && editableCoords.slice(0, -1).map((c, i) => {
                    const next = editableCoords[i + 1]!;
                    const midLat = (c[1] + next[1]) / 2;
                    const midLng = (c[0] + next[0]) / 2;
                    return (
                      <Marker
                        key={`mid-${i}`}
                        position={[midLat, midLng]}
                        icon={midpointIcon()}
                        eventHandlers={{
                          click: () => handleAddVertex(editingIdx, i, midLat, midLng),
                        }}
                      />
                    );
                  })}
                </>
              );
            })()}

            {/* Legend */}
            <div style={{
              position: "absolute", bottom: 16, right: 12, zIndex: 1000,
              background: "rgba(255,255,255,0.95)", borderRadius: 6,
              padding: "8px 12px", boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
              border: "1px solid #E4E1D6",
            }}>
              <p style={{ margin: "0 0 4px", fontSize: 9, fontWeight: 600, color: "#1C1F1B" }}>Legende</p>
              {TYPES_IMPACT.map((ti) => (
                <div key={ti.code} style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 2 }}>
                  <span style={{ width: 14, height: 3, background: ti.couleur, borderRadius: 2, display: "inline-block" }} />
                  <span style={{ fontSize: 9, color: "#6B6A60" }}>{ti.label}</span>
                </div>
              ))}
              {[...new Set(annotations.map((annotation) => annotation.type))].map((type) => {
                const info = getAnnotationInfo(type);
                return <div key={type} style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 2 }}>
                  <span style={{ width: 14, height: 14, borderRadius: "50%", background: info.couleur, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 8, fontWeight: 700 }}>{info.symbole}</span>
                  <span style={{ fontSize: 9, color: "#6B6A60" }}>{info.label}</span>
                </div>;
              })}
            </div>
          </MapContainer>
        </div>
      </div>

      {/* Side panel */}
      <div>
        <SearchBarAuto onSelect={handleSearch} onAutoTrace={handleAutoTrace} codePostal={communeCodePostal} communeNom={communeNom} identifiedRequest={identifiedRequest} />

        {identificationRue && (
          <div style={{ marginBottom: 10, padding: 10, border: "1px solid #C8D6E5", borderRadius: 7, background: "#F5F8FC" }}>
            <p style={{ margin: "0 0 5px", fontSize: 10, fontWeight: 600, color: "#1E3A5F", textTransform: "uppercase", letterSpacing: "0.06em" }}>Identification au point choisi</p>
            {identificationRue.chargement ? <p style={{ margin: 0, fontSize: 11, color: "#6B6A60" }}>Recherche du nom de la voie…</p> : <>
              {identificationRue.nom ? <>
                <p style={{ margin: "0 0 3px", fontSize: 12, fontWeight: 600, color: "#1C1F1B" }}>{identificationRue.nom}</p>
                <p style={{ margin: "0 0 8px", fontSize: 9, color: "#6B6A60" }}>{identificationRue.precision}. Confirmez le nom avec la signalisation ou les services de la commune.</p>
                <button onClick={() => { setIdentifiedRequest({ id: Date.now(), nom: identificationRue.nom! }); setMode("select"); }} style={{ width: "100%", padding: "6px 8px", borderRadius: 5, border: 0, background: "#1E3A5F", color: "#fff", cursor: "pointer", fontSize: 10, fontWeight: 600, fontFamily: "'IBM Plex Sans', sans-serif" }}>Rechercher cette voie</button>
              </> : <>
                <p style={{ margin: "0 0 5px", fontSize: 10, color: "#92400E" }}>{identificationRue.erreur}</p>
                {identificationRue.precision && <p style={{ margin: "0 0 8px", fontSize: 9, color: "#6B6A60" }}>{identificationRue.precision}</p>}
                <button onClick={() => { setLabelInput(""); setMode("line"); setDrawPoints([[identificationRue.lng, identificationRue.lat]]); }} style={{ width: "100%", padding: "6px 8px", borderRadius: 5, border: "1px solid #E4E1D6", background: "#fff", color: "#1E3A5F", cursor: "pointer", fontSize: 10, fontWeight: 600, fontFamily: "'IBM Plex Sans', sans-serif" }}>Tracer ici et saisir le nom manuellement</button>
              </>}
            </>}
          </div>
        )}


        {/* Impact selector for auto-trace */}
        <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 10 }}>
          <label style={{ fontSize: 10, color: "#6B6A60" }}>Impact par defaut :</label>
          <select
            value={currentImpact}
            onChange={(e) => setCurrentImpact(e.target.value as CodeImpact)}
            style={{ flex: 1, fontSize: 10, padding: "3px 6px", borderRadius: 4, border: "1px solid #E4E1D6", fontFamily: "'IBM Plex Sans', sans-serif" }}
          >
            {TYPES_IMPACT.map((ti) => (
              <option key={ti.code} value={ti.code}>{ti.label}</option>
            ))}
          </select>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: couleur(currentImpact), display: "inline-block" }} />
        </div>

        <p style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", color: "#6B6A60", margin: "0 0 8px" }}>
          Voies ({troncons.length}) · Tracées ({troncons.filter((t) => t.coordonnees?.length).length})
        </p>

        {initialTraceProgress && <p style={{ fontSize: 10, color: "#1E3A5F", margin: "0 0 8px" }}>
          Recherche des tracés : {initialTraceProgress.done}/{initialTraceProgress.total}
        </p>}

        {troncons.length === 0 && (
          <div style={{ padding: "16px 12px", background: "#F4F2EC", borderRadius: 7, textAlign: "center" }}>
            <Zap size={20} color="#A6A399" style={{ marginBottom: 6 }} />
            <p style={{ fontSize: 11, color: "#6B6A60", margin: "0 0 4px", lineHeight: 1.4, fontWeight: 500 }}>
              Recherchez une rue pour la tracer automatiquement
            </p>
            <p style={{ fontSize: 10, color: "#A6A399", margin: 0, lineHeight: 1.4 }}>
              ou utilisez les outils manuels (crayon / zone) ci-dessus.
            </p>
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {troncons.map((t, idx) => {
            const col = couleur(t.impact);
            const isGeo = !!t.coordonnees;
            return (
              <div key={t.voie_id} style={{
                background: "#FFFFFF", border: "1px solid #E4E1D6", borderRadius: 6,
                padding: "8px 10px", borderLeft: `3px solid ${col}`,
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                  <label style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: 500, color: editingIdx === idx ? "#2563EB" : "#1C1F1B", display: "flex", alignItems: "center", gap: 4 }}>
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: col, flexShrink: 0 }} />
                    <input type="text" aria-label={`Nom de la voie ${idx + 1}`} value={t.label || t.voie_id} onChange={(event) => onUpdateLabel?.(idx, event.target.value)} readOnly={!onUpdateLabel} style={{ minWidth: 0, width: "100%", border: 0, outline: "none", padding: 0, background: "transparent", color: "inherit", font: "inherit" }} />
                  </label>
                  <div style={{ display: "flex", gap: 3 }}>
                    {isGeo && onUpdateCoords && (
                      <button
                        onClick={() => setEditingIdx(editingIdx === idx ? null : idx)}
                        title={editingIdx === idx ? "Terminer" : "Modifier le trace"}
                        style={{
                          background: editingIdx === idx ? "#2563EB" : "none",
                          border: editingIdx === idx ? "none" : "1px solid #E4E1D6",
                          borderRadius: 4, cursor: "pointer", padding: "2px 5px",
                          color: editingIdx === idx ? "#fff" : "#6B6A60",
                          fontSize: 9, fontWeight: 500, display: "flex", alignItems: "center", gap: 2,
                          fontFamily: "'IBM Plex Sans', sans-serif",
                        }}
                      >
                        <Pencil size={9} /> {editingIdx === idx ? "OK" : "Editer"}
                      </button>
                    )}
                    <button onClick={() => { if (editingIdx === idx) setEditingIdx(null); if (t.voie_id.startsWith("auto_init_")) cancelledInitialTraces.current.add(t.voie_id); onRemove(idx); }} style={{ background: "none", border: "none", cursor: "pointer", padding: 2, color: "#A6A399" }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                {!isGeo && <p style={{ fontSize: 9, color: t.geocodage_statut === "a_tracer" ? "#A16207" : "#6B6A60", margin: "0 0 4px" }}>
                  {t.geocodage_statut === "en_cours" ? "Recherche du tracé…" : "À tracer manuellement sur la carte"}
                </p>}
                {isGeo && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
                    <span style={{ fontSize: 9, color: "#6B6A60", display: "flex", alignItems: "center", gap: 3 }}>
                      {t.geometrie_type === "Polygon" ? <Pentagon size={9} /> : <Pencil size={9} />}
                      {t.geometrie_type === "Polygon" ? "Zone" : "Trace"} · {(t.coordonnees?.length ?? 0) - (t.geometrie_type === "Polygon" ? 1 : 0)} pts
                    </span>
                    {t.origine === "auto" && (
                      <span style={{ fontSize: 8, padding: "1px 4px", borderRadius: 3, background: "#D1FAE5", color: "#2F6B4F", fontWeight: 600 }}>
                        AUTO
                      </span>
                    )}
                  </div>
                )}
                <select
                  value={t.impact}
                  onChange={(e) => onUpdateImpact(idx, e.target.value as CodeImpact)}
                  style={{ width: "100%", marginTop: 2, fontSize: 10, padding: "3px 6px", borderRadius: 4, border: "1px solid #E4E1D6", fontFamily: "'IBM Plex Sans', sans-serif" }}
                >
                  {TYPES_IMPACT.map((ti) => (
                    <option key={ti.code} value={ti.code}>{ti.label}</option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #E4E1D6" }}>
          <p style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", color: "#6B6A60", margin: "0 0 7px" }}>
            Annotations du plan ({annotations.length})
          </p>
          {annotations.length === 0
            ? <p style={{ fontSize: 10, color: "#A6A399", margin: 0 }}>Aucun repère ajouté. Utilisez « Annoter le plan ».</p>
            : <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {annotations.map((annotation) => {
                const info = getAnnotationInfo(annotation.type);
                return <div key={annotation.id} style={{ display: "flex", gap: 6, alignItems: "center", background: "#FFFFFF", border: "1px solid #E4E1D6", borderRadius: 5, padding: "6px 7px" }}>
                  <span style={{ width: 20, height: 20, flex: "0 0 20px", borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", background: info.couleur, color: "white", fontWeight: 700, fontSize: 11 }}>{info.symbole}</span>
                  <span style={{ flex: 1, fontSize: 10, color: "#1C1F1B" }}><strong>{annotation.label}</strong><br /><span style={{ color: "#6B6A60" }}>{info.label}</span></span>
                  <button type="button" title="Retirer cette annotation" onClick={() => onRemoveAnnotation?.(annotation.id)} style={{ border: 0, background: "none", color: "#A6A399", cursor: "pointer", padding: 2 }}><Trash2 size={12} /></button>
                </div>;
              })}
            </div>}
        </div>

        {troncons.some((t) => t.impact === "circulation_interdite") && (
          <div style={{
            marginTop: 10, padding: "10px 12px",
            background: "#F5F3FF", borderRadius: 7,
            border: "1px solid #7C3AED",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
              <ArrowRightLeft size={13} color="#7C3AED" />
              <span style={{ fontSize: 11, fontWeight: 600, color: "#7C3AED" }}>
                Deviation
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <button
                onClick={async () => {
                  setDeviationLoading(true);
                  setDeviationError("");
                  try {
                    const coords = await calculerDeviation(troncons);
                    if (coords && coords.length >= 2) {
                      const t: Troncon = {
                        voie_id: `deviation_${Date.now()}`,
                        impact: "deviation",
                        origine: "auto",
                        coordonnees: coords,
                        geometrie_type: "LineString",
                        label: "Itineraire de deviation",
                      };
                      onAdd(t);
                    } else {
                      setDeviationError("Aucune deviation valide trouvee. Utilisez le tracage manuel.");
                    }
                  } catch {
                    setDeviationError("Erreur de calcul. Utilisez le tracage manuel.");
                  } finally {
                    setDeviationLoading(false);
                  }
                }}
                disabled={deviationLoading}
                style={{
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
                  padding: "7px 12px", borderRadius: 6, fontSize: 11, fontWeight: 600,
                  cursor: deviationLoading ? "wait" : "pointer", width: "100%",
                  background: "#7C3AED", color: "#fff", border: "none",
                  opacity: deviationLoading ? 0.7 : 1,
                  fontFamily: "'IBM Plex Sans', sans-serif",
                }}
              >
                <ArrowRightLeft size={11} /> {deviationLoading ? "Calcul en cours..." : "Proposer une deviation"}
              </button>
              <button
                onClick={() => {
                  setCurrentImpact("deviation");
                  setMode("line");
                  setDrawPoints([]);
                }}
                style={{
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
                  padding: "6px 12px", borderRadius: 6, fontSize: 10, fontWeight: 500,
                  cursor: "pointer", width: "100%",
                  background: "#FFFFFF", color: "#7C3AED", border: "1px solid #7C3AED",
                  fontFamily: "'IBM Plex Sans', sans-serif",
                }}
              >
                <Pencil size={10} /> Tracer manuellement
              </button>
              {deviationError && (
                <p style={{ fontSize: 10, color: "#DC2626", margin: "4px 0 0", fontStyle: "italic" }}>
                  {deviationError}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Alertes rues adjacentes */}
        <AlertesPanel troncons={troncons} />
      </div>
    </div>
  );
}
