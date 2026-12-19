"use client";

import { useEffect, useState, useTransition } from "react";
import { subscribePushAction, testPushAction, unsubscribePushAction } from "@/app/(app)/notifications/actions";
import { Icon, buttonStyles, cx } from "../ui";

type State = "chargement" | "incompatible" | "iphone_a_installer" | "bloquee" | "a_activer" | "active" | "non_configure";

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function installed(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

async function readState(publicKey: string | null): Promise<{ state: State; endpoint: string | null }> {
  if (!publicKey) return { state: "non_configure", endpoint: null };
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return { state: isIos() && !installed() ? "iphone_a_installer" : "incompatible", endpoint: null };
  if (Notification.permission === "denied") return { state: "bloquee", endpoint: null };
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? { state: "active", endpoint: sub.endpoint } : { state: "a_activer", endpoint: null };
}

/** Activer les notifications sur cet appareil, avec l'aide adaptée (iPhone, refus…). */
export function PushSetup({ publicKey, compact = false }: { publicKey: string | null; compact?: boolean }) {
  const [state, setState] = useState<State>("chargement");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    readState(publicKey)
      .then((r) => {
        if (!live) return;
        setState(r.state);
        setEndpoint(r.endpoint);
      })
      .catch(() => live && setState("incompatible"));
    return () => {
      live = false;
    };
  }, [publicKey]);

  const enable = () =>
    start(async () => {
      setMessage(null);
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "bloquee" : "a_activer");
          return;
        }
        const reg = await registration();
        await navigator.serviceWorker.ready;
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey!) }));
        const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
        const r = await subscribePushAction({ endpoint: json.endpoint, keys: json.keys });
        if (!r.ok) throw new Error(r.error);
        setEndpoint(sub.endpoint);
        setState("active");
        setMessage("C'est activé. Envoyez-vous un essai pour vérifier.");
      } catch (e) {
        setMessage((e as Error).message || "L'activation n'a pas abouti. Réessayez.");
      }
    });

  const disable = () =>
    start(async () => {
      const reg = await registration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribePushAction(sub.endpoint);
        await sub.unsubscribe().catch(() => {});
      }
      setEndpoint(null);
      setState("a_activer");
      setMessage("Cet appareil ne recevra plus de notifications.");
    });

  const test = () =>
    start(async () => {
      const r = await testPushAction();
      setMessage(r.ok ? "Essai envoyé : il doit apparaître dans quelques secondes." : "L'essai n'a pas pu partir. Désactivez puis réactivez sur cet appareil.");
    });

  const box = "rounded-2xl p-4 ring-1";
  return (
    <div data-testid="push-setup" data-state={state} data-endpoint={endpoint ? "1" : "0"}>
      {state === "chargement" && <p className="text-sm text-slate-500">Vérification de cet appareil…</p>}

      {state === "non_configure" && (
        <div className={cx(box, "bg-slate-50 text-sm text-slate-700 ring-slate-200")}>
          Les notifications sur le téléphone ne sont pas encore activées pour ClimTerrain. En attendant, tout arrive dans la cloche.
        </div>
      )}

      {state === "incompatible" && (
        <div className={cx(box, "bg-slate-50 text-sm text-slate-700 ring-slate-200")}>
          Ce navigateur ne reçoit pas les notifications. Ouvrez ClimTerrain dans Chrome, Safari, Edge ou Firefox à jour.
        </div>
      )}

      {state === "iphone_a_installer" && (
        <div className={cx(box, "bg-sky-50 text-sky-950 ring-sky-200")}>
          <p className="font-bold">Sur iPhone, installez d&apos;abord ClimTerrain sur l&apos;écran d&apos;accueil</p>
          <ol className="mt-2 space-y-1.5 text-sm">
            <li>1. Dans Safari, touchez le bouton Partager (le carré avec une flèche vers le haut).</li>
            <li>2. Choisissez « Sur l&apos;écran d&apos;accueil », puis « Ajouter ».</li>
            <li>3. Ouvrez ClimTerrain depuis sa nouvelle icône et revenez sur cette page.</li>
          </ol>
          <p className="mt-2 text-xs text-sky-900/80">Il faut iOS 16.4 ou plus récent (Réglages, Général, Informations).</p>
        </div>
      )}

      {state === "bloquee" && (
        <div className={cx(box, "bg-amber-50 text-amber-950 ring-amber-200")}>
          <p className="font-bold">Les notifications sont bloquées sur cet appareil</p>
          <p className="mt-1 text-sm">
            {isIos()
              ? "Ouvrez Réglages, puis Notifications, puis ClimTerrain, et autorisez les notifications."
              : "Touchez le cadenas à gauche de l'adresse (ou les réglages du site), autorisez les notifications, puis rechargez la page."}
          </p>
        </div>
      )}

      {state === "a_activer" && (
        <div className={cx(box, "flex flex-col gap-3 bg-white ring-slate-200 sm:flex-row sm:items-center", compact && "ring-brand-200")}>
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
            <Icon name="bell" />
          </span>
          <p className="flex-1 text-sm text-slate-700">
            <b className="block text-slate-900">Recevoir les alertes sur ce téléphone</b>
            Même appli fermée : nouvelle intervention, devis signé, congé à valider…
          </p>
          <button type="button" onClick={enable} disabled={pending} className={cx(buttonStyles.primary, "shrink-0")}>
            {pending ? "…" : "Activer les notifications"}
          </button>
        </div>
      )}

      {state === "active" && (
        <div className={cx(box, "bg-emerald-50 text-emerald-950 ring-emerald-200")}>
          <p className="flex items-center gap-2 font-bold">
            <Icon name="check" className="size-5 text-emerald-600" /> Notifications activées sur cet appareil
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={test} disabled={pending} className={cx(buttonStyles.secondary, "min-h-10 px-4 text-sm")}>
              M&apos;envoyer un essai
            </button>
            <button type="button" onClick={disable} disabled={pending} className="min-h-10 px-3 text-sm font-medium text-slate-600 underline-offset-2 hover:underline">
              Désactiver sur cet appareil
            </button>
          </div>
        </div>
      )}

      {message && (
        <p role="status" className="mt-2 text-sm font-medium text-slate-700">
          {message}
        </p>
      )}
    </div>
  );
}
