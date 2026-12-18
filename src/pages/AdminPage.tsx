import { useState, useRef, useEffect } from "react";
import { Users, Settings, Puzzle, Plus, X, Check, ToggleLeft, ToggleRight, Map, FileText, Bell, GitBranch, Download, Upload, Trash2, Image, KeyRound, Copy } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useTenant } from "@/contexts/TenantContext";
import { useToast } from "@/contexts/ToastContext";
import { getUtilisateurs } from "@/lib/registre";
import { fmtDate } from "@/lib/date";
import Modal from "@/components/common/Modal";
import type { Utilisateur, ConfigTenant } from "@/types";
import type { Role } from "@/types";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { ENV } from "@/config/env";
import { AdminService, type InvitationRecord } from "@/services/admin.service";

type OngletAdmin = "utilisateurs" | "configuration" | "modules";

interface ModuleInfo {
  id: string;
  nom: string;
  description: string;
  icone: typeof Map;
}

const MODULES_DISPONIBLES: ModuleInfo[] = [
  { id: "cartographie", nom: "Cartographie", description: "Visualisation des impacts sur la carte interactive de la commune.", icone: Map },
  { id: "pdf", nom: "Generation PDF", description: "Export des arretes au format PDF avec mise en page officielle.", icone: FileText },
  { id: "notifications", nom: "Notifications", description: "Alertes par email et dans l'application pour les echeances et validations.", icone: Bell },
  { id: "workflow", nom: "Workflow", description: "Circuit de validation configurable avec etapes et relecture.", icone: GitBranch },
  { id: "export", nom: "Export", description: "Export des donnees en CSV, PDF et formats ouverts.", icone: Download },
];

function configInitiale(tenant: { nom: string; siren: string; adresse?: string; logo?: string; telephone?: string; email_contact?: string; devise?: string; nom_maire?: string; titre_maire?: string }): ConfigTenant {
  return {
    id: "tenant_saint_avoye",
    nom: tenant.nom,
    siren: tenant.siren,
    adresse: tenant.adresse ?? "1 Place de la Mairie, 56000 Saint-Avoye",
    logo: tenant.logo,
    telephone: tenant.telephone,
    email_contact: tenant.email_contact,
    devise: tenant.devise ?? "Liberté, Égalité, Fraternité",
    nom_maire: tenant.nom_maire,
    titre_maire: tenant.titre_maire ?? "Le Maire",
    couleur_primaire: "#1E3A5F",
    modules_actifs: ["cartographie", "pdf", "export"],
    limites: {
      max_utilisateurs: 20,
      max_arretes: 500,
      stockage_mo: 2048,
    },
  };
}

