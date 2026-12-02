#!/usr/bin/env node
/**
 * `npm run dev` = backend (watch) + Vite z proxy /api.
 * Bez dodatkowych zależności: dwa procesy, jeden Ctrl+C.
 */
import { spawn } from 'node:child_process';

const children = [];

function run(name, command, args, color) {
  const child = spawn(command, args, { stdio: 'inherit', shell: false });
  child.on('exit', (code) => {
    if (code && code !== 0) console.error(`[${name}] zakończony kodem ${code}`);
  });
  children.push(child);
  console.log(`\u001b[${color}m[${name}]\u001b[0m uruchomiony`);
  return child;
}

run('api', process.execPath, ['--watch', 'server/index.js'], '35');
run('web', process.execPath, ['node_modules/vite/bin/vite.js'], '36');

const shutdown = () => {
  for (const child of children) child.kill('SIGINT');
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
