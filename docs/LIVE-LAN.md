# Zoomouse Android0.2.5 / Windows0.2.5 — control remoto LAN

## Instalar y conectar

1. Instala `dist/alpha/Zoomouse-client-0.2.5-alpha.apk` sobre la anterior. Android10 o posterior. Los controles respetan las áreas seguras nativas.
2. Cierra la instancia anterior desde **Salir de Zoomouse** en la bandeja. Extrae `dist/Zoomouse-Windows-0.2.5-alpha.zip`, ejecuta **Habilitar-LAN.cmd** y acepta la solicitud de administrador. Abre el EXE con sus DLL al lado. Comprueba0.2.5 en ambas interfaces; cerrar solo la ventana deja el servidor en bandeja.
3. Conecta ambos dispositivos a la misma red Wi-Fi/Ethernet. Busca equipos en Android o introduce la IP y puerto53337 mostrados en Windows; no necesitas una URL.
4. En el primer emparejamiento compara los códigos. En Android pulsa **He comparado el código: coincide** y en la ventana nativa de Windows aprueba mouse, teclado y vista. Dispones de **tres minutos**. **Revisar y aprobar…** vuelve a abrir el diálogo. Puedes desmarcar **Recordar este teléfono** para una sesión única; aprobar desde bandeja también es de una sesión.
5. Si recuerdas el teléfono, las conexiones siguientes verifican automáticamente el vínculo y abren el control sin nueva aprobación. Reiniciar el servidor y renovar su certificado no borran el vínculo. **Olvidar teléfonos** en Windows o **Olvidar equipos** en Android desconecta y borra los vínculos de ese lado; si se rechaza una credencial vieja, olvida también en el otro lado y empareja nuevamente.

## Pantalla, mouse y teclado

**Control y pantalla** utiliza el área disponible para el stream. **Seguir cursor** es el modo inicial: centra el recorte sobre el puntero real y cambia automáticamente a su monitor al cruzar a otra pantalla extendida. Funciona con dos, tres, cuatro o más pantallas, hasta16, incluidas posiciones negativas, pantallas verticales y escalas DPI distintas. **Mover vista** permite arrastrar el recorte desde Android sin mover el mouse y permanece en la pantalla seleccionada. **Touchpad** vuelve a controlar el puntero desde esa vista; **Seguir cursor** restaura el seguimiento entre monitores. Zoom1×/2×/4× y velocidades Preciso/Normal/Rápido son independientes.

**Invertido** es la dirección inicial: deslizar a la derecha mueve el cursor a la izquierda y deslizar hacia abajo lo mueve hacia arriba. El selector compacto de dirección, en una esquina del stream, cambia ambos ejes y recuerda la elección al reiniciar. **Más** abre los controles secundarios de mouse, zoom y velocidad. La velocidad Preciso/Normal/Rápido es independiente. Scroll y Mover vista conservan su sentido.

Un dedo mueve el puntero; un toque hace clic. Dos dedos desplazan en ambos ejes y un toque de dos dedos hace clic derecho. Hay clic izquierdo/derecho/central, doble clic, arrastre mantenido y scroll. **Soltar todo** libera botones y teclas remotos.

**Gestos** abre una ayuda con todos los controles táctiles. Un doble toque envía doble clic; el toque simple espera280ms para distinguirlo. Mantén un dedo quieto550ms hasta el aviso: suelta para clic derecho o mueve para arrastrar con el botón izquierdo; levantarlo libera el botón. También puedes tocar y volver a tocar deslizando inmediatamente para arrastrar. Un toque con tres dedos hace clic central. Pellizcar con dos dedos cambia el zoom del stream entre1×/2×/4× sin cambiar el zoom de Windows ni enviar clics/scroll. El arrastre con el botón de la barra se mantiene entre gestos hasta Soltar arrastre/Soltar todo. Cambiar modo/dirección, abrir ayuda/teclado, minimizar o cancelar descarta los gestos pendientes y libera el arrastre táctil. La flecha blanca clásica sustituye la mira y su punta coincide con la posición del mouse en el recorte.

