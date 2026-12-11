import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vite-plus/test';

import { collectAllPackageScriptRequirements } from '../src/cli/auditScanner.ts';
import { migrateLegacyAuditConfig } from '../src/cli/migrateAuditConfig.ts';
import {
  resetAuditConfig,
  defineAuditConfig,
  assertNoLegacyRootConfig,
  loadAuditConfig
} from '../src/core/auditConfig.ts';
import {
  DEFAULT_AUDIT_CONFIG,
  DEFAULT_AUDIT_PATHS_CONFIG,
  isConfigurableSectionEntry
} from '../src/core/auditConfigDefaults.ts';
import { GitIgnoreRegistry } from '../src/core/gitIgnoreRegistry.ts';
import { PackageScriptRegistry } from '../src/core/packageScriptRegistry.ts';
import { toPosixPath } from '../src/core/safePath.ts';
import {
  ValidateAuditConfigAuditor,
  applyFilesystemConstraintsToExpectedTree,
  computeMissingConfigDiff
} from '../src/suites/architecture/validate_audit_config.ts';
import { ValidateFileEncodingAuditor } from '../src/suites/architecture/validate_file_encoding.ts';

const AUDIT_CONFIG_MODULE_PATH = toPosixPath(
  path.resolve(import.meta.dirname, '../src/core/auditConfig.ts')
);
const BASE_AUDITOR_PATH = toPosixPath(
  path.resolve(import.meta.dirname, '../src/core/auditorBase.ts')
);

function buildDynamicTestConfigSections(
  extraOverrides: Record<string, Record<string, unknown> | string | undefined> = {}
): string {
  const activeOverrides: Record<string, Record<string, unknown> | string | undefined> = {
    persistence: { enabled: false, engine: 'none', schemaQualified: false },
    styles: { enabled: false, zLayersEnabled: false },
    valibot: { enabled: true, targets: [] },
    oxlint: { enabled: true },
    oxfmt: { enabled: true },
    vitePlusConfig: {
      enabled: true,
      run: { cache: true },
      precompress: { enabled: false },
      fmt: { enabled: false },
      lint: { enabled: false },
      test: { enabled: false },
      staged: { enabled: false },
      hooks: { enabled: false },
      vscode: { enabled: false }
    },
    htmlValidate: { enabled: true },
    templates: { enabled: false, requireInputIds: false },
    packageScripts: { enabled: true, enforceBuildAudit: true, recommendedScripts: true },
    ...extraOverrides
  };
  const lines: string[] = [];
  for (const [key, val] of Object.entries(DEFAULT_AUDIT_CONFIG)) {
    if (key === 'paths' || !isConfigurableSectionEntry(key, val)) continue;
    if (key in extraOverrides && extraOverrides[key] === undefined) continue;
    const resolved = key in activeOverrides ? activeOverrides[key] : { enabled: false };
    const serialized = typeof resolved === 'string' ? resolved : JSON.stringify(resolved);
    lines.push(`  ${key}: ${serialized}`);
  }
  return lines.join(',\n');
}

const BASE_TEST_CONFIG_SECTIONS = buildDynamicTestConfigSections();

function formatTestPaths(overrides: Record<string, unknown> = {}): string {
  const base: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(DEFAULT_AUDIT_PATHS_CONFIG)) {
    base[k] = Array.isArray(v) ? [] : v;
  }
  return JSON.stringify({ ...base, srcRoots: ['src'], codeRoots: ['src'], ...overrides }, null, 2);
}

