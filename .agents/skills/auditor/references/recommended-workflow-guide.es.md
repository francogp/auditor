# Protocolo Operativo Estándar de Proyectos

Estándar transversal reutilizable en todos los repositorios de desarrollo (implementación de referencia: `PROTOCOLO.md`).

> [!NOTE]
> Las secciones **1, 2 y 5** aplican a cualquier repositorio Git. Las secciones **3 y 7** (frontend web) y **4 / 6** (`@francogp/auditor`) son **opcionales según el stack del proyecto**.
> Si un repo usa `@francogp/auditor` con `documentation.language: 'en'` y se desea conservar `PROTOCOLO.md` en español en la raíz, declarar `documentation.languageExemptions: ['PROTOCOLO.md']` y confirmar el código `RELAX-<8hex>` que solicite el _Config Ratchet_.

---

## 1. Flujo Principal de Desarrollo (Recomendado)

> [!IMPORTANT]
> **Este encadenamiento es el flujo por defecto** para cualquier feature, refactor o cambio no trivial. **No se deben invocar las skills internas por separado** (`/egm-review`, `/egm-resolve`, `/code-review`, `/code-review-loop`, `/debug-optimize-loop`, `/safe-commit`) salvo auditorías o ajustes puntuales. Cada etapa cierra recomendando explícitamente la siguiente, sin auto-ejecutarla.

### Etapa 1 — Cómo preparar un plan de trabajo (incluye orden `/egm-*`)

El modelo **EGM** (_Elephant & Goldfish Model_) separa dos contextos:

- **Elephant (contexto persistente):** la conversación principal que recuerda decisiones e historia.
- **Goldfish (contexto limpio):** subagentes revisores sin historial previo para detectar huecos, ambigüedades o deriva sin sesgos.

Antes de ejecutar código, combiná recolección de datos, diseño conceptual, entrevista de decisiones y redacción del plan:

```mermaid
flowchart TD
    subgraph PLAN_BOX ["1. Preparación del Plan de Trabajo (incluye orden /egm-*)"]
        IDEA["Idea, bug complejo o requerimiento"] --> DR["1a. /deep-research\n(Recolectar evidencia, codebase y fuentes externas)"]
        DR --> BS["1b. /egm-brainstorm · /brainstorming\n(Brief conceptual / RFC y alternativas)"]
        BS --> GM["1c. /grill-me (/grilling)\n(Entrevista interactiva: resolver decisiones y ambigüedades)"]
        GM -->|"Alineación confirmada"| DRAFT["1d. /egm-draft · /plan\n(Redactar plan técnico accionable y verificable)"]
        DRAFT --> REV["1e. /egm-review → /egm-resolve\n(Opcional manual; automático en Etapa 2)"]
        REV -->|"Re-auditar si aplica"| DRAFT
        REV --> READY["Plan de trabajo listo\n(Aprobado para ejecutar)"]
    end
```

|    Orden     | Skill                                | Para qué sirve                                                                                                                                                                                                              | Cómo se usa                                                                                                    |
| :----------: | :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
|    **1a**    | `/deep-research`                     | Recolectar evidencia verificable del codebase, documentación y fuentes externas en paralelo.                                                                                                                                | Invocar al inicio cuando faltan datos, precedentes o contexto técnico.                                         |
|    **1b**    | `/egm-brainstorm` · `/brainstorming` | Convertir una idea en un brief conceptual / RFC explorando alternativas.                                                                                                                                                    | Invocar cuando ya hay contexto inicial y se necesita definir enfoque.                                          |
|    **1c**    | `/grill-me` (`/grilling`)            | Entrevista interactiva (por rondas de preguntas con respuesta recomendada) para resolver decisiones y ambigüedades.                                                                                                         | Invocar antes de redactar el plan final para asegurar alineación total.                                        |
|    **1d**    | `/egm-draft` · `/plan`               | Redactar el documento de diseño o plan técnico sección por sección.                                                                                                                                                         | Invocar cuando ya hay alineación sobre requisitos y solución.                                                  |
|    **1e**    | `/egm-review` → `/egm-resolve`       | Revisión Goldfish en 5 etapas (_Zoom Out_, _Comprehension_, _Design Critique_, _Intermediate Zoom Out_, _Implementation Readiness_) y evaluación/aplicación de hallazgos (`PROPOSE FIX`, `CONTEST`, `ESCALATE`, `DECLINE`). | Solo manual para docs/planes sueltos; en desarrollo normal lo automatiza `/fix-implementation-loop` (Etapa 2). |
| **Opcional** | `/egm-review-loop`                   | Ejecutar ciclos automatizados de revisión antagónica y remediación sobre docs, READMEs o planes.                                                                                                                            | Útil para auditar y pulir un documento existente en bucle hasta dejarlo limpio.                                |

