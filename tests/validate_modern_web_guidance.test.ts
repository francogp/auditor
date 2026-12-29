/**
 * tests/validate_modern_web_guidance.test.ts
 *
 * RED-GREEN unit and real runtime canary tests for ValidateModernWebGuidanceAuditor.
 */

import * as childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { partitionSetupPhaseResults } from '../src/cli/audit_full.ts';
import { getPermissionsForTask } from '../src/cli/auditTaskFactory.ts';
import { resetAuditConfig } from '../src/core/auditConfig.ts';
import type { StandardAuditResult } from '../src/core/auditContract.ts';
import { validateAuditorConstruction } from '../src/core/auditorContractConformance.ts';
import {
  ValidateModernWebGuidanceAuditor,
  discoverModernWebGuidancePlugin,
  parseBaselineMaturityFromMarkdown,
  resolveGuideBaselineMaturity,
  MIN_MODERN_WEB_GUIDANCE_VERSION,
  buildNpmExecArgs,
  collectNpxCacheRoots,
  findCachedNpxCli,
  selectWindowsBinaryCandidate,
  type CachedNpxCliMatch,
  type BaselineMaturity
} from '../src/suites/architecture/validate_modern_web_guidance.ts';

const AUDIT_CONFIG_MODULE_PATH = pathToFileURL(
  path.resolve(import.meta.dirname, '../src/core/auditConfig.ts')
).href;
const AUDITOR_SUITE_PATH = path.resolve(
  import.meta.dirname,
  '../src/suites/architecture/validate_modern_web_guidance.ts'
);

interface StagedPluginOptions {
  readonly version?: string;
  readonly brokenCli?: boolean;
  readonly skillOnly?: boolean;
}

function writeProjectConfig(
  projectRoot: string,
  options: {
    readonly webRoots?: readonly string[];
    readonly enabled?: boolean;
    readonly exemptRules?: readonly string[];
    readonly exemptFiles?: readonly string[];
  } = {}
): void {
  const webRoots = options.webRoots ?? ['src/components'];
  const enabled = options.enabled ?? true;
  const exemptRules = JSON.stringify(options.exemptRules ?? ['js/structured-clone']);
  const exemptFiles = JSON.stringify(options.exemptFiles ?? []);
  fs.mkdirSync(path.join(projectRoot, '.auditor'), { recursive: true });
  fs.writeFileSync(
    path.join(projectRoot, '.auditor', 'audit.config.ts'),
    [
      `import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';`,
      'export default defineAuditConfig({',
      "  name: 'mwg-test-app',",
      '  paths: {',
      "    srcRoots: ['src'],",
      `    componentsRoots: ${JSON.stringify(webRoots)},`,
      '    viewsRoots: [],',
      '    stylesRoots: [],',
      '    composablesRoots: [],',
      '    logicRoots: [],',
      '    demoRoots: []',
      '  },',
      "  persistence: { engine: 'none', schemaQualified: false },",
      '  styles: { zLayersEnabled: false },',
      '  modernWebGuidance: {',
      `    enabled: ${enabled},`,
      `    exemptRules: ${exemptRules},`,
      `    exemptFiles: ${exemptFiles},`,
      '    maxFiles: 5000',
      '  }',
      '});',
      ''
    ].join('\n'),
    'utf8'
  );
}

