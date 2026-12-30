# Guardas Basadas en Evidencia para `fallow-refactoring-targets` (`split_high_impact`)

- **Author:** Franco Gastón Pellegrini
- **Status:** Proposed
- **Date:** 2026-12-29

---

## Overview

Este diseño corrige los falsos positivos bloqueantes que emite `validate_fallow` (`ruleId: 'fallow-refactoring-targets'`) cuando un proyecto refactoriza módulos grandes en utilidades compartidas pequeñas y cohesivas. Mantiene `fallow.enforceTargets: true` por defecto, pero exige evidencia real de problema antes de bloquear un target de categoría `split_high_impact`, apoyándose en las señales nativas de `fallow health --targets --file-scores --complexity --report-only` y en la cobertura real configurada en `.auditor/audit.config.ts`.

## The Problem

En `@francogp/auditor`, `validate_fallow.ts` convierte todos los elementos de `fallow health --targets` con `priority >= minThreshold` (excepto `resolve_hidden_coupling`) en errores bloqueantes (`severity: 'error'`). Fallow, sin embargo, calcula `priority` en escala `0–100` con la fórmula documentada en `.agents/skills/fallow/references/cli/health.md` (_Priority formula_):

```text
priority = clamp(0, 100,
    min(complexity_density, 1) * 30
  + hotspot_boost * 25
  + dead_code_ratio * 20
  + fan_in_norm * 15
  + fan_out_norm * 10
)
```

Esa fórmula **no incluye un piso de líneas de código (`LOC`)**. Al contrario: `complexity_density = total_cyclomatic / lines` aumenta cuando el archivo tiene pocas líneas, y `fan_in_norm` se normaliza contra el percentil 95 del repositorio. El resultado observado en producción (`snmp-bridge`) es una espiral contradictoria:

1. Al partir archivos grandes (`topologyNodes.ts`, `topologyBuilder.ts`) en utilidades limpias y reutilizadas, Fallow marca utilidades de `57 LOC` (`deviceIdentity.ts`, `16` dependientes, `maintainability_index: 78.3`, `crap_above_threshold: 0`, `dead_code_ratio: 0`, sin funciones complejas ni hotspot) como `Critical refactoring target (priority: 33.5): Split high-impact file`.
2. Seguir dividiendo un archivo de `57 LOC` no reduce el `fan_in` ni la densidad; empuja a duplicar código o a fragmentar sin cohesión.
3. Además, `validate_fallow.ts` pasa hoy `--coverage coverage/coverage-final.json` hardcodeado en `FallowArchitectureAuditor.runAudit()` en lugar de respetar `config.fallow?.coverage?.path` y `config.testCoverage?.path` (p. ej. `scratch/coverage/coverage-final.json`), e invoca Fallow mediante `execSync` con string concatenado.
4. La guía de remediación en `FALLOW_RULE_REMEDIATIONS['fallow-refactoring-targets']` afirma incorrectamente que `priority` incluye tamaño del archivo (`LOC`) y recomienda extraer helpers puros de un solo uso, contradiciendo la guía oficial de Fallow (`.agents/skills/fallow/SKILL.md`, Rule 19, y `.agents/skills/fallow/references/cli/health.md`).

## Goals

- Eliminar los falsos positivos bloqueantes de `split_high_impact` sobre utilidades pequeñas, cohesivas y sanas sin desactivar `fallow.enforceTargets: true`.
- Apoyar el filtrado 100% en tipos y señales nativas de `'fallow/types'` (`--targets --file-scores --complexity --report-only`), sin re-leer archivos en disco ni hand-rollear contratos ad-hoc.
- Exponer `fallow.minSplitTargetLines` (default SSoT `DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES = 300`) en `.auditor/audit.config.ts` bajo validación de esquema y control real de `configRatchet` (incluyendo repositorios donde la clave aún no existe en `origin/main`).
- Alimentar `fallow health` con la ruta de cobertura resuelta por precedencia (`config.fallow?.coverage?.path?.trim() || config.testCoverage?.path?.trim() || ''`, cuyo default materializado en `DEFAULT_AUDIT_CONFIG.testCoverage.path` es `'scratch/coverage/coverage-final.json'`, respetando `config.fallow?.coverage?.enabled !== false` y `config.fallow?.coverage?.root`), pasando argumentos seguros vía `spawnSync` y validando contención de `--coverage` con `isPathContained`.
- Alinear los textos de remediación de `FALLOW_RULE_REMEDIATIONS['fallow-refactoring-targets']` con la documentación oficial de Fallow (`fallow/SKILL.md` Rule 19 y `health.md`).

