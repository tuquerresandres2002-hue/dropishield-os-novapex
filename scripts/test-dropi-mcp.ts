import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { DropiOfficialMcpQueue } from '../src/mcp/dropiMcpQueue.js';
import type { CountriesRegistry } from '../src/types/domain.js';

async function main() {
  const countriesPath = path.resolve(process.cwd(), 'config/countries.json');
  const countriesRegistry = JSON.parse(fs.readFileSync(countriesPath, 'utf8')) as CountriesRegistry;

  const hasToken = Boolean(process.env.DROPI_OAUTH_ACCESS_TOKEN);
  const queue = new DropiOfficialMcpQueue({
    countriesRegistry,
    sandboxMode: !hasToken
  });

  console.log('==================================================================');
  console.log('🛡️  DropiShield OS — Verificador Oficial Dropi MCP (4/4 Dominios)');
  console.log('==================================================================');
  console.log(`• Endpoint MCP Oficial : ${process.env.DROPI_MCP_URL || 'https://mcp.dropi.co/mcp'}`);
  console.log(`• Dominio OAuth Oficial: ${process.env.DROPI_OAUTH_AUTHORIZE_URL || 'https://oauth.dropi.co'}`);
  console.log(`• Tienda Dropi Piloto  : #${process.env.DROPI_SHOP_ID || '112023'} (${process.env.STORE_BRAND_NAME || 'NOVAPEX Importadora'})`);
  console.log(`• Modo de Ejecución    : ${queue.isSandbox() ? 'SANDBOX_DEMO (Sin Token OAuth activo)' : 'LIVE_OAUTH_MCP'}`);

  if (queue.isSandbox()) {
    const oauthInfo = queue.buildOfficialOAuthUrl(
      `${process.env.APP_PUBLIC_URL || 'http://localhost:3000'}/api/oauth/dropi/callback`,
      process.env.DROPI_COUNTRY_CODE || 'EC'
    );
    console.log('\n🔗 Para vincular tu sesión en vivo vía OAuth Oficial (sin contraseñas en texto plano):');
    console.log(`   ${oauthInfo.authorizeUrl}\n`);
  }

  const tools = await queue.discoverOfficialTools();
  console.log(`✅ Tools MCP Descubiertas (${tools.length}):`, tools.join(', '));

  const huella = await queue.getBuyerHuellaLite('0998412785', 'Quito');
  console.log('✅ [4/4] Huella Digital Lite:', JSON.stringify(huella));

  const quotesFirst = await queue.quoteShipping('Quito', 'EC', 1);
  console.log('✅ [2/4] Cotización Envío (1ra llamada):', JSON.stringify(quotesFirst[0]));

  const quotesCached = await queue.quoteShipping('Quito', 'EC', 1);
  console.log('✅ [2/4] Cotización Envío (Caché 24h):', JSON.stringify(quotesCached[0]));

  console.log('\n📊 Telemetría de Cola de Sesión Única:');
  console.log(JSON.stringify(queue.getTelemetry(), null, 2));
}

main().catch((err) => {
  console.error('❌ Error en verificación Dropi MCP:', err);
  process.exit(1);
});