> [!TIP]
> Tras redactar el plan (`/egm-draft` / `/plan`), no corras `/egm-review` + `/egm-resolve` a mano: ejecutá directamente **`/execute-plan-loop`** (o **`/fix-implementation-loop`**), que ya orquesta `/egm-review-loop` con `auto accept` hasta dejar el plan en `0` recomendaciones.

#### Mantenimiento Documental (`/egm-*`)

| Skill               | Para qué sirve                                                                        | Cuándo usarla                                                  |
| :------------------ | :------------------------------------------------------------------------------------ | :------------------------------------------------------------- |
| `/egm-bootstrap`    | Generar archivos `README.md` de directorio a lo largo de un subárbol del repositorio. | Al incorporar módulos o carpetas nuevas sin índice documental. |
| `/egm-drift-report` | Detectar deriva (_drift_) entre documentos de diseño/`README.md` y el código real.    | Periódicamente o después de cambios estructurales importantes. |

### Etapas 2 a 4 — Ejecución de extremo a extremo (`/execute-plan-loop`)

> [!TIP]
> **Atajo de extremo a extremo (`/execute-plan-loop`):** una vez que tenés el plan listo (Etapa 1), podés invocar directamente **`/execute-plan-loop`** para ejecutar en un solo flujo continuo las Etapas 2 y 3 (`/fix-implementation-loop` → `/implementation-loop`), eligiendo al inicio como parámetro si querés ejecutar también la Etapa 4 (`/safe-commit-loop` para commit + push) o detenerte tras la implementación para revisar antes de commitear.

```mermaid
flowchart TD
    P["1. Plan de trabajo listo\n(Resultado de Etapa 1: /deep-research → /egm-brainstorm → /grill-me → /egm-draft · /plan)"]

    subgraph EXEC_BOX ["Atajo extremo a extremo: /execute-plan-loop"]
        F["2. Endurecimiento del Plan — /fix-implementation-loop\n(/egm-review-loop con auto accept hasta 0 recomendaciones)"]
        I["3. Implementación y Calidad — /implementation-loop\n(Implementar plan completo → /code-review-loop → /debug-optimize-loop si hay UI)"]
        S["4. Cierre Certificado — /safe-commit-loop (opcional)\n(/safe-commit con auto-accept learnings → git push)"]
        F -->|"Reporte final\n→ Recomienda /implementation-loop"| I
        I -->|"Reporte final unificado\n→ Recomienda /safe-commit-loop (opcional)"| S
    end

    P --> F
```

| Etapa | Skill / Comando                                                                                         | Qué orquesta internamente                                                                                                                                                                | Qué recomienda al finalizar                                 |
| :---: | :------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------- |
| **1** | `/deep-research`, `/brainstorming`, `/egm-brainstorm`, `/grill-me` (`/grilling`), `/egm-draft`, `/plan` | Investigación de datos, diseño conceptual, entrevista de decisiones y redacción del plan                                                                                                 | **`/execute-plan-loop`** (o **`/fix-implementation-loop`**) |
| **2** | `/fix-implementation-loop`                                                                              | Ciclos de `/egm-review-loop` con `auto accept` hasta `0` recomendaciones                                                                                                                 | **`/implementation-loop`** (sobre el plan endurecido)       |
| **3** | `/implementation-loop`                                                                                  | Implementación completa del plan → `/code-review-loop` → `/debug-optimize-loop` (si hubo UI)                                                                                             | **`/safe-commit-loop`**                                     |
| **4** | `/safe-commit-loop`                                                                                     | `/safe-commit` completo (`auditor:setup` → tests + `build` → `learn-with-docs` auto-aceptado → commit/tag) → `git push` _(en `/execute-plan-loop` podés incluirla u omitirla al inicio)_ | _(Flujo finalizado)_                                        |

