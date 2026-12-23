#!/usr/bin/env node
/**
 * Production Readiness, Environment URL Hygiene, CSP & LGPD Gate for presenca-site (presenca.borysta.com)
 *
 * - Runs on every push/PR (`develop`, `homol`, `main`):
 *   1. Always blocks stale corporate data (`56.842.193/0001-85`, `Sala 1104`, `Sala 701`, `60150-161`,
 *      `privacidade@borysta.com`, `suporte@borysta.com`), stale plan prices (`299.00`, `499.00`, `999.00`),
 *      missing official CNPJ (`61.487.538/0001-67`), missing official Eusébio/CE HQ (`Sala 20 Altos`), missing
 *      official contact/DPO (`support@borysta.com`), or accidental naming of "WhatsApp" on landing/FAQ HTML pages.
 *   2. Enforces `/app/#/login` and `/app/#/cadastro` mount paths (never root `/#/login` or `/#/cadastro`
 *      which would collide with the Landing Page at `/`) and forbids inline executable `<script>` tags
 *      so strict `Content-Security-Policy: script-src 'self'` works without `'unsafe-inline'`.
 *   3. Tracks `LGPD-01` (`politica-de-privacidade.html` and `termos-de-uso.html` showing
 *      "Texto em revisão jurídica" or `noindex`) as technical debt warning on `develop` and `homol`,
 *      and HARD-BLOCKS (`exit 1`) any PR or push targeting `main` (or `--enforce-prod`).
 *   4. Enforces strict environment URL isolation:
 *      - Targeting `homol`: blocks any leftover `dev.presenca.borysta.com` URL.
 *      - Targeting `develop`: blocks accidental `staging.presenca.borysta.com` URL.
 *      - Targeting `main` (or `--enforce-prod`): blocks both `dev.presenca.borysta.com` and
 *        `staging.presenca.borysta.com`.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateGeoConsistency } from './sync-geo.mjs';

export const TERMS_DRAFT_NOTICE_TEXT =
  'Minuta em revisão jurídica. Esta versão 3.0 pode receber ajustes.';

export const TERMS_DRAFT_EXCEPTION_UNTIL = '2026-12-14';

const DRAFT_MARKER_RE = /revis[aã]o jur[ií]dica|minuta para revis[aã]o|nota da minuta|n[aã]o publicada/i;

function toIsoDateUtc(input) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date supplied to evaluateSiteReadiness: ${String(input)}`);
  }
  return d.toISOString().slice(0, 10);
}

export function evaluateSiteReadiness({
  rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  baseRef = process.env.GITHUB_BASE_REF || '',
  refName = process.env.GITHUB_REF_NAME || '',
  enforceProd = false,
  now = new Date(),
} = {}) {
  const effectiveTarget = enforceProd ? 'main' : baseRef || refName;
  const isMainTarget = effectiveTarget === 'main';
  const isHomolTarget = effectiveTarget === 'homol';
  const isDevelopTarget = effectiveTarget === 'develop';
  const nowIsoDate = toIsoDateUtc(now);
  const errors = [];
  const warnings = [];

  const read = (relPath) => readFileSync(resolve(rootDir, relPath), 'utf8');

  const indexHtml = read('index.html');
  const enHtml = read('en.html');
  const esHtml = read('es.html');
  const duvidasHtml = read('duvidas.html');
  const llmsTxt = read('llms.txt');
  const llmsFullTxt = read('llms-full.txt');
  const aiPluginJson = read('.well-known/ai-plugin.json');
  const privacyHtml = read('politica-de-privacidade.html');
  const termsHtml = read('termos-de-uso.html');
  const sitemapXml = read('sitemap.xml');

  // 1. Always enforce official corporate data, plans & DPO contact across all branches
  const allCatalogFiles = [
    ['index.html', indexHtml],
    ['en.html', enHtml],
    ['es.html', esHtml],
    ['duvidas.html', duvidasHtml],
    ['llms.txt', llmsTxt],
    ['llms-full.txt', llmsFullTxt],
    ['politica-de-privacidade.html', privacyHtml],
    ['termos-de-uso.html', termsHtml],
  ];

  for (const [name, content] of allCatalogFiles) {
    if (content.includes('56.842.193/0001-85')) {
      errors.push(`[LGPD-02] ${name} still contains legacy CNPJ 56.842.193/0001-85 (expected 61.487.538/0001-67).`);
    }
    if (content.includes('Sala 1104') || content.includes('Sala 701') || content.includes('60150-161')) {
      errors.push(`[LGPD-02] ${name} still contains legacy Fortaleza address (expected Sala 20 Altos, Eusébio/CE).`);
    }
    if (content.includes('privacidade@borysta.com') || content.includes('suporte@borysta.com')) {
      errors.push(`[LGPD-02] ${name} still contains legacy contact email (expected support@borysta.com).`);
    }
    if (!content.includes('61.487.538/0001-67')) {
      errors.push(`[LGPD-02] ${name} is missing official CNPJ 61.487.538/0001-67.`);
    }
    if (!content.includes('support@borysta.com')) {
      errors.push(`[LGPD-02] ${name} must publish DPO/support e-mail support@borysta.com (LGPD Art. 41 §1º).`);
    }
    if (!content.includes('Sala 20 Altos') || !content.includes('Eusébio')) {
      errors.push(`[LGPD-02] ${name} must publish official corporate address Sala 20 Altos, Eusébio/CE (Decreto 7.962/2013 Art. 2º).`);
    }
  }

  for (const stalePrice of ['"299.00"', '"499.00"', '"999.00"']) {
    if (indexHtml.includes(stalePrice)) {
      errors.push(`[LGPD-02] index.html JSON-LD still contains stale offer price ${stalePrice}.`);
    }
  }
  if (indexHtml.includes('"offers"')) {
    for (const expectedPrice of ['"498.00"', '"1498.00"', '"2998.00"']) {
      if (!indexHtml.includes(expectedPrice)) {
        errors.push(`[LGPD-02] index.html JSON-LD offers block is missing official price ${expectedPrice}.`);
      }
    }
  }

  for (const [name, content] of [
    ['index.html', indexHtml],
    ['duvidas.html', duvidasHtml],
    ['llms.txt', llmsTxt],
    ['llms-full.txt', llmsFullTxt],
  ]) {
    if (!content.includes('Pix Automático')) {
      errors.push(`[LGPD-02] ${name} must list Pix Automático among official payment methods.`);
    }
    if (!content.includes('boleto bancário')) {
      errors.push(`[LGPD-02] ${name} must list Pix and boleto bancário as payment methods.`);
    }
  }

  for (const [name, content] of [
    ['llms.txt', llmsTxt],
    ['llms-full.txt', llmsFullTxt],
  ]) {
    for (const stalePlanText of ['R$ 299', 'R$ 499', 'R$ 999', '+R$ 59', '+R$ 79']) {
      if (content.includes(stalePlanText)) {
        errors.push(`[LGPD-02] ${name} still contains stale plan price ${stalePlanText}.`);
      }
    }
  }

  // House rule (README.md): HTML pages do not name "WhatsApp" until Meta approval
  for (const [name, content] of [
    ['index.html', indexHtml],
    ['duvidas.html', duvidasHtml],
  ]) {
    if (/whatsapp/i.test(content)) {
      errors.push(`[BRAND] ${name} mentions "WhatsApp" directly (house rule requires "mensagens" until Meta approval).`);
    }
  }

  // 2. Enforce /app/#/ SPA mount path (no root /#/login or /#/cadastro collision) & strict CSP (no inline JS)
  for (const [name, html] of [
    ['index.html', indexHtml],
    ['en.html', enHtml],
    ['es.html', esHtml],
    ['duvidas.html', duvidasHtml],
    ['politica-de-privacidade.html', privacyHtml],
    ['termos-de-uso.html', termsHtml],
  ]) {
    const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
    for (const tag of scriptTags) {
      const isJsonLd = /type\s*=\s*["']application\/ld\+json["']/i.test(tag);
      const hasExternalSrc = /\bsrc\s*=\s*["'][^"']+["']/i.test(tag);
      if (!isJsonLd && !hasExternalSrc) {
        errors.push(`[CSP] ${name} contains inline executable <script> (${tag}); extract to external JS for script-src 'self'.`);
      }
    }
  }

  for (const [name, content] of [
    ['index.html', indexHtml],
    ['en.html', enHtml],
    ['es.html', esHtml],
    ['duvidas.html', duvidasHtml],
    ['llms-full.txt', llmsFullTxt],
  ]) {
    if (/presenca\.borysta\.com\/#\/(login|cadastro)/.test(content)) {
      errors.push(`[SPA-PATH] ${name} points to root /#/(login|cadastro) instead of /app/#/(login|cadastro).`);
    }
  }

  for (const [name, html] of [
    ['index.html', indexHtml],
    ['en.html', enHtml],
    ['es.html', esHtml],
    ['duvidas.html', duvidasHtml],
  ]) {
    if (/data-dialog|data-login\b|<dialog\b[^>]*class\s*=\s*["'][^"']*login/i.test(html)) {
      errors.push(`[LOGIN-SINGLE] ${name} still contains a duplicate Landing Page login modal/trigger; all "Entrar" links must navigate directly to /app/#/login.`);
    }
  }

  // 3. LGPD-01: Legal pages placeholder, draft markers & noindex check (warning on develop/homol, hard block on main)
  // Temporary time-boxed exception (W3): allows the exact approved draft notice on termos-de-uso.html ONLY
  // until TERMS_DRAFT_EXCEPTION_UNTIL (inclusive). politica-de-privacidade.html remains unconditionally blocked.
  const inspectLegalDraftState = (name, html) => {
    const hasNoIndex = /noindex/i.test(html);
    const textLength = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
    const hasApprovedTermsNotice =
      name === 'termos-de-uso.html' && html.includes(TERMS_DRAFT_NOTICE_TEXT);
    const htmlWithoutApprovedNotice = hasApprovedTermsNotice
      ? html.replace(TERMS_DRAFT_NOTICE_TEXT, '')
      : html;
    const hasDisallowedPlaceholder = DRAFT_MARKER_RE.test(htmlWithoutApprovedNotice);
    const isStubOrDisallowedDraft = hasDisallowedPlaceholder || hasNoIndex || textLength < 1200;
    const isTemporaryTermsExceptionActive =
      hasApprovedTermsNotice && !isStubOrDisallowedDraft && nowIsoDate <= TERMS_DRAFT_EXCEPTION_UNTIL;
    const isTemporaryTermsExceptionExpired =
      hasApprovedTermsNotice && !isStubOrDisallowedDraft && nowIsoDate > TERMS_DRAFT_EXCEPTION_UNTIL;

    return {
      textLength,
      hasApprovedTermsNotice,
      isStubOrDisallowedDraft,
      isTemporaryTermsExceptionActive,
      isTemporaryTermsExceptionExpired,
    };
  };

  const privacyState = inspectLegalDraftState('politica-de-privacidade.html', privacyHtml);
  const termsState = inspectLegalDraftState('termos-de-uso.html', termsHtml);

  for (const [name, html, state] of [
    ['politica-de-privacidade.html', privacyHtml, privacyState],
    ['termos-de-uso.html', termsHtml, termsState],
  ]) {
    if (state.isStubOrDisallowedDraft) {
      const msg = `[LGPD-01] ${name} is still in placeholder/draft/noindex state (textLength=${state.textLength}). Must contain full legal text before merging to main.`;
      if (isMainTarget) {
        errors.push(msg);
      } else {
        warnings.push(msg);
      }
    } else if (state.isTemporaryTermsExceptionActive) {
      warnings.push(
        `[LGPD-01] ${name} carries temporary approved draft notice (allowed until ${TERMS_DRAFT_EXCEPTION_UNTIL}).`,
      );
    } else if (state.isTemporaryTermsExceptionExpired) {
      const msg = `[LGPD-01] ${name} temporary draft notice exception expired on ${TERMS_DRAFT_EXCEPTION_UNTIL}. Remove the draft notice before merging to main.`;
      if (isMainTarget) {
        errors.push(msg);
      } else {
        warnings.push(msg);
      }
    }

    if (/sales@borysta\.com/i.test(html)) {
      errors.push(`[LGPD-02] ${name} must not display commercial e-mail sales@borysta.com in legal page headers (use support@borysta.com only).`);
    }
  }

  if (isMainTarget || (!privacyState.isStubOrDisallowedDraft && !termsState.isStubOrDisallowedDraft)) {
    for (const requiredMarker of [
      'Versão 3.0',
      '27 de novembro de 2026',
      'Conexão com o WhatsApp Business',
      'Meta Platforms, Inc. e Meta Platforms Ireland Limited',
      'Claudio Giovane e Silva Rodrigues',
      '<table>',
    ]) {
      if (!privacyHtml.includes(requiredMarker)) {
        errors.push(`[LGPD-03] politica-de-privacidade.html is missing required Privacy Policy 3.0 content (${requiredMarker}).`);
      }
    }

    for (const requiredTermsMarker of [
      'Versão 3.0',
      '2026-11-v3',
      'Conta WhatsApp do Cliente',
      'Implantação Completa',
      '24 (vinte e quatro) meses',
      'Lei nº 13.787/2018',
      'Resolução CD/ANPD nº 32/2026',
      '5 (cinco) anos',
    ]) {
      if (!termsHtml.includes(requiredTermsMarker)) {
        errors.push(`[LGPD-03] termos-de-uso.html is missing required Terms/DPA/Order 3.0 content (${requiredTermsMarker}).`);
      }
    }

    const privacyHashes = [...privacyHtml.matchAll(/<code>([0-9a-f]{64})<\/code>/gi)].map((m) => m[1].toLowerCase());
    const termsMatch = termsHtml.match(/Termos de Uso[^<]*<\/strong>\s*<code>([0-9a-f]{64})<\/code>/i);
    const dpaMatch = termsHtml.match(/Anexo I \/ DPA[^<]*<\/strong>\s*<code>([0-9a-f]{64})<\/code>/i);
    const privacyHash = privacyHashes[0] || '';
    const termsHash = termsMatch?.[1]?.toLowerCase() || '';
    const dpaHash = dpaMatch?.[1]?.toLowerCase() || '';

    if (!privacyHash || !termsHash || !dpaHash) {
      errors.push('[LGPD-03] Legal pages must publish explicit 64-hex SHA-256 digests for Política, Termos, and DPA.');
    } else if (new Set([privacyHash, termsHash, dpaHash]).size !== 3) {
      errors.push('[LGPD-03] Política, Termos, and DPA must each have a distinct per-document SHA-256 hash.');
    }
  }

  if (isMainTarget) {
    if (!sitemapXml.includes('politica-de-privacidade.html') || !sitemapXml.includes('termos-de-uso.html')) {
      errors.push('[LGPD-01] sitemap.xml must list politica-de-privacidade.html and termos-de-uso.html before merging to main.');
    }
  }

  // 4. Environment URL isolation (develop vs homol vs main)
  const urlBearingFiles = [
    ['index.html', indexHtml],
    ['en.html', enHtml],
    ['es.html', esHtml],
    ['duvidas.html', duvidasHtml],
    ['llms.txt', llmsTxt],
    ['llms-full.txt', llmsFullTxt],
    ['.well-known/ai-plugin.json', aiPluginJson],
  ];

  for (const [name, content] of urlBearingFiles) {
    const hasDevUrl = content.includes('dev.presenca.borysta.com');
    const hasStagingUrl = content.includes('staging.presenca.borysta.com');

    if (isMainTarget && (hasDevUrl || hasStagingUrl)) {
      errors.push(`[PROD-URL] ${name} points to non-production host (dev./staging.presenca.borysta.com). Replace with production app URL before merging to main.`);
    } else if (isHomolTarget && hasDevUrl) {
      errors.push(`[ENV-URL] ${name} still points to dev.presenca.borysta.com when targeting homol (expected staging.presenca.borysta.com).`);
    } else if (isDevelopTarget && hasStagingUrl) {
      errors.push(`[ENV-URL] ${name} points to staging.presenca.borysta.com when targeting develop (expected dev.presenca.borysta.com).`);
    } else if (hasDevUrl || hasStagingUrl) {
      warnings.push(`[PROD-URL] ${name} points to non-production host (expected on develop/homol; blocked on main).`);
    }
  }

  const geoConsistency = evaluateGeoConsistency({ rootDir });
  for (const geoErr of geoConsistency.errors) {
    errors.push(geoErr);
  }

  return { ok: errors.length === 0, isMainTarget, isHomolTarget, errors, warnings };
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const enforceProd = process.argv.includes('--enforce-prod');
  const result = evaluateSiteReadiness({ enforceProd });

  for (const w of result.warnings) {
    console.warn(`WARN: ${w}`);
  }
  if (!result.ok) {
    console.error('\n❌ presenca-site Production Readiness / LGPD Gate FAILED:');
    for (const e of result.errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }
  const modeLabel = result.isMainTarget ? 'main/production' : result.isHomolTarget ? 'homol/staging' : 'develop';
  console.log(`✅ presenca-site gate passed (mode=${modeLabel}, warnings=${result.warnings.length}).`);
}
