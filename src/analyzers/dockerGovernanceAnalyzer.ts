/**
 * src/analyzers/dockerGovernanceAnalyzer.ts
 *
 * PURE DOCKER & COMPOSE GOVERNANCE ANALYZER (Node.js 26+ Native)
 *
 * Static analysis for Dockerfile and Compose YAML files:
 *   - Reuses scriptCommandExtractors.ts for Dockerfile RUN / heredoc / continuation parsing.
 *   - Reuses modernDomAstUtils.ts offsets with yaml.parseDocument for Compose AST inspection.
 *   - Enforces build-stage hygiene, distroless compatibility, secret isolation, and Compose healthchecks.
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
  type Node,
  type Pair,
  type YAMLMap
} from 'yaml';

import { extractCommandsFromDockerfile } from '../core/scriptCommandExtractors.ts';
import { computeRawLineOffsets, getLineFromRawOffsets } from './modernDomAstUtils.ts';

export const DOCKERFILE_GOVERNANCE_RULES = [
  'docker-missing-buildkit-syntax',
  'docker-unpinned-base-image',
  'docker-missing-multistage',
  'docker-root-runtime-user',
  'docker-secret-in-image',
  'docker-missing-cache-mount',
  'docker-shell-form-entrypoint'
] as const;

export const COMPOSE_GOVERNANCE_RULES = [
  'docker-compose-unpinned-image',
  'docker-compose-hardcoded-secret',
  'docker-compose-unhealthy-depends'
] as const;

export const DOCKER_GOVERNANCE_RULES = [
  ...DOCKERFILE_GOVERNANCE_RULES,
  ...COMPOSE_GOVERNANCE_RULES
] as const;

export type DockerGovernanceRuleId = (typeof DOCKER_GOVERNANCE_RULES)[number];

export interface DockerGovernanceFinding {
  readonly ruleId: DockerGovernanceRuleId;
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly fixable: boolean;
}

export interface DockerGovernanceOptions {
  readonly projectRoot: string;
  readonly dockerfilePaths: readonly string[];
  readonly composePaths: readonly string[];
  readonly requireComposeHealthchecks: boolean;
}

interface LogicalInstruction {
  readonly keyword: string;
  readonly args: string;
  readonly line: number;
}

interface DockerStage {
  readonly fromLine: number;
  readonly imageRef: string;
  readonly alias?: string;
  readonly instructions: LogicalInstruction[];
}

interface ParsedDockerfile {
  readonly hasSyntaxDirective: boolean;
  readonly globalArgs: ReadonlyMap<string, string>;
  readonly stages: readonly DockerStage[];
  readonly hasExecHealthcheck: boolean;
}

interface ComposeServiceInfo {
  readonly name: string;
  readonly hasDirectHealthcheck: boolean;
  readonly networkModeTarget?: string;
  readonly isDatastore: boolean;
  readonly buildDockerfile?: string;
}

interface ComposeScanContext {
  readonly relPath: string;
  readonly lineOffsets: readonly number[];
  readonly findings: DockerGovernanceFinding[];
}

const SENSITIVE_KEY_PATTERN =
  /(?:^|_)(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|ACCESS_KEY|AUTH_KEY|CLIENT_SECRET|NPM_TOKEN|GITHUB_TOKEN|AWS_SECRET)(?:$|_)/i;

const BENIGN_KEY_PATTERN =
  /(?:PRIMARY_KEY|FOREIGN_KEY|CACHE_KEY|PUBLIC_KEY|TOKEN_TTL|TOKEN_EXPIRY|KEY_PREFIX|PASSWORD_MIN_LENGTH|SECRET_HEADER|PUBLIC_TOKEN)/i;

const SENSITIVE_FILE_PATTERN =
  /(?:^|\/)(?:\.env(?:\.[^/\s]+)?|\.npmrc|\.pypirc|\.netrc|id_rsa|id_ed25519|[^/\s]+\.(?:pem|p12))$/i;

const BUILD_COMMAND_PATTERN =
  /\b(?:npm\s+run\s+build|vp\s+build|vite\s+build|pnpm\s+(?:run\s+)?build|yarn\s+build|tsc\b|go\s+build\b|cargo\s+build\b|webpack\b|rollup\b|esbuild\b)\b/i;

const COMPILER_TOOLCHAIN_PATTERN = /\b(?:build-base|build-essential|gcc|g\+\+|make|python3-dev)\b/i;

const DATASTORE_IMAGE_PATTERN =
  /(?:^|\/)(?:postgres(?:ql)?|pgvector|mysql|mariadb|redis|valkey|mongo(?:db)?|rabbitmq|kafka)(?:$|:|@|-)/i;

const UTF8_BOM = '\uFEFF';

function scalarToString(node: unknown): string {
  if (!isScalar(node)) return '';
  const val = node.value;
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return '';
}

function isSensitiveKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed || BENIGN_KEY_PATTERN.test(trimmed)) return false;
  return SENSITIVE_KEY_PATTERN.test(trimmed);
}

function isEnvInterpolation(value: string): boolean {
  const trimmed = value.trim();
  return /^\$\{[A-Za-z_][A-Za-z0-9_]*(?:[:?\-+].*)?\}$/.test(trimmed);
}

function stripSurroundingQuotes(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

function isBlankOrPlaceholderValue(value: string): boolean {
  const unquoted = stripSurroundingQuotes(value);
  return unquoted.length === 0 || isEnvInterpolation(unquoted);
}

function isDigestPinned(imageRef: string): boolean {
  return /@sha256:[a-f0-9]{64}/i.test(imageRef);
}

function extractTagPart(imageRef: string): string | undefined {
  const withoutDigest = imageRef.split('@')[0] ?? imageRef;
  const lastSlash = withoutDigest.lastIndexOf('/');
  const lastColon = withoutDigest.lastIndexOf(':');
  if (lastColon <= lastSlash) return undefined;
  return withoutDigest.slice(lastColon + 1);
}

function isDebugVariantTag(tag: string | undefined): boolean {
  if (!tag) return false;
  const lower = tag.toLowerCase();
  return lower === 'debug' || lower === 'debug-nonroot' || lower.endsWith('-debug');
}

function isDistrolessImage(imageRef: string): boolean {
  return /(?:^|\/)distroless\//i.test(imageRef);
}

function isUnpinnedExternalImage(imageRef: string): boolean {
  if (isDigestPinned(imageRef)) return false;
  const tag = extractTagPart(imageRef);
  return !tag || tag.toLowerCase() === 'latest';
}

function joinContinuedLines(
  lines: readonly string[],
  startIdx: number
): {
  readonly joined: string;
  readonly nextIdx: number;
} {
  let idx = startIdx;
  const chunks = [(lines[idx] ?? '').trim()];
  while (chunks[chunks.length - 1]!.endsWith('\\') && idx + 1 < lines.length) {
    const last = chunks.pop()!;
    chunks.push(last.slice(0, -1).trimEnd());
    const nextLine = (lines[++idx] ?? '').trim();
    if (!nextLine.startsWith('#')) {
      chunks.push(nextLine);
    }
  }
  return {
    joined: chunks.join(' ').replace(/\s+/g, ' ').trim(),
    nextIdx: idx
  };
}

function skipHeredocLines(
  lines: readonly string[],
  startIdx: number,
  keyword: string,
  args: string
): number {
  if (keyword !== 'RUN' && keyword !== 'COPY') return startIdx;
  const match = args.match(/^<<-?\s*['"]?(\w+)['"]?/);
  if (!match) return startIdx;
  const marker = match[1]!;
  let idx = startIdx;
  while (idx + 1 < lines.length) {
    idx++;
    if ((lines[idx] ?? '').trim() === marker) break;
  }
  return idx;
}

function recordGlobalArg(args: string, globalArgs: Map<string, string>): void {
  const eqIdx = args.indexOf('=');
  if (eqIdx <= 0) return;
  const name = args.slice(0, eqIdx).trim();
  const val = stripSurroundingQuotes(args.slice(eqIdx + 1));
  globalArgs.set(name, val);
}

function createDockerStageFromArgs(fromLine: number, args: string): DockerStage | null {
  const fromMatch = args.match(/^(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i);
  if (!fromMatch) return null;
  return {
    fromLine,
    imageRef: fromMatch[1]!,
    alias: fromMatch[2],
    instructions: []
  };
}

function parseLogicalKeywordArgs(
  joined: string
): { readonly keyword: string; readonly args: string } | null {
  const spaceIdx = joined.search(/\s/);
  if (spaceIdx === -1) return null;
  return {
    keyword: joined.slice(0, spaceIdx).toUpperCase(),
    args: joined.slice(spaceIdx + 1).trim()
  };
}

function parseDockerfileStages(content: string): ParsedDockerfile {
  const stripped = content.startsWith(UTF8_BOM) ? content.slice(1) : content;
  const lines = stripped.replace(/\r\n/g, '\n').split('\n');

  let hasSyntaxDirective = false;
  let inTopDirectives = true;
  const globalArgs = new Map<string, string>();
  const stages: DockerStage[] = [];
  let currentStage: DockerStage | null = null;
  let hasExecHealthcheck = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? '').trim();
    if (inTopDirectives && /^#\s*(?:syntax|escape)\s*=/i.test(trimmed)) {
      hasSyntaxDirective =
        hasSyntaxDirective || /^#\s*syntax\s*=\s*docker\/dockerfile\b/i.test(trimmed);
      continue;
    }
    if (!trimmed || trimmed.startsWith('#')) {
      if (trimmed) inTopDirectives = false;
      continue;
    }
    inTopDirectives = false;

    const startLine = i + 1;
    const { joined, nextIdx } = joinContinuedLines(lines, i);
    i = nextIdx;

    const parsed = parseLogicalKeywordArgs(joined);
    if (!parsed) continue;
    i = skipHeredocLines(lines, i, parsed.keyword, parsed.args);

    if (parsed.keyword === 'FROM') {
      const nextStage = createDockerStageFromArgs(startLine, parsed.args);
      if (nextStage) {
        currentStage = nextStage;
        stages.push(nextStage);
      }
      continue;
    }

    if (!currentStage) {
      if (parsed.keyword === 'ARG') recordGlobalArg(parsed.args, globalArgs);
      continue;
    }

    if (parsed.keyword === 'HEALTHCHECK' && /\bCMD\s*\[/i.test(parsed.args)) {
      hasExecHealthcheck = true;
    }
    currentStage.instructions.push({ keyword: parsed.keyword, args: parsed.args, line: startLine });
  }

  return { hasSyntaxDirective, globalArgs, stages, hasExecHealthcheck };
}

function resolveStageImageRef(rawRef: string, globalArgs: ReadonlyMap<string, string>): string {
  return rawRef.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (full, name: string) => {
    return globalArgs.get(name) ?? full;
  });
}

function checkInstructionSecrets(
  file: string,
  inst: LogicalInstruction,
  findings: DockerGovernanceFinding[]
): void {
  if (inst.keyword === 'ARG' || inst.keyword === 'ENV') {
    const eqIdx = inst.args.indexOf('=');
    let key: string;
    let value: string;
    if (eqIdx > 0) {
      key = inst.args.slice(0, eqIdx).trim();
      value = inst.args.slice(eqIdx + 1).trim();
    } else if (inst.keyword === 'ENV') {
      const parts = inst.args.split(/\s+/);
      if (parts.length < 2) return;
      key = parts[0]!;
      value = parts.slice(1).join(' ');
    } else {
      return;
    }

    if (isSensitiveKey(key) && !isBlankOrPlaceholderValue(value)) {
      findings.push({
        ruleId: 'docker-secret-in-image',
        file,
        line: inst.line,
        message: `Sensitive key "${key}" assigned a literal value in ${inst.keyword}`,
        fixable: false
      });
    }
    return;
  }

  if (inst.keyword !== 'COPY' && inst.keyword !== 'ADD') return;
  const tokens = inst.args.split(/\s+/).filter((t) => !t.startsWith('--'));
  if (tokens.length < 2) return;

  for (const src of tokens.slice(0, -1)) {
    const normalized = stripSurroundingQuotes(src);
    if (SENSITIVE_FILE_PATTERN.test(normalized)) {
      findings.push({
        ruleId: 'docker-secret-in-image',
        file,
        line: inst.line,
        message: `Credential file "${normalized}" copied into image layer via ${inst.keyword}`,
        fixable: false
      });
    }
  }
}

function checkRunCacheMounts(
  file: string,
  inst: LogicalInstruction,
  findings: DockerGovernanceFinding[]
): void {
  const args = inst.args;
  const hasCacheMount = /--mount=type=cache\b/i.test(args);
  const hasLockedSharing = /--mount=type=cache[^\s]*sharing=locked\b/i.test(args);

  for (const seg of args.split(/\s*(?:&&|;|\|\|)\s*/)) {
    if (/\bnpm\s+(?:ci|install)\b/i.test(seg) && !hasCacheMount) {
      findings.push({
        ruleId: 'docker-missing-cache-mount',
        file,
        line: inst.line,
        message: 'npm ci/install without BuildKit --mount=type=cache',
        fixable: false
      });
      return;
    }
    if (/\bapt-get\s+(?:install|update)\b/i.test(seg)) {
      if (!hasCacheMount || !hasLockedSharing) {
        findings.push({
          ruleId: 'docker-missing-cache-mount',
          file,
          line: inst.line,
          message: 'apt-get requires --mount=type=cache with sharing=locked',
          fixable: false
        });
        return;
      }
      if (/\bapt-get\s+install\b/i.test(seg) && !/--no-install-recommends\b/i.test(seg)) {
        findings.push({
          ruleId: 'docker-missing-cache-mount',
          file,
          line: inst.line,
          message: 'apt-get install requires --no-install-recommends',
          fixable: false
        });
        return;
      }
    }
    if (
      /\bapk\s+add\b/i.test(seg) &&
      !/--no-cache\b/i.test(seg) &&
      (!hasCacheMount || !hasLockedSharing)
    ) {
      findings.push({
        ruleId: 'docker-missing-cache-mount',
        file,
        line: inst.line,
        message: 'apk add requires --no-cache or --mount=type=cache,sharing=locked',
        fixable: false
      });
      return;
    }
  }
}