function stageSelfContainedPlugin(pluginRoot: string, options: StagedPluginOptions = {}): void {
  const skillDir = path.join(pluginRoot, 'skills', 'modern-web-guidance');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Modern Web Guidance\n', 'utf8');

  if (options.skillOnly) {
    return;
  }

  fs.writeFileSync(
    path.join(pluginRoot, 'plugin.json'),
    JSON.stringify({ name: 'modern-web-guidance-plugin', version: options.version ?? '1.0.4' }),
    'utf8'
  );

  const genDir = path.join(skillDir, 'gen');
  const guidesJsDir = path.join(skillDir, 'guides', 'js');
  const guidesCssDir = path.join(skillDir, 'guides', 'css');
  const guidesVisualDir = path.join(skillDir, 'guides', 'visual-design');
  fs.mkdirSync(genDir, { recursive: true });
  fs.mkdirSync(guidesJsDir, { recursive: true });
  fs.mkdirSync(guidesCssDir, { recursive: true });
  fs.mkdirSync(guidesVisualDir, { recursive: true });

  fs.writeFileSync(
    path.join(genDir, 'guides.json'),
    JSON.stringify([
      { id: 'js', category: 'js' },
      { id: 'animate-to-intrinsic-sizes', category: 'css' },
      { id: 'dark-mode', category: 'visual-design' }
    ]),
    'utf8'
  );

  fs.writeFileSync(
    path.join(guidesJsDir, 'js.md'),
    '# JavaScript\n\nBaseline status for Events: Widely available. It has been Baseline since 2020-01-01.\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(guidesCssDir, 'animate-to-intrinsic-sizes.md'),
    '# Animate to Intrinsic Sizes\n\nBrowser support for interpolate-size: Limited availability.\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(guidesVisualDir, 'dark-mode.md'),
    '# Dark Mode\n\nBaseline status for light-dark(): Newly available. It has been Baseline since 2024-05-01.\n',
    'utf8'
  );

  const cliSource = options.brokenCli
    ? 'console.error("broken cli"); process.exit(2);\n'
    : [
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        'const args = process.argv.slice(2);',
        'const cmd = args[0];',
        "if (cmd === 'legacy-scan' && args.includes('--help')) {",
        "  console.log('Usage: modern-web-guidance legacy-scan [paths...] --json --max-files <count>');",
        '  process.exit(0);',
        '}',
        "if (cmd === 'retrieve') {",
        '  const id = args[1] ?? "";',
        "  if (id === 'js') console.log('Baseline status for Events: Widely available.');",
        "  else if (id === 'dark-mode') console.log('Baseline status for light-dark(): Newly available.');",
        "  else console.log('Browser support for feature: Limited availability.');",
        '  process.exit(0);',
        '}',
        "if (cmd === 'legacy-scan') {",
        "  const roots = args.slice(1).filter((a) => !a.startsWith('-'));",
        '  const byGuide = new Map();',
        '  const pushFinding = (guideId, ruleId, finding) => {',
        '    if (!byGuide.has(guideId)) byGuide.set(guideId, new Map());',
        '    const rulesMap = byGuide.get(guideId);',
        '    if (!rulesMap.has(ruleId)) rulesMap.set(ruleId, []);',
        '    rulesMap.get(ruleId).push(finding);',
        '  };',
        '  const scanFile = (full) => {',
        "    const text = fs.readFileSync(full, 'utf8');",
        "    if (text.includes('document.createEvent(')) {",
        "      pushFinding('js', 'js/create-event', {",
        '        file: full,',
        '        line: 1,',
        "        message: 'Replace document.createEvent() with new Event().'",
        '      });',
        '    }',
        "    if (text.includes('max-height')) {",
        "      pushFinding('animate-to-intrinsic-sizes', 'animate-to-intrinsic-sizes', {",
        '        file: full,',
        '        line: 1,',
        "        message: 'Use interpolate-size: allow-keywords.'",
        '      });',
        '    }',
        "    if (text.includes('prefers-color-scheme')) {",
        "      pushFinding('dark-mode', 'dark-mode', {",
        '        file: full,',
        '        line: 1,',
        "        message: 'Use light-dark() and color-scheme.'",
        '      });',
        '    }',
        '  };',
        '  const walk = (target) => {',
        '    if (!fs.existsSync(target)) return;',
        '    const stat = fs.statSync(target);',
        '    if (stat.isFile()) { scanFile(target); return; }',
        '    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {',
        '      const full = path.join(target, entry.name);',
        '      if (entry.isDirectory()) walk(full);',
        '      else if (entry.isFile()) scanFile(full);',
        '    }',
        '  };',
        '  for (const r of roots) walk(r);',
        '  const guides = Array.from(byGuide.entries()).map(([guideId, rulesMap]) => ({',
        '    guideId,',
        '    rules: Array.from(rulesMap.entries()).map(([ruleId, findings]) => ({',
        '      ruleId,',
        "      verifierRubric: { keepWhen: ['Legacy API usage'], dropWhen: ['Feature-guarded polyfill'] },",
        '      findings',
        '    }))',
        '  }));',
        '  console.log(JSON.stringify({ guides, truncated: false }));',
        '  process.exit(0);',
        '}',
        'process.exit(1);',
        ''
      ].join('\n');

  fs.writeFileSync(path.join(skillDir, 'modern-web.mjs'), cliSource, 'utf8');
}

