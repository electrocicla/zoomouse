import { useEffect, useState } from "react";
import type { PairingCodeResponse } from "../types/api.ts";
import { CheckIcon, CopyIcon, KeyIcon } from "./Icons.tsx";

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
    <div className="zm-pairing-box" role="status" aria-live="polite">
      <div className="zm-pairing-top">
        <div className="zm-inline-label">
          <KeyIcon width={16} height={16} />
          <span>CÓDIGO DE VINCULACIÓN DE UN SOLO USO</span>
        </div>
        <span className={isExpired ? "zm-badge-warning" : "zm-badge-primary"}>
          {isExpired ? "EXPIRADO" : `EXPIRA EN ${formatCountdown(remaining)}`}
        </span>
      </div>

      <div className="zm-pairing-code-row">
        <code className="zm-pairing-code">{pairing.code}</code>
        <div className="zm-pairing-actions">
          <button
            type="button"
            className="zm-btn zm-btn-secondary zm-btn-sm"
            onClick={() => {
              void handleCopy();
            }}
            disabled={isExpired}
          >
            {copied ? <CheckIcon width={15} height={15} /> : <CopyIcon width={15} height={15} />}
            <span>{copied ? "Copiado" : "Copiar"}</span>
          </button>
          <button
            type="button"
            className="zm-btn zm-btn-ghost zm-btn-sm"
            onClick={onDismiss}
          >
            Ocultar
          </button>
        </div>
      </div>

      <p className="zm-muted zm-text-sm">
        Ingresa este código de 6 caracteres en Zoomouse para Windows o Android
        para vincular el dispositivo a tu cuenta con identidad criptográfica Zero-Trust.
      </p>
    </div>
  );
}