function validateStageBaseImage(options: {
  readonly relPath: string;
  readonly stage: DockerStage;
  readonly resolvedRef: string;
  readonly isFinalStage: boolean;
  readonly isStageAlias: boolean;
  readonly findings: DockerGovernanceFinding[];
}): void {
  const { relPath, stage, resolvedRef, isFinalStage, isStageAlias, findings } = options;
  if (resolvedRef.toLowerCase() === 'scratch' || isStageAlias || resolvedRef.includes('$')) {
    return;
  }
  const tag = extractTagPart(resolvedRef);
  if (isFinalStage && isDebugVariantTag(tag)) {
    findings.push({
      ruleId: 'docker-unpinned-base-image',
      file: relPath,
      line: stage.fromLine,
      message: `Debug base image variant "${resolvedRef}" is not allowed in final runtime stage`,
      fixable: false
    });
    return;
  }
  if (isUnpinnedExternalImage(resolvedRef)) {
    findings.push({
      ruleId: 'docker-unpinned-base-image',
      file: relPath,
      line: stage.fromLine,
      message: `Base image "${resolvedRef}" must be pinned with a specific version tag or @sha256 digest`,
      fixable: false
    });
  }
}

function validateFinalStageUser(options: {
  readonly relPath: string;
  readonly stage: DockerStage;
  readonly resolvedRef: string;
  readonly isStageAlias: boolean;
  readonly lastUser: { readonly value: string; readonly line: number } | undefined;
  readonly findings: DockerGovernanceFinding[];
}): void {
  const { relPath, stage, resolvedRef, isStageAlias, lastUser, findings } = options;
  if (resolvedRef.toLowerCase() === 'scratch' || isStageAlias) return;
  const tag = extractTagPart(resolvedRef);
  if (isDistrolessImage(resolvedRef) && tag?.toLowerCase() === 'nonroot') return;

  const userName = lastUser?.value.split(':')[0]?.trim().toLowerCase();
  if (!lastUser || userName === 'root' || userName === '0') {
    findings.push({
      ruleId: 'docker-root-runtime-user',
      file: relPath,
      line: lastUser?.line ?? stage.fromLine,
      message: 'Final runtime stage runs as root; set a non-root USER (or use distroless :nonroot)',
      fixable: false
    });
  }
}

