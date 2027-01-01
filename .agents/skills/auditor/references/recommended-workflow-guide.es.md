# Flujo de Trabajo Recomendado de Desarrollo y Verificación

Protocolo canónico end-to-end para proyectos gobernados por `@francogp/auditor`, consolidando los gates diarios, los loops de agentes de IA, la ubicación de tests de mutación y el mantenimiento proactivo.

## Tabla de Contenidos

- [1. Flujo de Desarrollo End-to-End](#1-flujo-de-desarrollo-end-to-end)
- [2. Árbol de Decisión de Herramientas](#2-árbol-de-decisión-de-herramientas)
- [3. Matriz de Verificación y Herramientas](#3-matriz-de-verificación-y-herramientas)
- [4. Dónde Conviene Usar Tests de Mutación (y Dónde NO)](#4-dónde-conviene-usar-tests-de-mutación-y-dónde-no)
- [5. Sub-flujos Complementarios](#5-sub-flujos-complementarios)

---

## 1. Flujo de Desarrollo End-to-End

Usá `/execute-plan-loop` como atajo único para ejecutar las Etapas 2 a 4 después del plan, o invocá cada loop por separado cuando lo necesites.

```mermaid
flowchart TD
  Start["Nueva feature, fix o refactor"] --> Plan["1. Planificación (/brainstorming, /plan, /egm-draft, /grill-me)"]
  Plan --> Exec["/execute-plan-loop (atajo opcional)"]
  Exec --> Harden["2. /fix-implementation-loop (/egm-review-loop auto-accept a 0)"]
  Harden --> Impl["3. /implementation-loop (implementar todas las fases)"]
  Impl --> Inner["Loop interno: npm run auditor:lint"]
  Inner --> Tests["Tests unitarios y canarios: npm test"]
  Tests --> Risk{"¿Diff de lógica crítica?"}
  Risk -- "Sí (opt-in)" --> MutPlan["npm run auditor:mutation -- base=HEAD~1 (--plan primero)"]
  MutPlan --> MutLoop["/fallow-mutation si hay aserciones débiles"]
  MutLoop --> Review["/code-review-loop (Standards + Spec, máx 5 iters)"]
  Risk -- "No" --> Review
  Review --> UI{"¿Cambió UI web?"}
  UI -- "Sí" --> DebugUI["/debug-optimize-loop (Fresh Build + Auth Gate + Track A/B)"]
  UI -- "No" --> Gate["Gate de cierre: npm run auditor"]
  DebugUI --> Gate
  Gate --> Green{"¿CI en verde (0/0)?"}
  Green -- "No" --> FixNext["npm run auditor:next -> guide -> auditor:fix"]
  FixNext --> Gate
  Green -- "Sí" --> Commit{"¿Querés commitear?"}
  Commit -- "Sí" --> SafeCommit["4. /safe-commit-loop (learn-with-docs + push)"]
  Commit -- "No" --> Proactive["5. Endurecimiento proactivo (opcional)"]
```

---

## 2. Árbol de Decisión de Herramientas

```mermaid
flowchart TD
  Q{"¿Qué necesitás ahora?"}
  Q -- "Chequeo rápido al editar" --> Lint["npm run auditor:lint (light tier)"]
  Q -- "Gate local de cierre" --> Heavy["npm run auditor (heavy tier + fallow + ratchet)"]
  Q -- "Chequeo completo de release/CI" --> Full["npm run auditor:full o npm run build"]
  Q -- "Ver líneas sin cubrir" --> Cov["npm run test:coverage (cobertura V8)"]
  Q -- "Probar fuerza de aserciones" --> Mut["npm run auditor:mutation / /fallow-mutation (opt-in)"]
  Q -- "Revisión arquitectónica del diff" --> Rev["npm run auditor:review (fallow audit --brief v2)"]
  Q -- "Endurecer config vs defaults" --> Cfg["npm run auditor:config diff"]
  Q -- "Revisar deps/skills viejas" --> Dep["npm run auditor:version / auditor:dependencies"]
  Q -- "Limpieza electiva de código" --> Dirac["Dirac: discover -> inspect -> apply worktree"]
  Q -- "UI web / rendimiento en vivo" --> UI["/debug-optimize-loop (Chrome DevTools MCP)"]
```

---

## 3. Matriz de Verificación y Herramientas

| Etapa / Necesidad | Comando o Skill | ¿Bloquea CI? | Velocidad / Alcance | Cuándo Usarlo |
| :--- | :--- | :--- | :--- | :--- |
| Loop interno de edición | `npm run auditor:lint` | Sí (rápido) | Segundos; lint + `auditor:md` | Tras cada cambio chico |
| Solo Markdown | `npm run auditor:md` | Sí (subconjunto) | Segundos; solo docs | Turnos solo de Markdown |
| Gate de cierre local | `npm run auditor` | Sí | Medio; `lint` + `md` + `fallow` + ratchet | Antes de cerrar una tarea |
| Gate completo / release | `npm run auditor:full` / `npm run build` | Sí | Completo; build corre `auditor:full` + `post-build` | Releases y paridad CI |
| Cobertura de líneas | `npm run test:coverage` | Configurable | Rápido-Medio; líneas y ramas V8 | Detectar líneas sin ejecutar (no fuerza de tests) |
| Tests de mutación | `npm run auditor:mutation` / `/fallow-mutation` | No (opt-in) | Lento; ejecuta suites mutadas | Diffs de lógica crítica y CI en verde |
| Revisión arquitectónica | `npm run auditor:review` | No (asesor) | Rápido; `fallow audit --brief` (`schema_version: 2`) | Blast-radius pre-PR |
| Loop de code review | `/code-review-loop` | Gate del loop | Iterativo (máx 5); Standards + Spec | Al final de `/implementation-loop` |
| Perf UI y auth E2E | `/debug-optimize-loop` | Gate de UI | Medio; Fresh Build + Auth Gate + Track A/B | Cualquier UI web modificada |
| Endurecimiento de config | `npm run auditor:config diff` | No (asesor) | Rápido; Config Ratchet unidireccional | Mantenimiento con CI en verde |
| Actualización deps/skills | `npm run auditor:version` / `auditor:dependencies` | No (asesor) | Rápido; consulta de registro | Mantenimiento periódico |
| Motores Dirac | `auditor:<tool>` (`discover` -> `inspect` -> `apply worktree`) | No (electivo) | Dirigido (`dupes`, `magic`, `motion`, `o1`, `types`, `domain`, `hygiene`) | Limpieza proactiva con CI en verde |

---

## 4. Dónde Conviene Usar Tests de Mutación (y Dónde NO)

La cobertura de líneas V8 (`npm run test:coverage`) solo demuestra que una línea *se ejecutó*. **No** demuestra que los tests *fallen* si el comportamiento se rompe.

### Los Dos Puntos Exactos Donde Usarlos

1. **Diffs de lógica de negocio crítica** (después de pasar unit/canary tests, antes o junto con `/code-review-loop`): ejecutar `npm run auditor:mutation -- base=REF` con vista previa `--plan` primero, y delegar el endurecimiento de aserciones a `/fallow-mutation`.
2. **Endurecimiento proactivo con CI en verde (`0/0`)**: ejecutar junto con `npm run auditor:config diff`, `npm run auditor:review`, `npm run auditor:dependencies` y los motores Dirac.

### Dónde NO Van

- Nunca dentro de `npm run auditor:lint` (loop interno).
- Nunca auto-ejecutados dentro de `npm run auditor` ni `npm run auditor:full`.
- Nunca mezclados con `npm run test:coverage`.

### Notas de Runtime

- Usá `npm run auditor:mutation` como comando canónico (su wrapper en `package.json` corre con `--disable-warning=PERM0001 --disable-warning=PERM0002 --disable-warning=PERM0006 --permission --allow-fs-read=* --allow-fs-write=* --allow-child-process --allow-addons --allow-worker`, compatible con `buildMutationFallowConfigPath()` y workers `pool: 'threads'` de Vitest).
- Configuración detallada y setup para clientes: [fallow-mutation-guide.md](./fallow-mutation-guide.md).

---

## 5. Sub-flujos Complementarios

### Orden de Documentos y Planes (`/egm-*`)

```mermaid
flowchart LR
  B["/egm-brainstorm"] --> D["/egm-draft"] --> R["/egm-review"] --> S["/egm-resolve"]
```

Usá `/egm-review-loop` para ciclos automatizados de revisión/resolución, y `/egm-bootstrap` o `/egm-drift-report` para mantenimiento de índices DOX.

### Modernización Web (`/modern-web-guidance`, solo proyectos web)

```mermaid
flowchart LR
  Srch["search"] --> Ret["retrieve"] --> Edit["Implementar UI"] --> Scan["legacy-scan --json -> /plan"]
```

Ejecutá `search` y `retrieve` antes de editar HTML/CSS/Vue/JS; corré `legacy-scan --json` y convertí los hallazgos amplios en un `/plan` antes de refactorizar.

### Sincronización de Entorno y Seguridad Git

- **Secuencia de setup / actualización**: `npm run auditor:version` -> `npm run auditor:update` -> `setup-windows.ps1` / `setup-linux.sh` -> `npm run auditor`.
- **Seguridad Git**: nunca ejecutes comandos destructivos (`git reset --hard`, `git checkout --`, `git clean`, `git restore`, `git push --force`) sin confirmación explícita del usuario.
