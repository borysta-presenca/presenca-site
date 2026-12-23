#!/usr/bin/env node
/**
 * GEO / LLM Discoverability Sync & Consistency Guard for presenca-site
 *
 * Modes:
 *   node tools/sync-geo.mjs --check   (default in CI: exits 1 if static GEO files drift from HTML/house style)
 *   node tools/sync-geo.mjs --write   (updates payment lines, llms-full.txt date, and sitemap.xml lastmod)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CANONICAL_SITEMAP_ENTRIES = [
  { loc: 'https://presenca.borysta.com/', file: 'index.html' },
  { loc: 'https://presenca.borysta.com/en.html', file: 'en.html' },
  { loc: 'https://presenca.borysta.com/es.html', file: 'es.html' },
  { loc: 'https://presenca.borysta.com/duvidas.html', file: 'duvidas.html' },
  { loc: 'https://presenca.borysta.com/politica-de-privacidade.html', file: 'politica-de-privacidade.html' },
  { loc: 'https://presenca.borysta.com/termos-de-uso.html', file: 'termos-de-uso.html' },
  { loc: 'https://presenca.borysta.com/llms.txt', file: 'llms.txt' },
  { loc: 'https://presenca.borysta.com/llms-full.txt', file: 'llms-full.txt' },
  { loc: 'https://presenca.borysta.com/.well-known/ai-plugin.json', file: '.well-known/ai-plugin.json' },
];

function stripTags(html) {
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

export function extractSiteGeoSource(rootDir) {
  const indexHtml = readFileSync(resolve(rootDir, 'index.html'), 'utf8');
  const duvidasHtml = readFileSync(resolve(rootDir, 'duvidas.html'), 'utf8');

  const payCardMatch = indexHtml.match(/<article[^>]*class="nutzen__pay"[^>]*>[\s\S]*?<p>([\s\S]*?)<\/p>/i);
  const indexPaymentText = payCardMatch ? stripTags(payCardMatch[1]) : '';

  const faqMatches = [...duvidasHtml.matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/gi)];
  const faqItems = faqMatches.map((m) => ({
    question: stripTags(m[1]),
    answer: stripTags(m[2]),
  }));
  const faqPayment = faqItems.find((item) => /como posso pagar/i.test(item.question));

  const jsonLdMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  let orgTaxId = '';
  if (jsonLdMatch) {
    try {
      const parsed = JSON.parse(jsonLdMatch[1]);
      const org = Array.isArray(parsed?.['@graph'])
        ? parsed['@graph'].find((n) => n?.['@type'] === 'Organization')
        : null;
      orgTaxId = org?.taxID || '';
    } catch {
      orgTaxId = '';
    }
  }

  return {
    indexPaymentText,
    faqPaymentAnswer: faqPayment?.answer || '',
    faqItems,
    orgTaxId,
  };
}

function resolveGitLastMod(rootDir, relFile, fallbackDate) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cs', '--', relFile], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch {
    // Fallback when running outside a git worktree (e.g. fixture temp dir)
  }
  return fallbackDate;
}

export function evaluateGeoConsistency({
  rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
} = {}) {
  const errors = [];
  const source = extractSiteGeoSource(rootDir);
  const llmsTxt = readFileSync(resolve(rootDir, 'llms.txt'), 'utf8');
  const llmsFullTxt = readFileSync(resolve(rootDir, 'llms-full.txt'), 'utf8');
  const aiPluginRaw = readFileSync(resolve(rootDir, '.well-known/ai-plugin.json'), 'utf8');
  const sitemapXml = readFileSync(resolve(rootDir, 'sitemap.xml'), 'utf8');

  if (!source.indexPaymentText) {
    errors.push('[GEO] index.html is missing the .nutzen__pay payment methods paragraph.');
  } else {
    const expectedLine = `Formas de pagamento: ${source.indexPaymentText}`;
    if (!llmsTxt.includes(expectedLine)) {
      errors.push(`[GEO] llms.txt payment methods drifted from index.html (expected "${expectedLine}").`);
    }
    if (!llmsFullTxt.includes(expectedLine)) {
      errors.push(`[GEO] llms-full.txt payment methods drifted from index.html (expected "${expectedLine}").`);
    }
  }

  if (source.faqPaymentAnswer && !llmsFullTxt.includes(source.faqPaymentAnswer)) {
    errors.push(`[GEO] llms-full.txt FAQ payment answer drifted from duvidas.html (expected "${source.faqPaymentAnswer}").`);
  }

  if (source.orgTaxId) {
    if (!llmsTxt.includes(source.orgTaxId)) {
      errors.push(`[GEO] llms.txt is missing Organization taxID ${source.orgTaxId} from index.html JSON-LD.`);
    }
    if (!llmsFullTxt.includes(source.orgTaxId)) {
      errors.push(`[GEO] llms-full.txt is missing Organization taxID ${source.orgTaxId} from index.html JSON-LD.`);
    }
  }

  for (const [name, content] of [
    ['llms.txt', llmsTxt],
    ['llms-full.txt', llmsFullTxt],
    ['.well-known/ai-plugin.json', aiPluginRaw],
  ]) {
    if (content.includes('—')) {
      errors.push(`[GEO] ${name} contains a long em dash (U+2014); replace with ":", "·", or "," per house style.`);
    }
  }

  try {
    const parsedPlugin = JSON.parse(aiPluginRaw);
    if (!parsedPlugin?.api?.url || !parsedPlugin.api.url.endsWith('/api/public/openapi.json')) {
      errors.push('[GEO] .well-known/ai-plugin.json must point api.url to /api/public/openapi.json.');
    }
  } catch (err) {
    errors.push(`[GEO] .well-known/ai-plugin.json is not valid JSON (${err instanceof Error ? err.message : String(err)}).`);
  }

  for (const entry of CANONICAL_SITEMAP_ENTRIES) {
    if (!sitemapXml.includes(`<loc>${entry.loc}</loc>`)) {
      errors.push(`[GEO] sitemap.xml is missing canonical URL ${entry.loc}.`);
    }
  }

  if (!/^> Última atualização:\s*\d{4}-\d{2}-\d{2}\b/m.test(llmsFullTxt)) {
    errors.push('[GEO] llms-full.txt must declare "> Última atualização: YYYY-MM-DD".');
  }

  return { ok: errors.length === 0, errors };
}

export function syncGeoArtifacts({
  rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  write = false,
  nowIsoDate = new Date().toISOString().slice(0, 10),
} = {}) {
  const source = extractSiteGeoSource(rootDir);
  const changed = [];

  // 1. Sync llms.txt payment methods line
  const llmsPath = resolve(rootDir, 'llms.txt');
  const llmsBefore = readFileSync(llmsPath, 'utf8');
  let llmsAfter = llmsBefore;
  if (source.indexPaymentText) {
    llmsAfter = llmsAfter.replace(
      /Formas de pagamento:\s*[^\n]+/,
      `Formas de pagamento: ${source.indexPaymentText}`,
    );
  }
  if (llmsAfter !== llmsBefore) {
    changed.push('llms.txt');
    if (write) writeFileSync(llmsPath, llmsAfter, 'utf8');
  }

  // 2. Sync llms-full.txt payment methods, FAQ payment answer, and date
  const llmsFullPath = resolve(rootDir, 'llms-full.txt');
  const llmsFullBefore = readFileSync(llmsFullPath, 'utf8');
  let llmsFullAfter = llmsFullBefore;
  if (source.indexPaymentText) {
    llmsFullAfter = llmsFullAfter.replace(
      /Formas de pagamento:\s*[^\n]+/,
      `Formas de pagamento: ${source.indexPaymentText}`,
    );
  }
  if (source.faqPaymentAnswer) {
    llmsFullAfter = llmsFullAfter.replace(
      /(\*\*Como posso pagar\?\*\*\n\s+)[^\n]+/,
      `$1${source.faqPaymentAnswer}`,
    );
  }
  llmsFullAfter = llmsFullAfter.replace(
    /(^> Última atualização:\s*)\d{4}-\d{2}-\d{2}/m,
    `$1${nowIsoDate}`,
  );
  if (llmsFullAfter !== llmsFullBefore) {
    changed.push('llms-full.txt');
    if (write) writeFileSync(llmsFullPath, llmsFullAfter, 'utf8');
  }

  // 3. Sync sitemap.xml canonical entries & <lastmod>
  const sitemapPath = resolve(rootDir, 'sitemap.xml');
  const sitemapBefore = readFileSync(sitemapPath, 'utf8');
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...CANONICAL_SITEMAP_ENTRIES.map((e) => {
      const lastmod = e.file === 'llms-full.txt' && llmsFullAfter !== llmsFullBefore
        ? nowIsoDate
        : resolveGitLastMod(rootDir, e.file, nowIsoDate);
      return `  <url><loc>${e.loc}</loc><lastmod>${lastmod}</lastmod></url>`;
    }),
    '</urlset>',
    '',
  ];
  const sitemapAfter = lines.join('\n');
  if (sitemapAfter !== sitemapBefore) {
    changed.push('sitemap.xml');
    if (write) writeFileSync(sitemapPath, sitemapAfter, 'utf8');
  }

  const check = evaluateGeoConsistency({ rootDir });
  return { ok: check.ok, errors: check.errors, changed };
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const writeMode = process.argv.includes('--write');
  if (writeMode) {
    const res = syncGeoArtifacts({ write: true });
    if (!res.ok) {
      console.error('❌ GEO sync completed with remaining consistency errors:');
      for (const e of res.errors) console.error(`  - ${e}`);
      process.exit(1);
    }
    console.log(`✅ GEO sync updated: ${res.changed.length > 0 ? res.changed.join(', ') : 'already up to date'}.`);
  } else {
    const res = evaluateGeoConsistency();
    if (!res.ok) {
      console.error('❌ GEO consistency check FAILED:');
      for (const e of res.errors) console.error(`  - ${e}`);
      process.exit(1);
    }
    console.log('✅ GEO consistency check passed.');
  }
}
