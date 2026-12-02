# Reducción de Falsos Positivos en `auditor:domain`

- **Author:** Franco Gastón Pellegrini
- **Status:** Proposed
- **Date:** 2026-12-02

---

## Overview

`auditor:domain` (`DomainRefactorEngine` + `domainRecordKeyRemediator`) es el motor interactivo encargado de detectar oportunidades de modelado de dominio (`Brand<string, ...>`, catálogos congelados `as const`, parámetros con tipos finitos en lugar de `string` y claves tipadas en `Record<K, T>`) y aplicar refactors verificados en `worktree` (espacio de trabajo Git aislado usado en el flujo `discover` -> `inspect` -> `apply`).

Al ejecutarse sobre `@francogp/auditor` con `npm run auditor` en verde (`0` errores y `0` advertencias), `auditor:domain` reporta `465` oportunidades totales, de las cuales una proporción mayoritaria corresponde a falsos positivos o sugerencias de auto-import inválidas. Esto ocurre porque el motor no consulta los overrides por regla del SSoT (_Single Source of Truth_, `.auditor/audit.config.ts`), escanea parámetros con regex de línea en lugar de AST e inyecta `import type { DisplayText } from '@francogp/auditor'` dentro del propio paquete `@francogp/auditor` (donde `DisplayText` es el tipo nominal `Brand<string, 'DisplayText'>` definido en `src/core/auditContract.ts` para claves de texto visibles en UI). Este diseño corrige esas tres fuentes de falsos positivos manteniendo el rol proactivo del motor.

---

## The Problem

Al ejecutar `npm run auditor:domain discover` sobre `@francogp/auditor`, el motor reporta `465` oportunidades en `89` archivos:

1. **279 hallazgos (`60%`) de `Record<string, T>`**: el motor ignora que `@francogp/domain-type/no-record-string-key` está desactivado por override del SSoT en rutas de `cliRoots` / `scriptsRoots`, y sugiere inyectar `import type { DisplayText } from '@francogp/auditor';` dentro del propio paquete `@francogp/auditor`. Además, tanto `applyRecordKeyPlanReplacements` como `remediateRecordKeysInFile` mantienen una guarda hardcodeada `!relFile.startsWith('src/')` que impide inyectar el import en archivos bajo `src/`.
2. **186 hallazgos (`40%`) de `naked-string-parameter`**: `NAKED_PARAM_REGEX` marca cualquier parámetro o propiedad de una sola palabra (`id: string`, `type: string`, `kind: string`, `mode: string`, `status: string`, `category: string`), dispara falsos positivos por coincidencia insensible a mayúsculas (`valid`, `guid`) y captura texto dentro de template literals multilínea al usar regex línea por línea en lugar de AST.
3. **0 hallazgos** en `unfrozen-catalog` y **0 hallazgos** en `unbranded-id`.

---

## Goals

- Reducir los falsos positivos en `auditor:domain` respetando los overrides por regla del SSoT mediante un helper liviano de configuración, sin excluir directorios completos del análisis.
- Mantener la detección proactiva de parámetros de dominio compuestos (`heroId: string`, `orderStatus: string`, `userCategory: string`) mediante AST, eliminando falsos positivos en identificadores genéricos de una palabra, coincidencias parciales (`valid`, `guid`) y template literals multilínea.
- Unificar y corregir la inyección de `DisplayText` entre `buildDomainHygienePlan` y `remediateRecordKeysInFile` para evitar auto-imports circulares hacia `@francogp/auditor` dentro del propio repositorio y permitir imports válidos bajo `src/`.

---

## Non-Goals

- No eliminar `auditor:domain` ni restringir su detección únicamente a las reglas cubiertas por Oxlint.
- No relajar las reglas bloqueantes de `@francogp/domain-type` en Oxlint.
- No hardcodear nombres de directorios ni excepciones específicas de `@francogp/auditor` para ocultar archivos.

---

## Critical User Journeys (CUJs)

### CUJ 1: Desarrollador en aplicación consumidora endurece su dominio

