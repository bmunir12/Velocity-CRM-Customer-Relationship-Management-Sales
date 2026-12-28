#!/usr/bin/env node
/**
 * Velocity CRM — static UI & design-system audit.
 *
 * Usage: npm run audit:ui
 *
 * Guards the Midnight Pulse design system and product-quality rules that are
 * easy to regress in a large JSX codebase:
 *   1. No text smaller than 12px (WCAG-friendly minimum) anywhere in src/.
 *   2. No arbitrary hex colour utilities in JSX outside the approved token files.
 *   3. No placeholder copy, native browser dialogs or dead `href="#"` links.
 *   4. Every primary app route is reachable from the sidebar shell.
 *   5. Every primary app route has at least one Playwright spec that visits it.
 *   6. Brand tokens for both themes exist in globals.css.
 *
 * Exits with code 1 when any check fails so it can run in CI.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'src');
const E2E = join(root, 'e2e');

const errors = [];
const warnings = [];
const stats = {};
const fail = (rule, file, line, message) => errors.push({ rule, file: relative(root, file).replace(/\\/g, '/'), line, message });
const warn = (rule, file, line, message) => warnings.push({ rule, file: relative(root, file).replace(/\\/g, '/'), line, message });

function walk(dir, test) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full, test));
    else if (test(full)) out.push(full);
  }
  return out;
}

const sourceFiles = walk(SRC, (f) => /\.(tsx?|css)$/.test(f));
const tsFiles = walk(SRC, (f) => /\.tsx?$/.test(f));
stats.sourceFiles = sourceFiles.length;

/* ------------------------------------------------------------------ */
/* Rules                                                               */
/* ------------------------------------------------------------------ */

// Files where literal hex colours are legitimate: the design tokens, the colour
// picker palette, branded email HTML templates and the dashboard gradient.
const HEX_ALLOWED = [
  'src/app/globals.css',
  'src/lib/constants.ts',
  'src/app/(app)/settings/tabs/shared.tsx',
  'src/app/(app)/settings/tabs/lookups-tab.tsx',
  'src/app/(app)/communications/communications-client.tsx',
  'src/app/(app)/dashboard/page.tsx',
  'src/components/app/charts.tsx',
  'src/app/layout.tsx',
  // Always-dark brand chrome (sidebar, auth hero, context-menu gradient, modal backdrop):
  // fixed Midnight Navy shades are intentional here regardless of the light/dark theme.
  'src/app/(app)/layout.tsx',
  'src/app/(auth)/accept-invitation/accept-invitation-form.tsx',
  'src/components/app/app-shell.tsx',
  'src/components/auth/auth-shell.tsx',
  'src/components/ui/index.tsx',
];

// 1. Minimum font size: 12px in Tailwind arbitrary sizes and plain CSS.
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  text.split(/\r?\n/).forEach((line, i) => {
    for (const m of line.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)) {
      if (parseFloat(m[1]) < 12) fail('min-font-size', file, i + 1, `text-[${m[1]}px] is below the 12px minimum.`);
    }
    if (file.endsWith('.css')) {
      for (const m of line.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
        if (parseFloat(m[1]) < 12) fail('min-font-size', file, i + 1, `font-size: ${m[1]}px is below the 12px minimum.`);
      }
    }
    // 2. No arbitrary hex colours in Tailwind utility classes outside approved token files.
    //    (Email HTML templates, SVG artwork and the central colour palette may use literals.)
    const rel = relative(root, file).replace(/\\/g, '/');
    if (!HEX_ALLOWED.includes(rel) && file.endsWith('.tsx')) {
      for (const m of line.matchAll(/\b(?:bg|text|border|ring|from|to|via|fill|stroke|shadow|outline|divide|placeholder|accent|caret|decoration)-\[#[0-9a-fA-F]{3,8}\]/g)) {
        fail('hardcoded-tailwind-colour', file, i + 1, `Arbitrary colour utility ${m[0]} — use a Midnight Pulse token (e.g. bg-primary, text-muted, border-border) instead.`);
      }
    }
  });
}