describe('ValidateAuditConfigAuditor', () => {
  let tempDir: string;
  let baselinePackageJson: string;

  beforeAll(async () => {
    const baselineScripts: Record<string, string> = {
      build: 'npm run auditor:full && vite build && npm run auditor:post-build'
    };
    const allReqs = await collectAllPackageScriptRequirements(process.cwd());
    for (const req of allReqs) {
      baselineScripts[req.name] = req.command;
    }
    baselinePackageJson =
      JSON.stringify(
        {
          name: 'test-app',
          scripts: baselineScripts
        },
        null,
        2
      ) + '\n';
  });

  beforeEach(async () => {
    process.env.AUDIT_SUBPROCESS = 'true';
    resetAuditConfig();
    GitIgnoreRegistry.reset();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'audit-config-test-'));

    // Baseline valid .gitignore with standard tool caches so path tests isolate cleanly
    await fs.writeFile(
      path.join(tempDir, '.gitignore'),
      'node_modules/\nscratch/\n.oxlintcache\n.stylelintcache\n.fallow/\ndist/\ndev-dist/\ncoverage/\n.vitest-cache/\ntest-results/\n.tsbuildinfo\n*.log\n',
      'utf-8'
    );

    await fs.writeFile(path.join(tempDir, 'package.json'), baselinePackageJson, 'utf-8');
  });

  afterEach(async () => {
    delete process.env.AUDIT_SUBPROCESS;
    resetAuditConfig();
    GitIgnoreRegistry.reset();
    PackageScriptRegistry.reset();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('instantiates with correct metadata conforming to BaseAuditor contracts', () => {
    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    expect(auditor.id).toBe('validate_audit_config');
    expect(auditor.family).toBe('architecture');
    expect(auditor.ruleIds).toEqual([
      'audit-config-missing-path',
      'audit-config-missing-file',
      'audit-config-invalid-extension',
      'audit-config-missing-gitignore-entry',
      'audit-config-missing-section',
      'audit-config-unknown-field',
      'audit-config-critical-violation',
      'audit-config-unacknowledged-degradation',
      'audit-config-ratchet-relaxation',
      'audit-config-duplicate-key',
      'audit-config-duplicate-entry',
      'audit-config-missing-enabled',
      'audit-config-untracked-style-root',
      'audit-config-invalid-supabase-docker'
    ]);
  });

  it('reports an error when audit.config.ts is missing from project root', async () => {
    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    expect(result.summary.errors).toBe(1);
    const missingFinding = result.findings.find((f) => f.ruleId === 'audit-config-missing-file');
    expect(missingFinding).toBeDefined();
    expect(missingFinding?.message).toContain('.auditor/audit.config.ts does not exist');
  });

  it('scaffolds default .auditor/audit.config.ts when missing in fix mode', async () => {
    const configPath = path.join(tempDir, '.auditor', 'audit.config.ts');
    await expect(
      fs
        .access(configPath)
        .then(() => true)
        .catch(() => false)
    ).resolves.toBe(false);

    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'scripts'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await auditor.fix();

    await expect(
      fs
        .access(configPath)
        .then(() => true)
        .catch(() => false)
    ).resolves.toBe(true);
    const content = await fs.readFile(configPath, 'utf-8');
    expect(content).toContain('defineAuditConfig');
    expect(content).toContain("language: 'en'");
  });

  it('reports an error when .gitignore is missing from project root', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  persistence: { engine: 'none', schemaQualified: false },
  styles: { zLayersEnabled: false }
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.unlink(path.join(tempDir, '.gitignore'));

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const missingGitignore = result.findings.find(
      (f) => f.file === '.gitignore' && f.ruleId === 'audit-config-missing-file'
    );
    expect(missingGitignore).toBeDefined();
    expect(missingGitignore?.message).toContain('.gitignore does not exist');
  });

  it('reports errors when required submodule entries are missing from .gitignore', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  persistence: { engine: 'none', schemaQualified: false },
  styles: { zLayersEnabled: false }
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    // Incomplete .gitignore with only node_modules
    await fs.writeFile(path.join(tempDir, '.gitignore'), 'node_modules/\n', 'utf-8');

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const missingEntries = result.findings.filter(
      (f) => f.ruleId === 'audit-config-missing-gitignore-entry'
    );
    expect(missingEntries.length).toBeGreaterThan(0);
    const contexts = missingEntries.map((f) => f.context);
    expect(contexts).toContain('scratch/');
    expect(contexts).toContain('.oxlintcache');
    expect(contexts).toContain('*.log');
  });

  it('automatically repairs .gitignore when fix mode is requested', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  persistence: { engine: 'none', schemaQualified: false },
  styles: { zLayersEnabled: false }
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.gitignore'), 'node_modules/\n', 'utf-8');

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await auditor.fix();

    const repairedContent = await fs.readFile(path.join(tempDir, '.gitignore'), 'utf-8');
    expect(repairedContent).toContain('scratch/');
    expect(repairedContent).toContain('.oxlintcache');
    expect(repairedContent).toContain('*.log');

    // Re-running in normal mode should pass without gitignore errors
    const checkAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const checkResult = await checkAuditor.audit();
    const gitignoreFindings = checkResult.findings.filter(
      (f) => f.ruleId === 'audit-config-missing-gitignore-entry'
    );
    expect(gitignoreFindings).toHaveLength(0);
  });

  it('dynamically collects and enforces gitignore requirements from user-extended subauditor modules', async () => {
    const extensionCode = `
import { BaseAuditor } from '${BASE_AUDITOR_PATH}';

export class CustomExtAuditor extends BaseAuditor {
  public static readonly gitIgnoreEntries = [
    {
      id: 'custom-tool-cache',
      pattern: '.custom-tool-cache/',
      reason: 'Caché de herramienta extendida por el usuario'
    }
  ];

  constructor(options: { projectRoot?: string } = {}) {
    super({
      ruleFixers: {},
      id: 'validate_custom_tool',
      name: 'Custom Tool Validator',
      description: 'Valida herramientas del usuario',
      family: 'architecture',
      packageName: 'CustomTool',
      icon: '🔧',
      configKey: 'paths',
      defaultConfig: {},
      requiredPermissions: [],
      criticalConfig: {},
      usesThirdPartyTool: false,
      ruleIds: ['custom-tool-rule'],
      ruleDescriptions: {
        'custom-tool-rule': 'Regla de herramienta custom'
      },
      ruleRemediations: {
        'custom-tool-rule': 'Soluciona custom-tool-rule.'
      },
      ruleRemediationPhases: {
        'custom-tool-rule': 'setup'
      },
      ruleCapabilities: {
        'custom-tool-rule': {
          speed: 'light',
          phase: 'normal',
          md: false,
          ast: false,
          changedOnly: false,
          critical: false
        }
      },
      coverage: { include: ['src/**'] },
      gitIgnoreEntries: CustomExtAuditor.gitIgnoreEntries
    });
  }

  public override async runAudit(): Promise<void> {}
}
    `;
    await fs.mkdir(path.join(tempDir, 'scripts'), { recursive: true });
    await fs.writeFile(path.join(tempDir, 'scripts/custom_ext.ts'), extensionCode, 'utf-8');

    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  ${BASE_TEST_CONFIG_SECTIONS},
  extensions: ['scripts/custom_ext.ts']
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    // .gitignore currently only has baseline entries, missing .custom-tool-cache/
    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const customMissing = result.findings.find((f) => f.context === '.custom-tool-cache/');
    expect(customMissing).toBeDefined();
    expect(customMissing?.ruleId).toBe('audit-config-missing-gitignore-entry');
    expect(customMissing?.message).toContain('Caché de herramienta extendida por el usuario');

    // Fix mode appends the extension requirement to .gitignore
    const fixAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await fixAuditor.fix();

    const repairedContent = await fs.readFile(path.join(tempDir, '.gitignore'), 'utf-8');
    expect(repairedContent).toContain('.custom-tool-cache/');

    // Re-verify clean run
    const verifyAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const verifyResult = await verifyAuditor.audit();
    expect(verifyResult.summary.errors).toBe(0);
    expect(verifyResult.status).toBe('passed');
  });

  it('detects non-existent directories declared in paths', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: ${formatTestPaths({
    srcRoots: ['src', 'non_existent_src'],
    testRoots: ['tests'],
    componentsRoots: ['src/non_existent_components']
  })},
  ${BASE_TEST_CONFIG_SECTIONS}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');

    // Create only 'src' and 'tests', leaving 'non_existent_src' and 'src/non_existent_components' missing
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    expect(result.summary.errors).toBe(2);

    const missingPaths = result.findings
      .filter((f) => f.ruleId === 'audit-config-missing-path')
      .map((f) => f.context);
    expect(missingPaths).toContain('non_existent_src');
    expect(missingPaths).toContain('src/non_existent_components');
  });

  it('detects non-existent persistence files and migrations directory', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: {
    srcRoots: ['src'],
    migrationsDir: 'supabase/migrations'
  },
  persistence: {
    engine: 'supabase',
    schemaQualified: true,
    authorizedSaveFiles: ['src/stores/authStore.ts', 'src/missing_store.ts']
  },
  styles: { zLayersEnabled: false }
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src/stores'), { recursive: true });
    await fs.writeFile(path.join(tempDir, 'src/stores/authStore.ts'), '// auth', 'utf-8');

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const missingMigration = result.findings.find((f) => f.context === 'supabase/migrations');
    expect(missingMigration).toBeDefined();

    const missingSaveFile = result.findings.find((f) => f.context === 'src/missing_store.ts');
    expect(missingSaveFile).toBeDefined();
    expect(missingSaveFile?.ruleId).toBe('audit-config-missing-file');
  });

  it('detects non-existent extensions and style files', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: {
    srcRoots: ['src']
  },
  persistence: { engine: 'none', schemaQualified: false },
  styles: {
    zLayersEnabled: true,
    baseScssFile: 'src/styles/missing_base.scss'
  },
  extensions: ['scripts/auditors/missing_ext.ts']
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const extFinding = result.findings.find((f) => f.ruleId === 'audit-config-invalid-extension');
    expect(extFinding).toBeDefined();
    expect(extFinding?.context).toBe('scripts/auditors/missing_ext.ts');

    const scssFinding = result.findings.find((f) => f.context === 'src/styles/missing_base.scss');
    expect(scssFinding).toBeDefined();
    expect(scssFinding?.ruleId).toBe('audit-config-missing-file');
  });

  it('passes cleanly with zero errors when all configured paths exist on disk', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'valid-app',
  paths: ${formatTestPaths({
    srcRoots: ['src'],
    testRoots: ['tests'],
    cliRoots: ['src/cli'],
    componentsRoots: ['src/components'],
    stylesRoots: ['src/styles'],
    scriptsRoots: ['scripts'],
    codeRoots: ['src', 'scripts'],
    migrationsDir: 'migrations'
  })},
  ${buildDynamicTestConfigSections({ persistence: undefined, styles: undefined })},
  persistence: {
    enabled: true,
    engine: 'sqlite',
    schemaQualified: false,
    allowedHosts: ['localhost', '127.0.0.1'],
    allowedDatabaseDirs: ['migrations'],
    authorizedSaveFiles: ['src/save.ts']
  },
  styles: {
    enabled: true,
    enforceScss: true,
    zLayersEnabled: true,
    lineHeightOverlapCheck: true,
    baseScssFile: 'src/styles/_base.scss',
    stylelint: {
      enabled: true,
      order: {
        enabled: true,
        enforceHasBlockPartitioning: true
      }
    }
  },
  extensions: ['scripts/custom.ts']
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src/cli'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'src/components'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'src/styles'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'migrations'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'scripts'), { recursive: true });

    await fs.writeFile(path.join(tempDir, 'src/save.ts'), '// save', 'utf-8');
    await fs.writeFile(path.join(tempDir, 'src/styles/_base.scss'), '// base scss', 'utf-8');
    await fs.writeFile(
      path.join(tempDir, 'scripts/custom.ts'),
      `
import { BaseAuditor } from '${BASE_AUDITOR_PATH}';
export default class CustomAuditor extends BaseAuditor<'custom-rule'> {
  constructor(options: { projectRoot?: string } = {}) {
    super({
      ruleFixers: {},
      id: 'custom',
      name: 'Custom Auditor',
      description: 'Custom Auditor desc',
      family: 'architecture',
      packageName: 'Custom',
      icon: '🔧',
      configKey: 'paths',
      defaultConfig: {},
      requiredPermissions: [],
      criticalConfig: {},
      usesThirdPartyTool: false,
      ruleCapabilities: {
        'custom-rule': { speed: 'light', phase: 'normal', md: false, ast: false, changedOnly: false, critical: false }
      },
      ruleIds: ['custom-rule'],
      ruleDescriptions: { 'custom-rule': 'Desc' },
      ruleRemediations: { 'custom-rule': 'Remediacion' },
      ruleRemediationPhases: { 'custom-rule': 'setup' },
      coverage: { include: ['src/**'] },
      projectRoot: options.projectRoot
    });
  }
  public override async runAudit() {}
}
`,
      'utf-8'
    );

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    // Mandatory clean path verification per Hermetic Testing Mandate
    expect(result.findings).toEqual([]);
    expect(result.summary.errors).toBe(0);
    expect(result.summary.warnings).toBe(0);
    expect(result.status).toBe('passed');
    expect(result.findings).toHaveLength(0);
  });

  it('reports audit-config-invalid-extension when extension misses remediationPhase contract', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  extensions: ['./scripts/auditors/invalid_extension.ts'],
  ${BASE_TEST_CONFIG_SECTIONS}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'scripts', 'auditors'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, 'scripts', 'auditors', 'invalid_extension.ts'),
      `
import { BaseAuditor } from '${BASE_AUDITOR_PATH}';
export class InvalidAuditor extends BaseAuditor {
  constructor(options: { projectRoot?: string } = {}) {
    super({
      id: 'invalid_ext',
      name: 'Invalid',
      description: 'Desc',
      family: 'architecture',
      packageName: 'Invalid',
      configKey: 'paths',
      defaultConfig: {},
      requiredPermissions: [],
      criticalConfig: {},
      usesThirdPartyTool: false,
      ruleCapabilities: {},
      ruleIds: [],
      ruleDescriptions: {},
      ruleRemediations: {},
      projectRoot: options.projectRoot
    });
  }
  public override async runAudit() {}
}
`,
      'utf-8'
    );

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const finding = result.findings.find((f) => f.ruleId === 'audit-config-invalid-extension');
    expect(finding).toBeDefined();
    expect(finding?.message).toContain("missing mandatory 'remediationPhase'");
  });

  it('throws a loud error when ratchet.baselineFile escapes the project or is not JSON', () => {
    expect(() =>
      defineAuditConfig({ name: 'x', ratchet: { baselineFile: '../baseline.json' } })
    ).toThrow(/ratchet\.baselineFile/);
    expect(() =>
      defineAuditConfig({ name: 'x', ratchet: { baselineFile: 'baseline.txt' } })
    ).toThrow(/ratchet\.baselineFile/);
    expect(() =>
      defineAuditConfig({ name: 'x', ratchet: { productionRef: '--upload-pack=x' } })
    ).toThrow(/ratchet\.productionRef/);
  });

  it('throws a loud error when packageScripts.recommendedScripts is not a boolean (e.g. string "off")', () => {
    expect(() => {
      defineAuditConfig({
        name: 'invalid-app',
        paths: { srcRoots: ['src'] },
        persistence: { engine: 'none', schemaQualified: false },
        styles: { zLayersEnabled: false },
        packageScripts: { recommendedScripts: 'off' as unknown as boolean }
      });
    }).toThrow(/Type error in 'packageScripts\.recommendedScripts'/);
  });

  it('throws a loud error when accessibility.rules contains non-boolean values', () => {
    expect(() => {
      defineAuditConfig({
        name: 'invalid-app',
        paths: { srcRoots: ['src'] },
        persistence: { engine: 'none', schemaQualified: false },
        styles: { zLayersEnabled: false },
        accessibility: { rules: { 'alt-text': 'off' as unknown as boolean } }
      });
    }).toThrow(/Type error in 'accessibility\.rules\.alt-text'/);
  });

  it('reports errors when required configuration sections are missing from audit.config.ts', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] }
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const missingSections = result.findings.filter(
      (f) => f.ruleId === 'audit-config-missing-section'
    );
    expect(missingSections.length).toBeGreaterThan(0);
    expect(missingSections.some((f) => f.context === 'accessibility')).toBe(true);
    expect(missingSections.some((f) => f.context === 'oxlint')).toBe(true);
    expect(missingSections.some((f) => f.context === 'fallow')).toBe(true);
    expect(missingSections.some((f) => f.context === 'htmlValidate')).toBe(true);
  });

  it('automatically appends missing configuration sections in fix mode', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  ${BASE_TEST_CONFIG_SECTIONS}
});
    `;
    // Remove accessibility from config
    const configWithoutAccessibility = configContent.replace(/accessibility:\s*\{[^}]*\},/g, '');
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      configWithoutAccessibility,
      'utf-8'
    );
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    // Verify it fails in check mode
    const checkAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const checkResult = await checkAuditor.audit();
    expect(
      checkResult.findings.some(
        (f) => f.ruleId === 'audit-config-missing-section' && f.context === 'accessibility'
      )
    ).toBe(true);

    // Run in fix mode
    resetAuditConfig();
    const fixAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await fixAuditor.fix();

    // Verify accessibility was added to audit.config.ts
    const updatedContent = await fs.readFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      'utf-8'
    );
    expect(updatedContent).toContain('accessibility:');
    expect(updatedContent).toContain('enabled: true');

    // Re-run check mode: should pass cleanly
    resetAuditConfig();
    const recheckAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const recheckResult = await recheckAuditor.audit();
    const valibotFinding = recheckResult.findings.find(
      (f) => f.ruleId === 'audit-config-missing-section' && f.context === 'valibot'
    );
    expect(valibotFinding).toBeUndefined();
  });

  it('automatically injects missing sub-configurations recursively in fix mode (e.g. precompress)', async () => {
    const configWithoutPrecompress = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  ${buildDynamicTestConfigSections({
    vitePlusConfig: {
      enabled: true,
      run: { cache: true },
      fmt: { enabled: false },
      lint: { enabled: false },
      test: { enabled: false },
      staged: { enabled: false },
      hooks: { enabled: false },
      vscode: { enabled: false }
    }
  })}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      configWithoutPrecompress,
      'utf-8'
    );
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    // Verify it fails in check mode detecting missing sub-configuration
    const checkAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const checkResult = await checkAuditor.audit();
    const missingSubFinding = checkResult.findings.find(
      (f) =>
        f.ruleId === 'audit-config-missing-section' && f.context === 'vitePlusConfig.precompress'
    );
    expect(missingSubFinding).toBeDefined();
    expect(missingSubFinding?.message).toContain('vitePlusConfig.precompress');

    // Run in fix mode
    resetAuditConfig();
    const fixAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await fixAuditor.fix();

    // Verify precompress was injected inside vitePlusConfig in audit.config.ts
    const updatedContent = await fs.readFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      'utf-8'
    );
    expect(updatedContent).toContain('precompress:');
    expect(updatedContent).toContain("server: 'nginx'");

    // Re-run check mode: should pass cleanly
    resetAuditConfig();
    const recheckAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const recheckResult = await recheckAuditor.audit();
    const resolvedFinding = recheckResult.findings.find(
      (f) =>
        f.ruleId === 'audit-config-missing-section' && f.context === 'vitePlusConfig.precompress'
    );
    expect(resolvedFinding).toBeUndefined();
  });

  it('correctly handles trailing comments and missing commas when injecting sub-configurations', async () => {
    const configWithTrailingCommentNoComma = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  ${buildDynamicTestConfigSections({
    vitePlusConfig: `{
    enabled: true // Line comment without trailing comma
  }`
  })}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      configWithTrailingCommentNoComma,
      'utf-8'
    );
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    // Run in fix mode
    resetAuditConfig();
    const fixAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await fixAuditor.fix();

    // Verify comma is placed before the comment, not at the end of the line
    const updatedContent = await fs.readFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      'utf-8'
    );
    expect(updatedContent).toContain('enabled: true, // Line comment without trailing comma');
    expect(updatedContent).toContain('precompress:');

    // Re-run check mode: should pass cleanly
    resetAuditConfig();
    const recheckAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const recheckResult = await recheckAuditor.audit();
    const resolvedFinding = recheckResult.findings.find(
      (f) =>
        f.ruleId === 'audit-config-missing-section' && f.context === 'vitePlusConfig.precompress'
    );
    expect(resolvedFinding).toBeUndefined();
  });

  it('enforces required configuration section declared by host extensions', async () => {
    const extensionCode = `
