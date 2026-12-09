# Node.js Changelog & Auditor Feature Adoption Tracker

Living reference document tracking official Node.js releases, new runtime features, security advisories, deprecations, and their adoption status inside `@francogp/auditor`.

## Tracking Metadata

| Field                                     | Value                                                                                                                                                                                                   |
| :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Last Studied Node.js Version**          | `v26.15.0` ('Lithium' LTS, 2026-12-09)                                                                                                                                                                  |
| **Previous Baseline Codified in Auditor** | `v26.0.0` (2026-05-05)                                                                                                                                                                                  |
| **Preview Radar Covered**                 | `v27.0.0-alpha.0.0.0` to `v27.0.0-alpha.0.2.0` (2026-11-26)                                                                                                                                             |
| **Last Updated**                          | `2026-12-09`                                                                                                                                                                                            |
| **Upstream Source**                       | [nodejs/node CHANGELOG_V26.md](https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V26.md) / [CHANGELOG_V27.md](https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V27.md) |

### Status Legend

- `Implemented`: Adopted in `@francogp/auditor` runtime, suites, AST rules, or skills.
- `Planned (High)`: High-value feature selected for near-term auditor implementation.
- `Evaluating (Medium)`: Useful incremental improvement queued for evaluation.
- `Deferred / YAGNI`: Not needed for `@francogp/auditor` at this time.
- `Watching (v27 Radar)`: Upcoming change in Node.js 27 Alpha monitored for future compatibility.

---

## 1. Baseline Summary (`v26.0.0` — Already Reflected in Auditor)

