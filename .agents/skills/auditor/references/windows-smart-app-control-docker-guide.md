# Windows Smart App Control (SAC) & Linux Docker Fallback Guide

When running Vite+ (`vp`), Oxlint, Oxfmt, or Vitest on Windows 11, **Smart App Control (SAC)** can block unsigned native `.node` addons at the OS kernel level even when Windows Defender exclusions or Dev Drive are configured. This guide explains how to diagnose the block and run tests, formatting, and audits inside an isolated Linux Docker container using your live host workspace files while strictly enforcing all Node.js, npm, and dependency floors governed by `@francogp/auditor`.

---

## 1. Root Cause & Diagnostics

### Symptoms

- `Error: Cannot find native binding` followed by `An Application Control policy has blocked this file`
- Windows Security toast: *"Part of this app has been blocked"* referencing `.node` files such as `vite-plus.win32-x64-msvc.node`, `parser.win32-x64-msvc.node`, `oxlint.win32-x64-msvc.node`, `oxfmt.win32-x64-msvc.node`, `rolldown-binding.win32-x64-msvc.node`, `ast-grep-napi.win32-x64-msvc.node`, or `lightningcss.win32-x64-msvc.node`
- `validate_oxlint` / `validate_oxfmt` automatically detect this condition and report a Smart App Control diagnostic referencing upstream issue `https://github.com/oxc-project/oxc/issues/27486`

### Why Defender Exclusions and Dev Drive Do Not Bypass SAC

- Smart App Control enforces Code Integrity policies (Event Viewer -> `Applications and Services Logs` -> `Microsoft` -> `Windows` -> `CodeIntegrity` -> `Operational`, Event IDs `3077` / `3118`).
- In Enforced mode, SAC rejects unsigned native `.node` binaries (`SignatureStatus: NotSigned`) regardless of Mark-of-the-Web (`Unblock-File`), Windows Defender folder exclusions, or Dev Drive trust settings.

---

## 2. Escalation Workflow & Mandatory User Notice

1. **Rule out Defender / Mark-of-the-Web false positives first**:
   Run `.\setup-windows.ps1` and reboot Windows once.
2. **Notify the user before switching to Docker**:
   Whenever Windows continues blocking unsigned `.node` addons after reboot, **always inform the user explicitly** (localized to `config.documentation.chatLanguage`) before running Docker commands so they know why the container is being used and that it is a temporary workaround until upstream maintainers digitally sign their Windows binaries.
   - **Notice pattern**: Name the blocked binary (for example, `vite-plus.win32-x64-msvc.node` or `parser.win32-x64-msvc.node`), state that tests/lint/audits will run temporarily in the compliant Linux Docker container (`auditor-node26:local`) against live host files, and note that this fallback will remain in place **until the library maintainers properly sign their Windows binaries** (`https://github.com/oxc-project/oxc/issues/27486`).
3. **Escalate to a compliant Linux Docker container with live host bind-mount**:
   Build a local Docker image that strictly satisfies `package.json` `engines.node` and `engines.npm`, then run Vite+ (`vp test`, `vp lint`, `vp fmt`, `vp pack`) and `@francogp/auditor` inside it while keeping your Windows working tree live.

---

## 3. Container Architecture (Compliant Runtime + Live Workspace + Isolated `node_modules`)

Containers MUST always satisfy the exact Node.js, npm, and dependency floors enforced by `@francogp/auditor` (`package.json` `engines`). Running outdated npm/Node versions or bypassing `engines` checks is strictly prohibited.

- **Compliant local image (`auditor-node26:local`)**: Built from `node:26-bookworm` with `npm@latest` installed globally so both `node` and `npm` meet the repository's `engines` contract (`validate_environment_engines` passes with zero warnings or notices).
  - **Why `node:26-bookworm` (not `-slim`, not `-alpine`)**: Debian `glibc` is required for reliable `linux-x64-gnu` native bindings across `vite-plus`, `oxlint`, `oxfmt`, `rolldown`, and `fallow`, and full `bookworm` includes `git` preinstalled for ratchet, worktree sandbox, version bump, and package script test suites.