import { BaseAuditor } from '${BASE_AUDITOR_PATH}';

export class CustomExtAuditor extends BaseAuditor {
  constructor(options: { projectRoot?: string } = {}) {
    super({
      ruleFixers: {},
      id: 'custom_ext_suite',
      name: 'Custom Ext Suite',
      description: 'Custom extension description',
      family: 'architecture',
      ruleIds: ['custom-rule'],
      packageName: 'Ext',
      icon: '🧩',
      coverage: { include: ['scripts/**'] },
      configKey: 'customExt.enabled',
      defaultConfig: { enabled: true, customOption: 'default_val' },
      requiredPermissions: [],
      criticalConfig: {},
      ruleCapabilities: {
        'custom-rule': { speed: 'light', phase: 'normal', md: false, ast: false, changedOnly: false, critical: false }
      },
      ruleDescriptions: { 'custom-rule': 'Regla de extension' },
      ruleRemediations: { 'custom-rule': 'Soluciona la regla custom-rule ajustando la configuración.' },
      ruleRemediationPhases: { 'custom-rule': 'setup' },
      usesThirdPartyTool: false,
      projectRoot: options?.projectRoot
    });
  }
  public override async runAudit(): Promise<void> {}
}
    `;
    await fs.mkdir(path.join(tempDir, 'scripts'), { recursive: true });
    await fs.writeFile(path.join(tempDir, 'scripts/custom_ext.ts'), extensionCode, 'utf-8');

    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  ${BASE_TEST_CONFIG_SECTIONS},
  extensions: ['scripts/custom_ext.ts']
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    // Extension declared, but customExt section is missing
    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const extFinding = result.findings.find(
      (f) => f.ruleId === 'audit-config-missing-section' && f.context === 'customExt'
    );
    expect(extFinding).toBeDefined();
    expect(extFinding?.message).toContain('customExt');

    // Fix mode should auto-scaffold customExt section
    const fixAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await fixAuditor.fix();

    const repairedContent = await fs.readFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      'utf-8'
    );
    expect(repairedContent).toContain('customExt:');
    expect(repairedContent).toContain('customOption');
  });

  it('detects unknown top-level sections and reports audit-config-unknown-field', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  ${BASE_TEST_CONFIG_SECTIONS},
  unknownLegacySection: { enabled: true }
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const finding = result.findings.find(
      (f) => f.ruleId === 'audit-config-unknown-field' && f.context === 'unknownLegacySection'
    );
    expect(finding).toBeDefined();
    expect(finding?.message).toContain(
      'Unknown or legacy top-level section "unknownLegacySection"'
    );
  });

  it('auto-fixes unknown/legacy top-level sections like presets from audit.config.ts', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  ${BASE_TEST_CONFIG_SECTIONS},
  presets: ['strict']
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await auditor.fix();

    const repairedContent = await fs.readFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      'utf-8'
    );
    expect(repairedContent).not.toContain('presets');
    expect(repairedContent).toContain("name: 'test-app'");
    expect(repairedContent).toContain('valibot:');
  });

  it('detects legacy paths.constantsRoots and reports audit-config-unknown-field', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: {
    srcRoots: ['src'],
    constantsRoots: ['src/constants']
  },
  ${BASE_TEST_CONFIG_SECTIONS}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const finding = result.findings.find(
      (f) => f.ruleId === 'audit-config-unknown-field' && f.context === 'paths.constantsRoots'
    );
    expect(finding).toBeDefined();
    expect(finding?.message).toContain('Unknown or legacy field "paths.constantsRoots"');
  });

  it('detects legacy constants.exemptGlobs and reports audit-config-unknown-field', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  constants: {
    exemptGlobs: ['src/**/*.ts']
  },
  ${buildDynamicTestConfigSections({ constants: undefined })}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const finding = result.findings.find(
      (f) => f.ruleId === 'audit-config-unknown-field' && f.context === 'constants.exemptGlobs'
    );
    expect(finding).toBeDefined();
    expect(finding?.message).toContain('Unknown or legacy field "constants.exemptGlobs"');
  });

  it('detects unknown fields in bundle.budgets and reports audit-config-unknown-field', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'] },
  bundle: {
    enabled: true,
    budgets: [
      { pattern: 'index', maxBytes: 1200 * 1024 }
    ]
  },
  ${buildDynamicTestConfigSections({ bundle: undefined })}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const finding = result.findings.find(
      (f) => f.ruleId === 'audit-config-unknown-field' && f.context === 'bundle.budgets.pattern'
    );
    expect(finding).toBeDefined();
    expect(finding?.message).toContain('Unknown field "bundle.budgets[0].pattern"');
  });

  it('detects unacknowledged coverage degradations when scripts contain code files', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: {
    srcRoots: ['src'],
    testRoots: ['tests'],
    scriptsRoots: ['scripts']
  },
  ${buildDynamicTestConfigSections({ coverage: { enabled: true } })}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'scripts'), { recursive: true });
    await fs.writeFile(path.join(tempDir, 'scripts', 'build.ts'), 'export const a = 1;', 'utf-8');

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const finding = result.findings.find(
      (f) => f.ruleId === 'audit-config-unacknowledged-degradation'
    );
    expect(finding).toBeDefined();
    expect(finding?.message).toContain("Path 'scripts' contains 1 code file(s)");
  });

  it('prohibits automatic repair of unacknowledged coverage degradations in fix mode (must be manually documented)', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: {
    srcRoots: ['src'],
    testRoots: ['tests'],
    scriptsRoots: ['scripts']
  },
  ${buildDynamicTestConfigSections({ coverage: { enabled: true } })}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'scripts'), { recursive: true });
    await fs.writeFile(path.join(tempDir, 'scripts', 'build.ts'), 'export const a = 1;', 'utf-8');

    const fixAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const fixResult = await fixAuditor.fix();
    const fixErrors = fixResult.findings.filter(
      (f) => f.ruleId === 'audit-config-unacknowledged-degradation'
    );
    // In accordance with the Anti-Bypass Mandate, fix mode must NOT inject acknowledged degradations automatically
    expect(fixErrors.length).toBeGreaterThan(0);

    const updatedConfig = await fs.readFile(
      path.join(tempDir, '.auditor', 'audit.config.ts'),
      'utf-8'
    );
    expect(updatedConfig).not.toContain('acknowledgedDegradations');
  });

  it('detects duplicate property keys and reports audit-config-duplicate-key', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'], srcRoots: ['lib'] },
  ${BASE_TEST_CONFIG_SECTIONS}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const dupKeyFinding = result.findings.find((f) => f.ruleId === 'audit-config-duplicate-key');
    expect(dupKeyFinding).toBeDefined();
    expect(dupKeyFinding?.context).toBe('srcRoots');
    expect(dupKeyFinding?.message).toContain("Duplicate property 'srcRoots'");
  });

  it('detects duplicate array entries and reports audit-config-duplicate-entry', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src', 'src'], testRoots: ['tests'] },
  ${BASE_TEST_CONFIG_SECTIONS}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const dupEntryFinding = result.findings.find(
      (f) => f.ruleId === 'audit-config-duplicate-entry'
    );
    expect(dupEntryFinding).toBeDefined();
    expect(dupEntryFinding?.context).toBe('src');
  });

  it('detects missing enabled in declared subsystems and auto-injects in fix mode', async () => {
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'], testRoots: ['tests'] },
  ${buildDynamicTestConfigSections({ constants: { exemptIdentifiers: [] } })}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const missingEnabled = result.findings.find(
      (f) => f.ruleId === 'audit-config-missing-enabled' && f.context === 'constants'
    );
    expect(missingEnabled).toBeDefined();

    // Auto-fix
    const fixAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await fixAuditor.fix();

    const repaired = await fs.readFile(path.join(tempDir, '.auditor', 'audit.config.ts'), 'utf-8');
    expect(repaired).toContain('enabled: true');
  });

  it('preserves user-cleared or narrowed exemption arrays without re-injecting default exemptions while still merging enforcement arrays', async () => {
    const expected = {
      enabled: true,
      exemptRules: ['js/structured-clone'],
      ignoreGlobs: ['legacy/**'],
      allowedHosts: ['localhost', '127.0.0.1'],
      testFragmentationWhitelist: ['legacy.test.ts'],
      plugins: ['oxc', 'typescript']
    };

    // Explicit empty or narrowed exemption arrays are preserved as intentional hardening
    expect(
      computeMissingConfigDiff(
        expected,
        {
          enabled: true,
          exemptRules: [],
          ignoreGlobs: [],
          allowedHosts: [],
          testFragmentationWhitelist: [],
          plugins: ['oxc', 'typescript']
        },
        true,
        'modernWebGuidance'
      )
    ).toBeUndefined();

    expect(
      computeMissingConfigDiff(
        expected,
        {
          enabled: true,
          exemptRules: ['other/rule'],
          ignoreGlobs: ['custom/**'],
          allowedHosts: ['127.0.0.1'],
          testFragmentationWhitelist: ['other.test.ts'],
          plugins: ['oxc', 'typescript']
        },
        true,
        'modernWebGuidance'
      )
    ).toBeUndefined();

    // Omitted exemption property still materializes the default
    expect(
      computeMissingConfigDiff(
        expected,
        {
          enabled: true,
          ignoreGlobs: [],
          allowedHosts: [],
          testFragmentationWhitelist: [],
          plugins: ['oxc', 'typescript']
        },
        true,
        'modernWebGuidance'
      )
    ).toEqual({ exemptRules: ['js/structured-clone'] });

    // Non-exemption enforcement arrays still report missing canonical entries
    expect(
      computeMissingConfigDiff(
        expected,
        {
          enabled: true,
          exemptRules: [],
          ignoreGlobs: [],
          allowedHosts: [],
          testFragmentationWhitelist: [],
          plugins: ['oxc']
        },
        true,
        'modernWebGuidance'
      )
    ).toEqual({ plugins: ['typescript'] });

    // Real disk fixture canary: ValidateAuditConfigAuditor.fix() must NOT re-inject 'js/structured-clone'
    const configContent = `
