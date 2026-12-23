import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluateSiteReadiness,
  TERMS_DRAFT_EXCEPTION_UNTIL,
  TERMS_DRAFT_NOTICE_TEXT,
} from './check-prod-readiness.mjs';
import { evaluateGeoConsistency, syncGeoArtifacts } from './sync-geo.mjs';

const WITHIN_DRAFT_WINDOW = new Date('2026-12-10T12:00:00Z');
const ON_DRAFT_DEADLINE = new Date(`${TERMS_DRAFT_EXCEPTION_UNTIL}T23:59:59Z`);
const AFTER_DRAFT_DEADLINE = new Date('2026-12-15T00:00:00Z');

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function copyFixtureSite(tmp, targetHost = 'dev.presenca.borysta.com') {
  mkdirSync(join(tmp, '.well-known'), { recursive: true });
  for (const f of [
    'index.html',
    'en.html',
    'es.html',
    'duvidas.html',
    'llms.txt',
    'llms-full.txt',
    '.well-known/ai-plugin.json',
    'politica-de-privacidade.html',
    'termos-de-uso.html',
    'sitemap.xml',
  ]) {
    let content = readFileSync(join(repoRoot, f), 'utf8');
    if (['index.html', 'en.html', 'es.html', 'duvidas.html', 'llms-full.txt', '.well-known/ai-plugin.json'].includes(f)) {
      content = content.replace(
        /https:\/\/(?:dev\.|staging\.)?presenca\.borysta\.com(?=\/(?:app|api\/public\/openapi\.json))/g,
        `https://${targetHost}`,
      );
    }
    writeFileSync(join(tmp, f), content, 'utf8');
  }
}

// The published Terms are final since 2026-12-23 and carry no draft notice. The time-boxed W3 exception stays in
// the gate, so its tests put the approved notice back into the fixture copy.
function addTermsDraftNotice(tmp) {
  const path = join(tmp, 'termos-de-uso.html');
  const html = readFileSync(path, 'utf8');
  const heading = '<h1>Termos de Uso e Contrato de Tratamento de Dados</h1>';
  assert.ok(html.includes(heading), 'fixture Terms page must keep its main heading');
  writeFileSync(path, html.replace(heading, `<p class="legal__lead">${TERMS_DRAFT_NOTICE_TEXT}</p>\n${heading}`), 'utf8');
}

