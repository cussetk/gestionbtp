import { getStripe, handleStripeEvent, stripeConfigured } from "@/server/billing";

/**
 * Notifications Stripe (webhook) : paiement réussi, échec, abonnement modifié ou résilié.
 * À déclarer dans Stripe : https://<domaine>/api/stripe, avec la clé de signature dans
 * STRIPE_WEBHOOK_SECRET. Événements : checkout.session.completed, customer.subscription.*,
 * invoice.paid, invoice.payment_failed.
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripeConfigured() || !secret) return new Response("Paiement en ligne non configuré", { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Signature manquante", { status: 400 });
  const payload = await request.text();
  let event;
  try {
    event = await getStripe().webhooks.constructEventAsync(payload, signature, secret);
  } catch {
    return new Response("Signature invalide", { status: 400 });
  }
  try {
    const result = await handleStripeEvent(event);
    return Response.json({ received: true, result });
  } catch (e) {
    console.error("[stripe] échec du traitement", event.type, e);
    return new Response("Erreur de traitement", { status: 500 });
  }
}
