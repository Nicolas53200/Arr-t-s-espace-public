import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Building2, Copy, Edit2, KeyRound, LogOut, Plus, ToggleLeft, ToggleRight, Trash2 } from "lucide-react";
import { PlatformService, type NewPlatformTenant, type PlatformTenant } from "@/services/platform.service";
import { ApiError } from "@/services/api-client";

const card: React.CSSProperties = { background: "#fff", border: "1px solid #E4E1D6", borderRadius: 10, padding: 20 };

export function PlatformLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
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
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [editing, setEditing] = useState<PlatformTenant | null>(null);
  const [deleting, setDeleting] = useState<PlatformTenant | null>(null);
  const [deleteName, setDeleteName] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [adminInviteLink, setAdminInviteLink] = useState<{ nom: string; url: string } | null>(null);
  const [adminResetLink, setAdminResetLink] = useState<{ nom: string; email: string; url: string; emailQueued: boolean } | null>(null);
  const [resettingTenantId, setResettingTenantId] = useState<string | null>(null);
  async function refresh() {
    setLoading(true); setError("");
    try { const r = await PlatformService.tenants(); setTenants(r.data ?? []); }
    catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        PlatformService.logout();
        navigate("/platform/login", { replace: true });
        return;
      }
      setError(e instanceof Error ? e.message : "Impossible de charger les communes.");
    }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  async function toggle(tenant: PlatformTenant) {
    try { await PlatformService.setTenantStatus(tenant.id, !tenant.actif); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Modification impossible."); }
  }
  async function copyCode(tenant: PlatformTenant) {
    await navigator.clipboard.writeText(tenant.code_acces);
    setCopiedCodeId(tenant.id);
    window.setTimeout(() => setCopiedCodeId(null), 1800);
  }
  async function resetAdminPassword(tenant: PlatformTenant) {
    setError("");
    setAdminResetLink(null);
    setResettingTenantId(tenant.id);
    try {
      const response = await PlatformService.resetTenantAdminPassword(tenant.id);
      if (!response.success || !response.data) throw new Error(response.error || "Impossible de générer le lien.");
      setAdminResetLink({ nom: tenant.nom, email: response.data.email, url: response.data.reset_url, emailQueued: response.data.email_queued });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impossible de générer le lien de réinitialisation.");
    } finally { setResettingTenantId(null); }
  }
  async function saveTenant(id: string, data: { nom: string; code_postal: string; siren: string; admin_nom: string; admin_email: string }) {
    const response = await PlatformService.updateTenant(id, data);
    if (!response.success || !response.data) throw new Error("La modification n’a pas été enregistrée.");
    if (response.data.invitation_url && !response.data.email_queued) {
      setAdminInviteLink({ nom: data.nom, url: response.data.invitation_url });
    }
    setEditing(null);
    await refresh();
  }
  async function deleteTenant() {
    if (!deleting) return;
    setDeleteBusy(true); setDeleteError("");
    try {
      const response = await PlatformService.deleteTenant(deleting.id, deleteName);
      if (!response.success) throw new Error("La suppression n’a pas abouti.");
      setDeleting(null); setDeleteName("");
      await refresh();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Impossible de supprimer la commune.");
    } finally { setDeleteBusy(false); }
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
      {adminInviteLink && <section role="status" style={{ ...card, marginBottom: 12, background: "#F4F7FA" }}><strong>Invitation administrateur — {adminInviteLink.nom}</strong><p style={{ fontSize: 12, color: "#6B6A60" }}>Le courriel n’a pas été envoyé. Copie ce lien et transmets-le à la personne concernée :</p><div style={{ overflowWrap: "anywhere", fontSize: 12 }}>{adminInviteLink.url}</div><button className="btn-secondary" onClick={() => void navigator.clipboard.writeText(adminInviteLink.url)} style={{ marginTop: 8 }}><Copy size={14} />Copier le lien</button><button className="btn-ghost" onClick={() => setAdminInviteLink(null)} style={{ marginLeft: 8 }}>Fermer</button></section>}
      {adminResetLink && <section role="status" style={{ ...card, marginBottom: 12, background: "#F4F7FA" }}><strong>Réinitialisation du mot de passe — {adminResetLink.nom}</strong><p style={{ fontSize: 12, color: "#6B6A60" }}>{adminResetLink.emailQueued ? "Courriel remis au relais." : "Le courriel n’a pas été envoyé."} Pour {adminResetLink.email}, copie ce lien et transmets-le à l’administrateur. Il expire dans 45 minutes.</p><div style={{ overflowWrap: "anywhere", fontSize: 12 }}>{adminResetLink.url}</div><button className="btn-secondary" onClick={() => void navigator.clipboard.writeText(adminResetLink.url)} style={{ marginTop: 8 }}><Copy size={14} />Copier le lien</button><button className="btn-ghost" onClick={() => setAdminResetLink(null)} style={{ marginLeft: 8 }}>Fermer</button></section>}
      {loading ? <p>Chargement…</p> : tenants.map((t) => <section key={t.id} style={{ ...card, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ minWidth: 250, flex: 1 }}>
          <strong>{t.nom}</strong>
          <p style={{ color: "#6B6A60", fontSize: 12, margin: "4px 0" }}>{t.code_postal} · SIREN {t.siren} · {t.utilisateurs} compte(s)</p>
          <p style={{ color: "#6B6A60", fontSize: 12, margin: "4px 0" }}>Administrateur : {t.admin_nom ?? "Invitation à finaliser"}{t.admin_email ? ` · ${t.admin_email}` : ""}</p>
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 8, fontSize: 12 }}><span style={{ color: "#6B6A60" }}>Code d’accès</span><code style={{ padding: "3px 7px", borderRadius: 4, background: "#F8F7F2", color: "#1E3A5F" }}>{t.code_acces}</code><button className="btn-ghost" onClick={() => void copyCode(t)} style={{ fontSize: 11, padding: "3px 6px" }}><Copy size={13} />{copiedCodeId === t.id ? "Copié" : "Copier"}</button></div>
        </div>
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
          <button className="btn-secondary" onClick={() => setEditing(t)}><Edit2 size={14} />Modifier</button>
          {t.utilisateurs > 0 && <button className="btn-secondary" disabled={resettingTenantId === t.id} onClick={() => void resetAdminPassword(t)}><KeyRound size={14} />{resettingTenantId === t.id ? "Génération…" : "Réinitialiser le mot de passe"}</button>}
          <button className="btn-secondary" onClick={() => void toggle(t)}>{t.actif ? <ToggleRight size={17} /> : <ToggleLeft size={17} />}{t.actif ? "Suspendre" : "Réactiver"}</button>
          <button className="btn-secondary" onClick={() => { setDeleting(t); setDeleteName(""); setDeleteError(""); }} style={{ color: "#B42318" }}><Trash2 size={14} />Supprimer</button>
        </div>
      </section>)}
      <p style={{ fontSize: 12, color: "#6B6A60", marginTop: 18 }}>Les administrateurs de commune invitent ensuite leurs rédacteurs depuis Administration → Utilisateurs.</p>
    </div>
    {editing && <div style={{ position: "fixed", inset: 0, background: "#0008", display: "grid", placeItems: "center", padding: 16, zIndex: 1000 }}><section style={{ ...card, width: "100%", maxWidth: 540, maxHeight: "90vh", overflow: "auto" }}><EditTenantForm tenant={editing} onCancel={() => setEditing(null)} onSave={saveTenant} /></section></div>}
    {deleting && <div style={{ position: "fixed", inset: 0, background: "#0009", display: "grid", placeItems: "center", padding: 16, zIndex: 1001 }}><section style={{ ...card, width: "100%", maxWidth: 520 }}>
      <h2 className="fd" style={{ marginTop: 0, color: "#B42318" }}>Supprimer {deleting.nom} ?</h2>
      <p style={{ fontSize: 13, lineHeight: 1.5 }}>Cette suppression définitive effacera les comptes, invitations, brouillons, références et autres données de cette commune. Elle est bloquée si la commune possède des arrêtés publiés, signés ou archivés.</p>
      <label style={{ display: "grid", gap: 6, fontSize: 12, marginTop: 14 }}>Pour confirmer, saisis exactement <strong>{deleting.nom}</strong><input autoComplete="off" value={deleteName} onChange={(e) => setDeleteName(e.target.value)} /></label>
      {deleteError && <p role="alert" style={{ color: "#B42318", fontSize: 12 }}>{deleteError}</p>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}><button className="btn-secondary" disabled={deleteBusy} onClick={() => setDeleting(null)}>Annuler</button><button className="btn-primary" disabled={deleteBusy || deleteName !== deleting.nom} onClick={() => void deleteTenant()} style={{ background: "#B42318" }}><Trash2 size={14} />{deleteBusy ? "Suppression…" : "Supprimer définitivement"}</button></div>
    </section></div>}
    {showForm && <div style={{ position: "fixed", inset: 0, background: "#0008", display: "grid", placeItems: "center", padding: 16, zIndex: 1000 }}><section style={{ ...card, width: "100%", maxWidth: 500, maxHeight: "90vh", overflow: "auto" }}>
      {created ? <><h2 className="fd">Commune créée</h2><p>{created.nom} · code commune <strong>{created.code_acces}</strong></p><p style={{ fontSize: 13 }}>{created.email_queued ? "Le courriel d’invitation a été remis au relais de messagerie." : "Le courriel n’a pas pu être envoyé. Transmets ce lien à l’administrateur :"}</p><div style={{ overflowWrap: "anywhere", background: "#F8F7F2", padding: 10, fontSize: 12 }}>{created.invitation_url}</div><button className="btn-secondary" onClick={() => void copyInvitation()} style={{ marginTop: 10 }}><Copy size={14} />{copied ? "Copié" : "Copier le lien"}</button><div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}><button className="btn-primary" onClick={() => { setShowForm(false); setCreated(null); void refresh(); }}>Terminer</button></div></> : <TenantForm onCancel={() => setShowForm(false)} onCreated={setCreated} />}
    </section></div>}
  </main>;
}