- **Given**: Un proyecto consumidor con entidades de negocio (`heroId: string`, `orderStatus: string`, `Record<string, Item>`, catálogos sin `as const`) y scripts auxiliares configurados en `.auditor/audit.config.ts`.
- **When**: El desarrollador ejecuta `npm run auditor:domain discover` o `apply`.
- **Then**: Recibe candidatos accionables sobre sus entidades de negocio (incluyendo archivos dentro de `src/`), sin falsos positivos en strings multilínea ni en reglas desactivadas por override del SSoT para ese archivo.

### CUJ 2: Mantenedor de `@francogp/auditor` ejecuta `auditor:domain` en el propio repo

- **Given**: `@francogp/auditor` (`package.json#name === '@francogp/auditor'`).
- **When**: El mantenedor ejecuta `npm run auditor:domain discover` o `inspect`.
- **Then**: No recibe falsos positivos por `id: string` genéricos ni por `Record<string, T>` donde el SSoT ya desactivó `no-record-string-key`, y cuando aplica un reemplazo válido en `src/` recibe una ruta relativa POSIX válida hacia `src/core/auditContract.ts` (o ningún import si edita el propio `auditContract.ts`).

---

## Technical Plan (Architecture)

### 1. Evaluación de overrides por regla desde el SSoT

Para evitar acoplar `DomainRefactorEngine` a `src/core/viteConfigAst.ts` (módulo extenso dedicado al AST de `vite.config.ts`), se extrae la resolución de overrides efectivos a un helper liviano reutilizable (`lintOverridesResolver.ts` en `src/core/`, re-exportado por `viteConfigAst.ts`).

```mermaid
flowchart TD
  A["Archivo relPath + AuditConfig"] --> B["resolveEffectiveLintOverrides(config)"]
  B --> C{"Evaluar overrides en orden (last-wins)"}
  C --> D["record-string-key <-> @francogp/domain-type/no-record-string-key"]
  C --> E["unfrozen-catalog <-> @francogp/domain-type/no-broad-string-array"]
  C --> F["unbranded-id <-> @francogp/domain-type/no-unbranded-id"]
  C --> G["naked-string-parameter (solo si todas las reglas domain-type están en off)"]
  D --> H["Omitir solo el kind desactivado para relPath"]
  E --> H
  F --> H
  G --> H
```

- **Matcher de rutas**: normalizar `filePath` a POSIX relativo con `toPosixRelative(projectRoot, filePath)` y evaluar contra `override.files` usando `isPathExempt` (`src/core/reportUtils.ts`) / `path.matchesGlob` nativo de Node.js 26+, respetando precedencia _last-wins_ por si un override posterior reactiva una regla.
- **Mapeo exacto de `DomainFindingKind`**: `'naked-string-parameter'` no tiene regla equivalente directa en `@francogp/domain-type/*`, por lo que se mantiene activo salvo en rutas donde todo `@francogp/domain-type/*` esté en `'off'` (como `testRoots`).
- **Llamadas estáticas**: `DomainDiscoverOptions` acepta opcionalmente `disabledDomainRules?: ReadonlySet<DomainFindingKind>` para mantener paridad entre instancias y llamadas directas a `DomainRefactorEngine.discoverInFile`.

### 2. Detección por AST de `naked-string-parameter` y preservación en `applyPlan`

Se reemplaza `NAKED_PARAM_REGEX` por un recorrido AST sobre el `ts.SourceFile` devuelto por `createUnifiedAstSourceFile` (compartido con `discoverRecordKeyFindings` para parsear cada archivo una sola vez):