- **Invocaciones puntuales (_standalone_):** si se ejecuta `/code-review-loop` por separado, al cerrar en limpio recomienda `/debug-optimize-loop` (si el proyecto tiene UI web y se tocó código UI/cliente) o `/safe-commit-loop`; si se ejecuta `/debug-optimize-loop` por separado, al cerrar en `STOP` recomienda `/safe-commit-loop`.

---

## 2. Implementación y Revisión de Código (`/implementation-loop`, `/code-review` y `/code-review-loop`)

> [!IMPORTANT]
> **Esta sección aplica solo si querés ejecutar el flujo paso a paso.** En el uso normal, una vez listo el plan (Etapa 1), **`/execute-plan-loop`** ya orquesta todo junto de punta a punta (`/fix-implementation-loop` → `/implementation-loop` [con `/code-review-loop` y `/debug-optimize-loop` si hay UI] → `/safe-commit-loop` opcional).

```mermaid
flowchart LR
    F["/fix-implementation-loop"] -->|"Recomienda"| B["/implementation-loop"]
    B --> C["Implementación completa"]
    C --> D["/code-review-loop"]
    D --> E["/debug-optimize-loop (si hay UI)"]
    E --> G["Reporte final → Recomienda /safe-commit-loop"]
```

> [!NOTE]
> `/code-review`, `/code-review-loop` y `/debug-optimize-loop` son bloques internos orquestados por **`/implementation-loop`**. Usalos por separado solo para auditorías puntuales sobre cambios ya hechos.

| Skill                  | Para qué sirve                                                                                                                                                                                                                                                                                                                                 | Cuándo usarla                                                                                       |
| :--------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- |
| `/implementation-loop` | Ejecuta el plan de implementación listo (o pregunta qué documento implementar si no está definido), invoca activamente `/code-review-loop` sobre todo lo implementado, luego `/debug-optimize-loop` sobre los sectores indicados o todas las interfaces gráficas modificadas por defecto, y entrega un único reporte final separado por temas. | Al pasar de un plan aprobado a código terminado listo para commitear.                               |
| `/code-review`         | Revisa el diff desde un punto fijo (por defecto `HEAD`) en dos ejes paralelos: **Standards** (estándares del repo + smells de Fowler) y **Spec** (fidelidad al plan o issue).                                                                                                                                                                  | Después de implementar una feature o fix antes de commitear (o cuando se requiere una sola pasada). |
| `/code-review-loop`    | Ejecuta ciclos repetidos de `/code-review` + fixes + verificación rápida hasta que ambos ejes reporten **0 hallazgos** (máximo 5 iteraciones).                                                                                                                                                                                                 | Cuando ya hay código implementado y se quiere dejar el diff limpio sin iterar manualmente.          |
| `/debug-optimize-loop` | Verifica carga inicial (`reload: true`) e interacción gráfica (`reload: false`) con Chrome DevTools MCP tras build fresco y auth gate.                                                                                                                                                                                                         | Cuando se modificó UI web y se quiere auditar rendimiento/visuales paso a paso.                     |
| `/safe-commit`         | Pipeline completo de commit certificado (`auditor:setup` → tests + `build` → `learn-with-docs` con aprobación manual → commit/tag, **sin** `git push` automático).                                                                                                                                                                             | Cuando querés revisar `learning_proposal.md` manualmente y decidir cuándo hacer push.               |
| `/safe-commit-loop`    | Igual que `/safe-commit`, pero auto-acepta `learning_proposal.md` y ejecuta `git push` automáticamente tras certificar el commit.                                                                                                                                                                                                              | Cuando querés cerrar el flujo completo en un solo paso (`commit` + `tag` + `push`).                 |

---

## 3. Modernización Web y UI (`/modern-web-guidance`) _(solo proyectos con frontend web)_