describe('ValidateModernWebGuidanceAuditor', () => {
  let tempRoot: string;
  let fakeHome: string;
  let prevCi: string | undefined;
  let prevAuditorEnv: string | undefined;
  let prevGithubActions: string | undefined;
  let prevContinuousIntegration: string | undefined;
  let prevSubprocess: string | undefined;

  beforeEach(() => {
    resetAuditConfig();
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-mwg-test-'));
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-mwg-home-'));
    prevCi = process.env.CI;
    prevAuditorEnv = process.env.AUDITOR_ENV;
    prevGithubActions = process.env.GITHUB_ACTIONS;
    prevContinuousIntegration = process.env.CONTINUOUS_INTEGRATION;
    prevSubprocess = process.env.AUDIT_SUBPROCESS;
    delete process.env.CI;
    delete process.env.AUDITOR_ENV;
    delete process.env.GITHUB_ACTIONS;
    delete process.env.CONTINUOUS_INTEGRATION;
    process.env.AUDIT_SUBPROCESS = 'true';
  });

  afterEach(() => {
    resetAuditConfig();
    if (prevCi === undefined) delete process.env.CI;
    else process.env.CI = prevCi;
    if (prevAuditorEnv === undefined) delete process.env.AUDITOR_ENV;
    else process.env.AUDITOR_ENV = prevAuditorEnv;
    if (prevGithubActions === undefined) delete process.env.GITHUB_ACTIONS;
    else process.env.GITHUB_ACTIONS = prevGithubActions;
    if (prevContinuousIntegration === undefined) delete process.env.CONTINUOUS_INTEGRATION;
    else process.env.CONTINUOUS_INTEGRATION = prevContinuousIntegration;
    if (prevSubprocess === undefined) delete process.env.AUDIT_SUBPROCESS;
    else process.env.AUDIT_SUBPROCESS = prevSubprocess;
    fs.rmSync(tempRoot, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  });

  it('satisfies BaseAuditor constructor contracts and metadata', () => {
    writeProjectConfig(tempRoot, { webRoots: [] });
    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    expect(() => validateAuditorConstruction(auditor)).not.toThrow();
    expect(auditor.id).toBe('validate_modern_web_guidance');
    expect(auditor.configKey).toBe('modernWebGuidance.enabled');
    expect(auditor.usesThirdPartyTool).toBe(true);
    expect(auditor.ruleIds).toEqual([
      'modern-web-guidance-setup-check',
      'modern-web-legacy-pattern'
    ]);

    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'index.html'), '<!doctype html>\n', 'utf8');
    resetAuditConfig();
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });
    const webAuditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const coverage = webAuditor.getCoverageRecorder().declaration;
    expect(coverage.source).toBe('declared-only');
    expect(coverage.include).toContain(
      'src/components/**/*.{html,htm,css,scss,sass,js,mjs,cjs,ts,mts,cts,jsx,tsx,vue,svelte,astro}'
    );
    expect(coverage.include).toContain('index.html');
    expect(coverage.include).not.toContain('src/components/**/*');
  });

  it('marks all rules not-applicable with zero warnings when no web roots exist on disk', async () => {
    writeProjectConfig(tempRoot, { webRoots: [] });
    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const res = await auditor.audit();
    expect(res.status).toBe('passed');
    expect(res.findings).toHaveLength(0);
    expect(res.summary.errors).toBe(0);
    expect(res.summary.warnings).toBe(0);
  });

  it('marks rules not-applicable with zero warnings in CI=true when plugin is absent', async () => {
    process.env.CI = 'true';
    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'src/components/App.ts'), 'export const x = 1;\n', 'utf8');
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const res = await auditor.audit();
    expect(res.status).toBe('passed');
    expect(res.findings).toHaveLength(0);
  });

  it('marks rules not-applicable with zero warnings in AUDITOR_ENV=production when plugin is absent', async () => {
    process.env.AUDITOR_ENV = 'production';
    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'src/components/App.ts'), 'export const x = 1;\n', 'utf8');
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const res = await auditor.audit();
    expect(res.status).toBe('passed');
    expect(res.findings).toHaveLength(0);
    expect(res.summary.errors).toBe(0);
    expect(res.summary.warnings).toBe(0);
  });

  it('emits setup warning and deactivates scan locally when plugin is missing', async () => {
    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'src/components/App.ts'), 'export const x = 1;\n', 'utf8');
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const res = await auditor.audit();
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.ruleId).toBe('modern-web-guidance-setup-check');
    expect(res.findings[0]?.severity).toBe('warning');
  });

  it('emits update warning when installed IDE plugin is older than MIN_MODERN_WEB_GUIDANCE_VERSION', async () => {
    const pluginRoot = path.join(fakeHome, '.gemini/config/plugins/modern-web-guidance-plugin');
    stageSelfContainedPlugin(pluginRoot, { version: '0.9.0' });
    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'src/components/App.ts'), 'export const x = 1;\n', 'utf8');
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const discovered = discoverModernWebGuidancePlugin(tempRoot, fakeHome);
    expect(discovered?.version).toBe('0.9.0');

    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const res = await auditor.audit();
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.ruleId).toBe('modern-web-guidance-setup-check');
    expect(res.findings[0]?.severity).toBe('warning');
    expect(res.findings[0]?.message).toContain(MIN_MODERN_WEB_GUIDANCE_VERSION);
  });

  it('emits setup warning for SKILL.md-only local skill without plugin.json or binary', async () => {
    const localSkillRoot = path.join(tempRoot, '.agents/skills/modern-web-guidance');
    fs.mkdirSync(localSkillRoot, { recursive: true });
    fs.writeFileSync(path.join(localSkillRoot, 'SKILL.md'), '# Skill only\n', 'utf8');
    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'src/components/App.ts'), 'export const x = 1;\n', 'utf8');
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome,
      disableGlobalBin: true,
      disableNpmExec: true
    });
    const res = await auditor.audit();
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.ruleId).toBe('modern-web-guidance-setup-check');
    expect(res.findings[0]?.severity).toBe('warning');
  });

  it('emits setup warning and deactivates scan when CLI compatibility probe fails', async () => {
    const pluginRoot = path.join(fakeHome, '.gemini/config/plugins/modern-web-guidance-plugin');
    stageSelfContainedPlugin(pluginRoot, { version: '1.0.4', brokenCli: true });
    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'src/components/App.ts'), 'export const x = 1;\n', 'utf8');
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome,
      disableGlobalBin: true,
      disableNpmExec: true
    });
    const res = await auditor.audit();
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.ruleId).toBe('modern-web-guidance-setup-check');
    expect(res.findings[0]?.severity).toBe('warning');
    expect(res.findings[0]?.message).toContain('modern-web-guidance@1.0.4');
    expect(res.findings[0]?.message).toContain(
      'npm exec --yes --package=modern-web-guidance@1.0.4'
    );
  });

  it('runs real legacy-scan, reports Widely available patterns, drops Newly/Limited, and respects exemptions', async () => {
    const pluginRoot = path.join(fakeHome, '.gemini/config/plugins/modern-web-guidance-plugin');
    stageSelfContainedPlugin(pluginRoot, { version: '1.0.4' });

    const maturityCache = new Map<string, BaselineMaturity>();
    const skillPkgRoot = path.join(pluginRoot, 'skills', 'modern-web-guidance');
    expect(
      resolveGuideBaselineMaturity('js', { packageRoot: skillPkgRoot, cache: maturityCache })
    ).toBe('widely');
    expect(
      resolveGuideBaselineMaturity('animate-to-intrinsic-sizes', {
        packageRoot: skillPkgRoot,
        cache: maturityCache
      })
    ).toBe('limited');
    expect(
      resolveGuideBaselineMaturity('dark-mode', { packageRoot: skillPkgRoot, cache: maturityCache })
    ).toBe('newly');
    expect(
      resolveGuideBaselineMaturity('unknown-guide', {
        packageRoot: skillPkgRoot,
        cache: maturityCache
      })
    ).toBe('newly');

    expect(
      parseBaselineMaturityFromMarkdown(
        '# JS\n\nModern JS guide with zero browser-support restrictions.\n'
      )
    ).toBe('widely');
    expect(
      parseBaselineMaturityFromMarkdown(
        [
          '# Dark mode',
          'Baseline status for color-scheme: Widely available.',
          'Baseline status for light-dark() image values: Newly available.'
        ].join('\n')
      )
    ).toBe('widely');
    expect(
      parseBaselineMaturityFromMarkdown(
        '# Scrollbar\n\nBaseline status for scrollbar-color: Newly available.\n'
      )
    ).toBe('newly');
    expect(
      parseBaselineMaturityFromMarkdown(
        '# Sanitizer\n\nBrowser support for Sanitizer API: Limited availability.\n'
      )
    ).toBe('limited');

    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    const legacyFile = path.join(tempRoot, 'src/components/LegacyWidget.ts');
    fs.writeFileSync(
      legacyFile,
      [
        "const ev = document.createEvent('Event');",
        "const css = '.box { max-height: 100px; } @media (prefers-color-scheme: dark) {}';",
        'export { ev, css };',
        ''
      ].join('\n'),
      'utf8'
    );
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const res = await auditor.audit();
    expect(res.status).toBe('failed');
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.ruleId).toBe('modern-web-legacy-pattern');
    expect(res.findings[0]?.severity).toBe('error');
    expect(res.findings[0]?.message).toContain('js/create-event');
    expect(res.findings[0]?.message).toContain('guide: js');

    // Disabled in config -> skipped with 0 findings
    resetAuditConfig();
    writeProjectConfig(tempRoot, { webRoots: ['src/components'], enabled: false });
    const disabledAuditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const disabledRes = await disabledAuditor.audit();
    expect(disabledRes.status).toBe('skipped');
    expect(disabledRes.findings).toHaveLength(0);

    // Exempt rule -> 0 findings
    resetAuditConfig();
    writeProjectConfig(tempRoot, {
      webRoots: ['src/components'],
      exemptRules: ['js/structured-clone', 'js/create-event']
    });
    const exemptAuditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const exemptRes = await exemptAuditor.audit();
    expect(exemptRes.findings).toHaveLength(0);

    // Exempt file -> 0 findings
    resetAuditConfig();
    writeProjectConfig(tempRoot, {
      webRoots: ['src/components'],
      exemptFiles: ['src/components/LegacyWidget.ts']
    });
    const exemptFileAuditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const exemptFileRes = await exemptFileAuditor.audit();
    expect(exemptFileRes.findings).toHaveLength(0);

    // Clean modern file -> 0 findings
    resetAuditConfig();
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });
    fs.writeFileSync(legacyFile, "export const ev = new Event('custom');\n", 'utf8');
    const cleanAuditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const cleanRes = await cleanAuditor.audit();
    expect(cleanRes.findings).toHaveLength(0);
    expect(cleanRes.status).toBe('passed');
  });

  it('executes under real node --permission subprocess canary', () => {
    const pluginRoot = path.join(fakeHome, '.gemini/config/plugins/modern-web-guidance-plugin');
    stageSelfContainedPlugin(pluginRoot, { version: '1.0.4' });
    fs.writeFileSync(
      path.join(tempRoot, 'package.json'),
      JSON.stringify({ name: 'mwg-test-app', type: 'module' }),
      'utf8'
    );
    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, 'src/components/Clean.ts'),
      "export const ev = new Event('ok');\n",
      'utf8'
    );
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const proc = childProcess.spawnSync(
      process.execPath,
      [
        '--disable-warning=PERM0002',
        '--permission',
        '--allow-fs-read=*',
        '--allow-fs-write=*',
        '--allow-child-process',
        AUDITOR_SUITE_PATH
      ],
      {
        cwd: tempRoot,
        env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome },
        encoding: 'utf8'
      }
    );

    expect(proc.stderr).toBe('');
    expect(proc.status).toBe(0);
    expect(
      fs.existsSync(
        path.join(tempRoot, 'scratch/audits/architecture/validate_modern_web_guidance.json')
      )
    ).toBe(true);
  });

  it('detects legacy Widely available violations and exits 1 under real node --permission subprocess canary', () => {
    const pluginRoot = path.join(fakeHome, '.gemini/config/plugins/modern-web-guidance-plugin');
    stageSelfContainedPlugin(pluginRoot, { version: '1.0.4' });
    fs.writeFileSync(
      path.join(tempRoot, 'package.json'),
      JSON.stringify({ name: 'mwg-dirty-app', type: 'module' }),
      'utf8'
    );
    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, 'src/components/Legacy.ts'),
      [
        "const ev = document.createEvent('Event');",
        "const css = '.box { max-height: 100px; } @media (prefers-color-scheme: dark) {}';",
        'export { ev, css };',
        ''
      ].join('\n'),
      'utf8'
    );
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const proc = childProcess.spawnSync(
      process.execPath,
      [
        '--disable-warning=PERM0002',
        '--permission',
        '--allow-fs-read=*',
        '--allow-fs-write=*',
        '--allow-child-process',
        AUDITOR_SUITE_PATH
      ],
      {
        cwd: tempRoot,
        env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome },
        encoding: 'utf8'
      }
    );

    expect(proc.stderr).toBe('');
    expect(proc.status).toBe(1);
    const reportPath = path.join(
      tempRoot,
      'scratch/audits/architecture/validate_modern_web_guidance.json'
    );
    expect(fs.existsSync(reportPath)).toBe(true);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as StandardAuditResult;
    expect(report.status).toBe('failed');
    expect(report.summary?.errors).toBe(1);
    expect(report.summary?.warnings).toBe(0);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]?.ruleId).toBe('modern-web-legacy-pattern');
    expect(report.findings[0]?.severity).toBe('error');
    expect(report.findings[0]?.file).toBe('src/components/Legacy.ts');
    expect(report.findings[0]?.message).toContain('js/create-event');
    expect(report.findings[0]?.message).not.toContain('animate-to-intrinsic-sizes');
    expect(report.findings[0]?.message).not.toContain('dark-mode');
  });

  it('resolves cached ~/.npm/_npx binary, reads /tmp saved guides, scans root index.html, and gates --allow-net', async () => {
    // 1. Selective --allow-net propagation
    expect(
      getPermissionsForTask('validate_modern_web_guidance.ts', {
        isFixMode: false,
        requiredPermissions: ['--allow-child-process', '--allow-fs-write=*', '--allow-net']
      })
    ).toContain('--allow-net');
    expect(
      getPermissionsForTask('validate_oxlint.ts', {
        isFixMode: false,
        requiredPermissions: ['--allow-child-process', '--allow-fs-write=*']
      })
    ).not.toContain('--allow-net');

    // 2. Plugin has only SKILL.md + plugin.json (like real Antigravity plugin), CLI lives in ~/.npm/_npx
    const pluginRoot = path.join(fakeHome, '.gemini/config/plugins/modern-web-guidance-plugin');
    const pluginSkillDir = path.join(pluginRoot, 'skills', 'modern-web-guidance');
    fs.mkdirSync(pluginSkillDir, { recursive: true });
    fs.writeFileSync(path.join(pluginSkillDir, 'SKILL.md'), '# Modern Web Guidance\n', 'utf8');
    fs.writeFileSync(
      path.join(pluginRoot, 'plugin.json'),
      JSON.stringify({ name: 'modern-web-guidance-plugin', version: '1.0.4' }),
      'utf8'
    );

    const npxPkgBase = path.join(
      fakeHome,
      '.npm',
      '_npx',
      'cache-hash-1',
      'node_modules',
      'modern-web-guidance'
    );
    const npxSkillDir = path.join(npxPkgBase, 'skills', 'modern-web-guidance');
    fs.mkdirSync(npxSkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(npxPkgBase, 'package.json'),
      JSON.stringify({ name: 'modern-web-guidance', version: '1.0.4' }),
      'utf8'
    );

    const savedGuidePath = path.join(tempRoot, 'mwg-guide-test.md');
    fs.writeFileSync(savedGuidePath, '# JavaScript\n\nUse modern JS primitives.\n', 'utf8');

    try {
      fs.writeFileSync(
        path.join(npxSkillDir, 'modern-web.mjs'),
        [
          "import fs from 'node:fs';",
          'const args = process.argv.slice(2);',
          'const cmd = args[0];',
          "if (cmd === 'legacy-scan' && args.includes('--help')) {",
          "  console.log('Usage: modern-web-guidance legacy-scan --json');",
          '  process.exit(0);',
          '}',
          "if (cmd === 'retrieve') {",
          `  console.log('Output (29.7 KB, 396 lines) saved to ${savedGuidePath} to prevent truncation.');`,
          '  process.exit(0);',
          '}',
          "if (cmd === 'legacy-scan') {",
          '  console.log(JSON.stringify({',
          '    guides: [{',
          "      guideId: 'js',",
          '      rules: [{',
          "        ruleId: 'js/create-event',",
          "        verifierRubric: { keepWhen: ['Legacy'], dropWhen: ['Polyfill'] },",
          "        findings: [{ file: 'index.html', line: 3, message: 'Use new Event().' }]",
          '      }]',
          '    }]',
          '  }));',
          '  process.exit(0);',
          '}',
          'process.exit(1);',
          ''
        ].join('\n'),
        'utf8'
      );

      fs.writeFileSync(
        path.join(tempRoot, 'index.html'),
        "<!doctype html><script>document.createEvent('Event');</script>\n",
        'utf8'
      );
      writeProjectConfig(tempRoot, { webRoots: [] });

      const auditor = new ValidateModernWebGuidanceAuditor({
        projectRoot: tempRoot,
        homeDir: fakeHome
      });
      const res = await auditor.audit();
      expect(res.status).toBe('failed');
      expect(res.findings).toHaveLength(1);
      expect(res.findings[0]?.file).toBe('index.html');
      expect(res.findings[0]?.ruleId).toBe('modern-web-legacy-pattern');
      expect(res.findings[0]?.message).toContain('js/create-event');
    } finally {
      fs.rmSync(savedGuidePath, { force: true });
    }
  });

  it('partitions setup-phase blocking per rule phase so normal errors do not trigger SETUP PHASE', () => {
    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome
    });
    const mixedTask = {
      id: 'validate_modern_web_guidance',
      name: 'Modern Web Legacy Auditor',
      family: 'architecture' as const,
      scriptPath: 'src/suites/architecture/validate_modern_web_guidance.ts',
      command: 'node',
      args: [],
      capabilities: {
        speed: ['heavy' as const],
        phase: 'setup' as const,
        md: false,
        ast: false,
        changedOnly: false,
        critical: false,
        fix: 'none' as const
      },
      ruleCapabilities: auditor.ruleCapabilities
    };
    const pureSetupTask = {
      id: 'validate_package_hygiene',
      name: 'Package Hygiene',
      family: 'architecture' as const,
      scriptPath: 'src/suites/architecture/validate_package_hygiene.ts',
      command: 'node',
      args: [],
      capabilities: {
        speed: ['light' as const],
        phase: 'setup' as const,
        md: false,
        ast: false,
        changedOnly: false,
        critical: true,
        fix: 'none' as const
      }
    };

    const normalOnlyRes = partitionSetupPhaseResults(
      [
        {
          id: 'validate_modern_web_guidance',
          name: 'Modern Web Legacy Auditor',
          family: 'architecture',
          description: 'Test suite',
          status: 'failed',
          durationMs: 100,
          metrics: {},
          findings: [
            {
              ruleId: 'modern-web-legacy-pattern',
              severity: 'error',
              file: 'index.html',
              line: 1,
              message: 'Legacy pattern'
            }
          ],
          summary: { errors: 1, warnings: 0, info: 0 }
        }
      ],
      [mixedTask]
    );
    expect(normalOnlyRes.isSetupBlocking).toBe(false);
    expect(normalOnlyRes.setupErrors).toBe(0);
    expect(normalOnlyRes.nonSetupResults).toHaveLength(1);

    const pureSetupRes = partitionSetupPhaseResults(
      [
        {
          id: 'validate_package_hygiene',
          name: 'Package Hygiene',
          family: 'architecture',
          description: 'Test suite',
          status: 'failed',
          durationMs: 50,
          metrics: {},
          findings: [
            {
              ruleId: 'package-lockfile-integrity',
              severity: 'error',
              file: 'package.json',
              line: 1,
              message: 'Lockfile mismatch'
            }
          ],
          summary: { errors: 1, warnings: 0, info: 0 }
        }
      ],
      [mixedTask, pureSetupTask]
    );
    expect(pureSetupRes.isSetupBlocking).toBe(true);
    expect(pureSetupRes.setupErrors).toBe(1);
    expect(pureSetupRes.setupResults).toHaveLength(1);

    const mixedSetupErrorRes = partitionSetupPhaseResults(
      [
        {
          id: 'validate_modern_web_guidance',
          name: 'Modern Web Legacy Auditor',
          family: 'architecture',
          description: 'Test suite',
          status: 'failed',
          durationMs: 50,
          metrics: {},
          findings: [
            {
              ruleId: 'modern-web-guidance-setup-check',
              severity: 'error',
              file: '.auditor/audit.config.ts',
              line: 1,
              message: 'Setup error'
            }
          ],
          summary: { errors: 1, warnings: 0, info: 0 }
        }
      ],
      [mixedTask]
    );
    expect(mixedSetupErrorRes.isSetupBlocking).toBe(true);
    expect(mixedSetupErrorRes.setupErrors).toBe(1);
    expect(mixedSetupErrorRes.setupResults).toHaveLength(1);
  });

  it('builds npm exec arguments with -c so npm does not intercept --help', () => {
    const args = buildNpmExecArgs('1.0.5', ['legacy-scan', '--help', '--telemetry=false']);
    expect(args).toContain('-c');
    expect(args).not.toContain('--');
    const callIdx = args.indexOf('-c');
    expect(args[callIdx + 1]).toContain('modern-web-guidance legacy-scan --help --telemetry=false');
  });

  it('finds cached npx CLI in Windows AppData/Local/npm-cache under homeDir', () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-npx-home-'));
    try {
      const pkgBase = path.join(
        fakeHome,
        'AppData',
        'Local',
        'npm-cache',
        '_npx',
        'abc123',
        'node_modules',
        'modern-web-guidance'
      );
      const cliDir = path.join(pkgBase, 'skills', 'modern-web-guidance');
      fs.mkdirSync(cliDir, { recursive: true });
      fs.writeFileSync(
        path.join(pkgBase, 'package.json'),
        JSON.stringify({ name: 'modern-web-guidance', version: '1.0.5' }),
        'utf-8'
      );
      const cliPath = path.join(cliDir, 'modern-web.mjs');
      fs.writeFileSync(cliPath, '// mock cli\n', 'utf-8');

      const found: CachedNpxCliMatch | null = findCachedNpxCli(fakeHome, '1.0.5');
      expect(found?.cli).toBe(cliPath);
      expect(found?.version).toBe('1.0.5');
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('collectNpxCacheRoots always includes Windows AppData Local and Roaming _npx paths under homeDir', () => {
    const prevLocalAppData = process.env['LOCALAPPDATA'];
    const prevAppData = process.env['APPDATA'];
    delete process.env['LOCALAPPDATA'];
    delete process.env['APPDATA'];
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-roots-home-'));
    try {
      const roots = collectNpxCacheRoots(fakeHome);
      expect(roots).toContain(path.join(fakeHome, '.npm', '_npx'));
      expect(roots).toContain(path.join(fakeHome, 'AppData', 'Local', 'npm-cache', '_npx'));
      expect(roots).toContain(path.join(fakeHome, 'AppData', 'Roaming', 'npm-cache', '_npx'));
    } finally {
      if (prevLocalAppData !== undefined) process.env['LOCALAPPDATA'] = prevLocalAppData;
      if (prevAppData !== undefined) process.env['APPDATA'] = prevAppData;
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('findCachedNpxCli prioritizes exact version across roots, falls back to >= 1.0.4, and rejects < 1.0.4 or non-string versions', () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-npx-fallback-'));
    try {
      const stageCachedVersion = (npxRoot: string, hashDir: string, version: unknown): string => {
        const pkgBase = path.join(npxRoot, hashDir, 'node_modules', 'modern-web-guidance');
        const cliDir = path.join(pkgBase, 'skills', 'modern-web-guidance');
        fs.mkdirSync(cliDir, { recursive: true });
        fs.writeFileSync(
          path.join(pkgBase, 'package.json'),
          JSON.stringify({ name: 'modern-web-guidance', version }),
          'utf8'
        );
        const cliPath = path.join(cliDir, 'modern-web.mjs');
        fs.writeFileSync(cliPath, '// mock cli\n', 'utf8');
        return cliPath;
      };

      const firstRoot = path.join(fakeHome, '.npm', '_npx');
      const localRoot = path.join(fakeHome, 'AppData', 'Local', 'npm-cache', '_npx');

      // Non-string and too-old versions must be ignored
      stageCachedVersion(firstRoot, 'bad_type', 105);
      stageCachedVersion(firstRoot, 'old_ver', '0.9.0');
      expect(findCachedNpxCli(fakeHome, '1.0.5')).toBeNull();

      // Compatible 1.0.4 in first root acts as fallback when plugin asks for 1.0.5
      const cli104 = stageCachedVersion(firstRoot, 'hash_104', '1.0.4');
      const fallbackMatch = findCachedNpxCli(fakeHome, '1.0.5');
      expect(fallbackMatch?.cli).toBe(cli104);
      expect(fallbackMatch?.version).toBe('1.0.4');

      // Exact 1.0.5 in a later root wins over 1.0.4 in an earlier root
      const cli105 = stageCachedVersion(localRoot, 'hash_105', '1.0.5');
      const exactMatch = findCachedNpxCli(fakeHome, '1.0.5');
      expect(exactMatch?.cli).toBe(cli105);
      expect(exactMatch?.version).toBe('1.0.5');
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('selectWindowsBinaryCandidate ranks .cmd > .bat > .exe and ignores .ps1 and extensionless shims', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mwg-win-bin-'));
    try {
      const shimNoExt = path.join(tempDir, 'modern-web-guidance');
      const shimPs1 = path.join(tempDir, 'modern-web-guidance.ps1');
      const binExe = path.join(tempDir, 'modern-web-guidance.exe');
      const binBat = path.join(tempDir, 'modern-web-guidance.bat');
      const binCmd = path.join(tempDir, 'modern-web-guidance.cmd');
      for (const file of [shimNoExt, shimPs1, binExe, binBat, binCmd]) {
        fs.writeFileSync(file, 'echo ok\n', 'utf8');
      }

      // Only POSIX shim + .ps1 -> null on Windows
      expect(selectWindowsBinaryCandidate([shimNoExt, shimPs1])).toBeNull();
      // .exe beats .ps1 and extensionless
      expect(selectWindowsBinaryCandidate([shimNoExt, shimPs1, binExe])).toBe(binExe);
      // .bat beats .exe
      expect(selectWindowsBinaryCandidate([shimNoExt, binExe, binBat])).toBe(binBat);
      // .cmd beats .bat and .exe
      expect(selectWindowsBinaryCandidate([shimNoExt, shimPs1, binExe, binBat, binCmd])).toBe(
        binCmd
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  async function runSkillOnlyPluginCanary(opts: {
    readonly npxHashDir: string;
    readonly npxVersion: string;
  }) {
    const pluginRoot = path.join(fakeHome, '.gemini/config/plugins/modern-web-guidance-plugin');
    fs.mkdirSync(path.join(pluginRoot, 'skills', 'modern-web-guidance'), { recursive: true });
    fs.writeFileSync(
      path.join(pluginRoot, 'plugin.json'),
      JSON.stringify({ name: 'modern-web-guidance-plugin', version: '1.0.5' }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(pluginRoot, 'skills', 'modern-web-guidance', 'SKILL.md'),
      '# Skill v1.0.5\n',
      'utf8'
    );

    const npxPkgRoot = path.join(
      fakeHome,
      'AppData',
      'Local',
      'npm-cache',
      '_npx',
      opts.npxHashDir,
      'node_modules',
      'modern-web-guidance'
    );
    stageSelfContainedPlugin(npxPkgRoot, { version: opts.npxVersion });
    fs.writeFileSync(
      path.join(npxPkgRoot, 'package.json'),
      JSON.stringify({ name: 'modern-web-guidance', version: opts.npxVersion }),
      'utf8'
    );

    fs.mkdirSync(path.join(tempRoot, 'src/components'), { recursive: true });
    fs.writeFileSync(
      path.join(tempRoot, 'src/components/LegacyWidget.ts'),
      "export const ev = document.createEvent('Event');\n",
      'utf8'
    );
    writeProjectConfig(tempRoot, { webRoots: ['src/components'] });

    const auditor = new ValidateModernWebGuidanceAuditor({
      projectRoot: tempRoot,
      homeDir: fakeHome,
      disableGlobalBin: true,
      disableNpmExec: true
    });
    const res = await auditor.audit();
    const setupWarnings = res.findings.filter(
      (f) => f.ruleId === 'modern-web-guidance-setup-check'
    );
    const legacyFindings = res.findings.filter((f) => f.ruleId === 'modern-web-legacy-pattern');

    expect(setupWarnings).toHaveLength(0);
    expect(legacyFindings).toHaveLength(1);
    expect(legacyFindings[0]?.message).toContain('js/create-event');
  }

  it('canary: IDE plugin 1.0.5 without CLI uses cached _npx 1.0.4 CLI with zero setup warnings', async () => {
    await runSkillOnlyPluginCanary({ npxHashDir: 'cache104', npxVersion: '1.0.4' });
  });

  it('canary: falls back cleanly to cached _npx CLI when primary localBin exits non-zero', async () => {
    const localCliDir = path.join(
      tempRoot,
      'node_modules',
      'modern-web-guidance',
      'skills',
      'modern-web-guidance'
    );
    fs.mkdirSync(localCliDir, { recursive: true });
    const markerPath = path.join(tempRoot, 'primary-attempted.txt');
    const brokenCli = path.join(localCliDir, 'modern-web.mjs');
    fs.writeFileSync(
      brokenCli,
      `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(markerPath)}, 'attempted', 'utf8');\nprocess.exit(2);\n`,
      'utf8'
    );

    await runSkillOnlyPluginCanary({ npxHashDir: 'cache105', npxVersion: '1.0.5' });
    expect(fs.existsSync(markerPath)).toBe(true);
  });
});
