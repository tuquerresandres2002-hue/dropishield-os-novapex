import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const LOG_FILE = path.resolve(DATA_DIR, 'service-24x7.log');
const PID_FILE = path.resolve(DATA_DIR, 'service-24x7.pid');
const STOP_FLAG = path.resolve(DATA_DIR, 'service-24x7.stop');
const PORT = Number(process.env.PORT || 3000);

fs.mkdirSync(DATA_DIR, { recursive: true });
if (fs.existsSync(STOP_FLAG)) {
  fs.unlinkSync(STOP_FLAG);
}

function logLine(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  } catch {
    // Ignore
  }
}

function checkAlreadyRunning() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${PORT}/api/health`, { timeout: 1800 }, (res) => {
      resolve(res.statusCode === 200);
      res.resume();
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function startLoop() {
  const alreadyUp = await checkAlreadyRunning();
  if (alreadyUp) {
    logLine(`DropiShield OS ya está activo en puerto ${PORT}. Watchdog adicional omitido.`);
    process.exit(0);
  }

  fs.writeFileSync(PID_FILE, String(process.pid), 'utf8');
  logLine(`Iniciando demonio residente 24/7 DropiShield OS (Watchdog PID=${process.pid})...`);

  const spawnServer = () => {
    if (fs.existsSync(STOP_FLAG)) {
      logLine('Bandera de parada detectada. Cerrando servicio residente 24/7.');
      process.exit(0);
    }

    const outStream = fs.openSync(LOG_FILE, 'a');
    const child = spawn(process.execPath, [path.resolve(ROOT_DIR, 'dist/server/index.js')], {
      cwd: ROOT_DIR,
      stdio: ['ignore', outStream, outStream],
      windowsHide: true
    });

    logLine(`Servidor DropiShield OS iniciado (Server PID=${child.pid}).`);

    child.on('exit', (code, signal) => {
      try {
        fs.closeSync(outStream);
      } catch {
        // Ignore
      }
      if (fs.existsSync(STOP_FLAG)) {
        logLine('Servicio detenido limpiamente por solicitud del usuario.');
        process.exit(0);
      }
      logLine(`Servidor finalizó (code=${code}, signal=${signal}). Auto-reiniciando en 2.5s...`);
      setTimeout(spawnServer, 2500);
    });
  };

  spawnServer();
}

startLoop();
