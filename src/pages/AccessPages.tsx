import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { KeyRound, MailCheck, ShieldCheck } from "lucide-react";
import { AuthService } from "@/services/auth.service";

type Mode = "invitation" | "forgot" | "reset" | "change";

function AccessCard({ mode }: { mode: Mode }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const token = params.get("token") ?? "";
  const titles: Record<Mode, string> = {
    invitation: "Activer mon accès Actes360",
    forgot: "Mot de passe oublié",
    reset: "Choisir un nouveau mot de passe",
    change: "Modifier mon mot de passe",
  };
  const descriptions: Record<Mode, string> = {
    invitation: "Choisissez un mot de passe pour accepter l’invitation à votre commune.",
    forgot: "Saisissez votre adresse de connexion. Si un compte existe, un lien vous sera envoyé.",
    reset: "Le lien reçu par courriel est valable 45 minutes.",
    change: "Confirmez votre mot de passe actuel et choisissez-en un nouveau.",
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (["invitation", "reset", "change"].includes(mode) && password.length < 12) {
      setError("Le mot de passe doit comporter au moins 12 caractères.");
      return;
    }
    if (["invitation", "reset", "change"].includes(mode) && password !== confirmation) {
      setError("Les deux mots de passe ne correspondent pas.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "invitation") {
        if (!token) throw new Error("Le lien d’invitation est incomplet.");
        await AuthService.accepterInvitation(token, password);
        setMessage("Votre compte est activé. Vous pouvez maintenant vous connecter.");
      } else if (mode === "forgot") {
        await AuthService.demanderReinitialisation(email);
        setMessage("Si cette adresse correspond à un compte actif, un lien va être envoyé.");
      } else if (mode === "reset") {
        if (!token) throw new Error("Le lien de réinitialisation est incomplet.");
        await AuthService.reinitialiserMotDePasse(token, password);
        setMessage("Votre mot de passe a été modifié. Vous pouvez vous connecter.");
      } else {
        await AuthService.changerMotDePasse(currentPassword, password);
        setMessage("Votre mot de passe a été modifié.");
        setCurrentPassword("");
        setPassword("");
        setConfirmation("");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "L’opération a échoué.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#F8F7F2", padding: 20 }}>
      <section style={{ width: "100%", maxWidth: 460, background: "#fff", border: "1px solid #E4E1D6", borderRadius: 12, padding: 28, boxShadow: "0 12px 36px #15233A12" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#1E3A5F", marginBottom: 14 }}>
          {mode === "forgot" ? <MailCheck size={22} /> : mode === "change" ? <ShieldCheck size={22} /> : <KeyRound size={22} />}
          <h1 className="fd" style={{ fontSize: 21, margin: 0 }}>{titles[mode]}</h1>
        </div>
        <p style={{ fontSize: 13, color: "#6B6A60", margin: "0 0 18px", lineHeight: 1.5 }}>{descriptions[mode]}</p>
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          {mode === "forgot" && <label style={{ display: "grid", gap: 5, fontSize: 12, fontWeight: 600 }}>Adresse de connexion<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
          {mode === "change" && <label style={{ display: "grid", gap: 5, fontSize: 12, fontWeight: 600 }}>Mot de passe actuel<input type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} /></label>}
          {["invitation", "reset", "change"].includes(mode) && <>
            <label style={{ display: "grid", gap: 5, fontSize: 12, fontWeight: 600 }}>Nouveau mot de passe<input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <label style={{ display: "grid", gap: 5, fontSize: 12, fontWeight: 600 }}>Confirmer le mot de passe<input type="password" autoComplete="new-password" minLength={12} required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></label>
            <p style={{ margin: 0, fontSize: 11, color: "#6B6A60" }}>12 caractères minimum. N’utilisez pas un mot de passe déjà employé ailleurs.</p>
          </>}
          {error && <p role="alert" style={{ margin: 0, padding: 9, background: "#FEF2F2", color: "#B42318", borderRadius: 6, fontSize: 12 }}>{error}</p>}
          {message && <p role="status" style={{ margin: 0, padding: 9, background: "#ECFDF3", color: "#067647", borderRadius: 6, fontSize: 12 }}>{message}</p>}
          <button className="btn-primary" disabled={busy} type="submit" style={{ justifyContent: "center", marginTop: 4 }}>
            {busy ? "Traitement…" : mode === "forgot" ? "Envoyer le lien" : mode === "invitation" ? "Activer mon compte" : "Enregistrer le mot de passe"}
          </button>
        </form>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 18, fontSize: 12 }}>
          {mode !== "change" && <Link to="/login" style={{ color: "#1E3A5F" }}>Retour à la connexion</Link>}
          {mode === "change" && <button type="button" className="btn-ghost" onClick={() => navigate(-1)}>Retour</button>}
          {mode === "forgot" && <span />}
        </div>
      </section>
    </main>
  );
}

export const InvitationPage = () => <AccessCard mode="invitation" />;
export const ForgotPasswordPage = () => <AccessCard mode="forgot" />;
export const ResetPasswordPage = () => <AccessCard mode="reset" />;
export const ChangePasswordPage = () => <AccessCard mode="change" />;
