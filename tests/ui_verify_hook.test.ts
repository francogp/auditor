/**
 * tests/ui_verify_hook.test.ts
 *
 * End-to-end subprocess verification tests for the Antigravity PreToolUse
 * UI Verify Gate hook (src/core/uiVerifyHook.ts -> .agents/scripts/verify_ui_gate.js).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { syncGitSafetyHook } from '../src/core/gitSafetyHook.ts';
import {
  inspectUiVerifyHook,
  isUiVerifyHookActive,
  syncUiVerifyHook,
  UI_VERIFY_HOOK_KEY,
  UI_VERIFY_SCRIPT_REL_PATH
} from '../src/core/uiVerifyHook.ts';

interface HookResult {
  decision: 'allow' | 'deny';
  reason?: string;
}

const VALID_EVIDENCE_LINE =
  '- [x] **Stage 2c (`/debug-optimize-loop`)** — Evidence: `skill=read | isolatedContext=app-verify | final_url=http://127.0.0.1:8010/topology | screenshots=baseline+final | traces=A+B | metrics=LCP 1.2s p95 8ms | console_issues=0 | close_page=OK`';

const CHECKLIST_INIT = [
  '# Run Checklist',
  '- [x] **Stage 1 (`/fix-implementation-loop`)** — Evidence: `ok`',
  '- [ ] **Stage 2c (`/debug-optimize-loop`)** — Evidence: `<pending>`'
].join('\n');

function makeStep(type: string, extra: Record<string, unknown>): string {
  return JSON.stringify({ source: 'MODEL', type, status: 'DONE', ...extra });
}

function makeCallResponse(
  toolCalls: Array<{ name: string; args: Record<string, unknown> }>,
  results: Array<{ status?: string; content?: string }>
): string[] {
  return [
    makeStep('PLANNER_RESPONSE', { tool_calls: toolCalls }),
    ...results.map((r) =>
      makeStep('GENERIC', { status: r.status ?? 'DONE', content: r.content ?? 'OK' })
    )
  ];
}

function makeChecklistInitLines(artifactDir: string): string[] {
  return makeCallResponse(
    [
      {
        name: 'write_file',
        args: {
          Path: JSON.stringify(path.join(artifactDir, 'run_checklist.md')),
          Content: JSON.stringify(CHECKLIST_INIT)
        }
      }
    ],
    [{ content: 'Created file.' }]
  );
}

function makeFullCompliantTranscript(
  artifactDir: string,
  options: {
    withLogin?: boolean;
    snapshotText?: string;
    reload?: boolean;
    includeStop?: boolean;
    skipClose?: boolean;
    skipSkill?: boolean;
    skipTrace?: boolean;
    skipInsight?: boolean;
    skipLighthouse?: boolean;
    skipNetwork?: boolean;
  } = {}
): string[] {
  const lines = [...makeChecklistInitLines(artifactDir)];
  if (!options.skipSkill) {
    lines.push(
      ...makeCallResponse(
        [
          {
            name: 'read_file',
            args: {
              Path: JSON.stringify('c:\\repo\\.agents\\skills\\debug-optimize-loop\\SKILL.md')
            }
          }
        ],
        [{ content: '# Debug & Optimize Loop' }]
      )
    );
  }

  lines.push(
    ...makeCallResponse(
      [
        {
          name: 'call_mcp_tool',
          args: {
            ServerName: JSON.stringify('chrome-devtools'),
            ToolName: JSON.stringify('new_page'),
            Arguments: JSON.stringify({
              isolatedContext: 'app-verify',
              url: 'http://127.0.0.1:8010/topology'
            })
          }
        }
      ],
      [
        {
          content:
            '## Pages\n6: App (http://127.0.0.1:8010/topology) [selected] isolatedContext=app-verify'
        }
      ]
    )
  );

  if (options.withLogin) {
    lines.push(
      ...makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('take_snapshot'),
              Arguments: JSON.stringify({ pageId: 6 })
            }
          }
        ],
        [
          {
            content:
              '## Latest page snapshot\nuid=1_0 heading "Iniciar sesión" level="2"\nuid=1_1 textbox "Contraseña" type="password"'
          }
        ]
      ),
      ...makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('fill_form'),
              Arguments: JSON.stringify({ pageId: 6, elements: [] })
            }
          }
        ],
        [{ content: 'Successfully filled out the form' }]
      )
    );
  }

  lines.push(
    ...makeCallResponse(
      [
        {
          name: 'call_mcp_tool',
          args: {
            ServerName: JSON.stringify('chrome-devtools'),
            ToolName: JSON.stringify('take_snapshot'),
            Arguments: JSON.stringify({ pageId: 6 })
          }
        }
      ],
      [
        {
          content:
            options.snapshotText ??
            '## Latest page snapshot\nuid=2_0 main\nuid=2_1 button "Logout"\nuid=2_2 heading "Topology Dashboard"'
        }
      ]
    ),
    ...makeCallResponse(
      [
        {
          name: 'call_mcp_tool',
          args: {
            ServerName: JSON.stringify('chrome-devtools'),
            ToolName: JSON.stringify('take_screenshot'),
            Arguments: JSON.stringify({ pageId: 6 })
          }
        }
      ],
      [{ content: 'Took a screenshot' }]
    )
  );

  if (!options.skipTrace) {
    lines.push(
      ...makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('performance_start_trace'),
              Arguments: JSON.stringify({ pageId: 6, reload: options.reload ?? true })
            }
          }
        ],
        [{ content: 'Trace finished' }]
      )
    );
    if (options.includeStop) {
      lines.push(
        ...makeCallResponse(
          [
            {
              name: 'call_mcp_tool',
              args: {
                ServerName: JSON.stringify('chrome-devtools'),
                ToolName: JSON.stringify('performance_stop_trace'),
                Arguments: JSON.stringify({ pageId: 6 })
              }
            }
          ],
          [{ content: 'Trace stopped' }]
        )
      );
    }
  }

  if (!options.skipInsight) {
    lines.push(
      ...makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('performance_analyze_insight'),
              Arguments: JSON.stringify({
                pageId: 6,
                insightSetId: 'set-1',
                insightName: 'LCPBreakdown'
              })
            }
          }
        ],
        [{ content: 'LCPBreakdown insight' }]
      )
    );
  }

  if (!options.skipLighthouse) {
    lines.push(
      ...makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('lighthouse_audit'),
              Arguments: JSON.stringify({ pageId: 6 })
            }
          }
        ],
        [{ content: 'Lighthouse audit complete' }]
      )
    );
  }

  if (!options.skipNetwork) {
    lines.push(
      ...makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('list_network_requests'),
              Arguments: JSON.stringify({ pageId: 6 })
            }
          }
        ],
        [{ content: 'Network requests listed' }]
      )
    );
  }

  if (!options.skipClose) {
    lines.push(
      ...makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('close_page'),
              Arguments: JSON.stringify({ pageId: 6 })
            }
          }
        ],
        [{ content: 'Closed page 6' }]
      )
    );
  }

  return lines;
}

describe('uiVerifyHook (PreToolUse UI Verify Gate)', () => {
  let tempDir: string;
  let artifactDir: string;
  let hookScript: string;
  let checklistPath: string;
  let transcriptPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-ui-verify-'));
    artifactDir = path.join(tempDir, 'artifacts');
    fs.mkdirSync(artifactDir, { recursive: true });
    checklistPath = path.join(artifactDir, 'run_checklist.md');
    transcriptPath = path.join(artifactDir, 'transcript.jsonl');
    const sync = syncUiVerifyHook(tempDir, '.agents');
    hookScript = sync.scriptPath;
    execFileSync('git', ['init'], { cwd: tempDir, stdio: 'ignore' });
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on Windows
    }
  });

  function runHook(payload: Record<string, unknown>): HookResult {
    const out = execFileSync(process.execPath, [hookScript], {
      cwd: path.join(tempDir, '.agents'),
      input: JSON.stringify({
        cwd: tempDir,
        artifactDirectoryPath: artifactDir,
        transcriptPath,
        ...payload
      }),
      encoding: 'utf8'
    });
    return JSON.parse(out) as HookResult;
  }

  function writeTranscript(lines: string[]): void {
    fs.writeFileSync(transcriptPath, `${lines.join('\n')}\n`, 'utf8');
  }

  describe('configuration & sync', () => {
    it('isUiVerifyHookActive respects default, uiVerifyHook: false, and agentPlugin.enabled: false', () => {
      expect(isUiVerifyHookActive({})).toBe(true);
      expect(isUiVerifyHookActive({ agentPlugin: { enabled: true, uiVerifyHook: false } })).toBe(
        false
      );
      expect(isUiVerifyHookActive({ agentPlugin: { enabled: false } })).toBe(false);
    });

    it('merges non-destructively with git-safety-gate and custom hooks', () => {
      const hooksPath = path.join(tempDir, '.agents', 'hooks.json');
      fs.writeFileSync(
        hooksPath,
        JSON.stringify({ 'custom-user-hook': { PreToolUse: [] } }, null, 2),
        'utf8'
      );
      syncGitSafetyHook(tempDir, '.agents', 'main');
      syncUiVerifyHook(tempDir, '.agents');

      const parsed = JSON.parse(fs.readFileSync(hooksPath, 'utf8')) as Record<string, unknown>;
      expect(parsed['custom-user-hook']).toBeDefined();
      expect(parsed['git-safety-gate']).toBeDefined();
      expect(parsed[UI_VERIFY_HOOK_KEY]).toBeDefined();
      expect(inspectUiVerifyHook(tempDir, '.agents').isComplete).toBe(true);
    });

    it('inspectUiVerifyHook detects missing script, tampered script, partial matcher, and enabled: false', () => {
      const hooksPath = path.join(tempDir, '.agents', 'hooks.json');
      fs.rmSync(hookScript);
      const missingInspection = inspectUiVerifyHook(tempDir, '.agents');
      expect(missingInspection.scriptExists).toBe(false);
      expect(missingInspection.isComplete).toBe(false);

      fs.writeFileSync(hookScript, '// missing markers', 'utf8');
      expect(inspectUiVerifyHook(tempDir, '.agents').scriptValid).toBe(false);

      syncUiVerifyHook(tempDir, '.agents');
      fs.writeFileSync(
        hooksPath,
        JSON.stringify({
          [UI_VERIFY_HOOK_KEY]: {
            PreToolUse: [
              {
                matcher: 'run_command',
                hooks: [{ type: 'command', command: `node ${UI_VERIFY_SCRIPT_REL_PATH}` }]
              }
            ]
          }
        }),
        'utf8'
      );
      expect(inspectUiVerifyHook(tempDir, '.agents').hookRegistered).toBe(false);

      fs.writeFileSync(
        hooksPath,
        JSON.stringify({
          [UI_VERIFY_HOOK_KEY]: {
            enabled: false,
            PreToolUse: [
              {
                matcher: 'edit_file|write_file|run_command',
                hooks: [{ type: 'command', command: `node ${UI_VERIFY_SCRIPT_REL_PATH}` }]
              }
            ]
          }
        }),
        'utf8'
      );
      expect(inspectUiVerifyHook(tempDir, '.agents').hookRegistered).toBe(false);
    });
  });

  describe('blocking (positive) cases', () => {
    it('blocks marking Stage 2c [x] when debug-optimize-loop/SKILL.md was not read', () => {
      writeTranscript(makeFullCompliantTranscript(artifactDir, { skipSkill: true }));
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('deny');
      expect(res.reason).toContain('SKILL.md');
    });

    it('blocks the c39d2646 shortcut (console + network only, no snapshot/screenshot/trace/close)', () => {
      writeTranscript([
        ...makeChecklistInitLines(artifactDir),
        ...makeCallResponse(
          [
            {
              name: 'call_mcp_tool',
              args: {
                ServerName: JSON.stringify('chrome-devtools'),
                ToolName: JSON.stringify('new_page'),
                Arguments: JSON.stringify({
                  isolatedContext: 'verify',
                  url: 'http://127.0.0.1:8010/topology'
                })
              }
            }
          ],
          [{ content: '6: App isolatedContext=verify' }]
        ),
        ...makeCallResponse(
          [
            {
              name: 'call_mcp_tool',
              args: {
                ServerName: JSON.stringify('chrome-devtools'),
                ToolName: JSON.stringify('list_console_messages'),
                Arguments: JSON.stringify({ pageId: 6 })
              }
            }
          ],
          [{ content: '<no console messages found>' }]
        )
      ]);
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('deny');
      expect(res.reason).toContain('take_snapshot');
      expect(res.reason).toContain('take_screenshot');
      expect(res.reason).toContain('performance_start_trace');
      expect(res.reason).toContain('close_page');
    });

    it('blocks when take_snapshot showed a login form and never progressed off login', () => {
      writeTranscript(
        makeFullCompliantTranscript(artifactDir, {
          withLogin: false,
          snapshotText:
            '## Latest page snapshot\nuid=1_0 heading "Sign in"\nuid=1_1 textbox "Password" type="password"'
        })
      );
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('deny');
      expect(res.reason).toContain('login completed');
    });

    it('blocks reload: false trace without performance_stop_trace, and blocks missing close_page', () => {
      writeTranscript(
        makeFullCompliantTranscript(artifactDir, { reload: false, includeStop: false })
      );
      expect(
        runHook({
          toolCall: {
            name: 'write_file',
            args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
          }
        }).decision
      ).toBe('deny');

      writeTranscript(makeFullCompliantTranscript(artifactDir, { skipClose: true }));
      expect(
        runHook({
          toolCall: {
            name: 'write_file',
            args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
          }
        }).decision
      ).toBe('deny');
    });

    it('blocks edit_file flipping - [ ] to - [x] when existing file lacks evidence tokens', () => {
      fs.writeFileSync(checklistPath, CHECKLIST_INIT, 'utf8');
      writeTranscript(makeFullCompliantTranscript(artifactDir));
      const res = runHook({
        toolCall: {
          name: 'edit_file',
          args: {
            Path: checklistPath,
            Target: '- [ ] **Stage 2c',
            Replacement: '- [x] **Stage 2c'
          }
        }
      });
      expect(res.decision).toBe('deny');
      expect(res.reason).toContain('skill=read');
    });

    it('blocks "N/A — no UI modified" when a real UI file is untracked in an unborn HEAD repo', () => {
      fs.mkdirSync(path.join(tempDir, 'src', 'ui'), { recursive: true });
      fs.writeFileSync(path.join(tempDir, 'src', 'ui', 'App.vue'), '<template></template>', 'utf8');
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: {
            Path: checklistPath,
            Content:
              '- [x] **Stage 2c (`/debug-optimize-loop`)** — Evidence: `N/A — no UI modified`'
          }
        }
      });
      expect(res.decision).toBe('deny');
      expect(res.reason).toContain('src/ui/App.vue');
    });

    it('blocks git commit / git -C commit when run_checklist.md has incomplete Stage 2c and UI files changed', () => {
      fs.writeFileSync(checklistPath, CHECKLIST_INIT, 'utf8');
      fs.mkdirSync(path.join(tempDir, 'src', 'ui'), { recursive: true });
      fs.writeFileSync(
        path.join(tempDir, 'src', 'ui', 'View.vue'),
        '<template></template>',
        'utf8'
      );

      expect(
        runHook({ toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m "wip"' } } })
          .decision
      ).toBe('deny');
      expect(
        runHook({
          toolCall: {
            name: 'run_command',
            args: { CommandLine: `git -C "${tempDir}" commit -m "wip"` }
          }
        }).decision
      ).toBe('deny');
    });

    it('blocks shell writes to run_checklist.md (redirect and node -e writeFileSync)', () => {
      expect(
        runHook({
          toolCall: { name: 'run_command', args: { CommandLine: 'echo done > run_checklist.md' } }
        }).decision
      ).toBe('deny');
      expect(
        runHook({
          toolCall: {
            name: 'run_command',
            args: {
              CommandLine: "node -e \"require('node:fs').writeFileSync('run_checklist.md', 'x')\""
            }
          }
        }).decision
      ).toBe('deny');
    });

    it('ignores stale transcript evidence from BEFORE the latest run_checklist.md init (including Edits[])', () => {
      const oldRun = makeFullCompliantTranscript(artifactDir);
      const newInit = makeChecklistInitLines(artifactDir);
      writeTranscript([...oldRun, ...newInit]);
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('deny');
      expect(res.reason).toContain('SKILL.md');

      const editsReset = makeCallResponse(
        [
          {
            name: 'edit_file',
            args: {
              Path: JSON.stringify(checklistPath),
              Edits: JSON.stringify([
                {
                  Target: '- [x] **Stage 2c',
                  Replacement: '- [ ] **Stage 2c (`/debug-optimize-loop`)** — Evidence: `<pending>`'
                }
              ])
            }
          }
        ],
        [{ content: 'Made 1 replacement' }]
      );
      writeTranscript([...oldRun, ...editsReset]);
      const resEdits = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(resEdits.decision).toBe('deny');
      expect(resEdits.reason).toContain('SKILL.md');
    });

    it('blocks git push when an unpushed UI commit exists ahead of upstream', () => {
      const remoteDir = path.join(tempDir, 'remote.git');
      execFileSync('git', ['init', '--bare', remoteDir], { stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], {
        cwd: tempDir,
        stdio: 'ignore'
      });
      execFileSync('git', ['config', 'user.name', 'Test User'], {
        cwd: tempDir,
        stdio: 'ignore'
      });
      fs.writeFileSync(path.join(tempDir, 'README.md'), 'init\n', 'utf8');
      execFileSync('git', ['add', 'README.md'], { cwd: tempDir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: tempDir, stdio: 'ignore' });
      execFileSync('git', ['branch', '-M', 'main'], { cwd: tempDir, stdio: 'ignore' });
      execFileSync('git', ['remote', 'add', 'origin', remoteDir], {
        cwd: tempDir,
        stdio: 'ignore'
      });
      execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: tempDir, stdio: 'ignore' });

      fs.mkdirSync(path.join(tempDir, 'src', 'ui'), { recursive: true });
      fs.writeFileSync(
        path.join(tempDir, 'src', 'ui', 'Widget.vue'),
        '<template>ok</template>',
        'utf8'
      );
      execFileSync('git', ['add', 'src/ui/Widget.vue'], { cwd: tempDir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'feat(ui): add widget'], {
        cwd: tempDir,
        stdio: 'ignore'
      });
      fs.writeFileSync(checklistPath, CHECKLIST_INIT, 'utf8');

      const res = runHook({
        toolCall: { name: 'run_command', args: { CommandLine: 'git push origin main' } }
      });
      expect(res.decision).toBe('deny');
    });
  });

  describe('allowing (negative / clean) cases', () => {
    it('allows full compliant flow WITHOUT login', () => {
      writeTranscript(makeFullCompliantTranscript(artifactDir, { withLogin: false }));
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('allow');
    });

    it('allows full compliant flow WITH login progression off the auth screen', () => {
      writeTranscript(makeFullCompliantTranscript(artifactDir, { withLogin: true }));
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('allow');
    });

    it('does not false-positive login on pages with Logout, Change password, or Last login', () => {
      writeTranscript(
        makeFullCompliantTranscript(artifactDir, {
          snapshotText:
            '## Latest page snapshot\nuid=1_0 textbox "Change password" type="password"\nuid=1_1 text "Last login: today"\nuid=1_2 button "Logout"'
        })
      );
      expect(
        runHook({
          toolCall: {
            name: 'write_file',
            args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
          }
        }).decision
      ).toBe('allow');
    });

    it('allows writing HALT as unchecked - [ ] and preserves $& / $$ in edit_file replacements', () => {
      fs.writeFileSync(checklistPath, CHECKLIST_INIT, 'utf8');
      const res = runHook({
        toolCall: {
          name: 'edit_file',
          args: {
            Path: checklistPath,
            Target: '<pending>',
            Replacement: 'HALT — missing .env creds ($& $$)'
          }
        }
      });
      expect(res.decision).toBe('allow');

      writeTranscript(makeFullCompliantTranscript(artifactDir));
      const resDollar = runHook({
        toolCall: {
          name: 'edit_file',
          args: {
            Path: checklistPath,
            Target: '- [ ] **Stage 2c (`/debug-optimize-loop`)** — Evidence: `<pending>`',
            Replacement:
              '- [x] **Stage 2c (`/debug-optimize-loop`)** — Evidence: `skill=read | isolatedContext=app-verify | final_url=http://127.0.0.1:8010/topology | screenshots=baseline+final | traces=A+B | metrics=LCP $& $$ | console_issues=0 | close_page=OK`'
          }
        }
      });
      expect(resDollar.decision).toBe('allow');
    });

    it('allows "N/A — no UI modified" when only backend, api, or test fixtures changed', () => {
      fs.mkdirSync(path.join(tempDir, 'src', 'core'), { recursive: true });
      fs.mkdirSync(path.join(tempDir, 'app', 'api'), { recursive: true });
      fs.mkdirSync(path.join(tempDir, 'tests', 'fixtures'), { recursive: true });
      fs.writeFileSync(path.join(tempDir, 'src', 'core', 'foo.ts'), 'export const x = 1;', 'utf8');
      fs.writeFileSync(
        path.join(tempDir, 'app', 'api', 'health.ts'),
        'export const ok = true;',
        'utf8'
      );
      fs.writeFileSync(
        path.join(tempDir, 'tests', 'fixtures', 'sample.vue'),
        '<template></template>',
        'utf8'
      );

      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: {
            Path: checklistPath,
            Content:
              '- [x] **Stage 2c (`/debug-optimize-loop`)** — Evidence: `N/A — no UI modified`'
          }
        }
      });
      expect(res.decision).toBe('allow');
    });

    it('allows quoted git commit mentions, read-only node -e, and malformed/empty stdin (fail-open)', () => {
      expect(
        runHook({
          toolCall: { name: 'run_command', args: { CommandLine: 'echo "fix: git commit info"' } }
        }).decision
      ).toBe('allow');
      expect(
        runHook({
          toolCall: {
            name: 'run_command',
            args: {
              CommandLine:
                "node -e \"console.log(require('node:fs').readFileSync('run_checklist.md', 'utf8'))\""
            }
          }
        }).decision
      ).toBe('allow');
      expect(
        runHook({
          toolCall: {
            name: 'run_command',
            args: { CommandLine: 'node -e "if (1 > 0) console.log(\'run_checklist.md\')"' }
          }
        }).decision
      ).toBe('allow');
      expect(
        runHook({
          toolCall: {
            name: 'run_command',
            args: { CommandLine: 'grep "a => b" run_checklist.md' }
          }
        }).decision
      ).toBe('allow');

      const emptyOut = execFileSync(process.execPath, [hookScript], {
        cwd: path.join(tempDir, '.agents'),
        input: '',
        encoding: 'utf8'
      });
      expect((JSON.parse(emptyOut) as HookResult).decision).toBe('allow');

      const badOut = execFileSync(process.execPath, [hookScript], {
        cwd: path.join(tempDir, '.agents'),
        input: '{bad json',
        encoding: 'utf8'
      });
      expect((JSON.parse(badOut) as HookResult).decision).toBe('allow');
    });

    it('parses transcripts > 128 KB with multibyte UTF-8 characters crossing chunk boundaries', () => {
      const filler = makeStep('GENERIC', { content: 'padding — ó ñ '.repeat(12000) });
      writeTranscript([filler, ...makeFullCompliantTranscript(artifactDir)]);
      const stat = fs.statSync(transcriptPath);
      expect(stat.size).toBeGreaterThan(128 * 1024);

      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('allow');
    });

    it('blocks passwordless login screen (Sign in heading + email/username input) without progression', () => {
      writeTranscript(
        makeFullCompliantTranscript(artifactDir, {
          withLogin: false,
          snapshotText:
            '## Latest page snapshot\nuid=1_0 heading "Sign in" level="1"\nuid=1_1 textbox "Email"'
        })
      );
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('deny');
      expect(res.reason).toContain('login completed');
    });

    it('allows public page with standalone header "Sign in" link (no login heading or password field)', () => {
      writeTranscript(
        makeFullCompliantTranscript(artifactDir, {
          withLogin: false,
          snapshotText:
            '## Latest page snapshot\nuid=1_0 navigation\nuid=1_1 link "Docs"\nuid=1_2 link "Sign in"\nuid=1_3 main\nuid=1_4 heading "Public Status Dashboard"'
        })
      );
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('allow');
    });

    it('ignores performance_start_trace and close_page executed BEFORE new_page', () => {
      const earlyTraceAndClose = [
        ...makeCallResponse(
          [
            {
              name: 'call_mcp_tool',
              args: {
                ServerName: JSON.stringify('chrome-devtools'),
                ToolName: JSON.stringify('performance_start_trace'),
                Arguments: JSON.stringify({ pageId: 1, reload: true })
              }
            }
          ],
          [{ content: 'Trace finished' }]
        ),
        ...makeCallResponse(
          [
            {
              name: 'call_mcp_tool',
              args: {
                ServerName: JSON.stringify('chrome-devtools'),
                ToolName: JSON.stringify('close_page'),
                Arguments: JSON.stringify({ pageId: 1 })
              }
            }
          ],
          [{ content: 'Closed page 1' }]
        )
      ];
      const initLines = makeChecklistInitLines(artifactDir);
      const bodyWithoutTraceOrClose = makeFullCompliantTranscript(artifactDir, {
        skipTrace: true,
        skipClose: true
      }).slice(initLines.length);

      writeTranscript([...initLines, ...earlyTraceAndClose, ...bodyWithoutTraceOrClose]);
      const res = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(res.decision).toBe('deny');
      expect(res.reason).toContain('performance_start_trace');
      expect(res.reason).toContain('close_page');
    });

    it('blocks when performance_analyze_insight, lighthouse_audit, or list_network_requests are skipped (c39d2646)', () => {
      for (const [opts, expectedToken] of [
        [{ skipInsight: true }, 'performance_analyze_insight'],
        [{ skipLighthouse: true }, 'lighthouse_audit'],
        [{ skipNetwork: true }, 'list_network_requests']
      ] as const) {
        writeTranscript(makeFullCompliantTranscript(artifactDir, opts));
        const res = runHook({
          toolCall: {
            name: 'write_file',
            args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
          }
        });
        expect(res.decision).toBe('deny');
        expect(res.reason).toContain(expectedToken);
      }
    });

    it('blocks when a UI file is edited AFTER the last performance trace and allows after a fresh trace', () => {
      const uiEdit = makeCallResponse(
        [
          {
            name: 'edit_file',
            args: {
              Path: JSON.stringify('c:\\repo\\src\\ui\\settingsPanel.ts'),
              Target: 'a',
              Replacement: 'b'
            }
          }
        ],
        [{ content: 'Made 1 replacement' }]
      );

      // Trace happened BEFORE UI edit -> stale trace -> DENY
      const stale = makeFullCompliantTranscript(artifactDir, { skipClose: true });
      const closeCall = makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('close_page'),
              Arguments: JSON.stringify({ pageId: 6 })
            }
          }
        ],
        [{ content: 'Closed page 6' }]
      );
      writeTranscript([...stale, ...uiEdit, ...closeCall]);
      const denied = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(denied.decision).toBe('deny');
      expect(denied.reason).toContain('fresh');

      // Fresh trace AFTER UI edit -> ALLOW
      const freshTrace = makeCallResponse(
        [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: JSON.stringify('chrome-devtools'),
              ToolName: JSON.stringify('performance_start_trace'),
              Arguments: JSON.stringify({ pageId: 6, reload: true })
            }
          }
        ],
        [{ content: 'Trace finished' }]
      );
      writeTranscript([...stale, ...uiEdit, ...freshTrace, ...closeCall]);
      const allowed = runHook({
        toolCall: {
          name: 'write_file',
          args: { Path: checklistPath, Content: VALID_EVIDENCE_LINE }
        }
      });
      expect(allowed.decision).toBe('allow');
    });

    it('inspectUiVerifyHook validates malformed hooks.json, invalid PreToolUse entries, and script markers', () => {
      const agentsDir = path.join(tempDir, '.agents');
      const scriptsDir = path.join(agentsDir, 'scripts');
      fs.mkdirSync(scriptsDir, { recursive: true });

      const scriptPath = path.join(scriptsDir, 'verify_ui_gate.js');
      const hooksPath = path.join(agentsDir, 'hooks.json');

      // Remove files synced by beforeEach to verify empty default state
      fs.rmSync(scriptPath, { force: true });
      fs.rmSync(hooksPath, { force: true });

      // Default primaryAgentDir with no files
      expect(inspectUiVerifyHook(tempDir)).toEqual({
        scriptExists: false,
        scriptValid: false,
        hookRegistered: false,
        isComplete: false
      });

      const validScript = [
        '[UI VERIFY GATE]',
        'inspectTranscriptBackwards',
        'detectModifiedUiFiles',
        'LOGIN_SNAPSHOT_PATTERNS'
      ].join('\n');

      // Script missing each required marker
      for (const marker of [
        '[UI VERIFY GATE]',
        'inspectTranscriptBackwards',
        'detectModifiedUiFiles',
        'LOGIN_SNAPSHOT_PATTERNS'
      ]) {
        fs.writeFileSync(scriptPath, validScript.replace(marker, 'MISSING'), 'utf8');
        const res = inspectUiVerifyHook(tempDir, '.agents');
        expect(res.scriptExists).toBe(true);
        expect(res.scriptValid).toBe(false);
        expect(res.isComplete).toBe(false);
      }

      fs.writeFileSync(scriptPath, validScript, 'utf8');

      // Malformed JSON and invalid PreToolUse shapes
      const invalidHookPayloads: readonly string[] = [
        '{broken-json',
        JSON.stringify({ 'ui-verify-gate': 'not-an-object' }),
        JSON.stringify({ 'ui-verify-gate': { enabled: false, PreToolUse: [] } }),
        JSON.stringify({ 'ui-verify-gate': { PreToolUse: 'not-an-array' } }),
        JSON.stringify({ 'ui-verify-gate': { PreToolUse: [null] } }),
        JSON.stringify({ 'ui-verify-gate': { PreToolUse: [{ matcher: 123, hooks: [] }] } }),
        JSON.stringify({
          'ui-verify-gate': { PreToolUse: [{ matcher: 'run_command|write_file', hooks: [] }] }
        }),
        JSON.stringify({
          'ui-verify-gate': {
            PreToolUse: [{ matcher: 'edit_file|run_command|write_file', hooks: 'not-an-array' }]
          }
        }),
        JSON.stringify({
          'ui-verify-gate': {
            PreToolUse: [{ matcher: 'edit_file|run_command|write_file', hooks: [null] }]
          }
        }),
        JSON.stringify({
          'ui-verify-gate': {
            PreToolUse: [
              {
                matcher: 'edit_file|run_command|write_file',
                hooks: [{ command: 'node other_script.js' }]
              }
            ]
          }
        })
      ];

      for (const payload of invalidHookPayloads) {
        fs.writeFileSync(hooksPath, payload, 'utf8');
        const res = inspectUiVerifyHook(tempDir, '.agents');
        expect(res.scriptExists).toBe(true);
        expect(res.scriptValid).toBe(true);
        expect(res.hookRegistered).toBe(false);
        expect(res.isComplete).toBe(false);
      }

      // Valid order-independent matcher and hook command
      fs.writeFileSync(
        hooksPath,
        JSON.stringify({
          'ui-verify-gate': {
            enabled: true,
            PreToolUse: [
              {
                matcher: 'edit_file|write_file|run_command',
                hooks: [{ command: 'node .agents/scripts/verify_ui_gate.js' }]
              }
            ]
          }
        }),
        'utf8'
      );
      expect(inspectUiVerifyHook(tempDir, '.agents')).toEqual({
        scriptExists: true,
        scriptValid: true,
        hookRegistered: true,
        isComplete: true
      });
    });
  });
});
