import 'dotenv/config';
import os from 'node:os';
import { createDropiShieldApp } from './app.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

function getLanAddress(): string | null {
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/vethernet|wsl|docker|vmware|virtualbox|loopback/i.test(name)) continue;
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return addr.address;
      }
    }
  }
  return null;
}

async function bootstrap() {
  const { app, dropiQueue } = await createDropiShieldApp();

  app.listen(PORT, HOST, () => {
    const telemetry = dropiQueue.getTelemetry();
    const lanIp = getLanAddress();
    console.log('===================================================================');
    console.log(`DropiShield OS activo 24/7 en PC : http://localhost:${PORT}`);
    if (lanIp) {
      console.log(`Acceso App Celular (Wi-Fi Local) : http://${lanIp}:${PORT}`);
    }
    console.log(`Modo actual                      : ${telemetry.mode}`);
    console.log(`Dropi MCP URL                    : ${telemetry.mcpEndpoint} (1 Sesión)`);
    console.log('===================================================================');

    const publicUrl = (process.env.APP_PUBLIC_URL || '').trim().replace(/\/+$/, '');
    if (publicUrl && !process.env.VITEST) {
      setInterval(() => {
        fetch(`${publicUrl}/api/health`).catch(() => {});
      }, 11 * 60 * 1000).unref();
    }
  });
}

bootstrap().catch((err) => {
  console.error('Error fatal iniciando DropiShield OS:', err);
  process.exit(1);
});
