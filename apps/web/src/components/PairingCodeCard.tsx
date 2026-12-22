import { useEffect, useState } from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import type { PairingCodeResponse } from "../types/api.ts";

interface PairingCodeCardProps {
  readonly pairing: PairingCodeResponse;
  readonly onDismiss: () => void;
}

function computeRemainingSeconds(expiresAt: string): number {
  const diff = Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000);
  return Math.max(0, diff);
}

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function PairingCodeCard({ pairing, onDismiss }: PairingCodeCardProps) {
  const [remaining, setRemaining] = useState<number>(() =>
    computeRemainingSeconds(pairing.expiresAt),
  );
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    setRemaining(computeRemainingSeconds(pairing.expiresAt));
    const timer = window.setInterval(() => {
      setRemaining(computeRemainingSeconds(pairing.expiresAt));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [pairing.expiresAt]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pairing.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const isExpired = remaining <= 0;

  return (
    <div
      className="rounded-2xl border border-zm-lime/40 bg-zm-bg/90 p-5"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-zm-lime">
          <KeyRound className="h-4 w-4" />
          <span>CÓDIGO DE VINCULACIÓN DE UN SOLO USO</span>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
            isExpired
              ? "bg-amber-400/15 text-amber-300"
              : "bg-zm-lime/15 text-zm-lime"
          }`}
        >
          {isExpired ? "EXPIRADO" : `EXPIRA EN ${formatCountdown(remaining)}`}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <code className="font-mono text-3xl font-bold tracking-[0.25em] text-zm-text">
          {pairing.code}
        </code>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zm-border bg-zm-surface px-3.5 py-2 text-xs font-semibold text-zm-text transition-colors hover:border-zm-lime/50 disabled:opacity-50"
            onClick={() => {
              void handleCopy();
            }}
            disabled={isExpired}
          >
            {copied ? <Check className="h-4 w-4 text-zm-lime" /> : <Copy className="h-4 w-4" />}
            <span>{copied ? "Copiado" : "Copiar"}</span>
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-xl border border-transparent px-3 py-2 text-xs font-medium text-zm-muted hover:text-zm-text"
            onClick={onDismiss}
          >
            <X className="h-4 w-4" />
            <span>Ocultar</span>
          </button>
        </div>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-zm-muted">
        Ingresa este código de 6 caracteres en Zoomouse para Windows o Android para vincular
        el dispositivo a tu cuenta con identidad criptográfica Zero-Trust.
      </p>
    </div>
  );
}
