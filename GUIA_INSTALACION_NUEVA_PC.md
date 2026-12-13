# Guía de Instalación y Puesta en Marcha en una Nueva PC — DropiShield OS (NOVAPEX Parfums)

Esta versión ya viene adaptada al catálogo en vivo de **NOVAPEX Parfums** (`ymyrez-n4.myshopify.com`, 28 perfumes y combos EDP, Tienda Dropi `#112023`) y a tus **5 conjuntos de anuncios reales de Meta Ads** (`act_1549858956897545`), manteniendo intactos los 5 agentes, WhatsApp QR, Telegram P0, protección HITL y modo 24/7.

## 1. Requisitos previos en la nueva PC (Windows 10/11)
1. **Instalar Node.js 20 LTS** (incluye `npm`): descarga desde https://nodejs.org y reinicia la terminal al terminar.
2. Verifica en PowerShell o CMD:
   ```powershell
   node -v
   npm -v
   ```

## 2. Descomprimir e instalar dependencias
1. Descomprime `DropiShield-OS-NOVAPEX-Parfums.zip` en una ruta fija sin tildes ni espacios, por ejemplo:
   `C:\DropiShield-OS`
2. Abre PowerShell dentro de esa carpeta y ejecuta:
   ```powershell
   npm install
   npm run build
   npm test
   ```
   Si todo está bien, verás los tests en verde y el servidor + panel web compilados en `dist/` y `web/dist/`.

## 3. Configurar tu archivo `.env` (credenciales reales)
1. Copia `.env.example` y renómbralo a `.env`:
   ```powershell
   copy .env.example .env
   ```
2. Abre `.env` y completa tus credenciales:
   - `SANDBOX_MODE=false` (pon `true` solo si quieres probar en modo simulador antes de operar en vivo).
   - `STORE_BRAND_NAME=NOVAPEX Parfums`
   - `SHOPIFY_STORE_DOMAIN=ymyrez-n4.myshopify.com`
   - `DROPI_SHOP_ID=112023`
   - `COMPOSIO_API_KEY=...` (tu API Key de Composio para pausar/excluir en Meta Ads).
   - `TELEGRAM_BOT_TOKEN=...` y `TELEGRAM_OWNER_CHAT_ID=...` (para alertas P0 en tu celular).
   - `HITL_SIGNING_SECRET=...` (cambia por una clave secreta larga única en producción).
   - `WA_PROVIDER=qr_bridge` (para vincular tu WhatsApp escaneando QR sin pagar API de Meta).

> También puedes usar el asistente interactivo: `npm run setup:wizard`.

## 4. Encender el sistema y vincular canales
- **Prueba rápida local**: haz doble clic en `Iniciar-Demo-Jurado.cmd` (o ejecuta `npm start`) y abre `http://localhost:3000`.
- **Conectar Dropi MCP Oficial**: dentro del panel web, haz clic en **Conectar Dropi OAuth** e inicia sesión con tu cuenta de Dropi Ecuador (`#112023`).
- **Conectar WhatsApp**: abre el botón **WhatsApp QR** en el panel y escanea el QR desde tu celular (Dispositivos vinculados).
- **Conectar Shopify en tiempo real**: en Shopify Admin → *Configuración → Notificaciones → Webhooks*, crea un webhook de evento **Creación de pedido (`orders/create`)** apuntando a:
  `https://TU-URL-PUBLICA/api/webhooks/shopify/orders-create`
  *(Nota: el servidor ya entiende el JSON nativo de Shopify directamente, con o sin n8n).*

## 5. Dejarlo corriendo 24/7 en la nueva PC (o subirlo a la nube)
- **En tu PC Windows 24/7**: haz clic derecho → *Ejecutar con PowerShell* (o ejecuta `npm run service:install`) para registrar el servicio automático con reinicio ante fallos (`scripts/install-windows-24x7.ps1`). Para detenerlo usa `Detener-Servicio-24x7.cmd`.
- **En la nube gratis (Oracle Cloud / Render)**: si no quieres depender de tener la PC encendida, ejecuta `Publicar-En-Oracle-Cloud.cmd` o sube la carpeta a Render usando el `render.yaml` incluido (y pega esa URL pública en el webhook de Shopify).