## Non-Goals

- Cambiar `fallow.enforceTargets` a `false` por defecto ni degradar los hallazgos de Fallow de `error` a `warning`.
- Modificar el comportamiento de las otras 7 categorías de targets de Fallow (`urgent_churn_complexity`, `break_circular_dependency`, `remove_dead_code`, `extract_complex_functions`, `add_test_coverage`, `extract_dependencies`, `resolve_hidden_coupling`).
- Unificar los subprocesos secuenciales de `validate_fallow.ts` en una sola pasada de `fallow` (queda fuera de alcance de este cambio).
- Corregir `src/cli/report_complexity.ts` o `src/cli/cliUtils.ts#resolveCoverageArgs` (quedan fuera de alcance de este cambio).

## Critical User Journeys (CUJs)

### CUJ 1: Utilidad compartida pequeña y sana en proyecto consumidor (`snmp-bridge`)

- **Given**: Un proyecto consumidor con `fallow.enforceTargets: true`, `maxTargetPriority: 'medium'` y `minSplitTargetLines: 300`, que contiene `deviceIdentity.ts` (`57 LOC`, `fan_in: 16`, `maintainability_index: 78.3`, `crap_above_threshold: 0`, sin `crap_exempted`/`crap_suppressed`, `dead_code_ratio: 0`, sin hallazgos de complejidad en `data.findings`, sin defectos en `evidence`, sin `hotspot_score`).
- **When**: Se ejecuta `npm run auditor` o `npm run build` (`validate_fallow`).
- **Then**: `validate_fallow` omite el target `split_high_impact` de `deviceIdentity.ts` y pasa con `0` errores, sin requerir desactivar `enforceTargets`.

### CUJ 2: Archivo grande o archivo pequeño con defecto real (incluido `maxCrap: 0`)

- **Given**: Un proyecto con `fallow.enforceTargets: true` y `minSplitTargetLines: 300`, que contiene:
  - (a) `topologyTree.ts` (`704 LOC`, `split_high_impact`), o
  - (b) un archivo de `< 300 LOC` con `split_high_impact` que presenta cualquiera de: hallazgo de complejidad en `data.findings` (`high-cyclomatic-complexity`, `high-cognitive-complexity`, `high-crap-score`, `long-file`), `crap_above_threshold > 0`, `crap_exempted > 0` (cuando `maxCrap: 0`), `crap_suppressed > 0`, `dead_code_ratio > 0`, `maintainability_index < 65`, `hotspot_score`, evidencia de defecto en `t.evidence`, o ausencia en `file_scores` (p. ej. barrel sin funciones).
- **When**: Se ejecuta `validate_fallow`.
- **Then**: `validate_fallow` emite `fallow-refactoring-targets` con `severity: 'error'` en todos estos casos, manteniendo el gate estricto ante deuda real.

### CUJ 3: Protección contra relajación no autorizada en `configRatchet` (con o sin clave previa en `origin/main`)

- **Given**: Un proyecto con `fallow.minSplitTargetLines: 300` en `origin/main` (o sin la clave declarada todavía en `origin/main`, cuyo default efectivo es `300`).
- **When**: Un desarrollador o agente sube `fallow.minSplitTargetLines` a `600` sin autorización `RELAX-*`, o elimina un `minSplitTargetLines: 200` endurecido en `origin/main` para volver al default `300`.
- **Then**: `npm run auditor:setup` (`configRatchet`) bloquea el cambio como `audit-config-ratchet-relaxation`; bajarlo (ej. `300 → 200`, o `0` para desactivar la guarda) se acepta como endurecimiento válido.

## Technical Plan (Architecture)

### 1. Flujo de datos en `validate_fallow.ts`

