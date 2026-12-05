"use client";

import NextLink, { useLinkStatus } from "next/link";
import { useEffect, type ComponentProps } from "react";

/**
 * Lien interne de l'application.
 *
 * Next.js précharge par défaut chaque lien visible : sur une liste de 50 clients, cela faisait
 * 50 rendus serveur (et 50 lectures en base) à chaque affichage, en concurrence avec la page
 * demandée. Ici, rien n'est préchargé : la page n'est calculée qu'au clic, et une barre de
 * progression apparaît aussitôt en haut de l'écran.
 */
export default function Link({ prefetch = false, children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink prefetch={prefetch} {...props}>
      {children}
      <PendingSignal />
    </NextLink>
  );
}

/** Pendant la navigation déclenchée par ce lien : barre de progression (voir globals.css). */
function PendingSignal() {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) return;
    const root = document.documentElement;
    root.dataset.nav = "pending";
    return () => {
      delete root.dataset.nav;
    };
  }, [pending]);
  return null;
}