| Feature / Change                                                           | Area               | Auditor Status     | Notes / Target Module                                                                                                                                                                                                                                            |
| :------------------------------------------------------------------------- | :----------------- | :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Temporal` API enabled by default                                          | JS / Stdlib        | `Implemented`      | Enforced via `no-legacy-date` in [domainTypeOxlintPlugin.ts](../src/core/domainTypeOxlintPlugin.ts)                                                                                                                                                              |
| V8 14.6 Upsert (`[Weak]Map.prototype.getOrInsert` / `getOrInsertComputed`) | V8                 | `Implemented`      | Used in [auditRatchet.ts](../src/cli/auditRatchet.ts)                                                                                                                                                                                                            |
| V8 14.6 Iterator sequencing (`Iterator.concat`)                            | V8                 | `Implemented`      | Available across runtime (`es2025` / `esnext`)                                                                                                                                                                                                                   |
| Native TypeScript type-stripping (stable)                                  | Module             | `Implemented`      | Enforced by [validate_script_extensions.ts](../src/suites/architecture/validate_script_extensions.ts); redundant `--experimental-strip-types` removed and auto-cleaned via [validate_package_scripts.ts](../src/suites/architecture/validate_package_scripts.ts) |
| `node:module` `enableCompileCache()` & `--permission` model                | Runtime / Security | `Implemented`      | Core flags in [permissionGuard.ts](../src/core/permissionGuard.ts) and [validate_package_scripts.ts](../src/suites/architecture/validate_package_scripts.ts)                                                                                                     |
| `module.register()` runtime-deprecated                                     | Module             | `Implemented`      | Enforced via `no-deprecated-node-apis` in [domainTypeOxlintPlugin.ts](../src/core/domainTypeOxlintPlugin.ts)                                                                                                                                                     |
| `--experimental-transform-types` removed                                   | CLI / Module       | `Implemented`      | Auditor standardizes on type-stripping only                                                                                                                                                                                                                      |
| `http.Server.prototype.writeHeader()` & `_stream_*` EOL removed            | HTTP / Stream      | `Deferred / YAGNI` | Not used in `@francogp/auditor`                                                                                                                                                                                                                                  |

---

## 2. Version-by-Version Changelog & Adoption Tracker (`v26.1.0` to `v26.15.0`)

### v26.1.0 (2026-05-07)

| Feature / Change                                                                      | Area           | Auditor Status     | Notes / Target Module                                                                                                                       |
| :------------------------------------------------------------------------------------ | :------------- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| Experimental `node:ffi` (`--experimental-ffi`, `--allow-ffi`)                         | FFI / Security | `Implemented`      | Enabled by default in `v26.9.0`; restricted via `no-unrestricted-ffi` in [domainTypeOxlintPlugin.ts](../src/core/domainTypeOxlintPlugin.ts) |
| `crypto.randomUUIDv7()`                                                               | Crypto         | `Implemented`      | Enforced via `dependency-superseded-by-node-builtin` in [auditorMinimums.ts](../src/core/auditorMinimums.ts)                                |
| `util.styleText` hex color support                                                    | Util / CLI     | `Deferred / YAGNI` | Existing `util.styleText` palette in [unifiedTheme.ts](../src/core/unifiedTheme.ts) is sufficient                                           |
| `fs.stat()` `AbortSignal` support & `statfs` `frsize` field                           | FS             | `Deferred / YAGNI` | Available natively if needed in async file utilities                                                                                        |
| `http` `IncomingMessage.req.signal` & `ClientRequest` merge hardening                 | HTTP           | `Deferred / YAGNI` | Framework does not run an HTTP server                                                                                                       |
| `process` throws on `execve(2)` failure instead of aborting                           | Process        | `Implemented`      | Safer child process error handling by default                                                                                               |
| `test_runner` test order randomization & `AbortSignal.timeout` mock timers            | Test Runner    | `Deferred / YAGNI` | Repository standardizes on Vitest (`vitest/no-import-node-test`)                                                                            |
| `debugger` edit-free runtime expression probes in `node inspect`                      | Debugger       | `Deferred / YAGNI` | Developer tooling only                                                                                                                      |
| `buffer` `end` parameter, `crypto.diffieHellman()` key data, `duplexPair` destruction | Core APIs      | `Deferred / YAGNI` | Low-level runtime improvements                                                                                                              |

### v26.2.0 (2026-05-20)

| Feature / Change                                             | Area          | Auditor Status     | Notes / Target Module                                                                                         |
| :----------------------------------------------------------- | :------------ | :----------------- | :------------------------------------------------------------------------------------------------------------ |
| `fs` `Temporal.Instant` support on `Stats` and `BigIntStats` | FS / Temporal | `Implemented`      | Enforced via `prefer-temporal-fs-stats` in [domainTypeOxlintPlugin.ts](../src/core/domainTypeOxlintPlugin.ts) |
| `stream.compose` marked stable                               | Stream        | `Deferred / YAGNI` | Available for stream pipelines                                                                                |
| `http` `writeInformation` for 1xx status codes               | HTTP          | `Deferred / YAGNI` | Not applicable to static analyzer                                                                             |

### v26.3.0 (2026-06-01) & v26.3.1 (2026-06-18, Security)

| Feature / Change                                                               | Area       | Auditor Status     | Notes / Target Module                                                                                                                                                                                           |
| :----------------------------------------------------------------------------- | :--------- | :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `permission.drop()` dynamic permission dropping                                | Permission | `Implemented`      | `dropUnusedPermissions()` in [permissionGuard.ts](../src/core/permissionGuard.ts), wired in [report_findings.ts](../src/cli/report_findings.ts) and [report_dependencies.ts](../src/cli/report_dependencies.ts) |
| `Buffer.poolSize` default increased to 64 KiB                                  | Buffer     | `Implemented`      | Automatic runtime performance improvement                                                                                                                                                                       |
| `http` `httpValidation` option                                                 | HTTP       | `Deferred / YAGNI` | Not applicable                                                                                                                                                                                                  |
| `inspector` precise coverage start exposed to JS                               | Inspector  | `Deferred / YAGNI` | Vitest handles coverage                                                                                                                                                                                         |
| 11 Security CVEs (`v26.3.1`: `tls`, `WebCrypto`, `http2`, `dns`, `permission`) | Security   | `Implemented`      | Covered by `>=26.14.0` engine floor                                                                                                                                                                             |

### v26.4.0 (2026-06-24)

| Feature / Change                                                           | Area          | Auditor Status        | Notes / Target Module                               |
| :------------------------------------------------------------------------- | :------------ | :-------------------- | :-------------------------------------------------- |
| `node:vfs` minimal subsystem + `node:fs/promises` dispatch                 | VFS / Testing | `Evaluating (Medium)` | Promising for fast hermetic in-memory fixture tests |
| `loader` package maps support                                              | Module        | `Deferred / YAGNI`    | Module resolution feature                           |
| `fs.readFile()` caller-supplied buffers                                    | FS            | `Deferred / YAGNI`    | Optimization for binary readers                     |
| `net` `TCP_KEEPINTVL` / `TCP_KEEPCNT` & `net.BlockList` RC                 | Net           | `Deferred / YAGNI`    | Not applicable                                      |
| `tls` `certificateCompression` & `http` `closeIdleConnections` pre-request | TLS / HTTP    | `Deferred / YAGNI`    | Not applicable                                      |

### v26.5.0 (2026-07-08) & v26.5.1 (2026-07-29, Security)

| Feature / Change                                                                  | Area            | Auditor Status     | Notes / Target Module                         |
| :-------------------------------------------------------------------------------- | :-------------- | :----------------- | :-------------------------------------------- |
| `--experimental-import-text` flag                                                 | ESM             | `Deferred / YAGNI` | Experimental flag; standard `node:fs` is used |
| `buffer` `blob.textStream()` & `stream` `ReadableStreamTee`                       | Stream / Buffer | `Deferred / YAGNI` | Not needed                                    |
| `perf_hooks` per-iteration event loop delay sampling & `tls` negotiated groups    | Perf / TLS      | `Deferred / YAGNI` | Not needed                                    |
| 10 Security CVEs (`v26.5.1`: `http2`, `permission` radix split, `sqlite`, `zlib`) | Security        | `Implemented`      | Covered by `>=26.14.0` engine floor           |

### v26.6.0 (2026-08-03)

| Feature / Change                                                           | Area        | Auditor Status     | Notes / Target Module |
| :------------------------------------------------------------------------- | :---------- | :----------------- | :-------------------- |
| `ffi` `getCurrentEventLoop`                                                | FFI         | `Deferred / YAGNI` | Low-level FFI         |
| `test_runner` `context.log()`, `test:log`, and `entryFile` in `TestStream` | Test Runner | `Deferred / YAGNI` | Vitest is standard    |

### v26.7.0 (2026-08-05)

| Feature / Change                            | Area        | Auditor Status     | Notes / Target Module                        |
| :------------------------------------------ | :---------- | :----------------- | :------------------------------------------- |
| `lib` Perfetto trace support                | Diagnostics | `Deferred / YAGNI` | Specialized profiling                        |
| `module` `Symbol.dispose` in `ModuleHooks`  | Module      | `Deferred / YAGNI` | Useful if custom module hooks are registered |
| `crypto` OpenSSL STORE private key loading  | Crypto      | `Deferred / YAGNI` | Not applicable                               |
| `test_runner` `--test-coverage-include-all` | Test Runner | `Deferred / YAGNI` | Vitest is standard                           |

### v26.8.0 (2026-08-26), v26.8.1 & v26.8.2 (2026-09-09)

| Feature / Change                                                                    | Area                | Auditor Status     | Notes / Target Module                                                                                                                                                  |
| :---------------------------------------------------------------------------------- | :------------------ | :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zlib` `ZipEntry`, `ZipFile`, and `ZipBuffer`                                       | Zlib / Compression  | `Implemented`      | Flagged via `dependency-superseded-by-node-builtin` in [auditorMinimums.ts](../src/core/auditorMinimums.ts)                                                            |
| `sqlite` `StatementSync.prototype.close()` & `[Symbol.dispose]()`                   | SQLite              | `Implemented`      | Documented `using` patterns in [database-migrations SKILL.md](../.agents/skills/database-migrations/SKILL.md)                                                          |
| `util` non-throwing `MIMEType.parse()`                                              | Util                | `Implemented`      | Enforced via `prefer-native-http-mime-validation` and [native-nodejs-standard-library.md](../.agents/skills/architecture/references/native-nodejs-standard-library.md) |
| `diagnostics_channel` `TracingChannel` marked stable                                | Diagnostics         | `Deferred / YAGNI` | Optional telemetry                                                                                                                                                     |
| `crypto` SIV & GCM-SIV modes, `perf_hooks` hypothesis testing, `net.BlockList` perf | Crypto / Perf / Net | `Deferred / YAGNI` | Not needed                                                                                                                                                             |
| `Server.prototype._listen2` deprecated (`v26.8.2`)                                  | Net                 | `Deferred / YAGNI` | Not used                                                                                                                                                               |

