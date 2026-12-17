import { useState, type FormEvent } from "react";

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
      className="zm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-account-title"
    >
      <div className="zm-card zm-modal-card">
        <span className="zm-badge-warning">ACCIÓN IRREVERSIBLE</span>
        <h2 id="delete-account-title" className="zm-card-title-lg">
          Eliminar cuenta de Zoomouse
        </h2>
        <p className="zm-muted zm-text-sm">
          Se eliminarán permanentemente tu cuenta <strong>{email}</strong>,
          todos los dispositivos vinculados, las sesiones WAN activas y cualquier
          derecho Pro asociado. Seguirás pudiendo usar Zoomouse en red local (LAN)
          sin cuenta.
        </p>

        <form onSubmit={handleSubmit} className="zm-form">
          <label className="zm-field">
            <span className="zm-label">
              Escribe <strong>ELIMINAR</strong> para confirmar
            </span>
            <input
              type="text"
              className="zm-input"
              value={confirmationText}
              onChange={(event) => setConfirmationText(event.target.value)}
              placeholder="ELIMINAR"
              autoComplete="off"
              disabled={isDeleting}
            />
          </label>

          {errorMessage ? (
            <p className="zm-alert zm-alert-error" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <div className="zm-modal-actions">
            <button
              type="button"
              className="zm-btn zm-btn-secondary"
              onClick={onCancel}
              disabled={isDeleting}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="zm-btn zm-btn-danger"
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
