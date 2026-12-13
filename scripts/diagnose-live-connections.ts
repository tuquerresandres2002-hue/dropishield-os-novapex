import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const desktopEnvPath = 'C:\\Users\\Andres Tuquerres\\OneDrive\\Desktop\\DropiShield-OS\\.env';

async function main() {
  const envConfig = fs.existsSync(desktopEnvPath)
    ? dotenv.parse(fs.readFileSync(desktopEnvPath, 'utf8'))
    : {};

  const tgToken = (envConfig.TELEGRAM_BOT_TOKEN || '').trim();
  const existingChatId = (envConfig.TELEGRAM_OWNER_CHAT_ID || '').trim();

  console.log('=== 1. TELEGRAM DIAGNOSTIC ===');
  console.log(`TELEGRAM_BOT_TOKEN present: ${Boolean(tgToken)} (len=${tgToken.length})`);
  console.log(`TELEGRAM_OWNER_CHAT_ID present: ${Boolean(existingChatId)} (${existingChatId || 'empty'})`);

  if (tgToken) {
    const meResp = await fetch(`https://api.telegram.org/bot${tgToken}/getMe`);
    const meJson = (await meResp.json()) as {
      ok: boolean;
      result?: { id: number; username: string; first_name: string };
      description?: string;
    };
    console.log('Telegram getMe:', JSON.stringify(meJson));

    const updResp = await fetch(`https://api.telegram.org/bot${tgToken}/getUpdates`);
    const updJson = (await updResp.json()) as {
      ok: boolean;
      result?: Array<{
        message?: { chat?: { id: number; first_name?: string; username?: string }; text?: string };
        my_chat_member?: { chat?: { id: number; first_name?: string; username?: string } };
      }>;
    };

    const detectedChatId =
      existingChatId ||
      String(
        updJson.result?.find((u) => u.message?.chat?.id)?.message?.chat?.id ||
          updJson.result?.find((u) => u.my_chat_member?.chat?.id)?.my_chat_member?.chat?.id ||
          ''
      );

    console.log(`Updates count: ${updJson.result?.length ?? 0} | Detected Chat ID: ${detectedChatId || 'NONE_YET'}`);

    if (detectedChatId) {
      // Save TELEGRAM_OWNER_CHAT_ID into Desktop .env if not saved yet
      if (!existingChatId && fs.existsSync(desktopEnvPath)) {
        let rawEnv = fs.readFileSync(desktopEnvPath, 'utf8');
        if (rawEnv.includes('TELEGRAM_OWNER_CHAT_ID=')) {
          rawEnv = rawEnv.replace(/TELEGRAM_OWNER_CHAT_ID=.*/g, `TELEGRAM_OWNER_CHAT_ID=${detectedChatId}`);
        } else {
          rawEnv += `\nTELEGRAM_OWNER_CHAT_ID=${detectedChatId}\n`;
        }
        fs.writeFileSync(desktopEnvPath, rawEnv, 'utf8');
        console.log(`Saved TELEGRAM_OWNER_CHAT_ID=${detectedChatId} into Desktop .env!`);
      }

      // Send real live test P0 Alert!
      const sendResp = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: detectedChatId,
          text:
            '🛡️ *DropiShield OS — CONEXIÓN P0 VERIFICADA EN VIVO*\n\n' +
            'Tu bot de alertas críticas para *NOVAPEX Parfums (#112023)* ya está activo y vinculado a tu celular.\n\n' +
            '🚨 *Prueba de Alerta P0:* Stock crítico (<15 uds) detectado en *Perfume Good Girl Tacón 80ml* (11 uds en Dropi).',
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '✅ Pausar conjunto de anuncios (HITL)', callback_data: 'APPROVE:P0-STOCK-NBP-GOODGIRL-1X' }],
              [{ text: '⏸️ Mantener activo 24h', callback_data: 'DISMISS:P0-STOCK-NBP-GOODGIRL-1X' }]
            ]
          }
        })
      });
      const sendJson = (await sendResp.json()) as { ok: boolean; description?: string };
      console.log('Telegram test P0 message sent:', JSON.stringify(sendJson));
    }
  }

  console.log('\n=== 2. DROPI OFFICIAL MCP & OAUTH 2.1 METADATA ===');
  for (const url of [
    'https://mcp.dropi.co/.well-known/oauth-protected-resource',
    'https://mcp.dropi.co/.well-known/oauth-authorization-server',
    'https://oauth.dropi.co/.well-known/oauth-authorization-server',
    'https://oauth.dropi.co/.well-known/openid-configuration'
  ]) {
    try {
      const r = await fetch(url);
      const txt = await r.text();
      console.log(`[${r.status}] ${url} -> ${txt.slice(0, 600)}`);
    } catch (e) {
      console.log(`[ERR] ${url} -> ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  try {
    const mcpProbe = await fetch('https://mcp.dropi.co/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'dropishield-os', version: '1.0.0' }
        }
      })
    });
    console.log(
      `[${mcpProbe.status}] POST https://mcp.dropi.co/mcp WWW-Authenticate:`,
      mcpProbe.headers.get('www-authenticate')
    );
    const bodyTxt = await mcpProbe.text();
    console.log('Body preview:', bodyTxt.slice(0, 400));
  } catch (e) {
    console.log('MCP probe err:', e instanceof Error ? e.message : String(e));
  }
}

main().catch((err) => {
  console.error('Diag error:', err);
  process.exit(1);
});