### v26.9.0 (2026-09-16)

| Feature / Change                                                    | Area           | Auditor Status        | Notes / Target Module                                                                                    |
| :------------------------------------------------------------------ | :------------- | :-------------------- | :------------------------------------------------------------------------------------------------------- |
| `node:ffi` enabled by default                                       | FFI / Security | `Implemented`         | Enforced via `no-unrestricted-ffi` in [domainTypeOxlintPlugin.ts](../src/core/domainTypeOxlintPlugin.ts) |
| `node:bench` benchmarking module & `Histogram.meanCI` / CBOR export | Bench / Perf   | `Evaluating (Medium)` | Candidate for auditor suite performance regression checks                                                |
| `node:vfs` integration with CJS and ESM module loaders              | VFS            | `Evaluating (Medium)` | Enables in-memory module fixture loading in unit tests                                                   |
| `worker` standard Web Workers support                               | Worker         | `Deferred / YAGNI`    | Not used in CLI architecture                                                                             |
| `crypto` generic MAC API & OpenSSL provider cipher/hash discovery   | Crypto         | `Deferred / YAGNI`    | Not needed                                                                                               |
| `src,lib` experimental DTLS API                                     | TLS / Dgram    | `Deferred / YAGNI`    | Experimental networking                                                                                  |

