# Google Play Billing Setup — Zoomouse Pro

Guía de configuración paso a paso para conectar **Google Play Console** (cuenta de desarrollador **`Tsuyoi~`** / **Luis Camilo Salgado Reyes** `<owner@electrocicla.com>`) con el backend Cloudflare Workers (`apps/cloud-api`, `https://zoomouse-api.electrocicla.workers.dev`).

---

## 1. Identificadores del producto y de la app

| Parámetro | Valor configurado en `apps/cloud-api/wrangler.jsonc` |
| --- | --- |
| Cuenta de Google Play Console | `Tsuyoi~` (`Luis Camilo Salgado Reyes <owner@electrocicla.com>`) |
| Package Name (`GOOGLE_PLAY_PACKAGE_NAME`) | `com.zoomouse.mobile` |
| Subscription Product ID (`GOOGLE_PLAY_PRODUCT_ID`) | `zoomouse_pro` |
| Base Plan ID (`GOOGLE_PLAY_BASE_PLAN_ID`) | `pro-monthly` |
| Endpoint de verificación | `POST https://zoomouse-api.electrocicla.workers.dev/api/billing/google-play/verify` |
| Endpoint de restauración | `POST https://zoomouse-api.electrocicla.workers.dev/api/billing/google-play/restore` |
| Endpoint RTDN (Pub/Sub Push) | `POST https://zoomouse-api.electrocicla.workers.dev/api/billing/google-play/rtdn` |

> **Nota de seguridad:** Los `purchaseToken` de Google Play **nunca** se almacenan en texto plano en D1 ni se escriben en logs. El backend calcula `SHA-256` (`purchase_token_hash`) y vincula cada compra a un único `account_id` (error `409 purchase_owned_by_another_account` ante intentos de reclamo cruzado).

---

## 2. Crear la suscripción en Google Play Console (`Tsuyoi~`)