```mermaid
flowchart TD
    A["FallowArchitectureAuditor.runAudit()"] --> B["Resolver coverage args: fallow.coverage.path || testCoverage.path"]
    B --> C["spawnSync(process.execPath, [fallowBin, 'health', '--targets', '--file-scores', '--complexity', '--report-only', ...])"]
    C --> D["FallowAuditData (targets, file_scores, findings)"]
    D --> E["Indexar file_scores y rutas con findings de complejidad vía toPosixRelative(projectRoot, p)"]
    E --> F{"Para cada target t en data.targets"}
    F --> G{"resolve_hidden_coupling sin enforceTemporalCoupling?"}
    G -- "Sí" --> SKIP["Omitir target"]
    G -- "No" --> H{"priority < minThreshold?"}
    H -- "Sí" --> SKIP
    H -- "No" --> I{"isHealthyCompactSplitTarget(t, fileScore, hasComplexityFinding, minSplitLines)?"}
    I -- "Sí" --> SKIP
    I -- "No" --> ERR["Emitir fallow-refactoring-targets (severity: error)"]
```

### 2. Reutilización estricta de contratos oficiales de `'fallow/types'`

Cumpliendo el contrato de `src/suites/architecture/AGENTS.md` (_Canonical Fallow Wire-Shape Types_) y `/domain-type-first`, **no** se declaran interfaces paralelas ni arreglos `unknown[]`. Se importan directamente los tipos oficiales desde `'fallow/types'` (`node_modules/fallow/types/output-contract.d.ts`):

- `ContributingFactor`
- `TargetEvidence`
- `FileHealthScore`

Se extiende `FallowTarget` con `readonly factors?: readonly ContributingFactor[]` y `readonly evidence?: TargetEvidence | null`, y se extiende `FallowAuditData` con `readonly file_scores?: readonly FallowFileScoreSummary[]`, donde `FallowFileScoreSummary` es un alias `Pick<FileHealthScore, 'path' | 'lines' | 'maintainability_index' | 'crap_above_threshold' | 'crap_exempted' | 'crap_suppressed' | 'dead_code_ratio'>` (100% anclado al contrato oficial de `'fallow/types'`, permitiendo fixtures mínimos en tests unitarios sin perder seguridad de tipos).

### 3. Regla compuesta `isHealthyCompactSplitTarget` (fail-closed)

- Constante SSoT compartida en `src/core/auditConfigDefaults.ts`: `export const DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES = 300;` (importada en `auditConfigBuilders.ts`, `configRatchet.ts` y `validate_fallow.ts`).
- Constante interna en `validate_fallow.ts`: `MIN_HEALTHY_MAINTAINABILITY_INDEX = 65`.
- Helper puro (exportado o de módulo en `validate_fallow.ts`): `isHealthyCompactSplitTarget(target, fileScore, hasComplexityFinding, minSplitLines)`.

Un target `t` se omite **únicamente** si cumple **todas** estas invariantes:

1. La guarda está activa (`Number.isSafeInteger(minSplitLines) && minSplitLines > 0`) y `t.category === 'split_high_impact'`.
2. **Fail-closed si falta `fileScore`:** existe una entrada `fileScore` para `toPosixRelative(projectRoot, t.path)` en el índice de `data.file_scores`. Si no existe (mocks sin `file_scores`, salida parcial, o archivos barrel con cero funciones excluidos de `file_scores` por Fallow), retorna `false` y el target **bloquea**.
3. **Sin hallazgos de complejidad para el archivo en `data.findings`:** `hasComplexityFinding === false`, donde `hasComplexityFinding` es verdadero si `data.findings` contiene cualquier `HealthReportFinding` con `rule` en `{'high-cyclomatic-complexity', 'high-cognitive-complexity', 'high-crap-score', 'long-file'}` para el mismo `toPosixRelative(projectRoot, cf.location.path)`. Esto cierra el hueco en el que `TargetEvidence.complex_functions` solo se puebla en `extract_complex_functions` y donde `MI >= 65` por sí solo toleraría alta densidad de complejidad cuando `dead_code_ratio === 0`.
4. **Sin evidencia de defecto accionable en `t.evidence`:** los cuatro arreglos opcionales (`complex_functions`, `unused_exports`, `cycle_path`, `clone_siblings`) están ausentes o vacíos. (Se conservan incluso cuando otras reglas existen en el auditor, porque el usuario puede invocar `fallow-refactoring-targets` de forma aislada vía `--rule`).
5. **Sin hotspot de git churn en `t.factors`:** ningún factor tiene `metric === 'hotspot_score'`.
6. **Compacto y sano en `fileScore`:**
   - `lines < minSplitLines`
   - `crap_above_threshold === 0` **y** `(crap_exempted ?? 0) === 0` **y** `(crap_suppressed ?? 0) === 0` (cubre el caso real del default `.fallowrc.json` con `health.maxCrap: 0`, donde Fallow reporta `crap_above_threshold: 0` y mueve funciones >= 30.0 CRAP a `crap_exempted`)
   - `dead_code_ratio === 0`
   - `maintainability_index >= MIN_HEALTHY_MAINTAINABILITY_INDEX`

