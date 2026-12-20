/**
 * tests/oxlint_real_canaries.test.ts
 *
 * Real end-to-end `vp lint -f json` canaries against on-disk `.ts` and `.vue`
 * fixtures, verifying @francogp/domain-type rules, Option 1 `no-async-in-computed`
 * split (.ts vs .vue), and clean compliance.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { DEFAULT_CANONICAL_LINT_RULES } from '../src/core/auditConfigDefaults.ts';
import { runRealVpLintJson } from './helpers/vpLintTestHelper.ts';

function writeCoreBadFixtures(dir: string): {
  readonly badDomainTs: string;
  readonly badSecurityTs: string;
  readonly badVue: string;
} {
  const badDomainTs = path.join(dir, 'bad_domain.ts');
  fs.writeFileSync(
    badDomainTs,
    [
      "export type StatusId = 'open' | string;",
      'export type ItemId = string;',
      'export const MAP_DATA: Record<string, number> = {};',
      "export const TAGS = ['alpha', 'beta'];",
      'export const SET_DATA = new Set(["a", "b"]);',
      'export const FLAG_BAD: true = true;',
      "export const REDUNDANT_ALIAS = 'ok';",
      'export const SUFFIX_CONST = "ERR";',
      'export function castTwice(v: number): string {',
      '  return v as unknown as string;',
      '}',
      'export function nowTs(): number {',
      '  return Date.now();',
      '}',
      ''
    ].join('\n'),
    'utf-8'
  );

  const badSecurityTs = path.join(dir, 'bad_security.ts');
  fs.writeFileSync(
    badSecurityTs,
    [
      'import { Client } from "pg";',
      'declare const supabase: { from(t: string): { select(c: string): Promise<unknown> } };',
      'declare const req: { query: string };',
      'declare const res: { redirect(u: string): void };',
      'declare const el: HTMLElement;',
      '',
      'export function risky(a: boolean, b: boolean, flag: boolean): void {',
      '  void a;',
      '  void b;',
      '  void flag;',
      '  const authToken = Math.random().toString(36);',
      '  void authToken;',
      '  localStorage.setItem("k", "v");',
      '  sessionStorage.setItem("k", "v");',
      '  res.redirect(req.query);',
      '  window.location.href = "/home";',
      '  el.addEventListener("click", () => {});',
      '  el.innerHTML = "<b>x</b>";',
      '  setInterval(() => {}, 1000);',
      '  const db = new Client();',
      '  void db;',
      '  void process.argv;',
      '}',
      '',
      'export async function badQuery(): Promise<void> {',
      '  await supabase.from("users").select("*");',
      '}',
      '',
      'export async function swallow(p: Promise<void>): Promise<void> {',
      '  await p.catch(() => {});',
      '}',
      ''
    ].join('\n'),
    'utf-8'
  );

  const badVue = path.join(dir, 'bad_sfc.vue');
  fs.writeFileSync(
    badVue,
    [
      '<template>',
      '  <div>{{ a }}</div>',
      '</template>',
      '<script lang="ts">',
      "import { watch, reactive } from 'vue';",
      'export default {',
      '  setup(props: { count: number }) {',
      '    const { a } = reactive({ a: 1 });',
      '    watch(props.count, () => {});',
      '    return { a };',
      '  }',
      '};',
      '</script>',
      ''
    ].join('\n'),
    'utf-8'
  );

  return { badDomainTs, badSecurityTs, badVue };
}

describe('Real vp lint Canaries (@francogp/domain-type)', () => {
  let tmpDir: string;

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxlint-real-canary-'));
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('CANARY: enforces Option 1 Oxlint-First rules (no-json-clone, no-redundant-spread-return, no-async-in-computed) on .ts and avoids .vue duplicate', () => {
    const badTs = path.join(tmpDir, 'bad_option1.ts');
    fs.writeFileSync(
      badTs,
      [
        'declare function computed<T>(fn: () => T): { value: T };',
        '',
        'export function cloneData(input: Record<string, number>): Record<string, number> {',
        '  return JSON.parse(JSON.stringify(input)) as Record<string, number>;',
        '}',
        '',
        'export function copyArray(items: readonly string[]): string[] {',
        '  return [...items];',
        '}',
        '',
        'export const asyncState = computed(async (): Promise<number> => 42);',
        ''
      ].join('\n'),
      'utf-8'
    );

    const badVue = path.join(tmpDir, 'bad_async.vue');
    fs.writeFileSync(
      badVue,
      [
        '<script setup lang="ts">',
        "import { computed } from 'vue';",
        'const asyncComp = computed(async (): Promise<number> => 42);',
        'void asyncComp;',
        '</script>',
        ''
      ].join('\n'),
      'utf-8'
    );

    const tsCodes = runRealVpLintJson([badTs]);
    expect(tsCodes.has('@francogp/domain-type(no-json-clone)')).toBe(true);
    expect(tsCodes.has('@francogp/domain-type(no-redundant-spread-return)')).toBe(true);
    expect(tsCodes.has('@francogp/domain-type(no-async-in-computed)')).toBe(true);

    const vueCodes = runRealVpLintJson([badVue]);
    expect(vueCodes.has('vue(no-async-in-computed-properties)')).toBe(true);
    expect(vueCodes.has('@francogp/domain-type(no-async-in-computed)')).toBe(false);
  });

  it('CANARY: detects domain, reactivity, security, storage, query, and GSAP plugin rules on real bad fixtures and reports 0 on clean fixtures', () => {
    const { badDomainTs, badSecurityTs, badVue } = writeCoreBadFixtures(tmpDir);

    const cleanTs = path.join(tmpDir, 'clean_module.ts');
    fs.writeFileSync(
      cleanTs,
      [
        'export function addNumbers(a: number, b: number): number {',
        '  return a + b;',
        '}',
        '',
        'export function cloneObject<T>(value: T): T {',
        '  return structuredClone(value);',
        '}',
        '',
        'export function passthroughItems(items: readonly string[]): readonly string[] {',
        '  return items;',
        '}',
        ''
      ].join('\n'),
      'utf-8'
    );

    const cleanVue = path.join(tmpDir, 'clean_sfc.vue');
    fs.writeFileSync(
      cleanVue,
      [
        '<template>',
        '  <div>{{ label }}</div>',
        '</template>',
        '<script setup lang="ts">',
        "import { computed } from 'vue';",
        'const label = computed((): string => "ready");',
        '</script>',
        ''
      ].join('\n'),
      'utf-8'
    );

    const domainCodes = runRealVpLintJson([badDomainTs]);
    expect([...domainCodes]).toEqual(
      expect.arrayContaining([
        '@francogp/domain-type(no-naked-string-union)',
        '@francogp/domain-type(no-record-string-key)',
        '@francogp/domain-type(no-broad-string-array)',
        '@francogp/domain-type(no-untyped-string-set-map)',
        '@francogp/domain-type(no-boolean-literal-annotation)',
        '@francogp/domain-type(no-double-cast-unknown)',
        '@francogp/domain-type(no-legacy-date)'
      ])
    );

    const securityCodes = runRealVpLintJson([badSecurityTs]);
    expect([...securityCodes]).toEqual(
      expect.arrayContaining([
        '@francogp/domain-type(no-boolean-trap-parameters)',
        '@francogp/domain-type(no-insecure-random)',
        '@francogp/domain-type(no-raw-local-storage)',
        '@francogp/domain-type(no-raw-session-storage)',
        '@francogp/domain-type(no-unvalidated-redirect)',
        '@francogp/domain-type(no-window-location-navigation)',
        '@francogp/domain-type(dom-event-leak)',
        '@francogp/domain-type(no-raw-html-injection)',
        '@francogp/domain-type(interval-leak)',
        '@francogp/domain-type(no-direct-database-instantiation)',
        '@francogp/domain-type(no-direct-process-argv)',
        '@francogp/domain-type(no-select-star-in-queries)',
        '@francogp/domain-type(require-paginated-queries)',
        '@francogp/domain-type(no-silent-promise-catch)'
      ])
    );

    const vueCodes = runRealVpLintJson([badVue]);
    expect([...vueCodes]).toEqual(
      expect.arrayContaining([
        '@francogp/domain-type(script-setup-required)',
        '@francogp/domain-type(no-destructured-reactive)',
        '@francogp/domain-type(watch-reactive-property-getter)'
      ])
    );

    const cleanTsCodes = runRealVpLintJson([cleanTs]);
    const cleanPluginDiagnostics = [...cleanTsCodes].filter((c) =>
      c.startsWith('@francogp/domain-type(')
    );
    expect(cleanPluginDiagnostics).toEqual([]);

    const cleanVueCodes = runRealVpLintJson([cleanVue]);
    const cleanVuePluginDiagnostics = [...cleanVueCodes].filter((c) =>
      c.startsWith('@francogp/domain-type(')
    );
    expect(cleanVuePluginDiagnostics).toEqual([]);

    const badGsapAndSecretsTs = path.join(tmpDir, 'bad_gsap_secrets.ts');
    fs.writeFileSync(
      badGsapAndSecretsTs,
      [
        "import gsap from 'gsap';",
        "import fs from 'node:fs';",
        'export const API_KEY = "AKIAIOSFODNN7CANARY1";',
        'export function animateBad(): void {',
        '  setTimeout(() => gsap.to(".box", { width: "100px" }), 250);',
        '  fs.readdirSync("src", { recursive: true });',
        '}',
        ''
      ].join('\n'),
      'utf-8'
    );
    const gsapCodes = runRealVpLintJson([badGsapAndSecretsTs]);
    expect([...gsapCodes]).toEqual(
      expect.arrayContaining([
        '@francogp/domain-type(no-gsap-banned-ui-timers)',
        '@francogp/domain-type(no-gsap-layout-properties)',
        '@francogp/domain-type(no-homebrew-file-walker)',
        '@francogp/domain-type(no-hardcoded-secrets)'
      ])
    );

    const testsDir = path.join(tmpDir, 'tests');
    fs.mkdirSync(testsDir, { recursive: true });
    const badPlaywrightTest = path.join(testsDir, 'e2e_bad.test.ts');
    fs.writeFileSync(
      badPlaywrightTest,
      [
        'declare const page: { locator(s: string): { click(opts?: { force?: boolean }): Promise<void> }; getByText(t: string): { click(): Promise<void> }; waitForTimeout(ms: number): Promise<void> };',
        'export async function badE2e(): Promise<void> {',
        '  await page.locator(".submit-btn").click({ force: true });',
        '  await page.getByText("Submit").click();',
        '  await page.waitForTimeout(500);',
        '}',
        ''
      ].join('\n'),
      'utf-8'
    );
    const playwrightCodes = runRealVpLintJson([badPlaywrightTest]);
    expect([...playwrightCodes]).toEqual(
      expect.arrayContaining([
        '@francogp/domain-type(playwright-id-locators-only)',
        '@francogp/domain-type(no-playwright-force-click)',
        '@francogp/domain-type(no-playwright-polling-waits)'
      ])
    );
  });

  it('CANARY: detects 100% of active @francogp/domain-type/* rules in DEFAULT_CANONICAL_LINT_RULES via real vp lint', () => {
    const allBadTs = path.join(tmpDir, 'bad_all_remaining.ts');
    fs.writeFileSync(
      allBadTs,
      [
        "import * as v from 'valibot';",
        "import { defineAsyncComponent } from 'vue';",
        "import { useAuthStore } from './stores/auth';",
        "import minimist from 'minimist';",
        "import fs from 'node:fs';",
        "import os from 'node:os';",
        "import path from 'node:path';",
        "import { DatabaseSync } from 'node:sqlite';",
        "import ffi from 'node:ffi';",
        "import domain from 'node:domain';",
        "import { TextEncoder } from 'node:util';",
        "import module from 'node:module';",
        "import gsap from 'gsap';",
        "import ScrollTrigger from 'gsap/ScrollTrigger';",
        '',
        'export type UserId = string;',
        'export type BadUnion = "active" | "idle";',
        'export type BadRecord = Record<string, unknown>;',
        'export const BAD_LIST = ["a", "b"];',
        'export const BAD_SET = new Set<string>();',
        'export const FLAG: true = true;',
        'const DEFAULT_TIMEOUT_MS = 100;',
        'const ALIAS_TIMEOUT = DEFAULT_TIMEOUT_MS;',
        'const RETRY_LIMIT_300 = 300;',
        '',
        'export const badSchema = v.unknown();',
        'export const badFallback = v.fallback(v.string(), "x");',
        'export const badDoubleCast = ("x" as unknown) as number;',
        'export const badDate = new Date();',
        'export const badClone = JSON.parse(JSON.stringify({ a: 1 }));',
        'export function badSpread(items: readonly string[]): string[] { return [...items]; }',
        'declare function computed<T>(fn: () => T): { value: T };',
        'export const badAsyncComputed = computed(async () => 1);',
        '',
        'const { token } = useAuthStore();',
        'const authStore = useAuthStore();',
        'authStore.$state.user = "x";',
        'declare const router: { beforeEach(cb: (to: unknown, from: unknown, next: () => void) => void): void };',
        'router.beforeEach((to: unknown, from: unknown, next: () => void) => { next(); });',
        'export const routes = [{ path: "/home", component: defineAsyncComponent(() => import("./Home.vue")) }];',
        '',
        'export function badCatch(): void {',
        '  try { JSON.parse("{"); } catch (err) { console.log(err.message); }',
        '}',
        '',
        'export function badSwitch(kind: number): number {',
        '  switch (kind) {',
        '    case 1: return 1; case 2: return 2; case 3: return 3; case 4: return 4;',
        '    case 5: return 5; case 6: return 6; case 7: return 7; case 8: return 8;',
        '    case 9: return 9; case 10: return 10; default: return 0;',
        '  }',
        '}',
        '',
        'export const corsHeaders = { "Access-Control-Allow-Origin": "*" };',
        'export function badSecurity(flag: boolean, argFlag: string, res: { redirect(u: string): void }, req: { query: { next: string } }): void {',
        '  if (flag) { console.log(argFlag, ALIAS_TIMEOUT, RETRY_LIMIT_300, token); }',
        '  const tok = Math.random().toString(36);',
        '  window.location.href = argFlag;',
        '  res.redirect(req.query.next);',
        '  localStorage.setItem("k", tok);',
        '  sessionStorage.getItem("k");',
        '  document.body.innerHTML = argFlag;',
        '  window.addEventListener("resize", () => {});',
        '  setInterval(() => {}, 1000);',
        '  Promise.resolve().catch(() => {});',
        '  if (argFlag.startsWith("--port")) { console.log(corsHeaders); }',
        '  eval("1 + 1");',
        '  minimist(process.argv);',
        '  fs.readFileSync(0, "utf-8");',
        '  fs.readFileSync(process.env.USER_FILE, "utf-8");',
        '  const concat = __dirname + "/data/file.txt";',
        '  const filePath = path.join(os.tmpdir(), "canary.txt");',
        '  const parts = filePath.split("/");',
        '  const tmpPath = "/tmp/canary.txt";',
        '  fetch(argFlag);',
        '  console.log(concat, parts, tmpPath);',
        '}',
        '',
        'export const SECRET_KEY = "AKIAIOSFODNN7CANARY1";',
        'export async function badDb(db: { query(id: string): Promise<unknown> }, ids: string[]): Promise<void> {',
        '  const localDb = new DatabaseSync(":memory:");',
        '  await localDb.exec("SELECT * FROM users");',
        '  for (const id of ids) { await db.query(id); }',
        '}',
        '',
        'export function badNode26(): unknown {',
        '  module.register("./hook.js");',
        '  const db = new DatabaseSync(":memory:");',
        '  fs.writeFileSync(`${os.tmpdir()}/tmp-${Date.now()}.txt`, "x");',
        '  const st = fs.statSync("/tmp");',
        '  const m = st.mtime;',
        '  let mime: unknown = null;',
        '  try { mime = new MIMEType("text/plain"); } catch { mime = null; }',
        '  return { ffi, domain, enc: new TextEncoder(), db, m, mime };',
        '}',
        '',
        'declare const tl: { to(t: string, vars: Record<string, unknown>): void };',
        'export function badGsap(): void {',
        '  gsap.to(".box", 0.5, { width: "100px" });',
        '  setTimeout(() => gsap.to(".box", { x: 10 }), 250);',
        '  gsap.context(() => {});',
        '  tl.to(".box", { scrollTrigger: ".box" });',
        '  ScrollTrigger.create({ trigger: ".box", markers: true });',
        '  fs.readdirSync("src", { recursive: true });',
        '}',
        '',
        'export const badRuleMeta = { ruleId: "bad-rule", description: "This description is deliberately way longer than sixty characters total!" };',
        'export class FakeCanaryAuditor {}',
        ''
      ].join('\n'),
      'utf-8'
    );

    const badSuppressionTs = path.join(tmpDir, 'bad_suppression.ts');
    fs.writeFileSync(
      badSuppressionTs,
      ['// @ts-nocheck', 'export const suppressed = 1;', ''].join('\n'),
      'utf-8'
    );

    const testsDir = path.join(tmpDir, 'tests');
    fs.mkdirSync(testsDir, { recursive: true });
    const allBadTest = path.join(testsDir, 'all_bad.test.ts');
    fs.writeFileSync(
      allBadTest,
      [
        'declare const vi: { mock(m: string): void };',
        'declare const it: (name: string, fn: () => void, timeout?: number) => void;',
        'declare const page: { locator(s: string): { click(opts?: { force?: boolean }): Promise<void> }; getByText(t: string): { click(): Promise<void> }; waitForTimeout(ms: number): Promise<void> };',
        'vi.mock("../src/database/client");',
        'it("slow test", async () => {',
        '  await page.locator(".btn").click({ force: true });',
        '  await page.getByText("Go").click();',
        '  await page.waitForTimeout(500);',
        '}, 90000);',
        ''
      ].join('\n'),
      'utf-8'
    );

    const badMockTs = path.join(tmpDir, 'bad_mock_outside_tests.ts');
    fs.writeFileSync(
      badMockTs,
      [
        'import sass from "sass";',
        'sass.renderSync({ file: "a.scss" });',
        'declare const vi: { mock(m: string): void };',
        'vi.mock("../src/database/client");',
        ''
      ].join('\n'),
      'utf-8'
    );

    const coreFixtures = writeCoreBadFixtures(tmpDir);
    const detected = new Set<string>([
      ...runRealVpLintJson([
        coreFixtures.badDomainTs,
        coreFixtures.badSecurityTs,
        coreFixtures.badVue
      ]),
      ...runRealVpLintJson([allBadTs]),
      ...runRealVpLintJson([badSuppressionTs]),
      ...runRealVpLintJson([allBadTest]),
      ...runRealVpLintJson([badMockTs])
    ]);

    // Oxlint's built-in Vue SFC extractor forwards only <script> blocks to JS plugins;
    // these 3 <template>-scanning rules are covered in tests/domain_type_oxlint_plugin.test.ts.
    const OXLINT_VUE_TEMPLATE_JS_BRIDGE_RULES = new Set([
      '@francogp/domain-type(vue-template-quote-escaping)',
      '@francogp/domain-type(no-data-provider-in-template)',
      '@francogp/domain-type(no-unscoped-component-selectors)'
    ]);

    const expectedRules = Object.keys(DEFAULT_CANONICAL_LINT_RULES)
      .filter((key) => key.startsWith('@francogp/domain-type/'))
      .map((key) => `@francogp/domain-type(${key.replace('@francogp/domain-type/', '')})`)
      .filter((code) => !OXLINT_VUE_TEMPLATE_JS_BRIDGE_RULES.has(code));

    const missing = expectedRules.filter((code) => !detected.has(code));
    expect(missing).toEqual([]);
  });

  it('CANARY: every @francogp/domain-type rule in DEFAULT_CANONICAL_LINT_RULES is registered as error', () => {
    const pluginRules = Object.entries(DEFAULT_CANONICAL_LINT_RULES).filter(([key]) =>
      key.startsWith('@francogp/domain-type/')
    );
    expect(pluginRules.length).toBeGreaterThanOrEqual(70);
    for (const [, severity] of pluginRules) {
      expect(severity).toBe('error');
    }
    expect(DEFAULT_CANONICAL_LINT_RULES['@francogp/domain-type/no-json-clone']).toBe('error');
    expect(DEFAULT_CANONICAL_LINT_RULES['@francogp/domain-type/no-redundant-spread-return']).toBe(
      'error'
    );
    expect(DEFAULT_CANONICAL_LINT_RULES['@francogp/domain-type/no-async-in-computed']).toBe(
      'error'
    );
  });
});