export default function AdminPage() {
  const { can } = useAuth();
  const { tenant } = useTenant();
  const [onglet, setOnglet] = useState<OngletAdmin>("utilisateurs");
  const [utilisateurs, setUtilisateurs] = useState<Utilisateur[]>(() => {
    const all = getUtilisateurs();
    // Convertir User → Utilisateur avec les champs supplémentaires
    return all
      .filter((u) => u.tenant_id === tenant.id)
      .map((u) => ({
        id: u.id,
        nom: u.nom,
        email: u.email,
        role: u.role,
        actif: true,
        derniere_connexion: new Date().toISOString(),
        date_creation: new Date().toISOString().slice(0, 10),
      }));
  });
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(!ENV.USE_MOCK);
  const [latestInvite, setLatestInvite] = useState<{ url: string; email: string; queued: boolean } | null>(null);
  const [resetLink, setResetLink] = useState<{ url: string; email: string; queued: boolean } | null>(null);
  const { updateTenant } = useTenant();
  const toast = useToast();
  const [config, setConfig] = useState<ConfigTenant>(() => configInitiale(tenant));
  const [modalAjout, setModalAjout] = useState(false);
  const isMobile = useMediaQuery("(max-width: 768px)");

  async function loadUsers() {
    if (ENV.USE_MOCK) return;
    setLoadingUsers(true);
    try {
      const [usersResponse, invitesResponse] = await Promise.all([AdminService.users(), AdminService.invitations()]);
      setUtilisateurs(usersResponse.data.map((u) => ({
        id: u.id, nom: u.nom, email: u.email, role: u.role, actif: u.actif,
        derniere_connexion: u.derniere_connexion ?? undefined, date_creation: u.date_creation,
      })));
      setInvitations(invitesResponse.data);
    } catch (error) {
      toast.warning(error instanceof Error ? error.message : "Impossible de charger les comptes.");
    } finally { setLoadingUsers(false); }
  }
  useEffect(() => { void loadUsers(); }, []);

  async function updateUser(id: string, updates: { role?: Role; actif?: boolean }) {
    if (ENV.USE_MOCK) {
      setUtilisateurs((prev) => prev.map((u) => (u.id === id ? { ...u, ...updates } : u)));
      return;
    }
    try {
      const result = await AdminService.updateUser(id, updates);
      setUtilisateurs((prev) => prev.map((u) => u.id === id ? { ...u, role: result.data.role, actif: result.data.actif } : u));
    } catch (error) { toast.warning(error instanceof Error ? error.message : "Modification impossible."); }
  }

  async function inviteUser(user: Utilisateur) {
    if (ENV.USE_MOCK) { setUtilisateurs((prev) => [...prev, user]); return; }
    try {
      const result = await AdminService.invite({ nom: user.nom, email: user.email, role: user.role });
      setLatestInvite({ url: result.data.invitation_url, email: user.email, queued: result.data.email_queued });
      toast.success(result.data.email_queued ? "Invitation envoyée." : "Invitation créée. Copiez le lien à transmettre.");
      await loadUsers();
    } catch (error) { toast.warning(error instanceof Error ? error.message : "Invitation impossible."); throw error; }
  }

  async function revokeInvitation(id: string) {
    try { await AdminService.revokeInvitation(id); setInvitations((prev) => prev.filter((i) => i.id !== id)); }
    catch (error) { toast.warning(error instanceof Error ? error.message : "Révocation impossible."); }
  }

  async function resetUserPassword(id: string) {
    try {
      const response = await AdminService.resetUserPassword(id);
      const email = utilisateurs.find((u) => u.id === id)?.email ?? "l’utilisateur";
      setResetLink({ url: response.data.reset_url, email, queued: response.data.email_queued });
    } catch (error) { toast.warning(error instanceof Error ? error.message : "Réinitialisation impossible."); }
  }

  if (!can("admin:manage")) {
    return (
      <div style={{ paddingTop: 60, textAlign: "center", color: "#A6A399" }}>
        <Settings size={40} style={{ marginBottom: 12 }} />
        <p style={{ fontSize: 15, fontWeight: 600, color: "#1A1A18" }}>Acces restreint</p>
        <p style={{ fontSize: 13 }}>Seuls les administrateurs peuvent acceder a ce panneau.</p>
      </div>
    );
  }

  const onglets: { id: OngletAdmin; label: string; icone: typeof Users }[] = [
    { id: "utilisateurs", label: "Utilisateurs", icone: Users },
    { id: "configuration", label: "Configuration", icone: Settings },
    { id: "modules", label: "Modules", icone: Puzzle },
  ];

  return (
    <div style={{ paddingTop: 28, maxWidth: 1200, margin: "0 auto", padding: isMobile ? "20px 16px" : "28px 24px" }}>
      <div style={{ marginBottom: 18 }}>
        <h2 className="fd" style={{ fontSize: 22, margin: "0 0 2px" }}>Administration</h2>
        <p style={{ color: "#6B6A60", fontSize: 13, margin: 0 }}>Gestion des utilisateurs, configuration et modules.</p>
        <a href="/mon-compte/mot-de-passe" style={{ display: "inline-block", marginTop: 7, fontSize: 12, color: "#1E3A5F" }}>Modifier mon mot de passe</a>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 0, marginBottom: 20, borderBottom: "1px solid #E4E1D6" }}>
        {onglets.map((o) => {
          const Icone = o.icone;
          return (
            <button
              key={o.id}
              onClick={() => setOnglet(o.id)}
              style={{
                display: "flex", alignItems: "center", gap: 5, padding: "8px 14px", fontSize: 12,
                border: "none", cursor: "pointer",
                borderBottom: onglet === o.id ? "2px solid #1E3A5F" : "2px solid transparent",
                background: "none", color: onglet === o.id ? "#1E3A5F" : "#6B6A60",
                fontWeight: onglet === o.id ? 600 : 400,
                fontFamily: "'IBM Plex Sans',sans-serif", marginBottom: -1,
              }}
            >
              <Icone size={13} />{o.label}
            </button>
          );
        })}
      </div>

      {onglet === "utilisateurs" && (
        <UtilisateursTab
          utilisateurs={utilisateurs}
          setUtilisateurs={setUtilisateurs}
          updateUser={updateUser}
          invitations={invitations}
          onRevokeInvitation={revokeInvitation}
          onResetPassword={resetUserPassword}
          loading={loadingUsers}
          onAjouter={() => setModalAjout(true)}
        />
      )}

      {onglet === "configuration" && (
        <ConfigurationTab config={config} setConfig={setConfig} updateTenant={updateTenant} persistTenant={async (updates) => {
          if (!ENV.USE_MOCK) {
            await AdminService.updateTenantConfiguration(updates);
          } else updateTenant(updates);
        }} toast={toast} />
      )}

      {onglet === "modules" && (
        <ModulesTab config={config} setConfig={setConfig} />
      )}

      {modalAjout && (
        <ModalAjoutUtilisateur
          onCancel={() => setModalAjout(false)}
          onSave={async (u) => {
            await inviteUser(u);
            setModalAjout(false);
          }}
        />
      )}
      {latestInvite && !ENV.USE_MOCK && (
        <div style={{ position: "fixed", inset: 0, background: "#0008", display: "grid", placeItems: "center", zIndex: 1100, padding: 16 }} onClick={() => setLatestInvite(null)}>
          <div style={{ background: "white", borderRadius: 10, padding: 22, maxWidth: 520, width: "100%" }} onClick={(e) => e.stopPropagation()}>
            <h3 className="fd" style={{ marginTop: 0 }}>Invitation prête</h3>
            <p style={{ fontSize: 13, color: "#6B6A60" }}>{latestInvite.queued ? `Courriel remis au relais pour ${latestInvite.email}.` : `Courriel non envoyé. Transmets ce lien à ${latestInvite.email} :`}</p>
            <p style={{ overflowWrap: "anywhere", background: "#F8F7F2", padding: 10, fontSize: 12 }}>{latestInvite.url}</p>
            <button className="btn-secondary" onClick={() => void navigator.clipboard.writeText(latestInvite.url)}><Copy size={13} />Copier le lien</button>
            <button className="btn-primary" onClick={() => setLatestInvite(null)} style={{ float: "right" }}>Terminer</button>
          </div>
        </div>
      )}
      {resetLink && !ENV.USE_MOCK && (
        <div style={{ position: "fixed", inset: 0, background: "#0008", display: "grid", placeItems: "center", zIndex: 1100, padding: 16 }} onClick={() => setResetLink(null)}>
          <div style={{ background: "white", borderRadius: 10, padding: 22, maxWidth: 520, width: "100%" }} onClick={(e) => e.stopPropagation()}>
            <h3 className="fd" style={{ marginTop: 0 }}>Réinitialisation du mot de passe</h3>
            <p style={{ fontSize: 13, color: "#6B6A60" }}>{resetLink.queued ? `Courriel remis au relais pour ${resetLink.email}.` : `Courriel non envoyé. Transmets ce lien à ${resetLink.email} :`}</p>
            <p style={{ overflowWrap: "anywhere", background: "#F8F7F2", padding: 10, fontSize: 12 }}>{resetLink.url}</p>
            <button className="btn-secondary" onClick={() => void navigator.clipboard.writeText(resetLink.url)}><Copy size={13} />Copier le lien</button>
            <button className="btn-primary" onClick={() => setResetLink(null)} style={{ float: "right" }}>Terminer</button>
          </div>
        </div>
      )}
    </div>
  );
}