### 4. Configuración SSoT, `defaultConfig` y `configRatchet`

- **`src/core/auditConfigTypes.ts` (`AuditFallowConfig`):** agregar `readonly minSplitTargetLines?: number;` con JSDoc en inglés.
- **`src/core/auditConfigDefaults.ts`:** exportar `DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES = 300` y declararlo en `DEFAULT_AUDIT_CONFIG.fallow.minSplitTargetLines`.
- **`src/core/auditConfigBuilders.ts` (`buildFallowConfig`):** materializar `minSplitTargetLines` usando `DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES`.
- **`src/core/auditConfigUi.ts` (`checkUiSubsystems`):** validar que, si `minSplitTargetLines` está definido, sea un entero seguro `>= 0` (`typeof val === 'number' && Number.isSafeInteger(val) && val >= 0`, en paridad exacta con `isHealthyCompactSplitTarget`); si es inválido, registrar exactamente:
  `` `  - 'fallow': Invalid 'minSplitTargetLines' ('${String(val)}'). Must be a non-negative integer (>= 0).` ``
- **`src/suites/architecture/validate_fallow.ts` (`FallowArchitectureAuditor.defaultConfig`):** registrar `minSplitTargetLines: DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES` para alinearlo con el descubrimiento dinámico de `validate_audit_config.ts`.
- **`.auditor/audit.config.ts`:** declarar `minSplitTargetLines: 300` bajo `fallow` (sincronizable vía `npm run auditor:fix`).
- **`src/core/configRatchet.ts`:**
  - Registrar `'minSplitTargetLines'` en `CEILING_METRIC_KEYS`.
  - En `scanObject()` dentro de `inspectAuditConfigChanges`, si `fieldPath === 'fallow'` y solo uno de los dos configs tiene un objeto plano `fallow`, recursar pasando `{}` como lado faltante para garantizar que `evaluateNumericLimit` siempre evalúe `fallow.minSplitTargetLines`.
  - En `evaluateNumericLimit` (antes de la guarda `typeof onlineVal !== 'number'`), resolver `effectiveOnlineVal` / `effectiveLocalVal` usando el default canónico (`DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES = 300`) específicamente para `fieldPath === 'fallow.minSplitTargetLines'` cuando al menos un lado es numérico y el otro está omitido:
    - Si `origin/main` omite `minSplitTargetLines` (o el bloque `fallow` entero) y el config local declara un número `> 300` → reportar relajación (`300 → localVal`).
    - Si `origin/main` declara un número `< 300` y el config local omite la clave (o el bloque `fallow` entero, volviendo al default `300`) → reportar relajación (`onlineVal → 300`).

### 5. Resolución unificada de cobertura, ejecución segura (`spawnSync`) y remediaciones

