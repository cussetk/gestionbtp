"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

export type SignaturePadHandle = { toDataUrl: () => string | null; clear: () => void };

/** Zone de signature au doigt ou à la souris. Exporte un PNG léger (fond transparent). */
export function SignaturePad({ ref, label = "Signature" }: { ref: Ref<SignaturePadHandle>; label?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = canvasRef.current!;
    let width = 0;
    const resize = () => {
      const rect = c.getBoundingClientRect();
      // Sur téléphone, la barre d'adresse provoque des « resize » : on ne réinitialise que si la largeur change,
      // et on conserve le tracé déjà fait.
      if (Math.round(rect.width) === width) return;
      width = Math.round(rect.width);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const previous = c.width && c.height ? (() => {
        const copy = document.createElement("canvas");
        copy.width = c.width;
        copy.height = c.height;
        copy.getContext("2d")!.drawImage(c, 0, 0);
        return copy;
      })() : null;
      c.width = Math.round(rect.width * ratio);
      c.height = Math.round(rect.height * ratio);
      const ctx = c.getContext("2d")!;
      if (previous) ctx.drawImage(previous, 0, 0, c.width, c.height);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#13202b";
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  useImperativeHandle(ref, () => ({
    toDataUrl() {
      if (empty) return null;
      // Version réduite (largeur 480 px) : suffisante pour le PDF, légère à envoyer.
      const c = canvasRef.current!;
      const out = document.createElement("canvas");
      const scale = Math.min(1, 480 / c.width);
      out.width = Math.round(c.width * scale);
      out.height = Math.round(c.height * scale);
      out.getContext("2d")!.drawImage(c, 0, 0, out.width, out.height);
      return out.toDataURL("image/png");
    },
    clear() {
      const c = canvasRef.current!;
      c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
      setEmpty(true);
    },
  }));

  return (
    <div>
      <div className="relative rounded-xl bg-white ring-2 ring-slate-300">
        <canvas
          ref={canvasRef}
          aria-label={label}
          role="img"
          className="block h-44 w-full touch-none rounded-xl"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            last.current = point(e);
          }}
          onPointerMove={(e) => {
            if (!drawing.current || !last.current) return;
            const ctx = e.currentTarget.getContext("2d")!;
            const p = point(e);
            ctx.beginPath();
            ctx.moveTo(last.current.x, last.current.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            last.current = p;
            if (empty) setEmpty(false);
          }}
          onPointerUp={() => {
            drawing.current = false;
            last.current = null;
          }}
          onPointerCancel={() => {
            drawing.current = false;
          }}
        />
        {empty && <span className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-slate-400">Signez ici avec le doigt</span>}
        <span className="pointer-events-none absolute bottom-8 left-6 right-6 border-b border-dashed border-slate-300" />
      </div>
      <button
        type="button"
        onClick={() => {
          const c = canvasRef.current!;
          c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
          setEmpty(true);
        }}
        className="mt-1 min-h-10 text-sm font-bold text-brand-700"
      >
        Effacer
      </button>
    </div>
  );
}
