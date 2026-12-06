#!/usr/bin/env node
/**
 * Pack the current working tree and install it globally, so a local build can
 * be exercised exactly as a published tarball would be (respecting the `files`
 * whitelist). The generated .tgz is removed afterwards.
 *
 * Each pack is stamped `<base>-beta.yyyyMMddHH` (local time), so several local
 * installs in one day stay distinguishable. package.json is restored after the
 * tarball is built.
 *
 * Usage:
 *   npm run install:local
 */
import { execSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const packagePath = fileURLToPath(new URL('../package.json', import.meta.url));
const original = readFileSync(packagePath, 'utf8');
const packageJson = JSON.parse(original);
const base = packageJson.version.split('-')[0];
const now = new Date();
const pad = (value) => String(value).padStart(2, '0');
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}`;

packageJson.version = `${base}-beta.${stamp}`;

writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

let tarball;

try {
  tarball = execSync('npm pack', { encoding: 'utf8' })
    .trim()
    .split(/\r?\n/)
    .pop();

  console.log(`Installing ${tarball} globally...`);
  execSync(`npm install -g "${tarball}"`, { stdio: 'inherit' });
} finally {
  writeFileSync(packagePath, original);

  if (tarball) rmSync(tarball, { force: true });
}