- **Host workspace bind-mount (`-v "${PWD}:/app"`)**: Mounts your repository directly into `/app` so every edit made on Windows is immediately visible inside Docker without copying files or rebuilding images.
- **Named volume for Linux dependencies (`-v auditor-linux-node-modules:/app/node_modules`)**: Masks Windows `node_modules` inside the container so Linux installs `linux-x64-gnu` native binaries once and persists them across ephemeral `--rm` runs without touching your Windows `node_modules`.
- **Named volume for tool caches (`-v auditor-linux-cache:/root/.cache`)**: Persists Fallow `similar-code` embedding models across ephemeral `--rm` container runs so `npm run auditor` and `npm run build` do not re-download models on every invocation.

---

## 4. PowerShell Command Reference

Run one command per turn in Windows PowerShell:

### Step 1: Build the compliant local Docker image (one-time)

```powershell
"# syntax=docker/dockerfile:1`nFROM node:26-bookworm`nRUN --mount=type=cache,target=/root/.npm-cache NPM_CONFIG_CACHE=/root/.npm-cache npm install -g npm@latest" | docker build -t auditor-node26:local -
```

### Step 2: Install Linux dependencies strictly (one-time)

```powershell
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -w /app auditor-node26:local npm ci
```

### Step 3: Run unit tests, formatting, and audits (live host files)

```powershell
# Run full Vitest suite via Vite+
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -w /app auditor-node26:local npm test

# Run targeted test files after editing on Windows
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -w /app auditor-node26:local npm test -- tests/validate_oxlint.test.ts

# Run fast lint, AST, and format gate
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -w /app auditor-node26:local npm run auditor:lint

# Format source files with Oxfmt
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -w /app auditor-node26:local npm run fmt

# Run full workspace audit or auto-fix (mount /root/.cache for Fallow similar-code)
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -v auditor-linux-cache:/root/.cache -w /app auditor-node26:local npm run auditor
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -v auditor-linux-cache:/root/.cache -w /app auditor-node26:local npm run auditor:fix

# Run full pre-build + pack + post-build pipeline
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -v auditor-linux-cache:/root/.cache -w /app auditor-node26:local npm run build
```

### Step 4: Read-only cross-repository audit

Mount your parent projects folder with `:ro` so the container can inspect sibling repositories without physical write access:

```powershell
# Pure read-only dependency and superseded-package check (writes nothing to the target repo)
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -v "C:\path\to\repos:/projects:ro" -w /app auditor-node26:local npm run auditor:dependencies project=/projects/<repo>
```

Because `npm run auditor` / `npm run auditor:lint` runs pre-flight bootstrap syncs and writes `scratch/audits/latest_audit.json` inside the target project, copy `:ro` repositories into an ephemeral `/tmp/target` directory inside the container when running full suites:

```powershell
docker run --rm -v "${PWD}:/app" -v auditor-linux-node-modules:/app/node_modules -v "C:\path\to\repos:/projects:ro" -w /app auditor-node26:local bash -c "mkdir -p /tmp/target`ntar -C /projects/<repo> --exclude=node_modules --exclude=dist --exclude=scratch --exclude=.git -cf - . | tar -C /tmp/target -xf -`nnpm run auditor:lint project=/tmp/target"
```

### Step 5: Clean up cached Linux volumes and local image

Per `docker-destructive-guardrails`, `docker volume rm` and `docker rmi` are irreversible Tier 2 operations; confirm before running:

```powershell
docker volume rm auditor-linux-node-modules auditor-linux-cache
docker rmi auditor-node26:local
```

---

## 5. Platform Boundary

- **Validated by Linux Docker**: TypeScript compilation, Vitest unit tests, Oxlint AST rules, Oxfmt formatting, Fallow analysis, `vp pack`, and all cross-platform audit suites.
- **Requires native Windows host**: Windows-specific path handling, PowerShell scripts, and host runtime checks that do not depend on unsigned `.node` binaries.
