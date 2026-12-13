import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

/**
 * DropiShield OS — Asistente CLI de Verificación y Configuración Desde Cero
 * Verifica estado de .env, Dropi MCP OAuth, Telegram BotFather (y auto-descubre Chat ID),
 * WhatsApp Cloud API / Evolution API y flujos de n8n.
 */
async function runSetupWizard() {
  console.log('=======================================================================');
  console.log('🛡️  DropiShield OS — Asistente de Configuración Paso a Paso (Día 0 -> 5)');
  console.log('=======================================================================\n');

  const envPath = path.resolve(process.cwd(), '.env');
  const envExamplePath = path.resolve(process.cwd(), '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(envExamplePath)) {
    fs.copyFileSync(envExamplePath, envPath);
    console.log('✅ Se creó automáticamente tu archivo .env a partir de .env.example.\n');
  }

  // 1. Check Dropi MCP OAuth
  const dropiToken = process.env.DROPI_OAUTH_ACCESS_TOKEN;
  console.log(
    `1️⃣  Dropi MCP Oficial (https://mcp.dropi.co/mcp): ${
      dropiToken ? '🟢 Token OAuth Configurado' : '🟡 Pendiente OAuth (Modo Sandbox Activo)'
    }`
  );
  if (!dropiToken) {
    console.log('   👉 Abre el Dashboard (npm run dev -> http://localhost:3000) y pulsa «Conectar mi Dropi MCP»');
    console.log('      o autentica en Antigravity IDE vía https://oauth.dropi.co (Tienda #112023).\n');
  }

  // 2. Check Telegram BotFather & Auto-discover Chat ID
  const tgToken = process.env.TELEGRAM_BOT_TOKEN;
  let tgChatId = process.env.TELEGRAM_OWNER_CHAT_ID;
  if (tgToken && !tgChatId) {
    try {
      const resp = await fetch(`https://api.telegram.org/bot${tgToken}/getUpdates`);
      if (resp.ok) {
        const data = (await resp.json()) as {
          result?: Array<{ message?: { chat?: { id?: number; username?: string } } }>;
        };
        const latestChat = data.result?.find((u) => u.message?.chat?.id)?.message?.chat;
        if (latestChat?.id) {
          tgChatId = String(latestChat.id);
          console.log(`   🎉 Auto-detectado tu TELEGRAM_OWNER_CHAT_ID = ${tgChatId} (@${latestChat.username || 'owner'})!`);
          console.log('      Agrégalo en tu archivo .env en TELEGRAM_OWNER_CHAT_ID.');
        }
      }
    } catch {
      // Offline or sandbox
    }
  }
  console.log(
    `2️⃣  Telegram Bot P0 (@BotFather): ${
      tgToken && tgChatId ? '🟢 Listo y Vinculado' : '🟡 Pendiente Token/ChatID (Simulador Activo)'
    }`
  );

  // 3. Check WhatsApp Cloud API / Evolution
  const waReady =
    Boolean(process.env.WA_PHONE_NUMBER_ID && process.env.WA_ACCESS_TOKEN) ||
    Boolean(process.env.EVOLUTION_API_URL && process.env.EVOLUTION_API_KEY);
  console.log(
    `3️⃣  WhatsApp Interactivos (4 Guiones + Upsell 2x): ${
      waReady ? '🟢 Conectado en Vivo' : '🟡 Modo Simulador en Vivo Activo'
    }`
  );

  // 4. Check Composio MCP
  console.log(
    `4️⃣  Composio MCP (Shopify + Meta Ads HITL): ${
      process.env.COMPOSIO_API_KEY ? '🟢 API Key Activa' : '🟡 Modo Sandbox HITL Criptográfico Activo'
    }`
  );

  // 5. Check n8n Workflows
  const wfDir = path.resolve(process.cwd(), 'n8n/workflows');
  const wfCount = fs.existsSync(wfDir) ? fs.readdirSync(wfDir).filter((f) => f.endsWith('.json')).length : 0;
  console.log(`5️⃣  Workflows Exportables n8n: 🟢 ${wfCount}/3 flujos JSON listos para importar (npx n8n)\n`);

  console.log('📖 Lee la guía detallada paso a paso en: docs/GUIA_PASO_A_PASO_DESDE_CERO.md');
}

runSetupWizard().catch((err) => {
  console.error(err);
  process.exit(1);
});