- **Helper puro exportado `export function resolveFallowHealthCoverageArgs(projectRoot: string, config: AuditEngineConfig): string[]` en `validate_fallow.ts`:**
  - Si `config.fallow?.coverage?.enabled === false`, retornar `[]`.
  - Resolver una única ruta candidata (sin fallback silencioso secundario) usando optional chaining compatible con `AuditEngineConfig`: `const candidate = config.fallow?.coverage?.path?.trim() || config.testCoverage?.path?.trim() || ''` (en runtime `buildTestCoverageConfig()` materializa `DEFAULT_AUDIT_CONFIG.testCoverage.path = 'scratch/coverage/coverage-final.json'`). Si `candidate` está vacío, retornar `[]`.
  - Resolver `absCovPath = path.resolve(projectRoot, candidate)` y `relCovPath = toPosixRelative(projectRoot, absCovPath)`. Verificar `relCovPath.length > 0`, contención `isPathContained(projectRoot, absCovPath)` y que exista como archivo regular vía un único `try { if (!fs.statSync(absCovPath).isFile()) return []; } catch { return []; }` (evitando TOCTOU y excepciones `EACCES`/`ENOTDIR`). Si cualquier chequeo falla (incluyendo rutas fuera de `projectRoot`), rechazar omitiendo los flags y retornar `[]`.
  - Emitir `[`--coverage=${relCovPath}`]` (formato `=` sobre `spawnSync` para prevenir inyección de opciones incluso si una ruta relativa comenzara con `-`).
  - **Solo dentro de esta rama (cuando `--coverage` fue emitido):** si `config.fallow?.coverage?.root` es un string no vacío tras `.trim()` y sin bytes NUL ni saltos de línea (`!/[\0\r\n]/.test(trimmedRoot)`), anexar `` `--coverage-root=${trimmedRoot}` ``. No se aplica `isPathContained` ni `toPosixRelative` a `--coverage-root` porque, según `health.md`, representa un prefijo absoluto de otro entorno (CI/Docker) que Fallow remueve como texto antes de resolver rutas en el proyecto; el formato `--coverage-root=<val>` sobre `spawnSync` previene inyección de opciones y de shell.
- **Ejecución segura en `runFallowSubCommand()`:** migrar de `execSync(\`node "${fallowBin}" ...\`)`a`spawnSync(process.execPath, [fallowBin, cliSubCommand, ...args], { cwd: this.projectRoot, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES })`:
  - Conservar `try/catch` para excepciones síncronas (p. ej. `ERR_ACCESS_DENIED` bajo `node --permission`), emitiendo explícitamente `this.addFallowDiagnostic(command, \`Error executing fallow ${command}: ${e instanceof Error ? e.message : String(e)}\`)`y retornando`[]`en el`catch`.
  - Ramificar explícitamente sobre `result.error || result.signal !== null || result.status !== 0` (ya que `spawnSync` no lanza excepciones en exit codes no-cero, señales ni `ENOBUFS`):
    - Cuando `result.status === 0 && !result.error && result.signal === null`: ejecutar el parseo normal de `result.stdout` y el diagnóstico de stdout no-JSON.
    - En cualquier otro caso: intentar `parseAndMapFallowOutput(result.stdout, primaryRule, command)`, construir `fallbackMessage` desde `result.stderr?.trim() || result.error?.message || (result.signal ? \`Terminated by signal ${result.signal}\` : \`Exited with status ${String(result.status)}\`)`, y preservar exactamente las ramas existentes de`result.status === 2`,`outcome.mapped`,`FALLOW_SKIP_BINARY_VERIFY`y`addFallowDiagnostic`.
- **Remediación (`FALLOW_RULE_REMEDIATIONS['fallow-refactoring-targets']`):**
  - Eliminar la mención incorrecta de `"file size (LOC)"` en la fórmula de `priority` y describir los factores reales (`complexity_density`, `hotspot_boost`, `dead_code_ratio`, `fan_in`, `fan_out`).
  - Alinear la recomendación con `.agents/skills/fallow/SKILL.md` (Rule 19): simplificar flujo de control en lugar de extraer helpers de un solo uso.
  - Documentar `fallow.minSplitTargetLines` en las notas de configuración del remedio.

## Alternatives Considered

### Alternative A: Desactivar `fallow.enforceTargets` por defecto (`false`, solo ranking advisory)

