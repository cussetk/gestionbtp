"use client";

import { useRouter } from "next/navigation";
import { SignatureForm } from "@/components/documents/signature-form";
import { signSharedAction } from "../actions";

export function SharedSignature({ token, clientName, attestationText }: { token: string; clientName: string; attestationText: string | null }) {
  const router = useRouter();
  return (
    <SignatureForm
      defaultName={clientName}
      attestationText={attestationText}
      onSubmit={async (p) => {
        const res = await signSharedAction(token, p);
        if (res.ok) router.refresh();
        return res;
      }}
    />
  );
}
