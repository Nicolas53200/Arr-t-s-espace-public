import { spawn } from "node:child_process";

export class MailUnavailableError extends Error {
  constructor() {
    super("Le relais de messagerie n’est pas configuré ou indisponible.");
    this.name = "MailUnavailableError";
  }
}

function safeHeader(value: string): string {
  if (/[\r\n]/.test(value)) throw new Error("En-tête de courriel invalide.");
  return value;
}

export async function envoyerCourriel(input: { to: string; subject: string; text: string }): Promise<void> {
  const from = process.env.MAIL_FROM?.trim();
  const sendmail = process.env.SENDMAIL_PATH?.trim() || "/usr/sbin/sendmail";
  if (!from || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.to)) {
    throw new MailUnavailableError();
  }

  const headers = [
    `From: ${safeHeader(from)}`,
    `To: ${safeHeader(input.to)}`,
    `Subject: ${safeHeader(input.subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  const message = `${headers.join("\r\n")}\r\n\r\n${input.text.replace(/\r?\n/g, "\r\n")}\r\n`;

  await new Promise<void>((resolve, reject) => {
    const child = spawn(sendmail, ["-t", "-i"], { stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    const timeout = setTimeout(() => child.kill("SIGKILL"), 15_000);
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (part: string) => { stderr = `${stderr}${part}`.slice(-2000); });
    child.on("error", () => {
      clearTimeout(timeout);
      reject(new MailUnavailableError());
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new MailUnavailableError());
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(message, "utf8");
  });
}