### v26.10.0 (2026-09-22)

| Feature / Change                                                       | Area      | Auditor Status     | Notes / Target Module                                                                                                                                                                                                                                     |
| :--------------------------------------------------------------------- | :-------- | :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `util.debounce()` & `util.throttle()`                                  | Util      | `Implemented`      | Flagged via `dependency-superseded-by-node-builtin` in [auditorMinimums.ts](../src/core/auditorMinimums.ts)                                                                                                                                               |
| `util.markPromiseAsHandled()`                                          | Util      | `Implemented`      | Recommended in `no-silent-promise-catch` and [native-nodejs-standard-library.md](../.agents/skills/architecture/references/native-nodejs-standard-library.md)                                                                                             |
| `sqlite` binds `undefined` to `NULL`                                   | SQLite    | `Implemented`      | Documented in [database-migrations SKILL.md](../.agents/skills/database-migrations/SKILL.md)                                                                                                                                                              |
| `crypto.parsePKCS12()`                                                 | Crypto    | `Implemented`      | Flagged via `dependency-superseded-by-node-builtin` (`pkcs12`) in [auditorMinimums.ts](../src/core/auditorMinimums.ts) and documented in [native-nodejs-standard-library.md](../.agents/skills/architecture/references/native-nodejs-standard-library.md) |
| `fs.openAsBlobSync()`, `net.BoundSocket` IPC, `SlidingWindowHistogram` | Core APIs | `Deferred / YAGNI` | Not needed in auditor core                                                                                                                                                                                                                                |

### v26.11.0 (2026-10-07) & v26.11.1

| Feature / Change                                                                       | Area          | Auditor Status     | Notes / Target Module                                                                                                             |
| :------------------------------------------------------------------------------------- | :------------ | :----------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| `--process-timeout=N` CLI flag                                                         | CLI / Process | `Implemented`      | Staggered child watchdog in [auditTaskFactory.ts](../src/cli/auditTaskFactory.ts)                                                 |
| `http.isValidHeaderName()` & `http.isValidHeaderValue()`                               | HTTP          | `Implemented`      | Documented in [native-nodejs-standard-library.md](../.agents/skills/architecture/references/native-nodejs-standard-library.md)    |
| `sqlite` rename `DatabaseSync` and `StatementSync`                                     | SQLite        | `Implemented`      | Enforced via `no-deprecated-sqlite-sync-names` and [database-migrations SKILL.md](../.agents/skills/database-migrations/SKILL.md) |
| `buffer` `Buffer.stringLength()` & `isLatin1()`                                        | Buffer        | `Deferred / YAGNI` | Low-level buffer utilities                                                                                                        |
| `process.ref` / `process.unref` stable                                                 | Process       | `Deferred / YAGNI` | Available if needed                                                                                                               |
| `perf_hooks` `histogram.snapshot()`, `histogram.diff()`, `monitorEventLoopDelay()` fix | Perf          | `Implemented`      | Documented in [native-nodejs-standard-library.md](../.agents/skills/architecture/references/native-nodejs-standard-library.md)    |

