#!/usr/bin/env node
// Zero-dependency Firestore rules composer for SPACED apps.
// Merges the shared /accounts/{username} base rules with an app's subcollection extension.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BASE_RULES_PATH = path.join(__dirname, 'firestore.base.rules');

const SUBCOLLECTION_MARKER = '// {{APP_ACCOUNT_SUBCOLLECTIONS}}';
const ROOT_MARKER = '// {{APP_ROOT_MATCHES}}';

function indentBlock(text, spaces) {
  const pad = ' '.repeat(spaces);
  return String(text || '')
    .trim()
    .split('\n')
    .map((line) => (line.trim() ? `${pad}${line}` : ''))
    .join('\n');
}

/**
 * Compose a complete firestore.rules string from base auth rules + optional extensions.
 */
export function composeFirestoreRules({
  baseRules = fs.readFileSync(BASE_RULES_PATH, 'utf8'),
  accountExtension = '',
  rootExtension = '',
} = {}) {
  if (!baseRules.includes(SUBCOLLECTION_MARKER) || !baseRules.includes(ROOT_MARKER)) {
    throw new Error('Invalid base rules template: missing extension markers.');
  }

  const subBlock = accountExtension.trim()
    ? indentBlock(accountExtension, 6)
    : '      // No app-specific subcollections configured.';

  const rootBlock = rootExtension.trim()
    ? `\n${indentBlock(rootExtension, 4)}`
    : '';

  return baseRules
    .replace(`      ${SUBCOLLECTION_MARKER}`, subBlock)
    .replace(`\n    ${ROOT_MARKER}`, rootBlock);
}

function parseArgs(argv) {
  const args = { ext: '', rootExt: '', out: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--ext' && argv[i + 1]) args.ext = argv[++i];
    else if (flag === '--root-ext' && argv[i + 1]) args.rootExt = argv[++i];
    else if (flag === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const { ext, rootExt, out } = parseArgs(process.argv.slice(2));
  const accountExtension = ext ? fs.readFileSync(path.resolve(ext), 'utf8') : '';
  const rootExtension = rootExt ? fs.readFileSync(path.resolve(rootExt), 'utf8') : '';
  const output = composeFirestoreRules({ accountExtension, rootExtension });

  if (out) {
    fs.writeFileSync(path.resolve(out), output, 'utf8');
    console.log(`Wrote composed rules to ${out}`);
  } else {
    process.stdout.write(output);
  }
}