function analyzeDockerfile(
  relPath: string,
  content: string
): { readonly findings: DockerGovernanceFinding[]; readonly hasExecHealthcheck: boolean } {
  const findings: DockerGovernanceFinding[] = [];
  const { hasSyntaxDirective, globalArgs, stages, hasExecHealthcheck } =
    parseDockerfileStages(content);

  const extractedRunCommands = extractCommandsFromDockerfile(content);
  const extractedBuildLines = new Set(
    extractedRunCommands
      .filter((cmd) => BUILD_COMMAND_PATTERN.test(cmd.rawText))
      .map((cmd) => cmd.lineNum)
  );

  if (stages.length > 0 && !hasSyntaxDirective) {
    findings.push({
      ruleId: 'docker-missing-buildkit-syntax',
      file: relPath,
      line: 1,
      message: 'Missing `# syntax=docker/dockerfile:1` BuildKit parser directive',
      fixable: true
    });
  }

  const stageAliases = new Set<string>();
  const finalIdx = stages.length - 1;

  for (let idx = 0; idx < stages.length; idx++) {
    const stage = stages[idx]!;
    const isFinalStage = idx === finalIdx;
    const resolvedRef = resolveStageImageRef(stage.imageRef, globalArgs);
    const isStageAlias = stageAliases.has(resolvedRef.toLowerCase());
    if (stage.alias) stageAliases.add(stage.alias.toLowerCase());

    validateStageBaseImage({
      relPath,
      stage,
      resolvedRef,
      isFinalStage,
      isStageAlias,
      findings
    });

    let hasBuildStep = false;
    let lastUser: { readonly value: string; readonly line: number } | undefined;

    for (const inst of stage.instructions) {
      checkInstructionSecrets(relPath, inst, findings);
      if (inst.keyword === 'RUN') {
        checkRunCacheMounts(relPath, inst, findings);
        if (
          extractedBuildLines.has(inst.line) ||
          BUILD_COMMAND_PATTERN.test(inst.args) ||
          COMPILER_TOOLCHAIN_PATTERN.test(inst.args)
        ) {
          hasBuildStep = true;
        }
      } else if (inst.keyword === 'USER') {
        lastUser = { value: inst.args.trim(), line: inst.line };
      } else if (isFinalStage && (inst.keyword === 'CMD' || inst.keyword === 'ENTRYPOINT')) {
        if (!inst.args.trim().startsWith('[')) {
          findings.push({
            ruleId: 'docker-shell-form-entrypoint',
            file: relPath,
            line: inst.line,
            message: `${inst.keyword} uses shell form; use JSON exec form ["..."] for distroless and SIGTERM compatibility`,
            fixable: false
          });
        }
      }
    }

    if (stages.length === 1 && hasBuildStep) {
      findings.push({
        ruleId: 'docker-missing-multistage',
        file: relPath,
        line: stage.fromLine,
        message:
          'Single-stage Dockerfile runs build/compile steps; split into multi-stage deps/build/runtime',
        fixable: false
      });
    }
    if (isFinalStage) {
      validateFinalStageUser({
        relPath,
        stage,
        resolvedRef,
        isStageAlias,
        lastUser,
        findings
      });
    }
  }

  return { findings, hasExecHealthcheck };
}