### v26.12.0 (2026-10-14) & v26.12.1 (2026-10-21, Security)

| Feature / Change                                                                           | Area     | Auditor Status     | Notes / Target Module               |
| :----------------------------------------------------------------------------------------- | :------- | :----------------- | :---------------------------------- |
| `http` `websocketMask()` & `websocketUnmask()`                                             | HTTP     | `Deferred / YAGNI` | Not applicable                      |
| Explicit throw on missing WebAssembly or RX support                                        | Runtime  | `Implemented`      | Fail-loud runtime check             |
| 9 Security CVEs (`v26.12.1`: `tls`, `dns` NUL bytes, `brotli`, `permission` wildcard tree) | Security | `Implemented`      | Covered by `>=26.14.0` engine floor |

### v26.13.0 (2026-10-28) & v26.13.1 (2026-11-11, Security)

| Feature / Change                                                                                                      | Area     | Auditor Status | Notes / Target Module               |
| :-------------------------------------------------------------------------------------------------------------------- | :------- | :------------- | :---------------------------------- |
| Node.js 26.x promoted to LTS `'Lithium'` (supported until April 2029)                                                 | Release  | `Implemented`  | Baseline LTS target                 |
| 18 Security CVEs (`v26.13.1`: 9 High in `http2`/`tls`, 6 Medium, 3 Low incl. `permission` `fs.watch` & heap snapshot) | Security | `Implemented`  | Covered by `>=26.14.0` engine floor |

### v26.14.0 (2026-11-30, LTS)

| Feature / Change                                                      | Area          | Auditor Status     | Notes / Target Module                                                                                                                                                                                                                                                            |
| :-------------------------------------------------------------------- | :------------ | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `child_process` `subprocess.timedOut`                                 | Process       | `Implemented`      | Adopted natively in [streamingRunner.ts](../src/core/streamingRunner.ts)                                                                                                                                                                                                         |
| `fs.mkstemp()` atomic temp file creation                              | FS / Security | `Implemented`      | Enforced via `no-insecure-temp-file` in [domainTypeOxlintPlugin.ts](../src/core/domainTypeOxlintPlugin.ts)                                                                                                                                                                       |
| `zlib` `crc32c`                                                       | Zlib          | `Implemented`      | Flagged via `dependency-superseded-by-node-builtin` (`fast-crc32c`, `@node-rs/crc32`) in [auditorMinimums.ts](../src/core/auditorMinimums.ts) and documented in [native-nodejs-standard-library.md](../.agents/skills/architecture/references/native-nodejs-standard-library.md) |
| `module` `--experimental-strip-private-modules`                       | Module        | `Deferred / YAGNI` | Experimental                                                                                                                                                                                                                                                                     |
| `lib` faster `AbortSignal`, `process` unregister fn from finalization | Core          | `Implemented`      | Automatic runtime benefits                                                                                                                                                                                                                                                       |
| `test_runner` `mockReturnValue`, promise helpers, `AsyncLocalStorage` | Test Runner   | `Deferred / YAGNI` | Vitest is standard                                                                                                                                                                                                                                                               |

### v26.15.0 (2026-12-09, Current LTS — Security Release)

| Feature / Change                                                                                                                                          | Area       | Auditor Status        | Notes / Target Module                                                         |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- | :-------------------- | :---------------------------------------------------------------------------- |
| 17 Security CVEs (4 High in `http2`/`tls`/`crypto`, 12 Medium in `http2`/`tls`/`fs`/`net`/`http`/`https`, 1 Low `CVE-2026-123873` `permission` heap dest) | Security   | `Implemented`         | Covered by `>=26.15.0` engine floor in [package.json](../package.json)        |
| `src: make permissions multi-threaded` (`--permission` thread-safety)                                                                                     | Permission | `Evaluating (Medium)` | Enables safe `--permission` inheritance if future suites use `worker_threads` |
| `http` / `http2` socket flush & deferred `RST_STREAM` fixes                                                                                               | HTTP       | `Implemented`         | Automatic runtime hardening                                                   |
| Internal deps updates (`openssl 3.5.10`, `undici 8.14.1`, `llhttp 9.5.0`, `libffi 3.8.2`, `zstd 1.6.0`, `simdjson 5.3.0`, `nbytes 0.1.5`)                 | Deps       | `Implemented`         | Automatic runtime security & performance benefits                             |

