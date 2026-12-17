import { useRouter } from "../context/RouterContext.tsx";
import { ZoomouseMark } from "./Icons.tsx";

export function Footer() {
  const { navigate } = useRouter();

  return (
    <footer className="zm-footer">
      <div className="zm-container zm-footer-inner">
        <div className="zm-footer-brand">
          <div className="zm-brand">
            <ZoomouseMark width={28} height={28} />
            <span className="zm-wordmark zm-wordmark-sm">zoomouse</span>
          </div>
          <p className="zm-muted zm-text-sm">
            Control remoto de baja latencia entre Android y Windows. LAN gratis
            para siempre; Internet Pro impulsado por Cloudflare Global Edge.
          </p>
        </div>

        <div className="zm-footer-links">
          <a
            href="/#precios"
            onClick={(event) => {
              event.preventDefault();
              navigate("/#precios");
            }}
          >
            Planes y precios
          </a>
          <a
            href="/#seguridad"
            onClick={(event) => {
              event.preventDefault();
              navigate("/#seguridad");
            }}
          >
            Arquitectura Zero-Trust
          </a>
          <a
            href="/#descargas"
            onClick={(event) => {
              event.preventDefault();
              navigate("/#descargas");
            }}
          >
            Windows &amp; Android
          </a>
          <a
            href="/dashboard"
            onClick={(event) => {
              event.preventDefault();
              navigate("/dashboard");
            }}
          >
            Mi panel
          </a>
        </div>
      </div>
    </footer>
  );
}