- **Pros**: Se alinea 100% con el diseño original de Fallow (donde `health --targets` no es un gate nativo ni admite supresión inline) y elimina toda heurística adicional en `validate_fallow.ts`.
- **Cons**: Pierde el bloqueo automático en CI ante targets genuinamente críticos (`urgent_churn_complexity`, archivos monolíticos `> 300 LOC` con alto `fan_in`, ciclos o acumulación de deuda).
- **Reason for Rejection**: Rejected by author: se optó por preservar `enforceTargets: true` como red de seguridad activa y eliminar exclusivamente los falsos positivos demostrables de `split_high_impact` sobre utilidades pequeñas y sanas.

### Alternative B: Degradar `fallow-refactoring-targets` de `error` a `warning`

- **Pros**: Mantiene visibilidad en reportes sin bloquear builds limpios.
- **Cons**: Rompe el contrato documentado en `src/suites/architecture/AGENTS.md` (_All Fallow-derived findings are treated strictly as `severity: 'error'`_) y transfiere el ruido al ratchet de warnings (`.auditor/audit-baseline.json`).
- **Reason for Rejection**: Rejected by author: degrada el estándar de severidad de Fallow en lugar de distinguir falsos positivos de defectos reales.

### Alternative C: Guarda ingenua por conteo de líneas en disco (`lines < 200` sin `--file-scores`)

- **Pros**: Implementación mínima (~15 líneas) sin modificar los flags pasados a `fallow health`.
- **Cons**: Realiza I/O adicional en disco, no distingue un helper limpio de un archivo pequeño pero con baja mantenibilidad (`MI < 65`), CRAP alto (`crap_above_threshold`/`crap_exempted`), `dead_code_ratio > 0`, hallazgos de complejidad o `hotspot_score` activo.
- **Reason for Rejection**: Rejected by author: `fallow health --targets --file-scores --complexity` ya provee todas las señales nativas en el mismo subproceso sin I/O redundante.

### Alternative D: Constante interna fija (`300 LOC`) sin campo configurable en `audit.config.ts`

- **Pros**: Menor superficie de configuración y cero cambios en `auditConfigTypes/Defaults/Builders/Ui` y `configRatchet.ts`.
- **Cons**: Ningún proyecto consumidor podría endurecer el umbral (ej. bajar a `200` o `0`) ni gobernarlo con el ratchet de configuración SSoT.
- **Reason for Rejection**: Rejected by author: el umbral debe vivir en `.auditor/audit.config.ts` (`fallow.minSplitTargetLines`) bajo validación de esquema y `configRatchet` con fallback de default.

---

## Non-Functional Requirements

- **Performance & Latency**: Agregar `--file-scores --complexity` a la invocación existente de `fallow health --targets --report-only` no crea ningún subproceso nuevo y añade solo la serialización JSON de `file_scores[]` y `findings[]` en memoria (`< 10 ms` típicos).
- **Security & Robustness**: Migrar `runFallowSubCommand` a `spawnSync` con arreglo de argumentos, validar `--coverage` con `isPathContained` + `isFile()` y pasar `--coverage-root=<val>` validado sin NUL/newlines previene CWE-78, CWE-22 e inyección de opciones, evitando además fallos en rutas Windows con espacios.
- **Rollout & Rollback**: `buildFallowConfig` materializa el default `300` en runtime para configuraciones existentes; al actualizar a esta versión, los repositorios consumidores con `validate_audit_config` activo materializarán `fallow.minSplitTargetLines: 300` en `.auditor/audit.config.ts` automáticamente mediante `npm run auditor:fix`. Para desactivar la guarda basta declarar `fallow.minSplitTargetLines: 0` (permitido por `configRatchet` como endurecimiento).

---

## Detailed Implementation Plan

El trabajo se divide en **3 fases incrementales**, dejando el repositorio compilable y verificado al cierre de cada fase bajo disciplina **RED-GREEN First**.

### Phase 1: Configuración SSoT, Validación y `configRatchet`

