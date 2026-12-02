import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect } from 'vite-plus/test';

import {
  buildDisplayTextImportStatement,
  discoverRecordKeyFindings,
  injectImportStatement,
  remediateRecordKeysInFile,
  resolveDisplayTextImportSpecifier
} from '../src/core/refactor/domainRecordKeyRemediator.ts';
import { DomainRefactorEngine } from '../src/core/refactor/domainRefactorEngine.ts';

describe('DomainRefactorEngine - Record String Key Remediation', () => {
  it('discovers open Record<string, T> but ignores Record<string, any> and Record<string, unknown>', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-domain-test-'));
    const testFile = path.join(tempDir, 'testData.ts');

    const content = `
export interface ItemRegistry {
  items: Record<string, number>;
  entities: Record<PropertyKey, boolean>;
  openUnknown: Record<string, unknown>;
  openAny: Record<string, any>;
}
`;
    fs.writeFileSync(testFile, content, 'utf-8');

    try {
      const findings = DomainRefactorEngine.discoverInFile(testFile);
      const recordFindings = findings.filter((f) => f.kind === 'record-string-key');

      expect(recordFindings).toHaveLength(2);
      expect(recordFindings[0]?.originalSnippet).toBe('Record<string, number>');
      expect(recordFindings[0]?.suggestedReplacement).toBe('Record<DisplayText, number>');

      expect(recordFindings[1]?.originalSnippet).toBe('Record<PropertyKey, boolean>');
      expect(recordFindings[1]?.suggestedReplacement).toBe('Record<DisplayText, boolean>');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('builds plan and safely applies replacements with automatic DisplayText import injection', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-domain-test-'));
    const testFile = path.join(tempDir, 'catalog.ts');

    const content = `import { ref } from 'vue';

export interface Catalog {
  scores: Record<string, number>;
}
`;
    fs.writeFileSync(testFile, content, 'utf-8');

    try {
      const findings = DomainRefactorEngine.discoverInFile(testFile);
      const plan = DomainRefactorEngine.buildDomainHygienePlan('test-plan', [testFile], findings);

      expect(plan.recordKeyReplacements?.length).toBe(1);
      expect(plan.recordKeyReplacements?.[0]?.replacementTypeRef).toBe(
        'Record<DisplayText, number>'
      );

      DomainRefactorEngine.applyPlan(tempDir, plan);

      const modified = fs.readFileSync(testFile, 'utf-8');
      expect(modified).toContain("import type { DisplayText } from '@francogp/auditor';");
      expect(modified).toContain('scores: Record<DisplayText, number>;');
      expect(modified).not.toContain('scores: Record<string, number>;');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('applies plan to Vue SFC <script setup> blocks seamlessly', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-domain-test-'));
    const testFile = path.join(tempDir, 'Component.vue');

    const content = `<template>
  <div class="user-map"></div>
</template>

<script setup lang="ts">
import { ref } from 'vue';

const map = ref<Record<string, { id: number; name: string }>>({});
</script>

<style scoped>
.user-map { color: blue; }
</style>
`;
    fs.writeFileSync(testFile, content, 'utf-8');

    try {
      const findings = DomainRefactorEngine.discoverInFile(testFile);
      const plan = DomainRefactorEngine.buildDomainHygienePlan('vue-plan', [testFile], findings);

      DomainRefactorEngine.applyPlan(tempDir, plan);

      const modified = fs.readFileSync(testFile, 'utf-8');
      expect(modified).toContain("import type { DisplayText } from '@francogp/auditor';");
      expect(modified).toContain('Record<DisplayText, { id: number; name: string }>');
      expect(modified).toContain('<template>');
      expect(modified).toContain('<style scoped>');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('remediates record keys in file and injects import directly via domainRecordKeyRemediator', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-remediator-test-'));
    const testFile = path.join(tempDir, 'data.ts');
    const content = 'export const registry: Record<string, number> = {};';
    fs.writeFileSync(testFile, content, 'utf-8');

    try {
      const res = remediateRecordKeysInFile(testFile, tempDir);
      expect(res.changed).toBe(true);
      expect(res.replacementCount).toBe(1);

      const updated = fs.readFileSync(testFile, 'utf-8');
      expect(updated).toContain("import type { DisplayText } from '@francogp/auditor';");
      expect(updated).toContain('Record<DisplayText, number>');

      const findings = discoverRecordKeyFindings(testFile, updated);
      expect(findings).toHaveLength(0);

      const injectedShebang = injectImportStatement(
        '#!/usr/bin/env node\nconsole.log(1);',
        'import x;',
        false
      );
      expect(injectedShebang.startsWith('#!/usr/bin/env node\nimport x;')).toBe(true);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('skips whitelisted infra IDs and comments while detecting naked domain parameters', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-domain-whitelist-'));
    const filePath = path.join(tempDir, 'sample.ts');
    const code = `
// heroId: string should be ignored inside comments
export function runSuite(suiteId: string, ruleId: string, heroId: string, orderStatus: string): void {
  console.log(suiteId, ruleId, heroId, orderStatus);
}
`;
    fs.writeFileSync(filePath, code, 'utf-8');

    try {
      const findings = DomainRefactorEngine.discoverInFile(filePath, {
        infraIdWhitelist: new Set(['suiteId', 'ruleId'])
      });

      const identifiers = findings.map((f) => f.identifier);
      expect(identifiers).not.toContain('suiteId');
      expect(identifiers).not.toContain('ruleId');
      expect(identifiers).toEqual(['heroId', 'orderStatus']);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('ignores single-word generic names, partial matches, and multiline template literals while preserving optionality', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-domain-ast-'));
    const filePath = path.join(tempDir, 'sample.ts');
    const code = `
const doc = \`
  heroId: string
  orderStatus: string
\`;
export interface Entity {
  readonly id: string;
  readonly heroStatus?: string;
  status: string;
  valid: string;
  guid: string;
  heroId?: string;
}
export function updateOrder(orderStatus: string = 'pending'): void {
  console.log(doc, orderStatus);
}
`;
    fs.writeFileSync(filePath, code, 'utf-8');

    try {
      const findings = DomainRefactorEngine.discoverInFile(filePath);
      const naked = findings.filter((f) => f.kind === 'naked-string-parameter');
      expect(naked.map((f) => f.identifier)).toEqual(['heroStatus', 'heroId', 'orderStatus']);

      const plan = DomainRefactorEngine.buildDomainHygienePlan('ast-plan', [filePath], findings);
      DomainRefactorEngine.applyPlan(tempDir, plan);
      const updated = fs.readFileSync(filePath, 'utf-8');
      expect(updated).toContain('readonly heroStatus?: HeroStatus;');
      expect(updated).toContain('heroId?: HeroId;');
      expect(updated).toContain("orderStatus: OrderStatus = 'pending'");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('respects disabledDomainRules selectively and resolves relative DisplayText imports inside @francogp/auditor', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-domain-self-'));
    const coreFile = path.join(tempDir, 'src', 'core', 'helper.ts');
    const suiteFile = path.join(tempDir, 'src', 'suites', 'check.ts');
    const contractFile = path.join(tempDir, 'src', 'core', 'auditContract.ts');
    fs.mkdirSync(path.dirname(coreFile), { recursive: true });
    fs.mkdirSync(path.dirname(suiteFile), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, 'package.json'),
      JSON.stringify({ name: '@francogp/auditor' }),
      'utf-8'
    );
    fs.writeFileSync(
      coreFile,
      'export interface MapHolder { items: Record<string, number>; }\nexport function fn(heroId: string): void { console.log(heroId); }\n',
      'utf-8'
    );

    try {
      expect(resolveDisplayTextImportSpecifier(coreFile, tempDir)).toBe('./auditContract.ts');
      expect(resolveDisplayTextImportSpecifier(suiteFile, tempDir)).toBe(
        '../core/auditContract.ts'
      );
      expect(resolveDisplayTextImportSpecifier(contractFile, tempDir)).toBeNull();
      expect(buildDisplayTextImportStatement(coreFile, tempDir)).toBe(
        "import type { DisplayText } from './auditContract.ts';"
      );

      const filtered = DomainRefactorEngine.discoverInFile(coreFile, {
        disabledDomainRules: new Set(['record-string-key'])
      });
      expect(filtered.some((f) => f.kind === 'record-string-key')).toBe(false);
      expect(filtered.some((f) => f.kind === 'naked-string-parameter')).toBe(true);

      const dupGuard = injectImportStatement(
        "import type { DisplayText } from './auditContract.ts';\nexport const x = 1;",
        "import type { DisplayText } from '@francogp/auditor';",
        false
      );
      expect(dupGuard.match(/DisplayText/g)).toHaveLength(1);

      const multilineDupGuard = injectImportStatement(
        "import type {\n  DisplayText\n} from './auditContract.ts';\nexport const x = 1;",
        "import type { DisplayText } from '@francogp/auditor';",
        false
      );
      expect(multilineDupGuard.match(/DisplayText/g)).toHaveLength(1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