function getYamlLine(node: Node | null | undefined, lineOffsets: readonly number[]): number {
  const offset = node?.range?.[0];
  if (typeof offset !== 'number') return 1;
  return getLineFromRawOffsets(lineOffsets, offset);
}

function pushHardcodedSecretIfSensitive(
  ctx: ComposeScanContext,
  key: string,
  val: string,
  contextLabel: string,
  targetNode: Node | null
): void {
  if (!key || !isSensitiveKey(key) || isBlankOrPlaceholderValue(val)) return;
  ctx.findings.push({
    ruleId: 'docker-compose-hardcoded-secret',
    file: ctx.relPath,
    line: getYamlLine(targetNode, ctx.lineOffsets),
    message: `Hardcoded secret for "${key}" in ${contextLabel}; use \${VAR}, env_file, or secrets`,
    fixable: false
  });
}

function checkComposeKeyValueMapOrSeq(
  node: unknown,
  ctx: ComposeScanContext,
  contextLabel: string
): void {
  if (isMap(node)) {
    for (const pair of node.items) {
      const key = scalarToString(pair.key);
      const val = scalarToString(pair.value);
      const targetNode = isNode(pair.value) ? pair.value : isNode(pair.key) ? pair.key : null;
      pushHardcodedSecretIfSensitive(ctx, key, val, contextLabel, targetNode);
    }
    return;
  }

  if (!isSeq(node)) return;
  for (const item of node.items) {
    const entry = scalarToString(item);
    const eqIdx = entry.indexOf('=');
    if (eqIdx <= 0) continue;
    pushHardcodedSecretIfSensitive(
      ctx,
      entry.slice(0, eqIdx).trim(),
      entry.slice(eqIdx + 1).trim(),
      contextLabel,
      isNode(item) ? item : null
    );
  }
}

