import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { normalizePosixPath } from '../src/core/safePath.ts';
import {
  DocumentationLanguageAuditor,
  ROOT_GENERATED_PROTOCOL_FILES
} from '../src/suites/documentation/validate_documentation_language.ts';

const tempDirs: string[] = [];

function createTempRepo(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-lang-proto-'));
  tempDirs.push(dir);
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf8');
  }
  return dir;
}

const SPANISH_DOC =
  '# Protocolo\n\nEste documento explica cómo ejecutar las herramientas de análisis estático y las pruebas de mutación en este repositorio.\n';

const ENGLISH_DOC =
  '# Protocol\n\nThis document explains how to execute the static analysis tools and mutation testing workflows in this repository.\n';

beforeEach(() => {
  process.env.AUDIT_SUBPROCESS = '1';
  vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.AUDIT_SUBPROCESS;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ROOT_GENERATED_PROTOCOL_FILES language exemptions', () => {
  it('exempts root PROTOCOLO.md in en repos while still flagging nested docs/sub/PROTOCOLO.md', async () => {
    expect(ROOT_GENERATED_PROTOCOL_FILES.has('PROTOCOLO.md')).toBe(true);
    expect(ROOT_GENERATED_PROTOCOL_FILES.has('PROTOCOLO.en.md')).toBe(true);

    const projectRoot = createTempRepo({
      'PROTOCOLO.md': SPANISH_DOC,
      'docs/sub/PROTOCOLO.md': SPANISH_DOC
    });

    const auditor = new DocumentationLanguageAuditor({
      projectRoot,
      language: 'en',
      exemptions: []
    });
    const result = await auditor.audit();

    const violations = result.findings.filter((v) => v.ruleId === 'docs-unauthorized-language');
    expect(violations.some((v) => v.file === 'PROTOCOLO.md')).toBe(false);
    expect(
      violations.some((v) => normalizePosixPath(v.file ?? '').endsWith('docs/sub/PROTOCOLO.md'))
    ).toBe(true);
  });

  it('exempts root PROTOCOLO.en.md in es repos while still flagging nested docs/sub/PROTOCOLO.en.md', async () => {
    const projectRoot = createTempRepo({
      'PROTOCOLO.en.md': ENGLISH_DOC,
      'docs/sub/PROTOCOLO.en.md': ENGLISH_DOC
    });

    const auditor = new DocumentationLanguageAuditor({
      projectRoot,
      language: 'es',
      exemptions: []
    });
    const result = await auditor.audit();

    const violations = result.findings.filter((v) => v.ruleId === 'docs-unauthorized-language');
    expect(violations.some((v) => v.file === 'PROTOCOLO.en.md')).toBe(false);
    expect(
      violations.some((v) => normalizePosixPath(v.file ?? '').endsWith('docs/sub/PROTOCOLO.en.md'))
    ).toBe(true);
  });
});