function EditTenantForm({ tenant, onCancel, onSave }: {
  tenant: PlatformTenant;
  onCancel: () => void;
  onSave: (id: string, data: { nom: string; code_postal: string; siren: string; admin_nom: string; admin_email: string }) => Promise<void>;
}) {
  const [form, setForm] = useState({ nom: tenant.nom, code_postal: tenant.code_postal, siren: tenant.siren, admin_nom: tenant.admin_nom ?? "", admin_email: tenant.admin_email ?? "" });
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await onSave(tenant.id, { ...form, siren: form.siren.replace(/\s/g, "") }); }
    catch (e) { setError(e instanceof Error ? e.message : "La modification a échoué."); }
    finally { setBusy(false); }
  }
  const field = (key: keyof typeof form, label: string, type = "text") => <label style={{ display: "grid", gap: 5, fontSize: 12 }}>{label}<input type={type} required value={form[key]} onChange={(e) => setForm((v) => ({ ...v, [key]: key === "siren" ? e.target.value.replace(/\D/g, "").slice(0, 9) : e.target.value }))} /></label>;
  return <><h2 className="fd" style={{ marginTop: 0 }}>Modifier {tenant.nom}</h2><form onSubmit={submit} style={{ display: "grid", gap: 11 }}>{field("nom", "Nom de la commune")}{field("code_postal", "Code postal")}{field("siren", "SIREN")}{field("admin_nom", "Nom de l’administrateur")}{field("admin_email", "Courriel de connexion", "email")}{error && <p role="alert" style={{ color: "#B42318", fontSize: 12, margin: 0 }}>{error}</p>}<p style={{ fontSize: 11, color: "#6B6A60", margin: 0 }}>Si l’administrateur n’a pas activé son compte, cliquer sur « Enregistrer » génère un nouveau lien d’invitation valable 72 heures. Si le courriel n’est pas envoyé, le lien s’affichera après l’enregistrement.</p><div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}><button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Annuler</button><button className="btn-primary" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button></div></form></>;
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
  const field = (key: keyof typeof form, label: string, type = "text", placeholder = "") => <label style={{ display: "grid", gap: 5, fontSize: 12 }}>{label}<input type={type} required value={form[key]} placeholder={placeholder} onChange={(e) => setForm((v) => ({ ...v, [key]: key === "siren" ? e.target.value.replace(/\\D/g, "").slice(0, 9) : e.target.value }))} /></label>;
  return <><h2 className="fd" style={{ marginTop: 0 }}>Nouvelle commune</h2><p style={{ color: "#6B6A60", fontSize: 13 }}>Un administrateur recevra un lien pour définir lui-même son mot de passe.</p><form onSubmit={submit} style={{ display: "grid", gap: 12 }}>{field("nom", "Nom de la commune")}{field("code_postal", "Code postal", "text", "53000")}{field("siren", "SIREN", "text", "9 chiffres")}{field("admin_nom", "Nom de l’administrateur")}{field("admin_email", "Courriel", "email", "admin@commune.fr")}{error && <p role="alert" style={{ color: "#B42318", fontSize: 12 }}>{error}</p>}<p style={{ margin: 0, fontSize: 11, color: "#6B6A60" }}>Un courriel est envoyé si le relais de messagerie est configuré. Sinon, le lien d’invitation sécurisé sera affiché après création.</p><div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}><button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Annuler</button><button className="btn-primary" disabled={busy}>{busy ? "Création…" : "Créer la commune"}</button></div></form></>;
}