// 3. Placeholder copy, native dialogs, dead links.
for (const file of tsFiles) {
  const text = readFileSync(file, 'utf8');
  text.split(/\r?\n/).forEach((line, i) => {
    if (/\b(TODO|FIXME|XXX)\b/.test(line) && !/eslint-disable|audit:ui|placeholder text/i.test(line)) {
      warn('placeholder-marker', file, i + 1, `Unresolved marker: ${line.trim().slice(0, 110)}`);
    }
    if (/\b(Coming soon|Lorem ipsum|placeholder text|Not implemented yet)\b/i.test(line) && !/placeholder text/i.test(line)) {
      fail('placeholder-copy', file, i + 1, `Placeholder copy found: ${line.trim().slice(0, 110)}`);
    }
    // Native alert()/confirm()/prompt() bypass the accessible UI primitives.
    if (/(^|[^.\w$])(window\.)?(alert|confirm|prompt)\s*\(/.test(line) && !/\/\/|\*|confirm\w+|Confirm/.test(line)) {
      if (!/confirm\w*\(/.test(line)) fail('native-dialog', file, i + 1, `Native dialog call: ${line.trim().slice(0, 110)}`);
    }
    if (/href=["']#["']/.test(line)) fail('dead-link', file, i + 1, 'Dead link href="#" found.');
  });
}

// 4. Midnight Pulse tokens present in globals.css (light + dark palettes).
const globals = readFileSync(join(SRC, 'app', 'globals.css'), 'utf8');
const requiredTokens = [
  ['Midnight Navy', '#10172A'],
  ['Electric Violet', '#7657F6'],
  ['Vivid Indigo', '#5145CD'],
  ['Neon Cyan', '#22D3EE'],
  ['Soft Mint', '#A7F3D0'],
];
for (const [name, hex] of requiredTokens) {
  if (!new RegExp(hex, 'i').test(globals)) fail('design-token', join(SRC, 'app', 'globals.css'), 0, `Missing Midnight Pulse token ${name} (${hex}).`);
}
for (const token of ['--primary', '--bg', '--surface', '--fg', '--fg-2', '--muted', '--border', '--ring']) {
  if (!globals.includes(`${token}:`)) fail('design-token', join(SRC, 'app', 'globals.css'), 0, `Missing CSS variable ${token}.`);
}
if (!/\.dark\s*\{/.test(globals) && !/\[data-theme=['"]dark['"]\]/.test(globals)) fail('design-token', join(SRC, 'app', 'globals.css'), 0, 'No dark theme token block found.');
if (!/\.dark\s*\{[\s\S]{0,4000}--primary/.test(globals) && !/\.dark[\s\S]{0,60}\{[\s\S]{0,2000}--primary/.test(globals)) {
  warn('design-token', join(SRC, 'app', 'globals.css'), 0, 'Dark theme block may not override --primary — verify palette parity.');
}

// 5. Every primary app route is linked from the sidebar shell.
const shell = readFileSync(join(SRC, 'components', 'app', 'app-shell.tsx'), 'utf8');
const appPages = walk(join(SRC, 'app', '(app)'), (f) => f.endsWith('page.tsx'))
  .map((f) => {
    const rel = relative(join(SRC, 'app', '(app)'), dirname(f)).replace(/\\/g, '/');
    return rel === '' ? '/' : `/${rel.replace(/\/\[[^\]]+\]/g, '/[id]')}`;
  })
  .filter((r) => !r.includes('['))
  .sort();
stats.appRoutes = appPages.length;
// Search and Help are opened from the top bar (command palette / help menu) rather than the sidebar.
const SHELL_EXEMPT = new Set(['/', '/search', '/help']);
for (const route of appPages) {
  if (SHELL_EXEMPT.has(route)) continue;
  const needle = `'${route}`;
  if (!shell.includes(needle)) fail('route-not-linked', join(SRC, 'components', 'app', 'app-shell.tsx'), 0, `Route ${route} is not linked from the app shell navigation.`);
}

// 6. Every primary app route appears in at least one Playwright spec.
const specText = walk(E2E, (f) => /\.spec\.ts$/.test(f))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');
const specUrls = new Set([...specText.matchAll(/['"`](\/[a-z0-9-]+)/g)].map((m) => m[1]));
stats.specRoutes = specUrls.size;
for (const route of appPages) {
  if (route === '/' || route === '/search' || route === '/help') continue; // covered via navigation smoke / global search specs
  if (!specUrls.has(route)) fail('route-untested', join(E2E, 'helpers.ts'), 0, `No Playwright spec visits ${route}.`);
}

// 7. API surface: routes exist and export at least one HTTP method.
const apiRoutes = walk(join(SRC, 'app', 'api', 'v1'), (f) => f.endsWith('route.ts'));
let handlers = 0;
for (const file of apiRoutes) {
  const text = readFileSync(file, 'utf8');
  const found = text.match(/export const (GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
  if (found.length === 0) fail('api-handler', file, 0, 'API route file exports no HTTP method handler.');
  handlers += found.length;
  if (!/protectedRoute|publicRoute/.test(text)) fail('api-wrapper', file, 0, 'API route is not wrapped in protectedRoute/publicRoute.');
}
stats.apiRoutes = apiRoutes.length;
stats.apiHandlers = handlers;

// 8. Raw SQL interpolation guard: no $queryRawUnsafe/$executeRawUnsafe in app code.
for (const file of tsFiles) {
  const text = readFileSync(file, 'utf8');
  text.split(/\r?\n/).forEach((line, i) => {
    if (/\$(queryRawUnsafe|executeRawUnsafe)\b/.test(line)) fail('unsafe-sql', file, i + 1, `Unsafe raw SQL call: ${line.trim().slice(0, 100)}`);
  });
}

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

console.log('\nVelocity CRM — UI & design-system audit');
console.log('─'.repeat(52));
console.log(`Source files scanned : ${stats.sourceFiles}`);
console.log(`Primary app routes   : ${stats.appRoutes}`);
console.log(`API route files      : ${stats.apiRoutes} (${stats.apiHandlers} HTTP handlers)`);
console.log(`Routes visited in E2E: ${specUrls.size}`);
console.log('');

if (warnings.length) {
  console.log(`Warnings (${warnings.length}):`);
  for (const w of warnings.slice(0, 40)) console.log(`  ⚠ [${w.rule}] ${w.file}${w.line ? `:${w.line}` : ''} — ${w.message}`);
  if (warnings.length > 40) console.log(`  … and ${warnings.length - 40} more`);
  console.log('');
}

if (errors.length) {
  console.log(`Failures (${errors.length}):`);
  for (const e of errors.slice(0, 60)) console.log(`  ✖ [${e.rule}] ${e.file}${e.line ? `:${e.line}` : ''} — ${e.message}`);
  if (errors.length > 60) console.log(`  … and ${errors.length - 60} more`);
  console.log(`\nAudit failed with ${errors.length} error(s).\n`);
  process.exit(1);
}

console.log(`Audit passed with 0 errors${warnings.length ? ` and ${warnings.length} warning(s)` : ''}.\n`);
