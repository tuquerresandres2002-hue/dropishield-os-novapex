# DropiShield OS — Copiloto Multi-Agente de Rentabilidad y Rescate COD

> **Hackatón Dropi 2026** · Construido sobre el **MCP Oficial de Dropi (`https://mcp.dropi.co/mcp`)** + **Composio MCP** + **n8n** + **WhatsApp Cloud API** + **Telegram Bot P0**
> **Autor / Arquitecto:** Andrés Túquerres — **NOVAPEX Importadora** (Ecuador · Tienda Piloto `#112023`)

**DropiShield OS** cierra las 4 fugas silenciosas del dropshipping Contra Entrega (COD) conectando en circuito cerrado tu tienda Shopify, la logística real de Dropi, WhatsApp y Meta Ads bajo supervisión humana (**Human-in-the-Loop**).

---

## Integración 4/4 con el MCP Oficial de Dropi y Blindaje de Seguridad

1. **4 Capacidades Oficiales Integradas:** (1) Pedidos, (2) Envíos y transportadoras, (3) Catálogo e inventario vivo, y (4) Huella Digital Lite.
2. **Cero contraseñas en texto plano:** Flujo OAuth 2.1 + RFC 7591 PKCE oficial contra **`https://mcp.dropi.co/login/authorize`**.
3. **1 Sesión Única Centralizada + Caché 24h:** Cola FIFO serializada (`maxConcurrency === 1` verificada por tests) en `src/mcp/dropiMcpQueue.ts` y caché de fletes de 24 horas.
4. **Human-in-the-Loop Criptográfico (HMAC-SHA256):** Ninguna campaña de Meta Ads se pausa ni se excluyen ciudades sin un token de aprobación en 1 toque firmado por el dueño.
5. **Escalable a los 11 Países de Dropi:** Parametrización nativa en `config/countries.json` (`EC`, `CO`, `MX`, `CL`, `PE`, `PA`, `ES`, `GT`, `CR`, `PY`, `AR`).

---

## Instalación y Prueba en Menos de 5 Minutos (Incluye Modo Sandbox para el Jurado)

```bash
git clone <TU_REPO_URL> DropiShield-OS
cd DropiShield-OS
npm install
cp .env.example .env
npm run build
npm start
```

Abre **`http://localhost:3000`**. El interruptor **«Modo Demo Sandbox (Jurado)»** viene activo por defecto con datos reales **100% anonimizados** (`Cliente #XX — 099***XXX`) de 30 días de operación en NOVAPEX Importadora para probar los 6 módulos en 30 segundos sin exponer cuentas personales.

### Comandos de Verificación Técnica

```bash
npm test               # Ejecuta tests matemáticos UE, concurrencia cola=1, HITL, PII y API E2E
npm run mcp:verify     # Verifica conexión y telemetría de Dropi MCP (4/4 tools)
npm run audit:30d      # Regenera el reporte auditado de 30 días Antes vs. Después
npm run obsidian:check # Verifica integridad de enlaces de la bóveda de Obsidian
npm run setup:wizard   # Asistente guiado para Telegram BotFather, WhatsApp Cloud API y n8n
```

---

## Los 7 Apartados y 5 Agentes Autónomos

1. **Agente 1 — Semáforo Financiero Pre-Despacho (`agent1RiskScorer.ts`):**
   $$UE = (P_{\text{entrega}} \times \text{Margen Neto}) - \left[(1 - P_{\text{entrega}}) \times (\text{Flete Total} + \text{CPA})\right]$$
2. **Confirmación, Upsell 2x, Pivote Prepago -7% y Etiqueta PDF (`whatsappQrBridge.ts` + `whatsappCloudApi.ts`):** Conexión por QR de WhatsApp normal con botones de selección de 1 toque (*Single-Select Poll*) y generación de etiqueta oficial imprimible en PDF (`/api/orders/:orderId/guide-pdf`).
3. **Agente 2 — Radar de Rescate de Novedades `< 24 Horas` (`agent2NovedadesRadar.ts`):** Cola priorizada por dólares en riesgo con envío de rescate desde la App o desde **Telegram Bot P0 (`telegramP0Bot.ts`)**.
4. **Agente 3 — Escudo de Campañas Dropi → Meta Ads (`agent3AdShield.ts` + `composioBridge.ts`):** Protección criptográfica HITL (HMAC-SHA256) en 1 toque ante stock `< 15 uds` o ciudades con `> 35%` de devolución.
5. **Agente 5 — Bodegas Espejo Anti-Quiebre y Ruteo Local 24h (`agent5SupplierRouter.ts`):** Salva campañas ganadoras sin apagar el Píxel de Facebook cambiando en 1 clic a un Proveedor Espejo con stock alto y enruta pedidos a la bodega de la misma región del comprador para entregar en 24h.
6. **Agente 4 — Calculadora Viva de Unit Economics y Combos 1x/2x/3x (`agent4UnitEconomics.ts`):** CPA Break-Even multi-ciudad en los **11 países de Dropi**, corriendo 24/7 con actualizaciones SSE en vivo (`/api/stream`) y **App Móvil PWA instalable**.