function resolveServiceBuildDockerfile(
  composeRelPath: string,
  buildNode: unknown
): string | undefined {
  const composeDir = path.posix.dirname(composeRelPath.replace(/\\/g, '/'));
  if (isScalar(buildNode)) {
    const context = scalarToString(buildNode).trim();
    if (!context) return undefined;
    return path.posix.normalize(
      path.posix.join(composeDir === '.' ? '' : composeDir, context, 'Dockerfile')
    );
  }
  if (!isMap(buildNode)) return undefined;
  const context = scalarToString(buildNode.get('context', true)).trim() || '.';
  const dockerfile = scalarToString(buildNode.get('dockerfile', true)).trim() || 'Dockerfile';
  return path.posix.normalize(
    path.posix.join(composeDir === '.' ? '' : composeDir, context, dockerfile)
  );
}

function extractComposeServices(
  servicesNode: YAMLMap,
  ctx: ComposeScanContext
): {
  readonly serviceInfoMap: Map<string, ComposeServiceInfo>;
  readonly servicePairs: Pair[];
} {
  const serviceInfoMap = new Map<string, ComposeServiceInfo>();
  const servicePairs: Pair[] = [];

  for (const pair of servicesNode.items) {
    const svcName = scalarToString(pair.key);
    if (!svcName || !isMap(pair.value)) continue;
    const svcMap = pair.value;
    servicePairs.push(pair);

    const imageNode = svcMap.get('image', true);
    const buildNode = svcMap.get('build', true);
    const imageVal = scalarToString(imageNode).trim();

    if (imageVal) {
      const tag = extractTagPart(imageVal);
      if (isDebugVariantTag(tag) || isUnpinnedExternalImage(imageVal)) {
        ctx.findings.push({
          ruleId: 'docker-compose-unpinned-image',
          file: ctx.relPath,
          line: getYamlLine(isNode(imageNode) ? imageNode : null, ctx.lineOffsets),
          message: `Compose service "${svcName}" uses unpinned or debug image "${imageVal}"`,
          fixable: false
        });
      }
    }

    checkComposeKeyValueMapOrSeq(
      svcMap.get('environment', true),
      ctx,
      `service "${svcName}" environment`
    );

    if (isMap(buildNode)) {
      checkComposeKeyValueMapOrSeq(
        buildNode.get('args', true),
        ctx,
        `service "${svcName}" build.args`
      );
    }

    const netModeVal = scalarToString(svcMap.get('network_mode', true)).trim();
    const netMatch = netModeVal.match(/^service:(\S+)$/);

    serviceInfoMap.set(svcName, {
      name: svcName,
      hasDirectHealthcheck: Boolean(svcMap.get('healthcheck', true)),
      networkModeTarget: netMatch?.[1],
      isDatastore: imageVal ? DATASTORE_IMAGE_PATTERN.test(imageVal) : false,
      buildDockerfile: resolveServiceBuildDockerfile(ctx.relPath, buildNode)
    });
  }

  return { serviceInfoMap, servicePairs };
}