function UtilisateursTab({
  utilisateurs,
  setUtilisateurs,
  updateUser,
  invitations,
  onRevokeInvitation,
  onResetPassword,
  loading,
  onAjouter,
}: {
  utilisateurs: Utilisateur[];
  setUtilisateurs: React.Dispatch<React.SetStateAction<Utilisateur[]>>;
  updateUser: (id: string, updates: { role?: Role; actif?: boolean }) => void;
  invitations: InvitationRecord[];
  onRevokeInvitation: (id: string) => void;
  onResetPassword: (id: string) => void;
  loading: boolean;
  onAjouter: () => void;
}) {
  void setUtilisateurs;

  const ROLE_BADGES: Record<Role, { bg: string; color: string; label: string }> = {
    admin: { bg: "#FEE2E2", color: "#DC2626", label: "Admin" },
    redacteur: { bg: "#EBF0F7", color: "#1E3A5F", label: "Redacteur" },
    lecteur: { bg: "#F4F2EC", color: "#6B6A60", label: "Lecteur" },
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
        <p style={{ fontSize: 13, color: "#6B6A60", margin: 0 }}>{loading ? "Chargement des comptes…" : `${utilisateurs.length} utilisateur${utilisateurs.length > 1 ? "s" : ""}`}</p>
        <button className="btn-primary" onClick={onAjouter} style={{ fontSize: 12 }}><Plus size={13} />Ajouter</button>
      </div>

      <div style={{ border: "1px solid #E4E1D6", borderRadius: 8, overflow: "hidden", overflowX: "auto", WebkitOverflowScrolling: "touch" as const }}>
        {/* Header */}
        <div style={{
          display: "grid", gridTemplateColumns: "1fr 1fr 120px 80px 130px 110px", minWidth: 710,
          padding: "10px 14px", background: "#F9F8F5", fontSize: 11, fontWeight: 600, color: "#6B6A60",
          borderBottom: "1px solid #E4E1D6",
        }}>
          <span>Nom</span>
          <span>Email</span>
          <span>Role</span>
          <span>Statut</span>
          <span>Derniere connexion</span>
          <span>Actions</span>
        </div>

        {/* Rows */}
        {utilisateurs.map((u) => {
          const badge = ROLE_BADGES[u.role];
          return (
            <div
              key={u.id}
              style={{
                display: "grid", gridTemplateColumns: "1fr 1fr 120px 80px 130px 110px", minWidth: 710,
                padding: "10px 14px", borderBottom: "1px solid #F0EDE4",
                alignItems: "center", fontSize: 13,
              }}
            >
              <span style={{ fontWeight: 500 }}>{u.nom}</span>
              <span style={{ color: "#6B6A60", fontSize: 12 }}>{u.email}</span>
              <span>
                <select
                  value={u.role}
                  onChange={(e) => updateUser(u.id, { role: e.target.value as Role })}
                  style={{
                    background: badge.bg, color: badge.color, border: "none",
                    borderRadius: 12, padding: "3px 8px", fontSize: 10, fontWeight: 600,
                    cursor: "pointer", fontFamily: "'IBM Plex Sans',sans-serif",
                  }}
                >
                  <option value="admin">Admin</option>
                  <option value="redacteur">Redacteur</option>
                  <option value="lecteur">Lecteur</option>
                </select>
              </span>
              <span>
                <button
                  onClick={() => updateUser(u.id, { actif: !u.actif })}
                  style={{
                    background: "none", border: "none", cursor: "pointer",
                    display: "flex", alignItems: "center", gap: 4, padding: 0,
                    color: u.actif ? "#065F46" : "#A6A399", fontSize: 10, fontWeight: 600,
                  }}
                >
                  {u.actif ? <ToggleRight size={18} color="#065F46" /> : <ToggleLeft size={18} color="#A6A399" />}
                  {u.actif ? "Actif" : "Inactif"}
                </button>
              </span>
              <span style={{ fontSize: 11, color: "#A6A399", fontFamily: "'IBM Plex Mono',monospace" }}>
                {u.derniere_connexion ? fmtDate(u.derniere_connexion) : "Jamais"}
              </span>
              {!ENV.USE_MOCK && <button className="btn-secondary" title="Préparer un lien de réinitialisation" onClick={() => onResetPassword(u.id)} style={{ fontSize: 10, padding: "4px 6px" }}><KeyRound size={12} />Réinitialiser</button>}
            </div>
          );
        })}
      </div>
      {!ENV.USE_MOCK && invitations.length > 0 && <section style={{ marginTop: 18, border: "1px solid #E4E1D6", borderRadius: 8, padding: 14 }}>
        <strong style={{ fontSize: 13 }}>Invitations en attente ({invitations.length})</strong>
        {invitations.map((invite) => <div key={invite.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", borderTop: "1px solid #F0EDE4", padding: "9px 0", fontSize: 12 }}><span>{invite.nom} · {invite.email} · {invite.role} · expire {fmtDate(invite.expires_at)}</span><button className="btn-secondary" onClick={() => onRevokeInvitation(invite.id)} style={{ fontSize: 10 }}>Révoquer</button></div>)}
      </section>}
    </div>
  );
}

function ConfigurationTab({
  config,
  setConfig,
  updateTenant,
  persistTenant,
  toast,
}: {
  config: ConfigTenant;
  setConfig: React.Dispatch<React.SetStateAction<ConfigTenant>>;
  updateTenant: (updates: Partial<{ nom: string; logo?: string; adresse?: string; telephone?: string; email_contact?: string; devise?: string; nom_maire?: string; titre_maire?: string; tampon?: string }>) => void;
  persistTenant: (updates: Partial<{ nom: string; logo?: string; adresse?: string; telephone?: string; email_contact?: string; devise?: string; nom_maire?: string; titre_maire?: string; tampon?: string }>) => Promise<void>;
  toast: { success: (msg: string) => void; warning: (msg: string) => void };
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tamponInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500_000) {
      toast.warning("Le fichier depasse 500 Ko. Veuillez choisir une image plus legere.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      setConfig((prev) => ({ ...prev, logo: dataUrl }));
    };
    reader.readAsDataURL(file);
  }

  function removeLogo() {
    setConfig((prev) => ({ ...prev, logo: undefined }));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleTamponUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500_000) {
      toast.warning("Le fichier depasse 500 Ko. Veuillez choisir une image plus legere.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      setConfig((prev) => ({ ...prev, tampon: dataUrl }));
    };
    reader.readAsDataURL(file);
  }

  function removeTampon() {
    setConfig((prev) => ({ ...prev, tampon: undefined }));
    if (tamponInputRef.current) tamponInputRef.current.value = "";
  }

  async function handleSave() {
    const updates = {
      nom: config.nom,
      logo: config.logo ?? "",
      adresse: config.adresse,
      telephone: config.telephone,
      email_contact: config.email_contact,
      devise: config.devise,
      nom_maire: config.nom_maire,
      titre_maire: config.titre_maire,
      tampon: config.tampon ?? "",
    };
    setSaving(true);
    try {
      await persistTenant(updates);
      updateTenant(updates);
      toast.success("Configuration enregistrée sur le serveur");
    } catch (error) {
      toast.warning(error instanceof Error ? error.message : "Impossible d’enregistrer la configuration.");
    } finally { setSaving(false); }
  }

  const champ = (label: string, valeur: string | undefined, field: keyof ConfigTenant, placeholder?: string) => (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4, color: "#1A1A18" }}>{label}</label>
      <input
        type="text"
        value={valeur ?? ""}
        onChange={(e) => setConfig((prev) => ({ ...prev, [field]: e.target.value }))}
        placeholder={placeholder}
        readOnly={field === "siren"}
        title={field === "siren" ? "Le SIREN est défini à la création de la commune." : undefined}
        style={{ width: "100%", boxSizing: "border-box" }}
      />
    </div>
  );

  return (
    <div style={{ maxWidth: 560 }}>
      {/* Logo */}
      <div style={{ border: "1px solid #E4E1D6", borderRadius: 8, background: "#FFFFFF", padding: 20, marginBottom: 16 }}>
        <h3 className="fd" style={{ fontSize: 15, margin: "0 0 4px" }}>Logo de la collectivite</h3>
        <p style={{ fontSize: 11, color: "#6B6A60", margin: "0 0 14px" }}>Ce logo apparaitra dans l'en-tete de l'application et sur les arretes PDF generes.</p>

        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{
            width: 96, height: 96, borderRadius: 8,
            border: "2px dashed #E4E1D6", background: "#F9F8F5",
            display: "flex", alignItems: "center", justifyContent: "center",
            overflow: "hidden", flexShrink: 0,
          }}>
            {config.logo ? (
              <img src={config.logo} alt="Logo" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
            ) : (
              <Image size={28} color="#A6A399" />
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg"
              onChange={handleLogoUpload}
              style={{ display: "none" }}
            />
            <button className="btn-primary" onClick={() => fileInputRef.current?.click()} style={{ fontSize: 12 }}>
              <Upload size={12} />{config.logo ? "Changer le logo" : "Telecharger un logo"}
            </button>
            {config.logo && (
              <button className="btn-secondary" onClick={removeLogo} style={{ fontSize: 12 }}>
                <Trash2 size={12} />Supprimer
              </button>
            )}
            <p style={{ fontSize: 10, color: "#A6A399", margin: 0 }}>PNG ou JPG. 500 Ko max.</p>
          </div>
        </div>
      </div>

      {/* Informations */}
      <div style={{ border: "1px solid #E4E1D6", borderRadius: 8, background: "#FFFFFF", padding: 20, marginBottom: 16 }}>
        <h3 className="fd" style={{ fontSize: 15, margin: "0 0 16px" }}>Informations de la collectivite</h3>
        {champ("Nom de la collectivite", config.nom, "nom")}
        {champ("SIREN", config.siren, "siren")}
        {champ("Adresse", config.adresse, "adresse", "1 Place de la Mairie, 56000...")}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>{champ("Telephone", config.telephone, "telephone", "02 97 00 00 00")}</div>
          <div>{champ("Email de contact", config.email_contact, "email_contact", "mairie@commune.fr")}</div>
        </div>
        {champ("Devise", config.devise, "devise", "Liberte, Egalite, Fraternite")}
      </div>

      {/* En-tete officiel */}
      <div style={{ border: "1px solid #E4E1D6", borderRadius: 8, background: "#FFFFFF", padding: 20, marginBottom: 16 }}>
        <h3 className="fd" style={{ fontSize: 15, margin: "0 0 4px" }}>En-tete officiel des arretes</h3>
        <p style={{ fontSize: 11, color: "#6B6A60", margin: "0 0 14px" }}>Ces informations sont inserees automatiquement dans l'en-tete de chaque arrete PDF.</p>
        {champ("Nom du Maire / Signataire", config.nom_maire, "nom_maire", "M. Jean-Pierre Martin")}
        {champ("Titre du signataire", config.titre_maire, "titre_maire", "Le Maire")}

        {/* Tampon officiel */}
        <div style={{ marginTop: 16, marginBottom: 14 }}>
          <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4, color: "#1A1A18" }}>Tampon / Cachet officiel</label>
          <p style={{ fontSize: 11, color: "#6B6A60", margin: "0 0 10px" }}>Image du cachet de la mairie qui apparaitra sur les arretes PDF a cote de la signature.</p>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{
              width: 80, height: 80, borderRadius: "50%",
              border: "2px dashed #E4E1D6", background: "#F9F8F5",
              display: "flex", alignItems: "center", justifyContent: "center",
              overflow: "hidden", flexShrink: 0,
            }}>
              {config.tampon ? (
                <img src={config.tampon} alt="Tampon" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
              ) : (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#A6A399" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <circle cx="12" cy="12" r="6" />
                  <circle cx="12" cy="12" r="2" />
                </svg>
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <input
                ref={tamponInputRef}
                type="file"
                accept="image/png,image/jpeg"
                onChange={handleTamponUpload}
                style={{ display: "none" }}
              />
              <button className="btn-primary" onClick={() => tamponInputRef.current?.click()} style={{ fontSize: 12 }}>
                <Upload size={12} />{config.tampon ? "Changer le tampon" : "Telecharger un tampon"}
              </button>
              {config.tampon && (
                <button className="btn-secondary" onClick={removeTampon} style={{ fontSize: 12 }}>
                  <Trash2 size={12} />Supprimer
                </button>
              )}
              <p style={{ fontSize: 10, color: "#A6A399", margin: 0 }}>PNG ou JPG, fond transparent recommande. 500 Ko max.</p>
            </div>
          </div>
        </div>

        {/* Preview */}
        <div style={{ border: "1px solid #E4E1D6", borderRadius: 6, padding: 16, background: "#FAFAF7", marginTop: 10 }}>
          <p style={{ fontSize: 10, color: "#A6A399", margin: "0 0 8px", textTransform: "uppercase", letterSpacing: "0.1em" }}>Apercu de l'en-tete PDF</p>
          <div style={{ textAlign: "center", fontFamily: "'Times New Roman', Times, serif" }}>
            {config.logo && (
              <img src={config.logo} alt="" style={{ height: 48, marginBottom: 6, objectFit: "contain" }} />
            )}
            <p style={{ fontSize: 9, color: "#6B6A60", letterSpacing: "0.1em", textTransform: "uppercase", margin: "0 0 2px" }}>Republique Francaise</p>
            {config.devise && <p style={{ fontSize: 8, color: "#A6A399", fontStyle: "italic", margin: "0 0 4px" }}>{config.devise}</p>}
            <p style={{ fontSize: 14, fontWeight: 700, color: "#1E3A5F", textTransform: "uppercase", margin: "0 0 2px" }}>{config.nom || "Nom de la collectivite"}</p>
            {config.adresse && <p style={{ fontSize: 9, color: "#6B6A60", margin: 0 }}>{config.adresse}</p>}
            {config.tampon && (
              <div style={{ marginTop: 8 }}>
                <img src={config.tampon} alt="Tampon" style={{ height: 40, opacity: 0.7, objectFit: "contain" }} />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Couleur + limites */}
      <div style={{ border: "1px solid #E4E1D6", borderRadius: 8, background: "#FFFFFF", padding: 20 }}>
        <div style={{ marginBottom: 14 }}>
          <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4, color: "#1A1A18" }}>Couleur primaire</label>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <input
              type="color"
              value={config.couleur_primaire}
              onChange={(e) => setConfig((prev) => ({ ...prev, couleur_primaire: e.target.value }))}
              style={{ width: 40, height: 32, padding: 2, border: "1px solid #E4E1D6", borderRadius: 4, cursor: "pointer" }}
            />
            <span className="fm" style={{ fontSize: 12, color: "#6B6A60" }}>{config.couleur_primaire}</span>
          </div>
        </div>

        <div style={{ borderTop: "1px solid #E4E1D6", paddingTop: 14, marginTop: 14 }}>
          <h4 style={{ fontSize: 13, fontWeight: 600, margin: "0 0 10px", color: "#6B6A60" }}>Limites du plan</h4>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
            <div style={{ background: "#F9F8F5", borderRadius: 6, padding: "10px 12px", textAlign: "center" }}>
              <p style={{ fontSize: 20, fontWeight: 700, margin: "0 0 2px", color: "#1E3A5F", fontFamily: "'IBM Plex Mono',monospace" }}>{config.limites.max_utilisateurs}</p>
              <p style={{ fontSize: 10, color: "#6B6A60", margin: 0 }}>Utilisateurs max</p>
            </div>
            <div style={{ background: "#F9F8F5", borderRadius: 6, padding: "10px 12px", textAlign: "center" }}>
              <p style={{ fontSize: 20, fontWeight: 700, margin: "0 0 2px", color: "#1E3A5F", fontFamily: "'IBM Plex Mono',monospace" }}>{config.limites.max_arretes}</p>
              <p style={{ fontSize: 10, color: "#6B6A60", margin: 0 }}>Arretes max</p>
            </div>
            <div style={{ background: "#F9F8F5", borderRadius: 6, padding: "10px 12px", textAlign: "center" }}>
              <p style={{ fontSize: 20, fontWeight: 700, margin: "0 0 2px", color: "#1E3A5F", fontFamily: "'IBM Plex Mono',monospace" }}>{config.limites.stockage_mo} Mo</p>
              <p style={{ fontSize: 10, color: "#6B6A60", margin: 0 }}>Stockage</p>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
          <button className="btn-primary" onClick={() => void handleSave()} style={{ fontSize: 12 }} disabled={saving}>
            <Check size={12} />{saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ModulesTab({
  config,
  setConfig,
}: {
  config: ConfigTenant;
  setConfig: React.Dispatch<React.SetStateAction<ConfigTenant>>;
}) {
  function toggleModule(moduleId: string) {
    setConfig((prev) => {
      const actifs = prev.modules_actifs.includes(moduleId)
        ? prev.modules_actifs.filter((m) => m !== moduleId)
        : [...prev.modules_actifs, moduleId];
      return { ...prev, modules_actifs: actifs };
    });
  }

  return (
    <div>
      <p style={{ fontSize: 13, color: "#6B6A60", margin: "0 0 14px" }}>Activez ou desactivez les modules fonctionnels de votre plateforme.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
        {MODULES_DISPONIBLES.map((mod) => {
          const actif = config.modules_actifs.includes(mod.id);
          const Icone = mod.icone;
          return (
            <div
              key={mod.id}
              style={{
                border: `1px solid ${actif ? "#1E3A5F" : "#E4E1D6"}`,
                borderRadius: 8, background: "#FFFFFF", padding: 16,
                transition: "border-color 0.15s",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 8,
                  background: actif ? "#EBF0F7" : "#F9F8F5",
                  display: "flex", alignItems: "center", justifyContent: "center",
                }}>
                  <Icone size={18} color={actif ? "#1E3A5F" : "#A6A399"} />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{
                    fontSize: 10, fontWeight: 600, padding: "2px 7px", borderRadius: 20,
                    background: actif ? "#D1FAE5" : "#F4F2EC",
                    color: actif ? "#065F46" : "#A6A399",
                  }}>
                    {actif ? "Actif" : "Inactif"}
                  </span>
                  <button
                    onClick={() => toggleModule(mod.id)}
                    style={{
                      background: "none", border: "none", cursor: "pointer", padding: 0,
                    }}
                  >
                    {actif
                      ? <ToggleRight size={22} color="#065F46" />
                      : <ToggleLeft size={22} color="#A6A399" />
                    }
                  </button>
                </div>
              </div>
              <h4 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 4px", color: "#1A1A18" }}>{mod.nom}</h4>
              <p style={{ fontSize: 12, color: "#6B6A60", margin: 0, lineHeight: 1.4 }}>{mod.description}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ModalAjoutUtilisateur({
  onCancel,
  onSave,
}: {
  onCancel: () => void;
  onSave: (u: Utilisateur) => Promise<void> | void;
}) {
  const [form, setForm] = useState({
    nom: "",
    email: "",
    role: "lecteur" as Role,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSave() {
    if (!form.nom || !form.email) return;
    setBusy(true); setError("");
    try { await onSave({
      id: `u${Date.now()}`,
      nom: form.nom,
      email: form.email,
      role: form.role,
      actif: true,
      date_creation: new Date().toISOString().slice(0, 10),
    }); } catch (reason) {
      setError(reason instanceof Error ? reason.message : "L’invitation n’a pas pu être créée.");
    } finally { setBusy(false); }
  }

  return (
    <Modal onClose={onCancel}>
      <div style={{ background: "#FFFFFF", borderRadius: 11, padding: 24, width: "100%", maxWidth: 420, boxShadow: "0 20px 60px #0000002A" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <h3 className="fd" style={{ fontSize: 16, margin: 0 }}>Nouvel utilisateur</h3>
          <button onClick={onCancel} disabled={busy} style={{ background: "none", border: "none", cursor: "pointer", color: "#6B6A60" }}><X size={16} /></button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4 }}>Nom</label>
            <input type="text" value={form.nom} onChange={(e) => setForm((p) => ({ ...p, nom: e.target.value }))} placeholder="Prenom Nom" />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4 }}>Email</label>
            <input type="email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} placeholder="email@commune.fr" />
          </div>
          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 500, marginBottom: 4 }}>Role</label>
            <select value={form.role} onChange={(e) => setForm((p) => ({ ...p, role: e.target.value as Role }))}>
              <option value="admin">Administrateur</option>
              <option value="redacteur">Redacteur</option>
              <option value="lecteur">Lecteur</option>
            </select>
          </div>
        </div>
        {error && <p role="alert" style={{ color: "#B42318", fontSize: 12, margin: "10px 0 0" }}>{error}</p>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 7, marginTop: 16 }}>
          <button className="btn-secondary" onClick={onCancel} style={{ fontSize: 12 }} disabled={busy}>Annuler</button>
          <button className="btn-primary" onClick={() => void handleSave()} style={{ fontSize: 12 }} disabled={busy}>{busy ? "Envoi…" : <><Check size={12} />Inviter</>}</button>
        </div>
      </div>
    </Modal>
  );
}