- Inspeccionar únicamente nodos `ts.isParameter(node)` y `ts.isPropertySignature(node)` cuyo `node.type?.kind === ts.SyntaxKind.StringKeyword` y cuyo `node.name` sea `ts.isIdentifier(node.name)` (omitiendo `BindingPattern` en destructuring y dejando `PropertyDeclaration` de clases fuera de alcance).
- **Filtro léxico camelCase obligatorio**: exigir el patrón `/^[a-z0-9_$]+(?:Id|Type|Status|Category|Mode|Kind)$/` (sensible a mayúsculas). Esto conserva parámetros compuestos (`heroId`, `orderStatus`, `userCategory`) y excluye automáticamente los 6 nombres aislados de una sola palabra (`id`, `type`, `status`, `category`, `mode`, `kind`) y palabras parciales (`valid`, `guid`), respetando además `config.domain.infraIdWhitelist`.
- **Reemplazo seguro en `applyPlan`**: capturar y reemplazar únicamente sobre el `TypeNode` (`ts.SyntaxKind.StringKeyword`) o mediante offsets AST en orden descendente, preservando `readonly`, opcionalidad (`?`) y valores por defecto (`= '...'`) sin corromper firmas.

### 3. Unificación y resolución segura de `DisplayText`

Se centraliza la resolución del import en un único helper `resolveDisplayTextImportSpecifier(filePath, projectRoot)` consumido tanto por `DomainRefactorEngine.buildDomainHygienePlan` (conexión de plan de dominio hacia `domainRecordKeyRemediator`) como por `remediateRecordKeysInFile`:

- Consultar `getPackageJson(projectRoot)?.name === '@francogp/auditor'`. Si no existe `package.json`, asumir proyecto consumidor (`'@francogp/auditor'`).
- Si es el propio `@francogp/auditor`: calcular `path.posix.relative(path.dirname(toPosixRelative(projectRoot, filePath)), 'src/core/auditContract.ts')`. Si la ruta está vacía (mismo archivo `auditContract.ts`), retornar `null`; si no empieza por `'.'` (mismo directorio `src/core/`), anteponer `'./'`.
- Retirar la guarda hardcodeada `!relFile.startsWith('src/')` en `applyRecordKeyPlanReplacements` y `remediateRecordKeysInFile`.
- En `injectImportStatement`, comprobar `\bDisplayText\b` en los imports existentes antes de inyectar para evitar `TS2300: Duplicate identifier 'DisplayText'`.

---

## Alternatives Considered

| Alternativa                                               | Ventajas                                                           | Desventajas                                                                           | Motivo de rechazo                                                                             |
| :-------------------------------------------------------- | :----------------------------------------------------------------- | :------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------- |
| **A. Excluir carpetas `cliRoots` / `scriptsRoots`**       | Implementación rápida con `isCliPath` / `isScriptPath` existentes. | Silencia archivos completos y crea puntos ciegos si hay lógica de dominio en scripts. | Rejected by author: ocultar directorios completos no resuelve los falsos positivos por regla. |
| **B. Eliminar `naked-string-parameter` (1:1 con Oxlint)** | Cero divergencia entre Oxlint y `auditor:domain`.                  | Devuelve `0` candidatos en repos con CI verde y anula el rol proactivo del motor.     | Rejected by author: elimina el propósito asesor de `auditor:domain`.                          |
| **C. Retirar `auditor:domain` y delegar todo a Oxlint**   | Menos código que mantener.                                         | Se pierden los planes declarativos y la remediación verificada en `worktree`.         | Rejected by author: el objetivo es reducir falsos positivos, no eliminar la herramienta.      |

---

## Non-Functional Requirements

- **Rendimiento**: Un único parseo AST por archivo (`ts.SourceFile` compartido entre `DomainRefactorEngine` y `discoverRecordKeyFindings`). `resolveEffectiveLintOverrides` se evalúa y cachea una vez por instancia.
- **Compatibilidad**: `projectRoot?: string` se añade como parámetro opcional en `buildDomainHygienePlan`, manteniendo compatibilidad con llamadas existentes de 3 argumentos.
- **Dependencias circulares**: Al inyectar `import type { DisplayText }` en módulos internos de `@francogp/auditor`, verificar que `validate_fallow` no reporte ciclos nuevos.

---

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `lintOverridesResolver.ts` (Create en `src/core/`) y `src/core/viteConfigAst.ts` (Modify)