test('passes on develop with final V3.0 legal pages published (no legal draft warning) when corporate data, CSP, and /app/ paths are valid', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'presenca-site-dev-'));
  try {
    copyFixtureSite(tmp, 'dev.presenca.borysta.com');
    const res = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'develop',
      refName: 'feature/test',
      enforceProd: false,
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(res.ok, true, `Expected develop gate to pass, got errors: ${res.errors.join('; ')}`);
    assert.equal(res.isMainTarget, false);
    const lgpd01Warnings = res.warnings.filter((w) => w.includes('[LGPD-01]'));
    assert.equal(lgpd01Warnings.length, 0, 'final Terms must not raise a legal draft warning');
    assert.equal(res.warnings.filter((w) => w.includes('politica-de-privacidade.html')).length, 0);
    assert.ok(res.warnings.some((w) => w.includes('[PROD-URL] index.html')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('blocks merge to homol if any dev.presenca.borysta.com URL remains and passes once updated to staging', () => {
  const tmpDev = mkdtempSync(join(tmpdir(), 'presenca-site-homol-blocked-'));
  const tmpStaging = mkdtempSync(join(tmpdir(), 'presenca-site-homol-clean-'));
  try {
    copyFixtureSite(tmpDev, 'dev.presenca.borysta.com');
    const blocked = evaluateSiteReadiness({ rootDir: tmpDev, baseRef: 'homol', refName: 'develop', enforceProd: false });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.isHomolTarget, true);
    assert.ok(blocked.errors.some((e) => e.includes('[ENV-URL] index.html')));

    copyFixtureSite(tmpStaging, 'staging.presenca.borysta.com');
    const cleanHomol = evaluateSiteReadiness({ rootDir: tmpStaging, baseRef: 'homol', refName: 'homol' });
    assert.equal(cleanHomol.ok, true, `Expected clean homol to pass, got: ${cleanHomol.errors.join('; ')}`);
  } finally {
    rmSync(tmpDev, { recursive: true, force: true });
    rmSync(tmpStaging, { recursive: true, force: true });
  }
});

test('allows main target once URLs are prod (zero LGPD-01/02 errors), and hard-blocks placeholder/noindex or dev/staging URLs on main', () => {
  const stagingTmp = mkdtempSync(join(tmpdir(), 'presenca-site-staging-blocked-'));
  try {
    copyFixtureSite(stagingTmp, 'staging.presenca.borysta.com');
    const stagingMainRes = evaluateSiteReadiness({
      rootDir: stagingTmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: false,
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(stagingMainRes.ok, false);
    assert.equal(stagingMainRes.isMainTarget, true);
    assert.equal(stagingMainRes.errors.filter((e) => e.includes('[LGPD-01]') || e.includes('[LGPD-02]')).length, 0);
    assert.ok(stagingMainRes.errors.some((e) => e.includes('[PROD-URL] index.html')));
  } finally {
    rmSync(stagingTmp, { recursive: true, force: true });
  }

  const cleanProdTmp = mkdtempSync(join(tmpdir(), 'presenca-site-prod-clean-'));
  try {
    copyFixtureSite(cleanProdTmp, 'presenca.borysta.com');
    const cleanProd = evaluateSiteReadiness({
      rootDir: cleanProdTmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: true,
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(cleanProd.ok, true, `Expected clean prod target to pass, got: ${cleanProd.errors.join('; ')}`);
  } finally {
    rmSync(cleanProdTmp, { recursive: true, force: true });
  }

  const draftTmp = mkdtempSync(join(tmpdir(), 'presenca-site-lgpd-draft-'));
  try {
    copyFixtureSite(draftTmp, 'presenca.borysta.com');
    const draftStub = '<html><head><meta name="robots" content="noindex"></head><body><p>Texto em revisão jurídica · CNPJ 61.487.538/0001-67 · Sala 20 Altos, Eusébio/CE · support@borysta.com</p></body></html>';
    writeFileSync(join(draftTmp, 'politica-de-privacidade.html'), draftStub, 'utf8');
    writeFileSync(join(draftTmp, 'termos-de-uso.html'), draftStub, 'utf8');

    const devRes = evaluateSiteReadiness({ rootDir: draftTmp, baseRef: 'develop', refName: 'feature/draft' });
    assert.equal(devRes.ok, true);
    assert.ok(devRes.warnings.some((w) => w.includes('[LGPD-01] politica-de-privacidade.html')));
    assert.ok(devRes.warnings.some((w) => w.includes('[LGPD-01] termos-de-uso.html')));

    const mainRes = evaluateSiteReadiness({ rootDir: draftTmp, baseRef: 'main', refName: 'homol' });
    assert.equal(mainRes.ok, false);
    assert.ok(mainRes.errors.some((e) => e.includes('[LGPD-01] politica-de-privacidade.html')));
    assert.ok(mainRes.errors.some((e) => e.includes('[LGPD-01] termos-de-uso.html')));
  } finally {
    rmSync(draftTmp, { recursive: true, force: true });
  }
});

test('blocks stale CNPJ, stale Fortaleza address, legacy DPO e-mail, stale plan prices, inline executable scripts, or root /#/login collision on any branch', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'presenca-site-gate-'));
  try {
    copyFixtureSite(tmp);
    writeFileSync(join(tmp, 'llms.txt'), 'CNPJ 56.842.193/0001-85 Sala 701 CEP 60150-161 privacidade@borysta.com R$ 299/mês', 'utf8');
    const htmlWithInline = readFileSync(join(tmp, 'index.html'), 'utf8')
      .replace('<script src="assets/init.js"></script>', '<script>alert(1)</script>')
      .replace('https://dev.presenca.borysta.com/app/#/login', 'https://dev.presenca.borysta.com/#/login')
      .replace('</body>', '<dialog class="login" data-dialog></dialog></body>');
    writeFileSync(join(tmp, 'index.html'), htmlWithInline, 'utf8');

    const res = evaluateSiteReadiness({ rootDir: tmp, baseRef: 'develop', refName: 'feature/broken' });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('56.842.193/0001-85')));
    assert.ok(res.errors.some((e) => e.includes('legacy Fortaleza address')));
    assert.ok(res.errors.some((e) => e.includes('legacy contact email')));
    assert.ok(res.errors.some((e) => e.includes('R$ 299')));
    assert.ok(res.errors.some((e) => e.includes('[CSP] index.html')));
    assert.ok(res.errors.some((e) => e.includes('[SPA-PATH] index.html')));
    assert.ok(res.errors.some((e) => e.includes('[LOGIN-SINGLE] index.html')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('validates JSON-LD in index.html, CSP init.js hash bridge, and referral sanitizer in assets/site.js', () => {
  const indexHtml = readFileSync(join(repoRoot, 'index.html'), 'utf8');
  const match = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'index.html must include JSON-LD structured data');
  const parsed = JSON.parse(match[1]);
  const org = parsed['@graph'].find((n) => n['@type'] === 'Organization');
  assert.equal(org.taxID, '61.487.538/0001-67');
  assert.match(org.address.streetAddress, /Sala 20 Altos/);
  assert.equal(org.address.addressLocality, 'Eusébio');
  assert.equal(org.address.postalCode, '61768-680');
  assert.ok(Array.isArray(org.sameAs) && org.sameAs.includes('https://borysta.com'));

  const initJs = readFileSync(join(repoRoot, 'assets/init.js'), 'utf8');
  assert.ok(initJs.includes("classList.add('js')"));
  assert.ok(initJs.includes("window.location.replace('/app/'"));

  const siteJs = readFileSync(join(repoRoot, 'assets/site.js'), 'utf8');
  assert.ok(siteJs.includes('presenca.referral.v1'));
  assert.ok(siteJs.includes("searchParams.set('email', mail)"), 'site.js must forward optional email to assisted onboarding');
  assert.ok(!siteJs.includes('document.cookie'), 'site.js must never set or read cookies');

  const duvidasHtml = readFileSync(join(repoRoot, 'duvidas.html'), 'utf8');
  assert.ok(indexHtml.includes('Solicitar acesso'), 'index.html CTAs must display Solicitar acesso');
  assert.ok(indexHtml.includes('Solicite o acesso da sua clínica'), 'index.html hero form must display assisted access title');
  assert.ok(duvidasHtml.includes('Solicitar acesso'), 'duvidas.html CTAs must display Solicitar acesso');
  assert.ok(!indexHtml.includes('>Criar conta<'), 'index.html must not keep self-service Criar conta CTA');
  assert.ok(!duvidasHtml.includes('>Criar conta<'), 'duvidas.html must not keep self-service Criar conta CTA');

  assert.ok(indexHtml.includes('<h3>Quem precisa voltar, volta.</h3>'), 'Recall tab title must match Anna report');
  assert.ok(indexHtml.includes('src="assets/img/tela/recall.webp" width="1800" height="1125"'), 'Recall screenshot must declare 1800x1125');
  const siteCss = readFileSync(join(repoRoot, 'assets/site.css'), 'utf8');
  assert.match(siteCss, /\.feat__note\s*\{[^}]*font-size:\s*14px;/, '.feat__note must respect 14px minimum font-size');
  const legalCss = readFileSync(join(repoRoot, 'assets/legal.css'), 'utf8');
  assert.match(
    legalCss,
    /\.legal__meta code,\s*\.legal__lead code\s*\{[^}]*word-break:\s*break-all;/,
    'legal hash <code> elements must wrap on narrow mobile viewports',
  );
});

test('enforces Legal V3.0 content (Privacy Policy 3.0 + Terms/DPA/Order 3.0), clean legal headers (no sales@), and distinct per-document SHA-256 hashes', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'presenca-site-legal-v3-'));
  try {
    copyFixtureSite(tmp, 'presenca.borysta.com');
    const clean = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: true,
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(clean.ok, true, `Expected clean prod legal V3 to pass, got: ${clean.errors.join('; ')}`);

    const termsContent = readFileSync(join(tmp, 'termos-de-uso.html'), 'utf8');
    assert.ok(!termsContent.includes(TERMS_DRAFT_NOTICE_TEXT), 'published Terms are final and carry no draft notice');
    assert.ok(termsContent.includes('<h2>Anexo I: Contrato de Tratamento de Dados Pessoais (DPA)</h2>'));
    assert.ok(termsContent.includes('eef2ec0c36d44207e8073281a603a06f71e7ac323e7d8640a3de9e672576bdbe'));
    assert.ok(termsContent.includes('9f3951fb183a404d8c4611508158a8f7225f45c2393463dd626078502a7dbba3'));
    assert.ok(!/noindex/i.test(termsContent), 'termos-de-uso.html must keep noindex off');
    const privacyContent = readFileSync(join(tmp, 'politica-de-privacidade.html'), 'utf8');
    assert.ok(!privacyContent.includes('—'), 'politica-de-privacidade.html must not contain em dashes');

    // Adding sales@ to a legal page must fail
    const withSales = readFileSync(join(tmp, 'politica-de-privacidade.html'), 'utf8').replace(
      'support@borysta.com</a>',
      'support@borysta.com</a> · sales@borysta.com',
    );
    writeFileSync(join(tmp, 'politica-de-privacidade.html'), withSales, 'utf8');
    const salesBlocked = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'develop',
      refName: 'feature/test',
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(salesBlocked.ok, false);
    assert.ok(salesBlocked.errors.some((e) => e.includes('sales@borysta.com')));

    // Sharing identical SHA-256 between Termos and Política must fail (LGPD-03 must stay active during Terms draft window)
    copyFixtureSite(tmp, 'presenca.borysta.com');
    const sameHash = 'a'.repeat(64);
    writeFileSync(
      join(tmp, 'politica-de-privacidade.html'),
      readFileSync(join(tmp, 'politica-de-privacidade.html'), 'utf8').replace(/<code>[0-9a-f]{64}<\/code>/i, `<code>${sameHash}</code>`),
      'utf8',
    );
    writeFileSync(
      join(tmp, 'termos-de-uso.html'),
      readFileSync(join(tmp, 'termos-de-uso.html'), 'utf8').replace(/<code>[0-9a-f]{64}<\/code>/i, `<code>${sameHash}</code>`),
      'utf8',
    );
    const dupHashBlocked = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'develop',
      refName: 'feature/test',
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(dupHashBlocked.ok, false);
    assert.ok(dupHashBlocked.errors.some((e) => e.includes('distinct per-document SHA-256')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('enforces LGPD-02 payment methods (Pix Automático + boleto bancário) across index, duvidas, llms.txt, and llms-full.txt', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'presenca-site-pix-auto-'));
  try {
    copyFixtureSite(tmp, 'dev.presenca.borysta.com');
    const withoutPixAuto = readFileSync(join(tmp, 'index.html'), 'utf8').replace('Pix Automático, ', '');
    writeFileSync(join(tmp, 'index.html'), withoutPixAuto, 'utf8');
    const missingPixAuto = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'develop',
      refName: 'feature/test',
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(missingPixAuto.ok, false);
    assert.ok(missingPixAuto.errors.some((e) => e.includes('[LGPD-02] index.html') && e.includes('Pix Automático')));

    copyFixtureSite(tmp, 'dev.presenca.borysta.com');
    const withoutBoleto = readFileSync(join(tmp, 'duvidas.html'), 'utf8').replace('boleto bancário', 'transferência');
    writeFileSync(join(tmp, 'duvidas.html'), withoutBoleto, 'utf8');
    const missingBoleto = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'develop',
      refName: 'feature/test',
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(missingBoleto.ok, false);
    assert.ok(missingBoleto.errors.some((e) => e.includes('[LGPD-02] duvidas.html') && e.includes('boleto bancário')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('W3 LGPD-01 exception allows exact draft notice ONLY on termos-de-uso.html until deadline, blocks after deadline, and always blocks politica-de-privacidade.html or noindex', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'presenca-site-w3-gate-'));
  try {
    // 0. The published final Terms pass main after the deadline, without any legal draft warning
    copyFixtureSite(tmp, 'presenca.borysta.com');
    const finalTerms = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: true,
      now: AFTER_DRAFT_DEADLINE,
    });
    assert.equal(finalTerms.ok, true, `Expected final Terms to pass main after the deadline, got: ${finalTerms.errors.join('; ')}`);
    assert.equal(finalTerms.warnings.filter((w) => w.includes('[LGPD-01]')).length, 0);

    // 1. On deadline day (inclusive): termos-de-uso.html with the approved notice passes main with warning
    addTermsDraftNotice(tmp);
    const onDeadline = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: true,
      now: ON_DRAFT_DEADLINE,
    });
    assert.equal(onDeadline.ok, true, `Expected main gate to pass on deadline day, got: ${onDeadline.errors.join('; ')}`);
    assert.ok(onDeadline.warnings.some((w) => w.includes('temporary approved draft notice')));

    // 2. After deadline: termos-de-uso.html is hard-blocked on main
    const afterDeadline = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: true,
      now: AFTER_DRAFT_DEADLINE,
    });
    assert.equal(afterDeadline.ok, false);
    assert.ok(afterDeadline.errors.some((e) => e.includes('[LGPD-01] termos-de-uso.html') && e.includes('expired')));

    // 3. politica-de-privacidade.html with the exact same notice is ALWAYS blocked on main, even within window
    copyFixtureSite(tmp, 'presenca.borysta.com');
    const privacyWithNotice = readFileSync(join(tmp, 'politica-de-privacidade.html'), 'utf8').replace(
      '<h1>Política de Privacidade</h1>',
      `<p class="legal__lead">${TERMS_DRAFT_NOTICE_TEXT}</p>\n<h1>Política de Privacidade</h1>`,
    );
    writeFileSync(join(tmp, 'politica-de-privacidade.html'), privacyWithNotice, 'utf8');
    const privacyBlocked = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: true,
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(privacyBlocked.ok, false);
    assert.ok(privacyBlocked.errors.some((e) => e.includes('[LGPD-01] politica-de-privacidade.html')));

    // 4. termos-de-uso.html with noindex or an additional unauthorized draft marker is ALWAYS blocked on main
    copyFixtureSite(tmp, 'presenca.borysta.com');
    const termsWithNoIndex = readFileSync(join(tmp, 'termos-de-uso.html'), 'utf8').replace(
      '<meta name="viewport"',
      '<meta name="robots" content="noindex">\n<meta name="viewport"',
    );
    writeFileSync(join(tmp, 'termos-de-uso.html'), termsWithNoIndex, 'utf8');
    const noIndexBlocked = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: true,
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(noIndexBlocked.ok, false);
    assert.ok(noIndexBlocked.errors.some((e) => e.includes('[LGPD-01] termos-de-uso.html')));

    copyFixtureSite(tmp, 'presenca.borysta.com');
    const termsWithExtraPlaceholder = readFileSync(join(tmp, 'termos-de-uso.html'), 'utf8').replace(
      '<h2>Termos de Uso (Versão 3.0)</h2>',
      '<h2>Termos de Uso (Versão 3.0) — Texto em revisão jurídica</h2>',
    );
    writeFileSync(join(tmp, 'termos-de-uso.html'), termsWithExtraPlaceholder, 'utf8');
    const extraPlaceholderBlocked = evaluateSiteReadiness({
      rootDir: tmp,
      baseRef: 'main',
      refName: 'homol',
      enforceProd: true,
      now: WITHIN_DRAFT_WINDOW,
    });
    assert.equal(extraPlaceholderBlocked.ok, false);
    assert.ok(extraPlaceholderBlocked.errors.some((e) => e.includes('[LGPD-01] termos-de-uso.html')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('GEO sync & consistency guard detects payment drift, em dashes in ai-plugin.json, and repairs drift with syncGeoArtifacts', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'presenca-site-geo-sync-'));
  try {
    copyFixtureSite(tmp, 'dev.presenca.borysta.com');
    const initial = evaluateGeoConsistency({ rootDir: tmp });
    assert.equal(initial.ok, true, `Expected clean GEO consistency, got: ${initial.errors.join('; ')}`);

    // 1. Introduce payment drift in llms.txt + em dash in ai-plugin.json
    writeFileSync(
      join(tmp, 'llms.txt'),
      readFileSync(join(tmp, 'llms.txt'), 'utf8').replace('Pix Automático, Pix e boleto bancário.', 'Pix apenas.'),
      'utf8',
    );
    writeFileSync(
      join(tmp, '.well-known/ai-plugin.json'),
      readFileSync(join(tmp, '.well-known/ai-plugin.json'), 'utf8').replace('Presença:', 'Presença —'),
      'utf8',
    );

    const drifted = evaluateGeoConsistency({ rootDir: tmp });
    assert.equal(drifted.ok, false);
    assert.ok(drifted.errors.some((e) => e.includes('[GEO] llms.txt payment methods drifted')));
    assert.ok(drifted.errors.some((e) => e.includes('[GEO] .well-known/ai-plugin.json contains a long em dash')));

    // 2. Clean ai-plugin.json em dash and run syncGeoArtifacts({ write: true }) to auto-repair llms.txt/llms-full.txt/sitemap.xml
    writeFileSync(
      join(tmp, '.well-known/ai-plugin.json'),
      readFileSync(join(tmp, '.well-known/ai-plugin.json'), 'utf8').replace('Presença —', 'Presença:'),
      'utf8',
    );
    const synced = syncGeoArtifacts({ rootDir: tmp, write: true, nowIsoDate: '2026-12-07' });
    assert.equal(synced.ok, true, `Expected syncGeoArtifacts to repair drift, got: ${synced.errors.join('; ')}`);
    assert.ok(synced.changed.includes('llms.txt'));
    assert.ok(readFileSync(join(tmp, 'llms-full.txt'), 'utf8').includes('> Última atualização: 2026-12-07'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
