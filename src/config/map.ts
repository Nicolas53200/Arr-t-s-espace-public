/** Fond cartographique IGN/Géoplateforme (WMTS public, sans clé navigateur). */
export const FOND_CARTE_URL = "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png";
export const FOND_CARTE_ATTRIBUTION = '&copy; <a href="https://www.ign.fr/">IGN</a> — <a href="https://geoservices.ign.fr/">Géoplateforme</a>';
