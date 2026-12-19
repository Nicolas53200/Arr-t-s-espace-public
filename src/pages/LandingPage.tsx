import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Shield, FileText, Map, BarChart3, Settings, X, Lock } from "lucide-react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { getTenant, validerCodeAcces } from "@/lib/registre";
import { ENV } from "@/config/env";
import { apiClient } from "@/services/api-client";
import type { ApiResponse, TenantInfo } from "@/types";

const CODE_SUPERADMIN = "IGNISNOVA";

export default function LandingPage() {
  const navigate = useNavigate();
  const isMobile = useMediaQuery("(max-width: 768px)");
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState("");
  const [showSuperAdmin, setShowSuperAdmin] = useState(false);
  const [codeSuperAdmin, setCodeSuperAdmin] = useState("");
  const [erreurSuperAdmin, setErreurSuperAdmin] = useState("");

  async function handleAcces() {
    const upper = code.trim().toUpperCase();
    if (!upper) {
      setErreur("Veuillez entrer votre code d'acces");
      return;
    }
    try {
      const tenant = ENV.USE_MOCK
        ? (() => {
            const tenantId = validerCodeAcces(upper);
            if (!tenantId) return null;
            return getTenant(tenantId);
          })()
        : (await apiClient.get<ApiResponse<TenantInfo>>("/public/tenant", { params: { code: upper } })).data;
      if (!tenant) throw new Error("Code d'acces invalide. Contactez votre administrateur.");
      localStorage.setItem("tenant_config", JSON.stringify(tenant));
      localStorage.setItem("acces_tenant", tenant.id);
      localStorage.setItem("acces_code", upper);
      navigate("/login");
    } catch (error) {
      setErreur(error instanceof Error ? error.message : "Code d'acces invalide. Contactez votre administrateur.");
    }
  }

  function handleSuperAdmin() {
    if (ENV.USE_MOCK && codeSuperAdmin.trim().toUpperCase() === CODE_SUPERADMIN) {
      localStorage.setItem("superadmin_auth", "true");
      navigate("/super-admin");
    } else {
      setErreurSuperAdmin("Code incorrect");
    }
  }

  const fonctionnalites = [
    { icone: FileText, titre: "Redaction assistee", desc: "Creez vos arretes avec des modeles pre-remplis et un workflow de validation." },
    { icone: Map, titre: "Cartographie interactive", desc: "Visualisez les impacts sur la carte de votre commune en temps reel." },
    { icone: Shield, titre: "Conformite juridique", desc: "Visas, references et mentions legales inserees automatiquement." },
    { icone: BarChart3, titre: "Tableau de bord", desc: "Suivez vos statistiques, echeances et indicateurs en un coup d'oeil." },
  ];

  return (
    <div style={{ minHeight: "100svh", display: "flex", flexDirection: "column", overflowX: "hidden", isolation: "isolate", position: "relative", background: "radial-gradient(circle at 88% 16%, rgba(37,99,235,0.11), transparent 340px), linear-gradient(135deg, #F8FAFC 0%, #EBF0F7 55%, #FAFAF7 100%)" }}>
      <div aria-hidden="true" style={{ position: "absolute", zIndex: 0, top: "5%", right: isMobile ? "3%" : "5%", width: isMobile ? 185 : "clamp(260px, 28vw, 390px)", aspectRatio: "1", opacity: 0.055, pointerEvents: "none" }}>
        <img src="/actes360.ico" alt="" style={{ display: "block", width: "100%", height: "100%", objectFit: "contain" }} />
      </div>
      {/* Header bar */}
      <div style={{ position: "relative", zIndex: 1, width: "100%", boxSizing: "border-box", display: "flex", justifyContent: "space-between", alignItems: "center", padding: isMobile ? "8px 18px" : "8px clamp(24px, 4vw, 56px)", maxWidth: 1320, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <img src="/logo-ignisnova.jpg" alt="Ignis Nova" style={{ height: isMobile ? 42 : 62, width: isMobile ? 96 : 140, objectFit: "contain" }} />
        </div>
        {ENV.USE_MOCK && <button
          onClick={() => setShowSuperAdmin(true)}
          style={{ background: "none", border: "none", cursor: "pointer", color: "#A6A399", padding: 6, borderRadius: 4, display: "flex", alignItems: "center" }}
          title="Administration plateforme"
        >
          <Settings size={18} />
        </button>}
      </div>

      <main style={{ position: "relative", zIndex: 1, flex: 1, width: "100%", maxWidth: 1320, boxSizing: "border-box", display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1fr) minmax(420px, 0.95fr)", alignItems: "center", gap: isMobile ? 22 : 52, padding: isMobile ? "18px 18px 24px" : "12px clamp(24px, 4vw, 56px)", margin: "0 auto" }}>
      {/* Hero and access */}
      <section style={{ textAlign: isMobile ? "center" : "left", maxWidth: 620, width: "100%", margin: "0 auto" }}>
        <div style={{ marginBottom: 18 }}>
          <h1 style={{ fontSize: isMobile ? 36 : 48, fontWeight: 800, color: "#1E3A5F", margin: "0 0 4px", fontFamily: "'IBM Plex Sans', sans-serif", letterSpacing: "-0.02em", lineHeight: 1.05 }}>
            Actes<span style={{ color: "#2563EB" }}>360</span>
          </h1>
          <p style={{ fontSize: isMobile ? 13 : 14, color: "#6B6A60", margin: "6px 0 0", fontStyle: "italic" }}>par Ignis Nova</p>
        </div>
        <h2 style={{ fontSize: isMobile ? 18 : 22, fontWeight: 600, color: "#1C1F1B", margin: "0 0 9px", lineHeight: 1.3 }}>
          La plateforme de gestion des arretes municipaux
        </h2>
        <p style={{ fontSize: isMobile ? 14 : 15, color: "#6B6A60", margin: "0", lineHeight: 1.5, maxWidth: 560, marginLeft: isMobile ? "auto" : 0, marginRight: isMobile ? "auto" : 0 }}>
          Redigez, validez et diffusez vos arretes municipaux depuis un seul outil.
          Cartographie interactive, generation PDF automatique, workflow de validation
          et conformite juridique integree.
        </p>

        {/* Code d'acces */}
        <div style={{
          background: "#FFFFFF", borderRadius: 14, padding: isMobile ? "20px 18px" : "22px 26px",
          boxShadow: "0 4px 24px rgba(30, 58, 95, 0.08), 0 1px 4px rgba(0,0,0,0.04)",
          maxWidth: 480, width: "100%", boxSizing: "border-box", margin: "22px 0 0", border: "1px solid #E4E1D6",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: isMobile ? "center" : "flex-start", marginBottom: 10 }}>
            <Lock size={18} color="#1E3A5F" />
            <h3 style={{ fontSize: 16, fontWeight: 700, color: "#1E3A5F", margin: 0 }}>Acces collectivite</h3>
          </div>
          <p style={{ fontSize: 12, color: "#6B6A60", margin: "0 0 12px", textAlign: isMobile ? "center" : "left" }}>
            Entrez le code d'acces fourni par votre administrateur.
          </p>
          <div style={{ display: "flex", gap: 8, flexDirection: isMobile ? "column" : "row" }}>
            <input
              type="text"
              value={code}
              onChange={(e) => { setCode(e.target.value.toUpperCase()); setErreur(""); }}
              onKeyDown={(e) => e.key === "Enter" && handleAcces()}
              placeholder="CODE-ACCES-2026"
              aria-label="Code d'acces collectivite"
              aria-invalid={erreur ? "true" : undefined}
              autoComplete="off"
              style={{
                flex: 1, minWidth: 0, padding: "10px 14px", fontSize: 14, borderRadius: 8,
                border: erreur ? "1.5px solid #DC2626" : "1.5px solid #E4E1D6",
                fontFamily: "'IBM Plex Mono', monospace", textAlign: "center",
                letterSpacing: "0.05em", textTransform: "uppercase",
                outline: "none",
              }}
            />
            <button
              onClick={handleAcces}
              style={{
                display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                padding: "10px 20px", borderRadius: 8, border: "none", cursor: "pointer",
                background: "#1E3A5F", color: "#FAFAF7", fontSize: 14, fontWeight: 600,
                fontFamily: "'IBM Plex Sans', sans-serif", whiteSpace: "nowrap",
              }}
            >
              Acceder <ArrowRight size={16} />
            </button>
          </div>
          {erreur && <p style={{ fontSize: 12, color: "#DC2626", margin: "8px 0 0" }}>{erreur}</p>}
          <p style={{ fontSize: 10, color: "#A6A399", margin: "9px 0 0", textAlign: isMobile ? "center" : "left" }}>
            Saisissez le code fourni par l'administrateur de la plateforme.
          </p>
        </div>
      </section>

      {/* Fonctionnalites */}
      <section aria-label="Fonctionnalites" style={{ width: "100%", maxWidth: 620, margin: "0 auto" }}>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12 }}>
          {fonctionnalites.map((f) => {
            const Icone = f.icone;
            return (
              <div key={f.titre} style={{
                background: "rgba(255,255,255,0.92)", borderRadius: 10, padding: "15px 16px",
                border: "1px solid #E4E1D6", display: "flex", gap: 12, alignItems: "flex-start",
              }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 8, background: "#EBF0F7",
                  display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                }}>
                  <Icone size={18} color="#1E3A5F" />
                </div>
                <div>
                  <h4 style={{ fontSize: 13, fontWeight: 600, margin: "0 0 3px", color: "#1C1F1B" }}>{f.titre}</h4>
                  <p style={{ fontSize: 11, color: "#6B6A60", margin: 0, lineHeight: 1.4 }}>{f.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      </main>

      {/* Footer */}
      <footer style={{ position: "relative", zIndex: 1, textAlign: "center", padding: isMobile ? "10px 16px 14px" : "8px 20px 10px", borderTop: "1px solid #E4E1D6", background: "rgba(255,255,255,0.38)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 3 }}>
          <img src="/logo-ignisnova.jpg" alt="Ignis Nova" style={{ height: 26, width: 58, objectFit: "contain" }} />
        </div>
        <p style={{ fontSize: 10, color: "#A6A399", margin: 0 }}>
          Actes360 est un produit Ignis Nova — Ignis Innovation
        </p>
        {!ENV.USE_MOCK && <a href="/platform/login" style={{ display: "inline-block", marginTop: 4, fontSize: 9, color: "#A6A399" }}>Administration plateforme</a>}
      </footer>

      {/* Modal Super Admin */}
      {ENV.USE_MOCK && showSuperAdmin && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }} onClick={() => setShowSuperAdmin(false)}>
          <div style={{ background: "#FFFFFF", borderRadius: 12, padding: 28, width: "100%", maxWidth: 380, boxShadow: "0 20px 60px rgba(0,0,0,0.15)" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Settings size={18} color="#1E3A5F" />
                <h3 style={{ fontSize: 16, fontWeight: 700, color: "#1E3A5F", margin: 0 }}>Administration plateforme</h3>
              </div>
              <button onClick={() => setShowSuperAdmin(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "#6B6A60" }}><X size={16} /></button>
            </div>
            <p style={{ fontSize: 13, color: "#6B6A60", margin: "0 0 16px" }}>
              Acces reserve a l'administrateur Ignis Nova.
            </p>
            <input
              type="password"
              value={codeSuperAdmin}
              onChange={(e) => { setCodeSuperAdmin(e.target.value); setErreurSuperAdmin(""); }}
              onKeyDown={(e) => e.key === "Enter" && handleSuperAdmin()}
              placeholder="Code administrateur"
              aria-label="Code administrateur plateforme"
              aria-invalid={erreurSuperAdmin ? "true" : undefined}
              autoComplete="off"
              style={{
                width: "100%", padding: "12px 16px", fontSize: 14, borderRadius: 8,
                border: erreurSuperAdmin ? "1.5px solid #DC2626" : "1.5px solid #E4E1D6",
                boxSizing: "border-box", marginBottom: 8,
              }}
            />
            {erreurSuperAdmin && <p style={{ fontSize: 12, color: "#DC2626", margin: "0 0 8px" }}>{erreurSuperAdmin}</p>}
            <button
              onClick={handleSuperAdmin}
              style={{
                width: "100%", padding: "12px", borderRadius: 8, border: "none", cursor: "pointer",
                background: "#1E3A5F", color: "#FAFAF7", fontSize: 14, fontWeight: 600,
                fontFamily: "'IBM Plex Sans', sans-serif",
              }}
            >
              Connexion
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