```mermaid
flowchart LR
    A["Tarea UI / CSS / JS"] --> B["search '<capacidad>'"]
    B --> C["retrieve '<id>'"]
    C --> D["Implementar + verificar"]
    E["Auditoría amplia"] --> F["legacy-scan --json"]
    F --> G["/plan de modernización"]
    G --> D
```

Aplicable **únicamente** a proyectos con HTML, CSS o JS del cliente (modales, `<dialog>`, popovers, tablas, _dark mode_, accesibilidad, CWV, sanitización, fechas/zonas horarias, animaciones).

- **Al empezar una tarea de UI/CSS:** buscar la guía específica antes de escribir código o sumar dependencias.
- **Para auditar/modernizar código existente:** ejecutar `legacy-scan` y armar un `/plan` con las mejoras aplicables.
- **Omitir en:** proyectos sin interfaz web, backend puro (SQL, API), CLI, Docker, CI/CD o configs de tooling.

---

## 4. Gobernanza y Mejoras Proactivas con `/auditor` _(solo repos con `@francogp/auditor`)_

### Actualizar `@francogp/auditor` y skills

- **Actualizar el motor `@francogp/auditor`:** `npm run auditor:update` (actualiza el paquete y corre `auditor:fix` y `auditor phase=setup` automáticamente).
- **Ver si hay actualizaciones / changelogs:** `npm run auditor:version` o preguntar `"/auditor hay actualizaciones?"`.
- **Actualizar skills del proyecto (`skills-lock.json`):** nunca editar hashes a mano; usar `npm exec --yes -- skills update -p -y`.

### Pedir mejoras cuando ya está todo en 0 errores y 0 warnings

```mermaid
flowchart LR
    A["0 errores / 0 warnings"] --> B["auditor:config diff / review / mutation"]
    A --> C["Motores: discover -> inspect"]
    B --> D["Aprobar cambios / plan"]
    C --> D
    D --> E["apply / auditor:fix"]
    E --> F["npm run auditor"]
    F --> A
```

- **Endurecer configuración (_Config Ratchet_):** `npm run auditor:config` / `npm run auditor:config diff` (comparar `.auditor/audit.config.ts` contra defaults antes de `apply`).
- **Revisiones y calidad de tests (opt-in):**
  - `npm run auditor:review` — Brief arquitectónico de cambios recientes (`fallow audit --brief`, `schema_version: 2`: acoplamiento, contratos públicos, _blast radius_).
  - `npm run auditor:mutation` — Pruebas de mutación (opt-in, nunca dentro de `auditor:lint` / `auditor` / `auditor:full`; usar `--plan` primero y delegar aserciones débiles a `/fallow-mutation`). Tanto `auditor:mutation` como `auditor:fallow:mutation` solo se inyectan en `package.json` cuando `fallow.mutation.enabled` no es `false` en `.auditor/audit.config.ts`. Ver [fallow-mutation-guide.md](./fallow-mutation-guide.md).
  - `npm run auditor:dependencies` — Pisos mínimos de librerías y oportunidades de actualización.
- **Motores de refactor interactivo (`discover` → `inspect` → `apply`):** `auditor:dupes`, `auditor:magic`, `auditor:motion`, `auditor:o1`, `auditor:types`, `auditor:domain`, `auditor:hygiene`.
- **Regla de oro:** nunca editar archivos satélite (`.fallowrc.json`, `vite.config.ts`, `.stylelintrc.json`, `tsconfig.json`) ni `node_modules/` a mano; todo cambio aprobado va en `.auditor/audit.config.ts` y se sincroniza con `npm run auditor:fix`.

---

## 5. Reset y Sincronización con el Remoto

> [!WARNING]
> **Acción destructiva:** descarta todos los cambios locales sin commitear y borra archivos/carpetas no rastreados (`git clean -fd`). Revisar `git status` antes.

**Windows (PowerShell):**

```powershell
git status
git reset HEAD --hard
git clean -fd
git pull
```

**Linux / Bash:**

```bash
git status
git reset HEAD --hard && git clean -fd && git pull
```

---

## 6. Instalación y Actualización de `@francogp/auditor` _(solo repos con `@francogp/auditor` y scripts `setup-*`)_