- **Type / Scope**: Helper liviano de resolución de overrides SSoT.
- **Proposed Changes & Rationale**:
  - Extraer `resolveEffectiveLintOverrides` y sus dependencias mínimas desde `src/core/viteConfigAst.ts` hacia el nuevo módulo `lintOverridesResolver.ts` en `src/core/`, re-exportando desde `viteConfigAst.ts` para preservar compatibilidad sin acoplar motores de refactor al AST de Vite.

#### 2. `src/core/refactor/domainRefactorEngine.ts` (Modify)

- **Type / Scope**: Motor de refactorización de dominio.
- **Proposed Changes & Rationale**:
  - Reemplazar `NAKED_PARAM_REGEX` por recorrido AST (`ts.isParameter`, `ts.isPropertySignature`, `ts.SyntaxKind.StringKeyword`) usando el filtro camelCase `/^[a-z0-9_$]+(?:Id|Type|Status|Category|Mode|Kind)$/` y `infraIdWhitelist`.
  - Compartir el `ts.SourceFile` creado con `discoverRecordKeyFindings`.
  - Evaluar y cachear `resolveEffectiveLintOverrides(this.config)` por instancia (usando `toPosixRelative` + `isPathExempt` / `path.matchesGlob`) para omitir solo los `DomainFindingKind` desactivados para ese archivo.
  - Reemplazar el `TypeNode` por offsets o snippet acotado para preservar `?`, `readonly` y defaults.
  - Pasar `projectRoot?: string` opcional a `buildDomainHygienePlan`, delegar la ruta de import en `resolveDisplayTextImportSpecifier` y retirar la guarda `!relFile.startsWith('src/')` en `applyRecordKeyPlanReplacements`.

#### 3. `src/core/refactor/domainRecordKeyRemediator.ts` (Modify)

- **Type / Scope**: Remediador AST de `Record<string, T>` / `Record<PropertyKey, T>`.
- **Proposed Changes & Rationale**:
  - Aceptar `sourceFile?: ts.SourceFile` opcional en `discoverRecordKeyFindings` para evitar doble parseo.
  - Exportar `resolveDisplayTextImportSpecifier(filePath, projectRoot?)` usando `getPackageJson(projectRoot)`, anteponiendo `'./'` cuando corresponda y retornando `null` para `src/core/auditContract.ts`.
  - Retirar `!relPath.startsWith('src/')` en `remediateRecordKeysInFile` y reforzar `injectImportStatement` contra `DisplayText` ya importado.

#### 4. `.agents/skills/auditor/references/domain-refactoring-guide.md` (Modify)

- **Type / Scope**: Documentación oficial de la skill `/auditor` para `auditor:domain`.
- **Proposed Changes & Rationale**:
  - Actualizar el ejemplo canónico `fetchHeroDetails(heroId: string, status: string)` a `heroStatus: string` para reflejar el filtro camelCase compuesto y documentar que `auditor:domain` respeta los overrides por regla del SSoT.

#### 5. `tests/domain_refactor_record_keys.test.ts` (Modify)

- **Type / Scope**: Suite de pruebas unitarias de dominio.
- **Proposed Changes & Rationale**:
  - Cubrir: omisión de nombres aislados (`id`, `status`), palabras parciales (`valid`, `guid`) y template literals multilínea; preservación de `?` opcional y `readonly` en `applyPlan`; filtrado selectivo por `disabledDomainRules`; y resolución de import relativo (incluyendo `./auditContract.ts` dentro de `src/core/`) bajo `package.json#name === '@francogp/auditor'`.

### Verification Plan

- **Unit Tests**: `npm test -- tests/domain_refactor_record_keys.test.ts tests/refactor_base_engine.test.ts tests/refactor_harness_compact.test.ts`
- **Discovery Reduction Check**: `npm run auditor:domain discover` (verificar la caída respecto a los `465` hallazgos actuales manteniendo detección en entidades compuestas de dominio).
- **Static Analysis & Linting**: `npm run auditor` (`0` errores, `0` advertencias, `Ratchet: OK` — verificación de cero errores y cero advertencias nuevas frente al baseline de `origin/main`).
- **Full Test Suite**: `npm run test:coverage` tras los cambios finales.

---

Drafted with EGM.
