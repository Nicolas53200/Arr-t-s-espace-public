import { createHash, randomBytes } from "node:crypto";

export function creerJeton(): string {
  return randomBytes(32).toString("base64url");
}

export function empreinteJeton(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function lienApplication(path: string, token: string): string {
  const base = process.env.PUBLIC_APP_URL?.trim();
  if (!base) throw new Error("PUBLIC_APP_URL doit être défini pour générer un lien sécurisé.");
  const url = new URL(path, base);
  url.searchParams.set("token", token);
  return url.toString();
}

export function courrielValide(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function motDePasseValide(password: string): boolean {
  return password.length >= 12 && password.length <= 128;
}