function collectHealthyServices(
  serviceInfoMap: ReadonlyMap<string, ComposeServiceInfo>,
  dockerfileHealthchecks: ReadonlyMap<string, boolean>
): Set<string> {
  const healthy = new Set<string>();
  for (const info of serviceInfoMap.values()) {
    const hasDockerfileProbe = info.buildDockerfile
      ? Boolean(dockerfileHealthchecks.get(info.buildDockerfile))
      : false;
    if (info.hasDirectHealthcheck || hasDockerfileProbe) {
      healthy.add(info.name);
      if (info.networkModeTarget) {
        healthy.add(info.networkModeTarget);
      }
    }
  }
  return healthy;
}

function pushMissingHealthyDepends(
  ctx: ComposeScanContext,
  svcName: string,
  target: string,
  line: number
): void {
  ctx.findings.push({
    ruleId: 'docker-compose-unhealthy-depends',
    file: ctx.relPath,
    line,
    message: `Service "${svcName}" depends_on "${target}" without condition: service_healthy`,
    fixable: false
  });
}

function evaluateServiceDependsOn(options: {
  readonly svcName: string;
  readonly dependsNode: unknown;
  readonly ctx: ComposeScanContext;
  readonly serviceInfoMap: ReadonlyMap<string, ComposeServiceInfo>;
  readonly healthyServices: ReadonlySet<string>;
}): void {
  const { svcName, dependsNode, ctx, serviceInfoMap, healthyServices } = options;
  if (isSeq(dependsNode)) {
    for (const item of dependsNode.items) {
      const target = scalarToString(item).trim();
      const targetInfo = serviceInfoMap.get(target);
      if (target && (targetInfo?.isDatastore || healthyServices.has(target))) {
        pushMissingHealthyDepends(
          ctx,
          svcName,
          target,
          getYamlLine(isNode(item) ? item : null, ctx.lineOffsets)
        );
      }
    }
    return;
  }

  if (!isMap(dependsNode)) return;
  for (const depPair of dependsNode.items) {
    const target = scalarToString(depPair.key).trim();
    if (!target) continue;
    const depMap = isMap(depPair.value) ? depPair.value : null;
    const condition = scalarToString(depMap?.get('condition', true)).trim();
    if (condition === 'service_completed_successfully') continue;

    const targetInfo = serviceInfoMap.get(target);
    const targetIsHealthy = healthyServices.has(target);
    const line = getYamlLine(isNode(depPair.key) ? depPair.key : null, ctx.lineOffsets);

    if (condition === 'service_healthy' && !targetIsHealthy) {
      ctx.findings.push({
        ruleId: 'docker-compose-unhealthy-depends',
        file: ctx.relPath,
        line,
        message: `Service "${svcName}" waits on "${target}" (service_healthy), but "${target}" has no healthcheck`,
        fixable: false
      });
    } else if (condition !== 'service_healthy' && (targetInfo?.isDatastore || targetIsHealthy)) {
      pushMissingHealthyDepends(ctx, svcName, target, line);
    }
  }
}