1. **`src/core/auditConfigTypes.ts` (Modify)**: Agregar `readonly minSplitTargetLines?: number;` en `AuditFallowConfig` con JSDoc en inglés.
2. **`src/core/auditConfigDefaults.ts` (Modify)**: Exportar `DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES = 300` y declararlo en `DEFAULT_AUDIT_CONFIG.fallow.minSplitTargetLines`.
3. **`src/core/auditConfigBuilders.ts` (Modify)**: Importar `DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES` y materializar `minSplitTargetLines` en `buildFallowConfig`.
4. **`src/core/auditConfigUi.ts` (Modify)**: Validar en `checkUiSubsystems` que `minSplitTargetLines`, cuando esté definido, sea entero seguro `>= 0` (`Number.isSafeInteger(val) && val >= 0`); si no, empujar `` `  - 'fallow': Invalid 'minSplitTargetLines' ('${String(val)}'). Must be a non-negative integer (>= 0).` `` a `missing`.
5. **`src/core/configRatchet.ts` (Modify)**: Registrar `'minSplitTargetLines'` en `CEILING_METRIC_KEYS`, asegurar recursión en `scanObject` cuando solo un lado define `fallow` (usando `{}` en el lado faltante) y añadir el fallback de baseline por default (`DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES = 300`) en `inspectAuditConfigChanges` para detectar tanto `undefined → >300` como `<300 → undefined`.
6. **`.auditor/audit.config.ts` (Modify)**: Declarar `minSplitTargetLines: 300` bajo `fallow`.
7. **`tests/audit_config_completeness.test.ts` y `tests/config_ratchet.test.ts` (Modify)**:
   - Verificar default `minSplitTargetLines: 300`, valores válidos (`0`, `150`, `300`) e inválidos (`-1`, `1.5`, `Number.NaN`, `Number.POSITIVE_INFINITY`, `'300' as unknown as number`).
   - Verificar en `config_ratchet.test.ts`: `300 → 600` bloquea, `undefined → 600` bloquea (con y sin bloque `fallow` en `origin/main`), `200 → undefined` bloquea (eliminando clave o bloque `fallow`), `300 → 200` pasa, `300 → 0` pasa, `undefined → 200` pasa.

- **Phase 1 Checkpoint**: `npm test -- tests/audit_config_completeness.test.ts tests/config_ratchet.test.ts`

### Phase 2: Guarda en `validate_fallow.ts`, Cobertura Unificada, `spawnSync` y Canarios Reales

1. **`src/suites/architecture/validate_fallow.ts` (Modify)**:
   - Importar `spawnSync` desde `'node:child_process'`, `ContributingFactor`, `TargetEvidence` y `FileHealthScore` desde `'fallow/types'`, `DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES` desde `'../../core/auditConfigDefaults.ts'`, `type AuditEngineConfig` desde `'../../core/auditConfigTypes.ts'`, e `isPathContained` desde `'../../core/safePath.ts'`.
   - Definir `FallowFileScoreSummary` vía `Pick<FileHealthScore, 'path' | 'lines' | 'maintainability_index' | 'crap_above_threshold' | 'crap_exempted' | 'crap_suppressed' | 'dead_code_ratio'>`, extender `FallowTarget` y `FallowAuditData`, y declarar `MIN_HEALTHY_MAINTAINABILITY_INDEX = 65`.
   - Implementar `isHealthyCompactSplitTarget(target, fileScore, hasComplexityFinding, minSplitLines)` y aplicarlo en `mapHealthFindings` indexando `file_scores` y los `HealthReportFinding` de complejidad (`high-cyclomatic-complexity`, `high-cognitive-complexity`, `high-crap-score`, `long-file`) con `toPosixRelative(projectRoot, p)`.
   - Registrar `minSplitTargetLines: DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES` en `FallowArchitectureAuditor.defaultConfig`.
   - Exportar `resolveFallowHealthCoverageArgs(projectRoot: string, config: AuditEngineConfig): string[]` y, en `FallowArchitectureAuditor.runAudit()`, invocar `health` con `['--targets', '--file-scores', '--complexity', '--report-only', ...resolveFallowHealthCoverageArgs(this.projectRoot, config)]`.
   - Migrar `runFallowSubCommand()` de `execSync` a `spawnSync(process.execPath, [fallowBin, cliSubCommand, ...args], ...)` con ramificación explícita sobre `result.error || result.signal !== null || result.status !== 0`.
   - Actualizar `FALLOW_RULE_REMEDIATIONS['fallow-refactoring-targets']` alineándolo con `fallow/SKILL.md` (Rule 19), la fórmula real de `health.md` y la opción `fallow.minSplitTargetLines`.
