// Configuration d'environnement — centralise les variables Vite

export const ENV = {
  API_URL: import.meta.env.VITE_API_URL || "/api",
  // Keep the mock experience by default in local development. Production builds
  // use the persistent API unless an operator explicitly opts into demo mode.
  USE_MOCK: import.meta.env.VITE_USE_MOCK === "true" || (import.meta.env.DEV && import.meta.env.VITE_USE_MOCK !== "false"),
} as const;
