# Zoomouse Android0.1.7 / Windows0.1.7 — conexión LAN y pantalla

## Instalar y conectar

1. Instala `dist/alpha/Zoomouse-client-0.1.7-alpha.apk` sobre la APK anterior. Android10 o posterior; no hace falta borrar datos. Incluye áreas seguras nativas para que pestañas y controles no queden bajo las barras de Android.
2. Cierra la instancia anterior desde la bandeja y extrae `dist/Zoomouse-Windows-0.1.7-alpha.zip`. Ejecuta **Habilitar-LAN.cmd** una vez y acepta la solicitud de administrador de Windows. Después abre el EXE con sus DLL al lado. Cierra otras instancias desde la bandeja antes de abrir otro servidor. La barra de título y la interfaz deben mostrar **0.1.7**; cerrar solo la ventana deja la instancia anterior ejecutándose en bandeja.
3. Conecta Android y Windows a la misma red local. Windows muestra su **IP** y **puerto53337**. El configurador permite únicamente ese EXE desde LocalSubnet en TCP53337, UDP53338 y UDP5353, con cruce de borde bloqueado. No desactiva el firewall ni cambia el perfil Pública/Privada. Si mueves el EXE, ejecuta Habilitar-LAN desde su carpeta nueva para autorizar esa ruta.
4. En Android, pulsa **Buscar equipos** y toca el PC encontrado. El escaneo muestra su estado y termina en10segundos; usa mDNS y broadcast UDP. Puedes reiniciarlo cuando quieras.
5. También puedes escribir la **IP de Windows** y el **puerto** en los dos campos y pulsar Conectar. No necesitas copiar enlaces ni huellas.
6. Windows abre automáticamente una **ventana nativa de aprobación** con el teléfono y el código `AB12-CD34-EF56`. Compara el código con Android y pulsa **Aprobar mouse y vista** solo si coincide; también puedes **Rechazar**. El recuadro de aprobación aparece al principio de la pantalla del servidor: **Revisar y aprobar…** vuelve a abrir la ventana si no la ves. El menú de bandeja sigue disponible como alternativa. La solicitud caduca en60segundos; la ventana se cierra si el teléfono desconecta, cambia la solicitud o Windows se bloquea. La aprobación incluye mouse y vista del recorte del monitor principal.
7. Se abre la pestaña **Control y pantalla**. La vista en directo ocupa el área de control disponible: desliza para mover el cursor, toca para hacer clic o usa los botones izquierdo/derecho y scroll. Zoom1×,2×,4× cambia el recorte que sigue al cursor. Puedes rotar el teléfono.

La pestaña Conexión mantiene el emparejamiento separado y suspende el vídeo al abrirla. Desconectar, salir de Android, bloquear Windows, cambiar el monitor principal o la red, o llegar a diez minutos cancela el control y la captura. Reiniciar requiere nueva aprobación; no conserva credenciales. Cerrar la ventana de Windows lo deja en bandeja; Salir de Zoomouse lo termina.

## Si no aparece o no conecta

- Usa los paquetes0.1.7 de Android y Windows, ambos protocolo3. APK/servidor0.1.0 y0.1.1 no son compatibles.
- Si0.1.6 mostraba `Phone disconnected or sent early TLS data`,0.1.7 procesa los mensajes internos TLS durante la espera sin confundirlos con comandos. Los comandos anteriores a la aprobación siguen rechazándose. Un cierre real del teléfono cancela la solicitud y requiere reconexión.
- El error TLS de Windows `10035` al conectar está corregido desde0.1.5. Si la ventana sigue mostrando0.1.4, termina esa instancia desde **Salir de Zoomouse** en la bandeja y abre el nuevo EXE. La revisión0.1.6 muestra la versión del paquete en ambas interfaces.
- El servidor debe mostrar su IP privada y «Esperando teléfono». Si el puerto53337 está ocupado, cierra la otra instancia indicada y reinicia.
- La búsqueda tiene diagnóstico visible. Aunque mDNS/UDP estén bloqueados, prueba la IP y puerto de Windows.
- Si el error dice que Windows no responde por TCP, aún no se ha iniciado TLS: ejecuta Habilitar-LAN para el EXE que realmente está abierto. Una red de invitados o aislamiento entre clientes puede bloquear también la conexión por IP aunque el firewall esté configurado.
- Usa Wi-Fi/Ethernet directamente conectados; VPN y datos móviles no sirven para este modo LAN.
- Si cambia la IP/adaptador de Windows, reinicia el servidor y vuelve a buscar. Si el código no coincide, cancela; no apruebes otra solicitud.

## Alcance

Incluye búsqueda con reintento y respaldo UDP, conexión IP/puerto, verificación TLS independiente, consentimiento nativo, mouse/scroll y vídeo real del recorte. Esta primera ruta de vídeo usa JPEG por TLS, hasta720px y aproximadamente10fps; aún no usa aceleración WGC/H264/WebRTC ni incluye teclado remoto, WAN o instalación firmada públicamente. Solo comparte el monitor principal seleccionado al aprobar; no cambia automáticamente de monitor si el cursor cruza a otro.

La validación de compilación y las pruebas locales no sustituyen la prueba del teléfono en su red. El usuario instala manualmente y no tiene USB disponible. Resultados actuales: [reparación y QA](../workplan/CONNECTION-INSETS-FIX.md); [entrega0.1.2](../workplan/LAN-UX-STREAM.md). Contrato: [protocolo v3](LAN-V3-PROTOCOL.md). El [protocolo v2](LAN-V2-PROTOCOL.md) describe únicamente0.1.1.
