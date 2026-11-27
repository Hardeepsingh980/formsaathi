// Runs the API server and the kiosk dev server together, with prefixed output.
// Usage: npm run dev   (server on :8080, kiosk on :5173, admin on :5174/admin/)
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// In dev, Vite owns the page port (5173) and proxies /api to the server. The server port
// comes from API_PORT or the PORT line in .env, never from a PORT already in the shell.
const envFile = new URL('../.env', import.meta.url);
const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const apiPort = process.env.API_PORT || fileEnv.PORT || '8080';
const childEnv = { ...process.env, FORCE_COLOR: '1', PORT: apiPort, FORMSAATHI_API_PORT: apiPort };

const targets = [
  { name: 'server', workspace: 'server', color: 35 },
  { name: 'kiosk', workspace: 'apps/kiosk', color: 34 },
  { name: 'admin', workspace: 'apps/admin', color: 33 },
];

const children = targets.map(({ name, workspace, color }) => {
  const child = spawn('npm', ['run', 'dev', '-w', workspace], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: childEnv,
  });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let pending = '';
    stream.on('data', (chunk) => {
      pending += chunk.toString();
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) out.write(prefix + line + '\n');
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    process.stdout.write(`${prefix}exited with code ${code}\n`);
    shutdown(code ?? 0);
  });
  return child;
});

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 300);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
