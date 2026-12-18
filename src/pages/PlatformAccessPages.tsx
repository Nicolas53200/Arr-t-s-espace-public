import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Building2, Copy, LogOut, Plus, ToggleLeft, ToggleRight } from "lucide-react";
import { PlatformService, type NewPlatformTenant, type PlatformTenant } from "@/services/platform.service";

const card: React.CSSProperties = { background: "#fff", border: "1px solid #E4E1D6", borderRadius: 10, padding: 20 };

export function PlatformLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  if (localStorage.getItem("platform_token")) return <Navigate to="/super-admin" replace />;
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await PlatformService.login(email, password); navigate("/super-admin", { replace: true }); }
    catch (e) { setError(e instanceof Error ? e.message : "Connexion impossible."); }
    finally { setBusy(false); }
  }
  return <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#F8F7F2", padding: 20 }}>
    <section style={{ ...card, width: "100%", maxWidth: 420, padding: 28 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", color: "#1E3A5F" }}><Building2 /><h1 className="fd" style={{ fontSize: 21 }}>Administration Actes360</h1></div>
      <p style={{ color: "#6B6A60", fontSize: 13 }}>Espace réservé à l’opérateur de la plateforme.</p>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Adresse e-mail<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label style={{ display: "grid", gap: 5, fontSize: 12 }}>Mot de passe<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p role="alert" style={{ color: "#B42318", fontSize: 12 }}>{error}</p>}
        <button className="btn-primary" disabled={busy} style={{ justifyContent: "center" }}>{busy ? "Connexion…" : "Se connecter"}</button>
      </form>
      <Link to="/bienvenue" style={{ display: "block", marginTop: 16, fontSize: 12, color: "#1E3A5F" }}>Retour à l’accueil</Link>
    </section>
  </main>;
}

export function PlatformAdminPage() {
  const navigate = useNavigate();
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [created, setCreated] = useState<NewPlatformTenant | null>(null);
  const [copied, setCopied] = useState(false);
  async function refresh() {
    setLoading(true); setError("");
    try { const r = await PlatformService.tenants(); setTenants(r.data ?? []); }
    catch (e) { setError(e instanceof Error ? e.message : "Impossible de charger les communes."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  async function toggle(tenant: PlatformTenant) {
    try { await PlatformService.setTenantStatus(tenant.id, !tenant.actif); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Modification impossible."); }
  }
  function logout() { PlatformService.logout(); navigate("/platform/login", { replace: true }); }
  async function copyInvitation() {
    if (!created) return;
    await navigator.clipboard.writeText(created.invitation_url);
    setCopied(true); window.setTimeout(() => setCopied(false), 1800);
  }
  return <main style={{ minHeight: "100vh", background: "#F8FAFC" }}>
    <header style={{ background: "#1E3A5F", color: "white", padding: "14px max(20px, calc((100% - 1080px)/2)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <strong>Actes360 · Administration plateforme</strong><button className="btn-secondary" onClick={logout}><LogOut size={14} />Déconnexion</button>
    </header>
    <div style={{ maxWidth: 1080, margin: "0 auto", padding: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 18 }}><div><h1 className="fd" style={{ margin: 0, fontSize: 24 }}>Communes</h1><p style={{ color: "#6B6A60", fontSize: 13 }}>{tenants.length} commune{tenants.length === 1 ? "" : "s"} enregistrée{tenants.length === 1 ? "" : "s"}</p></div><button className="btn-primary" onClick={() => { setCreated(null); setShowForm(true); }}><Plus size={14} />Créer une commune</button></div>
      {error && <p role="alert" style={{ ...card, color: "#B42318" }}>{error}</p>}
      {loading ? <p>Chargement…</p> : tenants.map((t) => <section key={t.id} style={{ ...card, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 10 }}><div><strong>{t.nom}</strong><p style={{ color: "#6B6A60", fontSize: 12, margin: "4px 0" }}>{t.code_postal} · SIREN {t.siren} · {t.utilisateurs} compte(s)</p></div><button className="btn-secondary" onClick={() => void toggle(t)}>{t.actif ? <ToggleRight size={17} /> : <ToggleLeft size={17} />}{t.actif ? "Active" : "Suspendue"}</button></section>)}
      <p style={{ fontSize: 12, color: "#6B6A60", marginTop: 18 }}>Les administrateurs de commune invitent ensuite leurs rédacteurs depuis Administration → Utilisateurs.</p>
    </div>
    {showForm && <div style={{ position: "fixed", inset: 0, background: "#0008", display: "grid", placeItems: "center", padding: 16, zIndex: 1000 }}><section style={{ ...card, width: "100%", maxWidth: 500, maxHeight: "90vh", overflow: "auto" }}>
      {created ? <><h2 className="fd">Commune créée</h2><p>{created.nom} · code commune <strong>{created.code_acces}</strong></p><p style={{ fontSize: 13 }}>{created.email_queued ? "Le courriel d’invitation a été remis au relais de messagerie." : "Le courriel n’a pas pu être envoyé. Transmets ce lien à l’administrateur :"}</p><div style={{ overflowWrap: "anywhere", background: "#F8F7F2", padding: 10, fontSize: 12 }}>{created.invitation_url}</div><button className="btn-secondary" onClick={() => void copyInvitation()} style={{ marginTop: 10 }}><Copy size={14} />{copied ? "Copié" : "Copier le lien"}</button><div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}><button className="btn-primary" onClick={() => { setShowForm(false); setCreated(null); void refresh(); }}>Terminer</button></div></> : <TenantForm onCancel={() => setShowForm(false)} onCreated={setCreated} />}
    </section></div>}
  </main>;
}

function TenantForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (tenant: NewPlatformTenant) => void }) {
  const [form, setForm] = useState({ nom: "", code_postal: "", siren: "", admin_nom: "", admin_email: "" });
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { const r = await PlatformService.createTenant(form); onCreated(r.data); }
    catch (x) { setError(x instanceof Error ? x.message : "Création impossible."); }
    finally { setBusy(false); }
  }
  const field = (key: keyof typeof form, label: string, type = "text", placeholder = "") => <label style={{ display: "grid", gap: 5, fontSize: 12 }}>{label}<input type={type} required value={form[key]} placeholder={placeholder} onChange={(e) => setForm((v) => ({ ...v, [key]: e.target.value }))} /></label>;
  return <><h2 className="fd" style={{ marginTop: 0 }}>Nouvelle commune</h2><p style={{ color: "#6B6A60", fontSize: 13 }}>Un administrateur recevra un lien pour définir lui-même son mot de passe.</p><form onSubmit={submit} style={{ display: "grid", gap: 12 }}>{field("nom", "Nom de la commune")}{field("code_postal", "Code postal", "text", "53000")}{field("siren", "SIREN", "text", "9 chiffres")}{field("admin_nom", "Nom de l’administrateur")}{field("admin_email", "Courriel", "email", "admin@commune.fr")}{error && <p role="alert" style={{ color: "#B42318", fontSize: 12 }}>{error}</p>}<p style={{ margin: 0, fontSize: 11, color: "#6B6A60" }}>Un courriel est envoyé si le relais de messagerie est configuré. Sinon, le lien d’invitation sécurisé sera affiché après création.</p><div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}><button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Annuler</button><button className="btn-primary" disabled={busy}>{busy ? "Création…" : "Créer la commune"}</button></div></form></>;
}
