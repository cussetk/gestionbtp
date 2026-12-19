"use client";

import { useState } from "react";
import { Icon, buttonStyles, cx } from "../ui";

/** Partager la carte (WhatsApp, Instagram… via le menu du téléphone) ou la télécharger. */
export function ShareTrophy({ href, filename, text }: { href: string; filename: string; text: string }) {
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      const blob = await (await fetch(href)).blob();
      const file = new File([blob], filename, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } catch {
      // Partage annulé : rien à faire.
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={share} disabled={busy} className={cx(buttonStyles.secondary, "min-h-10 px-3 text-sm")}>
      <Icon name="link" className="size-4" /> {busy ? "…" : "Partager"}
    </button>
  );
}