import { defineAuditConfig } from '${AUDIT_CONFIG_MODULE_PATH}';
export default defineAuditConfig({
  name: 'test-app',
  paths: { srcRoots: ['src'], testRoots: ['tests'] },
  ${buildDynamicTestConfigSections({
    modernWebGuidance: { enabled: true, exemptRules: [], maxFiles: 5000 }
  })}
});
    `;
    await fs.mkdir(path.join(tempDir, '.auditor'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.auditor', 'audit.config.ts'), configContent, 'utf-8');
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });

    const fixAuditor = new ValidateAuditConfigAuditor({ projectRoot: tempDir });
    await fixAuditor.fix();

    const repaired = await fs.readFile(path.join(tempDir, '.auditor', 'audit.config.ts'), 'utf-8');
    expect(repaired).toContain('"exemptRules": []');
    expect(repaired).not.toContain('js/structured-clone');
  });
});

describe('migrateLegacyAuditConfig', () => {
  let root: string;

  beforeEach(async () => {
    resetAuditConfig();
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-audit-config-'));
  });

  afterEach(async () => {
    resetAuditConfig();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('fails loudly while a configuration remains at the project root', async () => {
    await fs.writeFile(
      path.join(root, 'audit.config.ts'),
      'export default { name: "x" };\n',
      'utf-8'
    );
    expect(() => assertNoLegacyRootConfig(root)).toThrow(/auditor fix/);
    await expect(loadAuditConfig(root)).rejects.toThrow(/no longer supported/);
  });

  it('moves the config into .auditor/ and rebases relative imports via the AST', async () => {
    const code = [
      "import { defineAuditConfig } from './src/core/auditConfig.ts';",
      'export { helper } from "./scripts/helper.ts";',
      "import pkg from '@francogp/auditor';",
      "const lazy = () => import('./scripts/lazy.ts');",
      "export default defineAuditConfig({ name: './not-a-module.ts' });",
      ''
    ].join('\n');
    await fs.writeFile(path.join(root, 'audit.config.ts'), code, 'utf-8');

    expect(migrateLegacyAuditConfig(root)).toEqual(['audit.config.ts']);
    const migrated = await fs.readFile(path.join(root, '.auditor', 'audit.config.ts'), 'utf-8');
    expect(migrated).toContain("from '../src/core/auditConfig.ts'");
    expect(migrated).toContain('from "../scripts/helper.ts"');
    expect(migrated).toContain("from '@francogp/auditor'");
    expect(migrated).toContain("import('../scripts/lazy.ts')");
    expect(migrated).toContain("name: './not-a-module.ts'");
    expect(() => assertNoLegacyRootConfig(root)).not.toThrow();
  });

  it('refuses to overwrite an existing .auditor/ configuration', async () => {
    await fs.mkdir(path.join(root, '.auditor'));
    await fs.writeFile(path.join(root, '.auditor', 'audit.config.json'), '{}', 'utf-8');
    await fs.writeFile(path.join(root, 'audit.config.json'), '{}', 'utf-8');
    expect(() => migrateLegacyAuditConfig(root)).toThrow(/Both/);
  });

  it('is a no-op on already migrated projects', () => {
    expect(migrateLegacyAuditConfig(root)).toEqual([]);
  });

  it('registers auditor:dependencies in CORE_PACKAGE_SCRIPT_REQUIREMENTS', () => {
    const depScript = PackageScriptRegistry.get('auditor:dependencies');
    expect(depScript).toBeDefined();
    expect(depScript?.command).toBe('auditor-dependencies');
  });

  it('flags untracked .scss/.css files outside stylesRoots and srcRoots via audit-config-untracked-style-root', async () => {
    process.env.AUDIT_SUBPROCESS = 'true';
    await fs.mkdir(path.join(root, '.auditor'), { recursive: true });
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.mkdir(path.join(root, 'public', 'css'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'public', 'css', 'extra.scss'),
      '.extra { color: red; }\n',
      'utf-8'
    );
    await fs.writeFile(
      path.join(root, '.auditor', 'audit.config.ts'),
      `export default {
        name: 'untracked-style-test',
        paths: {
          srcRoots: ['src'],
          stylesRoots: []
        }
      };`,
      'utf-8'
    );

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: root, tasks: [] });
    const res = await auditor.audit();
    const findings = res.findings.filter((f) => f.ruleId === 'audit-config-untracked-style-root');
    expect(findings).toHaveLength(1);
    expect(findings[0]?.context).toBe('public/css');
  });

  it('excludes empty or placeholder-only directories from PATH_ROOT_KEYS materialization', async () => {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'index.ts'), 'export const ok = true;\n', 'utf-8');
    await fs.mkdir(path.join(root, 'scripts', 'setup', 'plugins'), { recursive: true });
    await fs.writeFile(path.join(root, 'scripts', 'setup', 'plugins', '.gitkeep'), '', 'utf-8');
    await fs.writeFile(path.join(root, 'scripts', 'setup', 'plugins', '.DS_Store'), '', 'utf-8');
    await fs.writeFile(path.join(root, 'scripts', 'setup', 'plugins', 'Thumbs.db'), '', 'utf-8');
    await fs.writeFile(
      path.join(root, 'scripts', 'setup', 'plugins', '01_sample.sh.sample'),
      '# sample\n',
      'utf-8'
    );

    const unified: Record<string, Record<string, unknown>> = {
      paths: {
        srcRoots: ['src'],
        scriptsRoots: ['src/cli', 'scripts'],
        codeRoots: ['src', 'scripts']
      }
    };

    applyFilesystemConstraintsToExpectedTree(unified, { persistence: { engine: 'none' } }, root);

    expect(unified.paths?.srcRoots).toEqual(['src']);
    expect(unified.paths?.scriptsRoots).toEqual([]);
    expect(unified.paths?.codeRoots).toEqual(['src']);
  });

  it('materializes PATH_ROOT_KEYS directories when at least one non-placeholder file exists', async () => {
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'index.ts'), 'export const ok = true;\n', 'utf-8');
    await fs.mkdir(path.join(root, 'scripts'), { recursive: true });
    await fs.writeFile(path.join(root, 'scripts', 'deploy.ts'), 'console.log("ok");\n', 'utf-8');

    const unified: Record<string, Record<string, unknown>> = {
      paths: {
        srcRoots: ['src'],
        scriptsRoots: ['scripts'],
        codeRoots: ['src', 'scripts']
      }
    };

    applyFilesystemConstraintsToExpectedTree(unified, { persistence: { engine: 'none' } }, root);

    expect(unified.paths?.scriptsRoots).toEqual(['scripts']);
    expect(unified.paths?.codeRoots).toEqual(['src', 'scripts']);
  });

  it('preserves fs.existsSync behavior for toolingFiles and persistence allowlists', async () => {
    await fs.writeFile(path.join(root, 'tsconfig.json'), '{}', 'utf-8');
    await fs.mkdir(path.join(root, 'db-empty'), { recursive: true });
    await fs.writeFile(path.join(root, 'db.sqlite'), '', 'utf-8');

    const unified: Record<string, Record<string, unknown>> = {
      paths: {
        toolingFiles: ['tsconfig.json', 'missing.json']
      },
      persistence: {
        allowedDatabaseDirs: ['db-empty', 'missing-dir'],
        allowedDatabaseFiles: ['db.sqlite', 'missing.sqlite']
      }
    };

    applyFilesystemConstraintsToExpectedTree(unified, { persistence: { engine: 'none' } }, root);

    expect(unified.paths?.toolingFiles).toEqual(['tsconfig.json']);
    expect(unified.persistence?.allowedDatabaseDirs).toEqual(['db-empty']);
    expect(unified.persistence?.allowedDatabaseFiles).toEqual(['db.sqlite']);
  });

  it('still fails loudly with audit-config-missing-path when scripts is explicitly declared but absent', async () => {
    await fs.mkdir(path.join(root, '.auditor'), { recursive: true });
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.auditor', 'audit.config.ts'),
      `export default {
        name: 'missing-scripts-test',
        paths: {
          srcRoots: ['src'],
          scriptsRoots: ['scripts']
        }
      };`,
      'utf-8'
    );

    const auditor = new ValidateAuditConfigAuditor({ projectRoot: root, tasks: [] });
    const res = await auditor.audit();
    const missing = res.findings.filter((f) => f.ruleId === 'audit-config-missing-path');
    expect(missing.length).toBeGreaterThanOrEqual(1);
    expect(missing.some((f) => f.message.includes('scripts'))).toBe(true);
  });

  it('materializes scripts and verifies real plugin files when scripts/setup/plugins has a real plugin', async () => {
    await fs.mkdir(path.join(root, '.auditor'), { recursive: true });
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(path.join(root, 'src', 'index.ts'), 'export const ok = true;\n', 'utf-8');
    const pluginsDir = path.join(root, 'scripts', 'setup', 'plugins');
    await fs.mkdir(pluginsDir, { recursive: true });
    await fs.writeFile(path.join(pluginsDir, '.gitkeep'), '', 'utf-8');
    await fs.writeFile(path.join(pluginsDir, '01_sample.sh.sample'), '# sample\n', 'utf-8');
    const customPlugin = path.join(pluginsDir, '01_custom.sh');
    await fs.writeFile(customPlugin, '\uFEFF#!/usr/bin/env bash\necho "bom"\n', 'utf-8');

    const unified: Record<string, Record<string, unknown>> = {
      paths: {
        srcRoots: ['src'],
        scriptsRoots: ['scripts'],
        codeRoots: ['src', 'scripts']
      }
    };
    applyFilesystemConstraintsToExpectedTree(unified, { persistence: { engine: 'none' } }, root);
    expect(unified.paths?.scriptsRoots).toEqual(['scripts']);
    expect(unified.paths?.codeRoots).toEqual(['src', 'scripts']);

    await fs.writeFile(
      path.join(root, '.auditor', 'audit.config.ts'),
      `export default {
        name: 'plugin-verify-test',
        paths: {
          srcRoots: ['src'],
          scriptsRoots: ['scripts']
        }
      };`,
      'utf-8'
    );

    const bomAuditor = new ValidateFileEncodingAuditor({ projectRoot: root, roots: ['scripts'] });
    const bomResult = await bomAuditor.audit();
    expect(bomResult.status).toBe('failed');
    expect(
      bomResult.findings.some(
        (f) =>
          f.ruleId === 'file-encoding-unwanted-bom' && Boolean(f.file?.includes('01_custom.sh'))
      )
    ).toBe(true);

    await fs.writeFile(customPlugin, '#!/usr/bin/env bash\necho "clean"\n', 'utf-8');
    const cleanAuditor = new ValidateFileEncodingAuditor({ projectRoot: root, roots: ['scripts'] });
    const cleanResult = await cleanAuditor.audit();
    expect(cleanResult.status).toBe('passed');
    expect(cleanResult.findings).toHaveLength(0);
  });
});