function analyzeComposeFile(
  relPath: string,
  content: string,
  requireComposeHealthchecks: boolean,
  dockerfileHealthchecks: ReadonlyMap<string, boolean>
): DockerGovernanceFinding[] {
  const ctx: ComposeScanContext = {
    relPath,
    lineOffsets: computeRawLineOffsets(content),
    findings: []
  };
  let doc;

  try {
    doc = parseDocument(content);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return [
      {
        ruleId: 'docker-compose-unpinned-image',
        file: relPath,
        line: 1,
        message: `Malformed Compose YAML: ${msg}`,
        fixable: false
      }
    ];
  }

  if (doc.errors.length > 0) {
    return [
      {
        ruleId: 'docker-compose-unpinned-image',
        file: relPath,
        line: 1,
        message: `Malformed Compose YAML: ${doc.errors[0]!.message}`,
        fixable: false
      }
    ];
  }

  const root = doc.contents;
  if (!isMap(root)) return ctx.findings;
  const servicesNode = root.get('services', true);
  if (!isMap(servicesNode)) return ctx.findings;

  const { serviceInfoMap, servicePairs } = extractComposeServices(servicesNode, ctx);
  if (!requireComposeHealthchecks) return ctx.findings;

  const healthyServices = collectHealthyServices(serviceInfoMap, dockerfileHealthchecks);
  for (const pair of servicePairs) {
    const svcName = scalarToString(pair.key);
    if (!svcName || !isMap(pair.value)) continue;
    evaluateServiceDependsOn({
      svcName,
      dependsNode: pair.value.get('depends_on', true),
      ctx,
      serviceInfoMap,
      healthyServices
    });
  }

  return ctx.findings;
}