---

## 3. Node.js 27 Alpha Radar (`v27.0.0-alpha.0.0.0` to `v27.0.0-alpha.0.2.0`)

Early visibility into breaking changes and deprecations ahead of Node.js 27:

| Feature / Change                                                                        | Alpha Version                  | Auditor Status         | Impact / Action                                                                                                              |
| :-------------------------------------------------------------------------------------- | :----------------------------- | :--------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `node:sqlite` marked **stable**                                                         | `27.0.0-alpha.0.2.0`           | `Watching (v27 Radar)` | Validates `database-migrations` investment                                                                                   |
| `--allow-env` permission flag                                                           | `27.0.0-alpha.0.0.0`           | `Watching (v27 Radar)` | Prepare [permissionGuard.ts](../src/core/permissionGuard.ts) and `validate_package_scripts.ts`                               |
| Native `fs.glob` implementation                                                         | `27.0.0-alpha.0.0.0`           | `Watching (v27 Radar)` | Evaluate replacing custom globbing where appropriate                                                                         |
| `util.TextDecoder` / `util.TextEncoder` deprecated (use globals)                        | `27.0.0-alpha.0.2.0`           | `Implemented`          | Guarded via `no-restricted-imports` in [auditConfigDefaults.ts](../src/core/auditConfigDefaults.ts)                          |
| `node:domain` runtime-deprecated; `_tls_*` removed; `_http_*` deprecated                | `27.0.0-alpha.0.0.0`           | `Implemented`          | `node:domain` / `domain` guarded via `no-restricted-imports` in [auditConfigDefaults.ts](../src/core/auditConfigDefaults.ts) |
| `req.headers` null prototype; TLS renegotiation deprecated by default                   | `27.0.0-alpha.0.0.0` / `0.2.0` | `Watching (v27 Radar)` | Security hardening defaults                                                                                                  |
| `V8 15.6` (`Math.sumPrecise`, `Iterator.zip`, default heap limit & `Buffer` accounting) | `27.0.0-alpha.0.0.0`           | `Watching (v27 Radar)` | Monitor `--max-old-space-size` behavior for heavy AST/Fallow runs                                                            |

---

## 4. Prioritized Auditor Adoption Roadmap

### Priority 1 (High — Core Engine, Security & Rules)

1. **Permission Model `--allow-env` Readiness (Node.js 27 Radar)**:
   - Prepare [permissionGuard.ts](../src/core/permissionGuard.ts) and [validate_package_scripts.ts](../src/suites/architecture/validate_package_scripts.ts) for `--allow-env` ahead of Node.js 27.

### Priority 2 (Medium — Incremental Improvements)

- Evaluate `node:vfs` (`26.4.0` + `26.9.0`) for faster hermetic unit tests without disk I/O.
- Evaluate `node:bench` (`26.9.0`) + `perf_hooks` `Histogram.meanCI` / `diff()` for suite performance tracking.

### Deferred / YAGNI

- `node:test` enhancements (repository uses Vitest).
- `util.styleText` hex colors (`26.1.0`; current ANSI palette is sufficient).
- `DTLS`, `Perfetto`, `http.websocketMask`, `--experimental-import-text`, `--experimental-strip-private-modules`.

---

## 5. Maintenance Protocol for Future Node.js Updates

Whenever upgrading `engines.node` / `.node-version` or reviewing new Node.js releases:

1. **Fetch Official Changelogs**: Pull the latest releases and `CHANGELOG_V*.md` from `nodejs/node` starting after the `Last Studied Node.js Version` recorded in the metadata table above.
2. **Append Version Tables**: Add a `### vX.Y.Z (YYYY-MM-DD)` subsection for every new release with its features, deprecations, and security notes.
3. **Update Statuses**: Whenever a tracked feature is implemented in `@francogp/auditor` or explicitly deferred, update its `Auditor Status` cell (`Implemented`, `Planned (High)`, `Evaluating (Medium)`, `Deferred / YAGNI`) and link the target module.
4. **Update Metadata**: Bump `Last Studied Node.js Version`, `Preview Radar Covered` (if applicable), and `Last Updated` at the top of this file.
