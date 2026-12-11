/**
 * E-mails d'accompagnement pendant l'essai de 14 jours : courts, signés Kévin, et adaptés à ce
 * que l'entreprise a déjà fait (on ne pousse jamais une étape déjà faite).
 *
 *  J1  : bienvenue et les 3 premières étapes ;
 *  J3  : le premier devis (ou la suite, s'il est fait) ;
 *  J7  : mi-parcours, ce qu'il reste, proposition d'appel ;
 *  J12 : fin d'essai proche, choix de la formule (pas envoyé si l'abonnement est déjà demandé).
 */
import { formatIsoDate } from "./dates";
import { OFFER } from "./offer";
import type { MailKey, Progress, ProgressStep } from "./onboarding";

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ESC[c]);

export type MailContext = {
  firstName: string;
  orgName: string;
  trialEndsOn: string;
  appUrl: string;
  /** Lien « ne plus recevoir ces conseils » (absent si aucun secret n'est configuré). */
  stopUrl: string | null;
};

type Block = { p: string } | { steps: ProgressStep[] } | { button: { label: string; href: string } };

function stepList(steps: ProgressStep[], appUrl: string): string {
  return `<table style="border-collapse:collapse;margin:4px 0 8px">${steps
    .map(
      (s) => `<tr><td style="padding:8px 0;vertical-align:top">
<a href="${esc(appUrl + s.action.href)}" style="color:#0b74a8;font-weight:bold;text-decoration:none">${esc(s.title)}</a>
<span style="color:#5b6b78"> (${s.minutes} min)</span><br><span style="color:#13202b">${esc(s.why)}</span></td></tr>`,
    )
    .join("")}</table>`;
}

function layout(ctx: MailContext, blocks: Block[]): string {
  const body = blocks
    .map((b) => {
      if ("p" in b) return `<p style="margin:0 0 12px;color:#13202b">${b.p}</p>`;
      if ("steps" in b) return stepList(b.steps, ctx.appUrl);
      return `<p style="margin:16px 0"><a href="${esc(b.button.href)}" style="display:inline-block;background:#0b74a8;color:#fff;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:10px">${esc(b.button.label)}</a></p>`;
    })
    .join("\n");
  const stop = ctx.stopUrl
    ? `<a href="${esc(ctx.stopUrl)}" style="color:#5b6b78">Ne plus recevoir ces conseils</a>`
    : "Pour ne plus recevoir ces conseils, répondez « stop » à cet e-mail.";
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;max-width:560px">
${body}
<p style="margin:16px 0 0;color:#13202b">Kévin<br><span style="color:#5b6b78">Climaticien en Guadeloupe et fondateur de ClimTerrain. Une question ? Répondez à cet e-mail ou écrivez-moi sur WhatsApp au ${esc(OFFER.phoneDisplay)}.</span></p>
<p style="margin:20px 0 0;font-size:12px;color:#5b6b78">Vous recevez ces conseils pendant l'essai de ${esc(ctx.orgName)} sur ClimTerrain. ${stop}</p>
</div>`;
}

const hello = (ctx: MailContext) => `Bonjour ${esc(ctx.firstName)},`;

export function onboardingMail(key: MailKey, progress: Progress, ctx: MailContext): { subject: string; html: string } {
  const todo = progress.steps.filter((s) => !s.done);
  const ends = esc(formatIsoDate(ctx.trialEndsOn));
  const dashboard = { label: "Ouvrir ClimTerrain", href: `${ctx.appUrl}/tableau-de-bord` };

  if (key === "j1") {
    return {
      subject: "Bienvenue sur ClimTerrain : vos 3 premières étapes",
      html: layout(ctx, [
        { p: hello(ctx) },
        { p: `Votre espace <b>${esc(ctx.orgName)}</b> est ouvert : vous avez jusqu'au <b>${ends}</b> pour tout essayer, sans engagement.` },
        { p: "Pour démarrer vite, faites ces étapes dans l'ordre. Elles se cochent toutes seules sur votre tableau de bord :" },
        { steps: todo.slice(0, 3) },
        { p: `Vous avez déjà vos devis et factures dans EBP ou Excel ? <a href="${esc(ctx.appUrl)}/reprise" style="color:#0b74a8">Reprenez votre historique</a> : clients, impayés, climatiseurs posés et entretiens arrivent d'un coup.` },
        { button: dashboard },
      ]),
    };
  }

  if (key === "j3") {
    const quoteDone = progress.steps.find((s) => s.key === "devis")?.done;
    if (!quoteDone) {
      return {
        subject: "Votre premier devis en 3 minutes",
        html: layout(ctx, [
          { p: hello(ctx) },
          { p: "Le plus parlant pour juger ClimTerrain, c'est de faire un vrai devis. Prenez un chantier en cours :" },
          {
            p: "1. <b>Nouveau devis</b>, choisissez le client (ou créez-le sur place).<br>2. Ajoutez les lignes depuis votre catalogue : climatiseur, pose, liaisons, main d'œuvre.<br>3. Ajoutez une remise, un acompte ou une prime Agir Plus en fin de devis si besoin.<br>4. <b>Validez</b>, puis envoyez le lien de signature par WhatsApp.",
          },
          { button: { label: "Faire mon premier devis", href: `${ctx.appUrl}/devis/nouveau` } },
        ]),
      };
    }
    return {
      subject: "Premier devis fait : la suite en 2 minutes",
      html: layout(ctx, [
        { p: hello(ctx) },
        { p: `Bravo, votre premier devis est fait. ${progress.done} étapes sur ${progress.total} sont cochées. Les prochaines :` },
        { steps: todo.slice(0, 2) },
        { button: dashboard },
      ]),
    };
  }

  if (key === "j7") {
    return {
      subject: `Mi-parcours : ${progress.done} étapes sur ${progress.total}`,
      html: layout(ctx, [
        { p: hello(ctx) },
        {
          p: progress.complete
            ? "Vous avez fait toutes les étapes de prise en main : vous utilisez déjà ClimTerrain comme un pro."
            : `Vous êtes à la moitié de votre essai et vous avez fait ${progress.done} étapes sur ${progress.total}. Il vous reste :`,
        },
        ...(progress.complete ? [] : [{ steps: todo.slice(0, 4) } as Block]),
        {
          p: `Je propose à chaque nouvelle entreprise un appel de démarrage de 20 minutes pour régler votre catalogue et vos documents avec vous. <a href="https://wa.me/${OFFER.whatsapp}?text=${encodeURIComponent("Bonjour Kévin, je voudrais un appel de démarrage ClimTerrain.")}" style="color:#0b74a8">Réserver sur WhatsApp</a>.`,
        },
        { button: dashboard },
      ]),
    };
  }

  // j12
  const doneTitles = progress.steps.filter((s) => s.done).map((s) => esc(s.title.toLowerCase()));
  return {
    subject: `Votre essai se termine le ${formatIsoDate(ctx.trialEndsOn)}`,
    html: layout(ctx, [
      { p: hello(ctx) },
      { p: `Votre essai de ClimTerrain se termine le <b>${ends}</b>. Vos données sont conservées : choisissez votre formule pour continuer sans interruption.` },
      ...(doneTitles.length ? [{ p: `Pendant l'essai, vous avez pu : ${doneTitles.join(", ")}.` } as Block] : []),
      {
        p: `Tarif pionnier : les ${OFFER.pioneerSeats} premières entreprises abonnées gardent leur prix tant qu'elles restent abonnées.`,
      },
      { button: { label: "Choisir ma formule", href: `${ctx.appUrl}/abonnement` } },
    ]),
  };
}
