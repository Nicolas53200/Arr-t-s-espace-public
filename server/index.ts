import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { requireAuth } from "./middleware/auth.js";
import { extractTenant } from "./middleware/tenant.js";
import { closePool, getPool } from "./db/pool.js";
import { runMigrations } from "./db/migrate.js";
import { createBootstrapAccountIfConfigured, createBootstrapPlatformAdminIfConfigured } from "./db/bootstrap.js";
import authRoutes from "./routes/auth.js";
import publicRoutes from "./routes/public.js";
import arretesRoutes from "./routes/arretes.js";
import referencesRoutes from "./routes/references.js";
import notificationsRoutes from "./routes/notifications.js";
import auditRoutes from "./routes/audit.js";
import adminRoutes from "./routes/admin.js";
import platformRoutes from "./routes/platform.js";
import nationalTextsRoutes from "./routes/national-texts.js";
import { demarrerSynchronisationAutomatique } from "./services/national-texts.js";

const app = express();
const PORT = Number.parseInt(process.env.PORT ?? "3001", 10);

app.disable("x-powered-by");
// Keep cross-origin disclosure limited to the site origin.
app.use(helmet({ referrerPolicy: { policy: "strict-origin-when-cross-origin" } }));
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",").map((v) => v.trim()) : false }));
app.use(express.json({ limit: "10mb" }));

app.get("/api/health", async (_req, res) => {
  try {
    await getPool().query("SELECT 1");
    res.json({ data: { status: "ok", database: "ok", timestamp: new Date().toISOString() }, success: true });
  } catch {
    res.status(503).json({ data: { status: "unavailable", database: "unavailable" }, success: false });
  }
});

app.use("/api/public", publicRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/platform", platformRoutes);

// Every private API route authenticates before tenant resolution. The tenant
// middleware trusts the signed JWT and rejects a conflicting client header.
app.use("/api", requireAuth, extractTenant);
app.use("/api/arretes", arretesRoutes);
app.use("/api/references", referencesRoutes);
app.use("/api/national-texts", nationalTextsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/admin", adminRoutes);

const distDirectory = join(process.cwd(), "dist");
if (existsSync(join(distDirectory, "index.html"))) {
  app.use(express.static(distDirectory, { index: false, maxAge: "1h" }));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api/")) {
      res.sendFile(join(distDirectory, "index.html"));
      return;
    }
    next();
  });
}

app.use((_req, res) => {
  res.status(404).json({ data: null, success: false, error: "Route non trouvée" });
});

export async function startServer(): Promise<void> {
  if (process.env.NODE_ENV === "production" && (process.env.JWT_SECRET?.length ?? 0) < 32) {
    throw new Error("JWT_SECRET doit contenir au moins 32 caractères en production.");
  }
  await runMigrations();
  await createBootstrapAccountIfConfigured();
  await createBootstrapPlatformAdminIfConfigured();
  demarrerSynchronisationAutomatique();
  const server = app.listen(PORT, "127.0.0.1", () => {
    console.log(`Serveur Actes360 démarré sur le port ${PORT}`);
  });
  const shutdown = () => server.close(() => void closePool());
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

const entrypoint = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (entrypoint === import.meta.url) {
  void startServer().catch((error: unknown) => {
    console.error("Impossible de démarrer Actes360 :", error);
    process.exitCode = 1;
  });
}

export default app;
