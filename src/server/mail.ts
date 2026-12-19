/**
 * Envoi d'e-mails par Brevo (société française, données dans l'UE), API HTTP.
 * Sans BREVO_API_KEY / MAIL_FROM, rien n'est envoyé (le message est seulement journalisé) :
 * un e-mail raté ne doit jamais bloquer une inscription.
 */
import "server-only";

export type Mail = { to: string; subject: string; html: string; replyTo?: { email: string; name?: string } };
type Fetch = typeof fetch;

export function mailConfig(): { apiKey: string; from: string; fromName: string } | null {
  const apiKey = process.env.BREVO_API_KEY;
  const from = process.env.MAIL_FROM;
  return apiKey && from ? { apiKey, from, fromName: process.env.MAIL_FROM_NAME ?? "ClimTerrain" } : null;
}

/** Destinataires des alertes du gestionnaire (ADMIN_NOTIFY_EMAIL, sinon PLATFORM_ADMIN_EMAILS). */
export function adminRecipients(): string[] {
  const raw = process.env.ADMIN_NOTIFY_EMAIL || process.env.PLATFORM_ADMIN_EMAILS || "";
  return raw.split(",").map((e) => e.trim()).filter(Boolean);
}

/** Envoie ; renvoie false (sans lever) si l'envoi est impossible. */
export async function sendMail(mail: Mail, fetchImpl: Fetch = fetch): Promise<boolean> {
  const config = mailConfig();
  if (!config) {
    console.warn(`[mail] non configuré, non envoyé : « ${mail.subject} » à ${mail.to}`);
    return false;
  }
  try {
    const res = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": config.apiKey, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        sender: { email: config.from, name: config.fromName },
        to: [{ email: mail.to }],
        subject: mail.subject,
        htmlContent: mail.html,
        ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error(`[mail] échec ${res.status} : ${(await res.text()).slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[mail] échec", e);
    return false;
  }
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function esc(v: string | null | undefined): string {
  return (v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
}

/** Petit gabarit lisible dans toutes les messageries : titre, lignes « libellé : valeur », bouton. */
export function simpleMail(opts: { title: string; intro?: string; rows: [string, string | null | undefined][]; button?: { label: string; href: string }; footer?: { text: string; link?: { label: string; href: string } } }): string {
  const rows = opts.rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#5b6b78;vertical-align:top">${esc(k)}</td><td style="padding:4px 0;color:#13202b"><b>${esc(v)}</b></td></tr>`)
    .join("");
  const button = opts.button
    ? `<p style="margin:20px 0 0"><a href="${esc(opts.button.href)}" style="display:inline-block;background:#0b74a8;color:#fff;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:10px">${esc(opts.button.label)}</a></p>`
    : "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;max-width:560px">
<h1 style="font-size:19px;margin:0 0 8px;color:#0c2433">${esc(opts.title)}</h1>
${opts.intro ? `<p style="margin:0 0 12px;color:#13202b">${esc(opts.intro)}</p>` : ""}
<table style="border-collapse:collapse">${rows}</table>${button}
${opts.footer ? `<p style="margin:24px 0 0;font-size:12px;color:#5b6b78">${esc(opts.footer.text)}${opts.footer.link ? ` <a href="${esc(opts.footer.link.href)}" style="color:#5b6b78">${esc(opts.footer.link.label)}</a>` : ""}</p>` : ""}
</div>`;
}