2. **`tests/validate_fallow.test.ts` (Modify)**:
   - Actualizar el test existente `always passes --report-only to health command and includes coverage if file exists` para escribir en `scratch/coverage/coverage-final.json` (el default canónico de `testCoverage.path`) y asertar `--coverage=scratch/coverage/coverage-final.json`, `--file-scores` y `--complexity`.
   - **Tests unitarios (RED-GREEN)**:
     1. `split_high_impact` con `< 300 LOC`, `MI >= 65`, `crap_above_threshold === 0`, sin `crap_exempted`/`crap_suppressed`, `dead_code_ratio === 0`, sin `data.findings` de complejidad, sin evidencia de defectos ni `hotspot_score` → **omitido (`0` errores)**.
     2. `split_high_impact` con `>= 300 LOC` → **bloquea (`severity: 'error'`)**.
     3. `split_high_impact` con `< 300 LOC` pero con cualquiera de: `data.findings` de complejidad en el mismo path, `crap_above_threshold > 0`, `crap_exempted > 0` (escenario `maxCrap: 0`), `crap_suppressed > 0`, `dead_code_ratio > 0`, `MI < 65`, `hotspot_score`, `complex_functions`/`unused_exports`/`cycle_path`/`clone_siblings` no vacíos, o sin `file_scores` (_fail-closed_) → **bloquea (`severity: 'error'`)**.
     4. `minSplitTargetLines: 0` (y valores no finitos como `Number.POSITIVE_INFINITY`) → desactiva la guarda / fail-closed y **bloquea** incluso utilidades chicas sanas.
     5. Tests unitarios directos de `resolveFallowHealthCoverageArgs(projectRoot, config)`: precedencia `fallow.coverage.path` > `testCoverage.path`, `fallow.coverage.enabled: false`, `--coverage-root=<val>` emitido solo cuando `--coverage` existe (aceptando prefijos absolutos CI/Docker como `/workspace`), rechazo (retornando `[]`) de rutas fuera de `projectRoot`, strings vacíos o directorios.
   - **Canario end-to-end con binario real de `fallow` (`runFallowCanary`)**: extender `runFallowCanary` con `configOverrides?: DeepPartial<AuditEngineConfig>` opcional y ejecutar `FallowArchitectureAuditor` contra fixtures en disco (incluyendo archivo de cobertura en `config.testCoverage.path` y un archivo chico sano con alto `fan_in` vs. un archivo que debe bloquear) validando la salida real de `fallow health --targets --file-scores --complexity --report-only --coverage ...`.

- **Phase 2 Checkpoint**: `npm test -- tests/validate_fallow.test.ts tests/fallow_targets_canary.test.ts`

### Phase 3: Sincronización DOX y Verificación Integral

- **`src/suites/architecture/AGENTS.md` (Modify)**: Documentar en inglés la guarda `isHealthyCompactSplitTarget` (`fallow.minSplitTargetLines`, default `300`, `MIN_HEALTHY_MAINTAINABILITY_INDEX = 65`, validación de `crap_exempted`/`crap_suppressed` y `data.findings` de complejidad, comportamiento _fail-closed_ para barrels/ausencia en `file_scores`), la resolución unificada de cobertura y el uso de `spawnSync`.

- **Phase 3 Verification Gate**:
  - `npm run auditor:lint` (verificando `oxlint`, `oxfmt`, `validate_audit_config`, `validate_fallow_config`, `auditor:md`)
  - `npm run test:coverage`
  - `npm run build` (`auditor:full` + `vp pack` + `auditor:post-build`)
  - **Verificación en consumidor real (`snmp-bridge`)**: tras actualizar el paquete en `snmp-bridge`, ejecutar `npm run auditor:fallow` para confirmar que `deviceIdentity.ts` (`57 LOC`), `topologyNodeUtils.ts` (`120 LOC`) y `topologyPortLookup.ts` (`187 LOC`) dejan de bloquear mientras `topologyTree.ts` (`704 LOC`) sigue siendo reportado.

---

Drafted with EGM.
