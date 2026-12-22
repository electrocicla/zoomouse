import { useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";

interface DeleteAccountModalProps {
  readonly email: string;
  readonly isDeleting: boolean;
  readonly errorMessage: string | null;
  readonly onCancel: () => void;
  readonly onConfirm: () => Promise<void>;
}

export function DeleteAccountModal({
  email,
  isDeleting,
  errorMessage,
  onCancel,
  onConfirm,
}: DeleteAccountModalProps) {
  const [confirmationText, setConfirmationText] = useState<string>("");
  const canConfirm = confirmationText.trim().toUpperCase() === "ELIMINAR";

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canConfirm || isDeleting) {
      return;
    }
    void onConfirm();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-account-title"
    >
      <div className="w-full max-w-md rounded-3xl border border-red-500/40 bg-zm-surface p-6 shadow-2xl">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-red-300">
          <AlertTriangle className="h-3.5 w-3.5" />
          ACCIÓN IRREVERSIBLE
        </span>
        <h2
          id="delete-account-title"
          className="mt-3 font-display text-xl font-bold text-zm-text"
        >
          Eliminar cuenta de Zoomouse
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-zm-muted">
          Se eliminarán permanentemente tu cuenta{" "}
          <strong className="text-zm-text">{email}</strong>, todos los dispositivos
          vinculados, las sesiones WAN activas y cualquier derecho Pro asociado.
          Seguirás pudiendo usar Zoomouse en red local (LAN) sin cuenta.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <label className="block">
            <span className="text-xs font-medium text-zm-muted">
              Escribe <strong className="text-zm-text">ELIMINAR</strong> para confirmar
            </span>
            <input
              type="text"
              className="mt-1.5 w-full rounded-xl border border-zm-border bg-zm-bg px-3.5 py-2.5 text-sm text-zm-text placeholder:text-zm-muted/50 focus:border-red-400 focus:outline-none"
              value={confirmationText}
              onChange={(event) => setConfirmationText(event.target.value)}
              placeholder="ELIMINAR"
              autoComplete="off"
              disabled={isDeleting}
            />
          </label>

          {errorMessage ? (
            <p
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
              role="alert"
            >
              {errorMessage}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              className="rounded-xl border border-zm-border bg-zm-bg px-4 py-2 text-sm font-medium text-zm-text hover:border-zm-muted"
              onClick={onCancel}
              disabled={isDeleting}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!canConfirm || isDeleting}
            >
              {isDeleting ? "Eliminando cuenta..." : "Eliminar definitivamente"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
