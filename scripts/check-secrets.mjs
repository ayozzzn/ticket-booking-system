#!/usr/bin/env node
// Secret scan for the repository (Architecture & Security, Team 6).
// Looks through every file tracked by git and stops with an error if it finds something that
// looks like a password, a private key or an API key. Run: npm run check:secrets
// It also runs automatically on every pull request (.github/workflows/security.yml).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const RULES = [
  { name: 'Supabase / JWT key', re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: 'Private key block', re: /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/ },
  { name: 'AWS access key', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'Google API key', re: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'Stripe live key', re: /sk_live_[0-9A-Za-z]{20,}/ },
  { name: 'GitHub token', re: /gh[pousr]_[A-Za-z0-9]{36,}/ },
  { name: 'Postgres URL with password', re: /postgres(ql)?:\/\/[^:\s/]+:[^@\s]+@/ },
  // KEY=value lines in env-style files: a real-looking value after a secret-sounding name
  { name: 'Filled secret in env file', re: /^(?:[A-Z0-9_]*(?:SECRET|PASSWORD|TOKEN|PRIVATE_KEY|SERVICE_ROLE)[A-Z0-9_]*)\s*=\s*["']?[A-Za-z0-9+/_-]{16,}/m, onlyEnv: true },
];

// Files that are allowed to contain example values on purpose.
const ALLOW = new Set(['scripts/check-secrets.mjs', 'package-lock.json', 'backend/package-lock.json']);
const ENV_FILE = /(^|\/)\.env(\..+)?$/;
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|drawio|woff2?|ttf|zip)$/i;

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const problems = [];

for (const file of files) {
  if (ALLOW.has(file) || BINARY.test(file)) continue;
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { continue; }
  if (ENV_FILE.test(file) && !file.endsWith('.env.example')) {
    problems.push(`${file}: a real .env file is tracked by git (it must be in .gitignore)`);
    continue;
  }
  for (const rule of RULES) {
    if (rule.onlyEnv && !ENV_FILE.test(file)) continue;
    const m = text.match(rule.re);
    if (m) {
      const line = text.slice(0, m.index).split('\n').length;
      problems.push(`${file}:${line}: ${rule.name}`);
    }
  }
}

if (problems.length) {
  console.error(`Secret scan FAILED (${problems.length}):\n  ` + problems.join('\n  '));
  console.error('Move the value to .env.local / backend/.env (ignored by git) and rotate it if it was ever pushed.');
  process.exit(1);
}
console.log(`Secret scan passed: ${files.length} tracked files checked, no keys or passwords found.`);
