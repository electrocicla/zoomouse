interface PendingApprovalProps {
  readonly phone: string;
  readonly code: string;
  readonly onReview: () => void;
  readonly onReject: () => void;
}

export function PendingApproval({ phone, code, onReview, onReject }: PendingApprovalProps) {
  return <section className="card consent-card" aria-labelledby="consent-title" role="region">
    <div className="row"><h2 id="consent-title">Aprueba la conexión del teléfono</h2><span className="badge">Tu decisión</span></div>
    <p><strong>{phone}</strong> solicita control del mouse, teclado y vista del recorte de todas las pantallas conectadas.</p>
    <p>Comprueba que Android muestre exactamente este código:</p>
    <output className="comparison-code" aria-label="Código de comparación">{code}</output>
    <p>Windows abre una ventana con <strong>Aprobar mouse, teclado y vista</strong> y <strong>Rechazar</strong>. Recordar el teléfono permite conectarlo después sin confirmaciones repetidas.</p>
    <button onClick={onReview}>Revisar y aprobar…</button>
    <button className="secondary" onClick={onReject}>Cancelar solicitud</button>
    <p className="muted">La solicitud caduca a los 180 segundos (3 minutos). Aprueba solo tu teléfono y solo si coinciden los códigos.</p>
  </section>;
}
