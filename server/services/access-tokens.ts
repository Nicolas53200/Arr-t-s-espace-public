import { createHash, randomBytes } from "node:crypto";

export function creerJeton(): string {
  return randomBytes(32).toString("base64url");
}

export function empreinteJeton(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function lienApplication(path: string, token: string): string {
  // The YunoHost deployment has a canonical public address. Keep secure links
  // working if an older environment file is missing this setting.
  const base = process.env.PUBLIC_APP_URL?.trim() || "https://actes360.ignis-nova.nohost.me";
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