**Teclado** abre su propia pantalla con texto Unicode, letras, números, navegación, F1–F12 y atajos de Windows. Ctrl/Shift/Alt/Win/AltGr se pueden mantener, combinar con otras teclas y usar junto al mouse. **Mantener teclas** permite pulsar/soltar varias teclas por separado. El editor de texto no tiene un límite total de longitud: envía a la aplicación enfocada por bloques Unicode confirmados, muestra progreso y permite cancelar. El borrador se borra únicamente cuando Windows confirma todo el envío. Un fallo/cancelación conserva el texto e informa de la parte confirmada; no reenvía automáticamente entradas que pudieron escribirse. Los saltos de línea de Windows se normalizan. El envío continúa al minimizar o bloquear Android. Ctrl/Alt/Win mantenidas bloquean el inicio del envío para evitar combinaciones accidentales.

**Minimizar o bloquear Android mantiene la conexión.** Un servicio de dispositivo conectado muestra la notificación de Zoomouse con **Desconectar**. Al ocultarse, el vídeo se pausa, se descartan gestos pendientes y se liberan las teclas/botones; al volver se restaura la vista anterior. Un envío de texto ya solicitado continúa en segundo plano. La sesión se renueva con actividad autenticada y no caduca automáticamente a los diez minutos. El permiso de notificaciones permite mostrar el acceso rápido; denegarlo no impide conectar.

Desconectar, eliminar la tarea de recientes/forzar detención, bloquear Windows, perder realmente la red o cambiar la configuración de pantallas termina la sesión. El ahorro de batería/Doze o políticas del fabricante pueden imponer restricciones; la comprobación física queda pendiente. Cruzar el cursor entre monitores no interrumpe la sesión. Conectar/quitar/reordenar monitores requiere reconectar. Un teléfono recordado conserva su vínculo. La app no reintenta automáticamente después de una revocación de Windows.

## Si no conecta

- Windows0.2.5 comprueba la política real del firewall para el EXE en ejecución, no el recibo de una versión anterior. **Acceso desde Android** muestra los puertos pendientes y **Reparar acceso LAN** abre el aviso UAC del sistema. Acepta ese aviso para configurar solo el EXE actual, TCP53337 y UDP53338/5353 desde LocalSubnet. Después vuelve a buscar en Android o usa IP/puerto. No es necesario olvidar vínculos ni cambiar TLS. Una política de bloqueo requiere revisión del administrador.

- La entrega actual es **0.2.5** en ambas aplicaciones; Android0.2.5 también funciona con Windows0.2.2. Usa Windows0.2.2 o posterior para mantener la sesión también más allá de diez minutos. Conserva protocolo4 y los vínculos de0.2.0/0.2.1; las versiones0.1.x usan otro contrato. La versión visible identifica el paquete, no autentica al dispositivo.
- Reinicia Buscar equipos o usa IP/puerto. Cada escaneo combina mDNS y UDP y termina en diez segundos. Con Android en primer plano y desconectado, la búsqueda se actualiza periódicamente y tras finalizar una sesión, sin conectar automáticamente.
- Para timeout TCP ejecuta Habilitar-LAN desde la carpeta del EXE actual. Autoriza solo ese programa desde LocalSubnet en TCP53337 y UDP53338/5353; no desactiva el firewall ni cambia perfiles de red. Mover el EXE requiere ejecutar nuevamente el configurador.
- Redes de invitados, aislamiento del router, VPN y datos móviles pueden impedir conectar. Si cambia la IP/interfaz de Windows, reinicia el servidor y busca nuevamente.
- Si cambió el equipo o vínculo, usa Olvidar en ambos lados y compara nuevamente. Si el código no coincide, cancela.
- Una solicitud cerrada exige reconectar; no puedes aprobar un código antiguo.

## Alcance y QA

Incluye descubrimiento/conexión LAN, vínculo protegido, mouse completo, teclado/texto/atajos y recorte real con seguimiento/manual. El vídeo usa JPEG por TLS, hasta720px y aproximadamente10fps; WGC/H264/WebRTC y WAN siguen pendientes. Comparte el conjunto de pantallas conectadas al otorgar la sesión y captura un solo recorte por fotograma. Windows limita SendInput a aplicaciones de igual o menor integridad; UAC, escritorio seguro y Ctrl+Alt+Supr quedan fuera del control remoto.

Las pruebas locales no sustituyen la comprobación en el teléfono físico. El usuario instala manualmente, sin USB. Contrato: [protocolo4](LAN-V4-PROTOCOL.md). Evidencia: [QA multimonitor](../workplan/MULTI-MONITOR-FOLLOW.md) y [control completo](../workplan/REMOTE-CONTROL-V4.md).

Creada por **Luis Camilo Salgado Reyes** y **not-meta QOL tools**. [Licencia MIT](../LICENSE), incluida en los paquetes.
