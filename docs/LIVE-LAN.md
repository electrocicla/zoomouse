# Zoomouse Android0.2.1 / Windows0.2.1 — control remoto LAN

## Instalar y conectar

1. Instala `dist/alpha/Zoomouse-client-0.2.1-alpha.apk` sobre la anterior. Android10 o posterior. Los controles respetan las áreas seguras nativas.
2. Cierra la instancia anterior desde **Salir de Zoomouse** en la bandeja. Extrae `dist/Zoomouse-Windows-0.2.1-alpha.zip`, ejecuta **Habilitar-LAN.cmd** y acepta la solicitud de administrador. Abre el EXE con sus DLL al lado. Comprueba0.2.1 en ambas interfaces; cerrar solo la ventana deja el servidor en bandeja.
3. Conecta ambos dispositivos a la misma red Wi-Fi/Ethernet. Busca equipos en Android o introduce la IP y puerto53337 mostrados en Windows; no necesitas una URL.
4. En el primer emparejamiento compara los códigos. En Android pulsa **He comparado el código: coincide** y en la ventana nativa de Windows aprueba mouse, teclado y vista. Dispones de **tres minutos**. **Revisar y aprobar…** vuelve a abrir el diálogo. Puedes desmarcar **Recordar este teléfono** para una sesión única; aprobar desde bandeja también es de una sesión.
5. Si recuerdas el teléfono, las conexiones siguientes verifican automáticamente el vínculo y abren el control sin nueva aprobación. Reiniciar el servidor y renovar su certificado no borran el vínculo. **Olvidar teléfonos** en Windows o **Olvidar equipos** en Android desconecta y borra los vínculos de ese lado; si se rechaza una credencial vieja, olvida también en el otro lado y empareja nuevamente.

## Pantalla, mouse y teclado

**Control y pantalla** utiliza el área disponible para el stream. **Seguir cursor** es el modo inicial: centra el recorte sobre el puntero real y cambia automáticamente a su monitor al cruzar a otra pantalla extendida. Funciona con dos, tres, cuatro o más pantallas, hasta16, incluidas posiciones negativas, pantallas verticales y escalas DPI distintas. **Mover vista** permite arrastrar el recorte desde Android sin mover el mouse y permanece en la pantalla seleccionada. **Touchpad** vuelve a controlar el puntero desde esa vista; **Seguir cursor** restaura el seguimiento entre monitores. Zoom1×/2×/4× y velocidades Preciso/Normal/Rápido son independientes.

Un dedo mueve el puntero; un toque hace clic. Dos dedos desplazan en ambos ejes y un toque de dos dedos hace clic derecho. Hay clic izquierdo/derecho/central, doble clic, arrastre mantenido y scroll. **Soltar todo** libera botones y teclas remotos.

**Teclado** abre su propia pantalla con texto Unicode, letras, números, navegación, F1–F12 y atajos de Windows. Ctrl/Shift/Alt/Win/AltGr se pueden mantener, combinar con otras teclas y usar junto al mouse. **Mantener teclas** permite pulsar/soltar varias teclas por separado; las mantenidas quedan visibles. El texto se envía explícitamente a la aplicación enfocada, hasta512unidades UTF-16. Se bloquea mientras Ctrl/Alt/Win estén mantenidas para evitar combinaciones accidentales. Soltar todo, cambiar a Conexión y desconectar liberan las entradas remotas.

Conexión suspende el vídeo. Salir de Android, bloquear Windows, cambiar de red o configuración de pantallas, perder conexión o llegar a diez minutos termina la sesión. Cruzar el cursor a otra pantalla conectada no interrumpe la sesión. Conectar/quitar/reordenar monitores requiere reconectar para actualizar el conjunto de pantallas. Un teléfono recordado puede reconectar sin nuevo diálogo. El escritorio debe seguir desbloqueado.

## Si no conecta

- Actualiza Windows a **0.2.1** para seguimiento entre pantallas; se recomienda también APK0.2.1 para mostrar el alcance correcto.0.2.0 conserva compatibilidad de protocolo4 y los vínculos recordados; las versiones0.1.x usan otro contrato. La versión visible identifica el paquete, no autentica al dispositivo.
- Reinicia Buscar equipos o usa IP/puerto. El escaneo combina mDNS y UDP y termina en diez segundos.
- Para timeout TCP ejecuta Habilitar-LAN desde la carpeta del EXE actual. Autoriza solo ese programa desde LocalSubnet en TCP53337 y UDP53338/5353; no desactiva el firewall ni cambia perfiles de red. Mover el EXE requiere ejecutar nuevamente el configurador.
- Redes de invitados, aislamiento del router, VPN y datos móviles pueden impedir conectar. Si cambia la IP/interfaz de Windows, reinicia el servidor y busca nuevamente.
- Si cambió el equipo o vínculo, usa Olvidar en ambos lados y compara nuevamente. Si el código no coincide, cancela.
- Una solicitud cerrada exige reconectar; no puedes aprobar un código antiguo.

## Alcance y QA

Incluye descubrimiento/conexión LAN, vínculo protegido, mouse completo, teclado/texto/atajos y recorte real con seguimiento/manual. El vídeo usa JPEG por TLS, hasta720px y aproximadamente10fps; WGC/H264/WebRTC y WAN siguen pendientes. Comparte el conjunto de pantallas conectadas al otorgar la sesión y captura un solo recorte por fotograma. Windows limita SendInput a aplicaciones de igual o menor integridad; UAC, escritorio seguro y Ctrl+Alt+Supr quedan fuera del control remoto.

Las pruebas locales no sustituyen la comprobación en el teléfono físico. El usuario instala manualmente, sin USB. Contrato: [protocolo4](LAN-V4-PROTOCOL.md). Evidencia: [QA multimonitor](../workplan/MULTI-MONITOR-FOLLOW.md) y [control completo](../workplan/REMOTE-CONTROL-V4.md).