```mermaid
flowchart LR
    A["npm run auditor:version"] --> B["npm run auditor:update"]
    B --> C["setup-windows.ps1 / setup-linux.sh"]
    C --> D["npm run auditor"]
    D -->|"Avisos de setup"| E["auditor:findings phase=setup"]
    E --> F["auditor:config"]
```

**Instalación o re-sincronización de entorno (tras clonar, `git pull` o actualizar `@francogp/auditor`):**

```powershell
# Windows (PowerShell):
.\setup-windows.ps1
```

```bash
# Linux / Bash:
./setup-linux.sh
```

**Actualizar `@francogp/auditor`:**

```powershell
# 1. Actualizar paquete (ejecuta auditor:fix y auditor phase=setup automáticamente)
npm run auditor:update

# 2. Si hubo cambios de Node/dependencias, re-ejecutar setup del entorno
# Windows: .\setup-windows.ps1  |  Linux: ./setup-linux.sh

# 3. Verificar auditoría completa
npm run auditor
```

---

## 7. Debugging y Performance Web con `/chrome-devtools` (`chrome-devtools-mcp`) _(solo proyectos con frontend web)_

> [!IMPORTANT]
> El plugin `chrome-devtools-plugin` **solo** instala las `skills/` (`plugin.json` + `skills/`) y **no** incluye `mcp_config.json`. Para que funcionen `/chrome-devtools`, `/debug-optimize-lcp`, `/a11y-debugging`, `/cookie-debugging` y `/memory-leak-debugging`, hay que declarar el servidor MCP manualmente en `~/.gemini/config/mcp_config.json`.

### Tutorial rápido (setup verificado en Windows)

1. **Registrar el servidor MCP en `~/.gemini/config/mcp_config.json` en modo instancia dedicada (sin `--autoConnect`):** evita el diálogo de permiso en Chrome y la colisión/timeout (`60 s`) con el servidor interno `--autoConnect` de Antigravity, habilitando las `53` herramientas nativas:

   ```json
   {
     "mcpServers": {
       "chrome-devtools": {
         "command": "npx",
         "args": [
           "-y",
           "chrome-devtools-mcp@latest",
           "--memoryDebugging",
           "--categoryNetworkMocks",
           "--backgroundNewPages",
           "--screenshotFormat=webp",
           "--screenshotQuality=80",
           "--screenshotMaxWidth=1600",
           "--no-usage-statistics"
         ]
       }
     }
   }
   ```

   _(En Windows la ruta es `C:\Users\<Usuario>\.gemini\config\mcp_config.json`.)_

2. **Opcional — `--autoConnect` solo para sesiones autenticadas:** si se necesita inspeccionar una sesión ya abierta en el Chrome principal (144+), habilitar **Allow remote debugging for this browser instance** en `chrome://inspect/#remote-debugging` y agregar `--autoConnect` (asumiendo el prompt de permiso en Chrome y posible colisión si el navegador interno de Antigravity también usa `--autoConnect`).
3. **Reiniciar/recargar Antigravity** (o abrir una nueva sesión) para que descubra las herramientas MCP (`list_pages`, `navigate_page`, `performance_start_trace`, `performance_analyze_insight`, `list_network_requests`, `lighthouse_audit`, etc.) y verificar con `list_pages`.

> [!TIP]
> **Regla de verificación de performance:** en todo proyecto con frontend web, ejecutar **`/debug-optimize-loop`** como orquestador principal (invoca **`/chrome-devtools`**, **`/debug-optimize-lcp`**, **`/performance-optimization`** y **`/modern-web-guidance`** sobre carga inicial `reload: true` e interacción gráfica `reload: false` con paridad visual/funcional 100%, priorizando siempre el servidor MCP completo y omitiendo `filePath` para evitar `Access denied` por sandbox).
> Los manuales completos, flags opcionales (`--slim`, `--browser-url`, `--categoryExtensions`) y troubleshooting de errores (`Could not find DevToolsActivePort`, permisos, etc.) viven directamente en las skills **`/chrome-devtools`**, **`/debug-optimize-lcp`** y **`/troubleshooting`** (no se duplican aquí).
