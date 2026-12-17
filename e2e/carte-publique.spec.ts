import { expect, test } from "@playwright/test";

test("la carte cadre les arrêtés publiés en Mayenne et suit le filtre commune", async ({ page }) => {
  // La géométrie doit rester testable même sans accès au fond de carte.
  await page.route(/tile\.openstreetmap\.org\//, (route) => route.abort());
  await page.addInitScript(() => {
    const communes = [
      { id: "demo-a", nom: "Commune démo A", code_postal: "53000", active: true },
      { id: "demo-b", nom: "Commune démo B", code_postal: "53970", active: true },
    ];
    localStorage.setItem("registre_collectivites", JSON.stringify(communes));
    const acte = (id: string, titre: string, statut: string, lng: number, lat: number) => ({
      id, titre, statut, numero: id, date_debut: "2026-12-01", date_fin: "2099-12-31",
      type_code: "circulation_interdite", type_label: "Circulation interdite",
      troncons: [{
        voie_id: "voie-1", impact: "fermeture",
        coordonnees: [[lng, lat], [lng + 0.006, lat + 0.004]],
      }],
    });
    localStorage.setItem("registre_arretes_demo-a", JSON.stringify([
      acte("AR-A", "Fermeture de la rue A", "publie", -0.77, 48.07),
      acte("AR-C", "Brouillon de test", "brouillon", -0.77, 48.07),
    ]));
    localStorage.setItem("registre_arretes_demo-b", JSON.stringify([
      acte("AR-B", "Fermeture de la rue B", "publie", -0.77, 48.02),
      acte("AR-D", "Arrêté abrogé de test", "abroge", -0.77, 48.02),
    ]));
  });
  await page.goto("/carte-publique");
  await expect(page.getByText("Fermeture de la rue A", { exact: true })).toBeVisible();
  await expect(page.getByText("Fermeture de la rue B", { exact: true })).toBeVisible();
  await expect(page.getByText("Brouillon de test", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Arrêté abrogé de test", { exact: true })).toHaveCount(0);

  const map = page.locator(".leaflet-container");
  const traces = map.locator("path.leaflet-interactive");
  const verifierTracesCadrees = async (nombre: number) => {
    await expect(traces).toHaveCount(nombre);
    await expect.poll(() => traces.evaluateAll((paths) => {
      const cadre = paths[0]?.closest(".leaflet-container")?.getBoundingClientRect();
      if (!cadre) return 0;
      return paths.filter((path) => {
        const trace = path.getBoundingClientRect();
        // Leaflet émet un chemin vide (M0 0) quand la ligne est hors cadre.
        return trace.width > 0 && trace.height > 0 &&
          trace.left >= cadre.left && trace.right <= cadre.right &&
          trace.top >= cadre.top && trace.bottom <= cadre.bottom;
      }).length;
    })).toBe(nombre);
  };
  await verifierTracesCadrees(2);

  const filtreCommune = page.getByRole("combobox").filter({ has: page.getByRole("option", { name: "Toutes les communes" }) });
  await filtreCommune.selectOption("demo-b");
  await verifierTracesCadrees(1);
  await expect(page.getByText("Fermeture de la rue A", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Fermeture de la rue B", { exact: true })).toBeVisible();

  await filtreCommune.selectOption("");
  await verifierTracesCadrees(2);
});