/**
 * Idempotently prepends `# syntax=docker/dockerfile:1` at the parser-directive block top,
 * preserving UTF-8 BOM and existing `# escape=` directives.
 */
export function prependBuildkitSyntaxHeader(content: string): string {
  const hasBom = content.startsWith(UTF8_BOM);
  const body = hasBom ? content.slice(1) : content;
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = body.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^#\s*syntax\s*=/i.test(trimmed)) {
      return content;
    }
    if (!/^#\s*escape\s*=/i.test(trimmed)) {
      break;
    }
  }

  const nextBody = `# syntax=docker/dockerfile:1${eol}${body}`;
  return hasBom ? `${UTF8_BOM}${nextBody}` : nextBody;
}

function safeReadUtf8(absPath: string): string | null {
  try {
    if (!fs.existsSync(absPath)) return null;
    return fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
}

export function analyzeDockerGovernance(
  options: DockerGovernanceOptions
): DockerGovernanceFinding[] {
  const findings: DockerGovernanceFinding[] = [];
  const dockerfileHealthchecks = new Map<string, boolean>();

  for (const relPath of options.dockerfilePaths) {
    const content = safeReadUtf8(path.join(options.projectRoot, relPath));
    if (content === null) continue;
    const result = analyzeDockerfile(relPath, content);
    findings.push(...result.findings);
    dockerfileHealthchecks.set(relPath, result.hasExecHealthcheck);
  }

  for (const relPath of options.composePaths) {
    const content = safeReadUtf8(path.join(options.projectRoot, relPath));
    if (content === null) continue;
    findings.push(
      ...analyzeComposeFile(
        relPath,
        content,
        options.requireComposeHealthchecks,
        dockerfileHealthchecks
      )
    );
  }

  return findings;
}