1. Inicia sesión en [Google Play Console](https://play.google.com/console) con `owner@electrocicla.com` y selecciona la cuenta **`Tsuyoi~`**.
2. Crea o selecciona la app **Zoomouse** con applicationId **`com.zoomouse.mobile`**.
3. Sube al menos una compilación (`.aab`) al track de **Pruebas internas (Internal testing)** con la dependencia `com.android.billingclient:billing-ktx` incluida (Play Console exige un APK/AAB con permiso de facturación antes de habilitar productos).
4. Ve a **Monetización → Productos → Suscripciones → Crear suscripción**:
   - **ID de producto:** `zoomouse_pro`
   - **Nombre:** `Zoomouse Pro (Internet WAN)`
5. Agrega un **Plan base (Base plan)**:
   - **ID del plan base:** `pro-monthly`
   - **Tipo:** Renovación automática (`Auto-renewing`), periodo mensual (`1 month`).
   - **Periodo de gracia (Grace period):** Recomendado `3 días` o `7 días` (el backend mapea `SUBSCRIPTION_STATE_IN_GRACE_PERIOD` a `grace` manteniendo acceso WAN activo).
   - **Retención de cuenta (Account hold):** Recomendado `30 días` (`SUBSCRIPTION_STATE_ON_HOLD` bloquea WAN hasta regularizar el pago).
   - **Precios y disponibilidad:** Configura el precio en CLP / USD y activa el plan base.
   - *(Opcional)* Agrega una **Oferta** de prueba gratuita (por ejemplo, 7 días gratis) vinculada a `pro-monthly`.

---

## 3. Configurar Google Cloud + Service Account (Android Publisher API)

1. En [Google Cloud Console](https://console.cloud.google.com/) (con `owner@electrocicla.com`), crea o selecciona el proyecto de Google Cloud asociado a Zoomouse (por ejemplo `zoomouse-play-billing`).
2. Habilita la API **Google Play Android Developer API** (`androidpublisher.googleapis.com`).
3. Crea una **Cuenta de servicio (Service Account)**:
   - Ve a **IAM y administración → Cuentas de servicio → Crear cuenta de servicio**.
   - Nombre: `zoomouse-play-billing-worker`
   - Genera una **clave JSON** (`Claves → Agregar clave → Crear clave nueva → JSON`) y guárdala de forma segura (nunca la subas a Git).
4. Otorga permisos en **Google Play Console (`Tsuyoi~`)**:
   - Ve a **Usuarios y permisos → Invitar a nuevos usuarios**.
   - Ingresa el `client_email` de la cuenta de servicio (ejemplo: `zoomouse-play-billing-worker@zoomouse-play-billing.iam.gserviceaccount.com`).
   - En **Permisos de la app**, selecciona **Zoomouse (`com.zoomouse.mobile`)** y marca:
     - **Ver datos financieros, pedidos y respuestas de encuestas de cancelación** (`View financial data`)
     - **Administrar pedidos y suscripciones** (`Manage orders and subscriptions`)
   - Haz clic en **Invitar usuario** y confirma.

> **Importante:** Los cambios de permisos de API en Google Play Console pueden tardar hasta 24 horas en propagarse; si recibes `403` temporalmente, edita cualquier campo menor de la suscripción (o espera propagación) para forzar la sincronización de permisos.

---

## 4. Configurar RTDN (Real-Time Developer Notifications) con Cloud Pub/Sub

Las notificaciones RTDN permiten que Cloudflare Workers actualice automáticamente renovaciones, cancelaciones, periodos de gracia, retenciones (`ON_HOLD`) y revocaciones sin esperar a que el usuario abra la app.

1. En **Google Cloud Console → Pub/Sub → Temas (Topics)**:
   - Crea un tema: `zoomouse-play-rtdn` (nombre completo: `projects/<PROJECT_ID>/topics/zoomouse-play-rtdn`).
2. En el panel de **Permisos** del tema `zoomouse-play-rtdn`:
   - Agrega el principal: `google-play-developer-notifications@system.gserviceaccount.com`
   - Rol: **Publicador de Pub/Sub** (`roles/pubsub.publisher`).
3. Genera un token secreto aleatorio de 32+ bytes para autenticar el webhook Push:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. Crea una **Suscripción Push** sobre el tema `zoomouse-play-rtdn`:
   - **ID de suscripción:** `zoomouse-play-rtdn-push`
   - **Tipo de entrega:** `Push`
   - **URL de extremo:**
     ```text
     https://zoomouse-api.electrocicla.workers.dev/api/billing/google-play/rtdn?token=<TU_GOOGLE_PLAY_RTDN_TOKEN>
     ```
   - **Plazo de confirmación (Ack deadline):** `30 segundos`
   - **Política de reintentos:** Retroceso exponencial (`10s` a `600s`).
5. En **Google Play Console (`Tsuyoi~`) → Zoomouse → Configuración de monetización**:
   - Activa **Notificaciones para desarrolladores en tiempo real**.
   - Pega el nombre completo del tema: `projects/<PROJECT_ID>/topics/zoomouse-play-rtdn`.
   - Haz clic en **Enviar notificación de prueba** y verifica que el Worker responda `200 { "ok": true }` y registre el evento `processed_test` en la tabla D1 `play_rtdn_events`.

---

## 5. Aplicar migración D1 y cargar secretos en Cloudflare Workers

Ejecuta estos comandos desde la raíz del repositorio `Zoomouse`:

### 5.1 Aplicar migración `0002_google_play_billing.sql` en D1 remoto

```powershell
pnpm --filter @zoomouse/cloud-api db:migrate:remote
```

Esto crea las tablas `play_purchases` y `play_rtdn_events` con sus índices en `zoomouse-db`.

### 5.2 Cargar secretos con Wrangler

```powershell
# 1. Pega el contenido completo del archivo JSON de la cuenta de servicio:
pnpm --filter @zoomouse/cloud-api exec wrangler secret put GOOGLE_PLAY_SERVICE_ACCOUNT_JSON

# 2. Pega el token secreto usado en la suscripción Pub/Sub Push:
pnpm --filter @zoomouse/cloud-api exec wrangler secret put GOOGLE_PLAY_RTDN_TOKEN
```

*(Alternativa: si prefieres variables separadas en lugar del JSON completo, puedes configurar `GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL` y `GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY`.)*

### 5.3 Desplegar el Worker

```powershell
pnpm --filter @zoomouse/cloud-api deploy
```

> **Producción:** En `apps/cloud-api/wrangler.jsonc`, `ALLOW_PREVIEW_PRO_ACTIVATION` queda en `"false"`. Así, `POST /api/entitlements/activate-pro` devuelve `403 google_play_billing_required` y la activación de Zoomouse Pro solo es posible mediante compra verificada de Google Play.

---

## 6. Checklist de verificación con License Testers

1. En **Google Play Console (`Tsuyoi~`) → Configuración → Pruebas de licencias**:
   - Agrega `owner@electrocicla.com` a la lista de verificadores de licencias.
   - Selecciona respuesta de licencia: `RESPOND_NORMALLY`.
2. Instala la build firmada desde el track **Internal testing** en un dispositivo Android con sesión en `owner@electrocicla.com`.
3. Ejecuta una compra de prueba (`Test card, always approves`) de `zoomouse_pro` (`pro-monthly`):
   - Verifica que `POST /api/billing/google-play/verify` responda `200` con `entitlement.plan === "pro"`, `entitlement.wanEnabled === true` y `acknowledged === true`.
   - Verifica que intentar verificar el mismo `purchaseToken` desde una segunda cuenta de Zoomouse devuelva `409 purchase_owned_by_another_account`.
4. Ejecuta **Restaurar compras** en la app Android (`POST /api/billing/google-play/restore`) y confirma `restoredCount >= 1`.
5. Cancela o deja expirar la suscripción de prueba (las suscripciones mensuales de prueba se renuevan cada 5 minutos en Google Play y expiran tras 6 renovaciones) y confirma que el webhook RTDN actualiza `entitlements` en D1 y revoca sesiones WAN activas cuando deja de ser elegible.
