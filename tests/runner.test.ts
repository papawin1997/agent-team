import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type TeamConfig } from '../src/config';
import { RoleOutputError, RoleRunError, SdkRoleRunner } from '../src/runner';
import { QuotaMonitor } from '../src/quota';
import { failReport, makeDesign, makeRequirements, makeTask, passReport as passReportFor } from './helpers/builders';

type Msg = Record<string, unknown>;
type Call = { prompt: string; options: Record<string, any> };

const initMsg = (sid = 's1'): Msg => ({
  type: 'system',
  subtype: 'init',
  session_id: sid,
  skills: [],
  plugins: [],
  tools: [],
});
const okResult = (output: unknown, sid = 's1'): Msg => ({
  type: 'result',
  subtype: 'success',
  session_id: sid,
  structured_output: output,
  total_cost_usd: 0.01,
});
const errResult = (subtype: string): Msg => ({ type: 'result', subtype, session_id: 's1' });
const apiRetryMsg = (over: Partial<Msg> = {}): Msg => ({
  type: 'system',
  subtype: 'api_retry',
  attempt: 1,
  max_retries: 3,
  retry_delay_ms: 1000,
  error_status: 529,
  error: 'overloaded',
  session_id: 's1',
  ...over,
});

const validTurn = { message: 'สวัสดี', status: 'asking' };

function makeRunner(scripts: Array<Msg[] | Error>, config: TeamConfig = DEFAULT_CONFIG) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const queryFn = ((args: Call) => {
    calls.push(args);
    const script = scripts.shift();
    if (!script) throw new Error('queryFn: script หมด');
    return (async function* () {
      if (script instanceof Error) throw script;
      for (const message of script) yield message;
    })();
  }) as never;
  const runner = new SdkRoleRunner({
    projectDir: 'proj',
    config,
    queryFn,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { runner, calls, sleeps };
}

describe('SdkRoleRunner', () => {
  it('คืน structured output ที่ผ่าน schema พร้อม sessionId', async () => {
    const { runner, calls } = makeRunner([[initMsg(), okResult(validTurn)]]);
    const out = await runner.pmTurn({ prompt: 'hi' });

    expect(out).toEqual({ turn: validTurn, sessionId: 's1' });
    expect(calls[0]!.prompt).toBe('hi');
    expect(calls[0]!.options.outputFormat.type).toBe('json_schema');
    expect(calls[0]!.options.model).toBe('claude-sonnet-5');
  });

  it('บันทึก log เริ่ม/จบของทุกการเรียก agent พร้อม turns, เวลา และ cost', async () => {
    const events: Array<{ level: string; event: string; data: Record<string, unknown> }> = [];
    const scripts: Msg[][] = [
      [initMsg(), { ...okResult(validTurn), duration_ms: 1234, num_turns: 3 }],
      [initMsg(), errResult('error_max_turns')],
    ];
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn: (() => {
        const script = scripts.shift()!;
        return (async function* () {
          for (const message of script) yield message;
        })();
      }) as never,
      sleep: async () => {},
      logger: { log: (level, event, data) => void events.push({ level, event, data: data as never }) },
    });

    await runner.pmTurn({ prompt: 'hi' });
    await expect(runner.pmTurn({ prompt: 'again' })).rejects.toThrow('error_max_turns');

    const withoutSession = events.filter((e) => e.event !== 'agent.session');
    expect(withoutSession.map((e) => `${e.level} ${e.event}`)).toEqual([
      'INFO agent.start',
      'INFO agent.result',
      'INFO agent.start',
      'WARN agent.result',
    ]);
    expect(withoutSession[0]!.data).toMatchObject({ role: 'pm', model: 'claude-sonnet-5', resumed: false });
    expect(withoutSession[1]!.data).toMatchObject({
      role: 'pm',
      subtype: 'success',
      durationMs: 1234,
      turns: 3,
      costUsd: 0.01,
      sessionId: 's1',
    });
    expect(withoutSession[3]!.data).toMatchObject({ role: 'pm', subtype: 'error_max_turns' });
  });

  it('ส่ง sessionId เดิมเป็น resume ให้ PM', async () => {
    const { runner, calls } = makeRunner([[initMsg('s9'), okResult(validTurn, 's9')]]);
    await runner.pmTurn({ prompt: 'hi', sessionId: 's9' });
    expect(calls[0]!.options.resume).toBe('s9');
  });

  it('agent.start มี sessionId เมื่อ resume, ไม่มีเมื่อไม่ resume (ให้ logview ใช้ได้ทันทีไม่ต้องหาไฟล์ตามเวลา)', async () => {
    const events: Array<{ event: string; data: Record<string, unknown> }> = [];
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn: (() => {
        return (async function* () {
          yield initMsg('s9');
          yield okResult(validTurn, 's9');
        })();
      }) as never,
      sleep: async () => {},
      logger: { log: (level, event, data) => void events.push({ event, data: data as never }) },
    });
    await runner.pmTurn({ prompt: 'hi', sessionId: 's9' });
    expect(events[0]).toMatchObject({ event: 'agent.start', data: { sessionId: 's9' } });

    const events2: Array<{ event: string; data: Record<string, unknown> }> = [];
    const runner2 = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn: (() => {
        return (async function* () {
          yield initMsg();
          yield okResult(validTurn);
        })();
      }) as never,
      sleep: async () => {},
      logger: { log: (level, event, data) => void events2.push({ event, data: data as never }) },
    });
    await runner2.pmTurn({ prompt: 'hi' });
    expect(events2[0]!.event).toBe('agent.start');
    expect(events2[0]!.data.sessionId).toBeUndefined();
  });

  it('บันทึก agent.api_retry เมื่อ SDK ส่ง system/api_retry และ agent.session ครั้งแรกที่เห็น session_id', async () => {
    const events: Array<{ level: string; event: string; data: Record<string, unknown> }> = [];
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn: (() => {
        return (async function* () {
          yield initMsg('s1');
          yield apiRetryMsg();
          yield okResult(validTurn, 's1');
        })();
      }) as never,
      sleep: async () => {},
      logger: { log: (level, event, data) => void events.push({ level, event, data: data as never }) },
    });
    await runner.pmTurn({ prompt: 'hi' });

    expect(events.map((e) => `${e.level} ${e.event}`)).toEqual([
      'INFO agent.start',
      'INFO agent.session',
      'WARN agent.api_retry',
      'INFO agent.result',
    ]);
    expect(events[1]!.data).toEqual({ role: 'pm', sessionId: 's1' });
    expect(events[2]!.data).toEqual({ role: 'pm', attempt: 1, maxRetries: 3, status: 529, error: 'overloaded' });
  });

  it('agent.api_retry หลายครั้งในการเรียกเดียว -> บันทึกทุกครั้ง แต่ agent.session แค่ครั้งแรก', async () => {
    const events: Array<{ event: string; data: Record<string, unknown> }> = [];
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn: (() => {
        return (async function* () {
          yield initMsg('s1');
          yield apiRetryMsg({ attempt: 1, error_status: 429, error: 'rate_limit' });
          yield apiRetryMsg({ attempt: 2, error_status: 429, error: 'rate_limit' });
          yield okResult(validTurn, 's1');
        })();
      }) as never,
      sleep: async () => {},
      logger: { log: (level, event, data) => void events.push({ event, data: data as never }) },
    });
    await runner.pmTurn({ prompt: 'hi' });

    expect(events.filter((e) => e.event === 'agent.session')).toHaveLength(1);
    expect(events.filter((e) => e.event === 'agent.api_retry')).toHaveLength(2);
  });

  it('resume session เดิม (session_id เท่ากับ resume) -> ไม่บันทึก agent.session ซ้ำ', async () => {
    const events: Array<{ event: string; data: Record<string, unknown> }> = [];
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn: (() => {
        return (async function* () {
          yield initMsg('s9');
          yield okResult(validTurn, 's9');
        })();
      }) as never,
      sleep: async () => {},
      logger: { log: (level, event, data) => void events.push({ event, data: data as never }) },
    });
    await runner.pmTurn({ prompt: 'hi', sessionId: 's9' });

    expect(events.map((e) => e.event)).toEqual(['agent.start', 'agent.result']);
  });

  it('retry เมื่อ SDK โยน error แล้วสำเร็จ', async () => {
    const { runner, calls, sleeps } = makeRunner([new Error('network'), [initMsg(), okResult(validTurn)]]);
    const out = await runner.pmTurn({ prompt: 'hi' });

    expect(out.turn).toEqual(validTurn);
    expect(calls).toHaveLength(2);
    expect(sleeps).toEqual([1000]);
  });

  it('ล้มต่อเนื่อง: retry 2 ครั้งแล้วยอมแพ้', async () => {
    const { runner, calls, sleeps } = makeRunner([new Error('network'), new Error('network'), new Error('network')]);
    await expect(runner.pmTurn({ prompt: 'hi' })).rejects.toThrow('network');

    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([1000, 3000]);
  });

  it('error_max_turns ไม่ retry', async () => {
    const { runner, calls, sleeps } = makeRunner([[initMsg(), errResult('error_max_turns')]]);
    await expect(runner.pmTurn({ prompt: 'hi' })).rejects.toBeInstanceOf(RoleRunError);

    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it('error_max_turns: RoleRunError พก subtype และ retryable=false', async () => {
    const { runner } = makeRunner([[initMsg(), errResult('error_max_turns')]]);
    const err = await runner.pmTurn({ prompt: 'hi' }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(RoleRunError);
    expect((err as RoleRunError).subtype).toBe('error_max_turns');
    expect((err as RoleRunError).retryable).toBe(false);
  });

  it('success แต่ไม่มี structured_output: retry', async () => {
    const noOutput = { type: 'result', subtype: 'success', session_id: 's1' };
    const { runner, calls } = makeRunner([[initMsg(), noOutput], [initMsg(), okResult(validTurn)]]);
    await runner.pmTurn({ prompt: 'hi' });
    expect(calls).toHaveLength(2);
  });

  it('success แต่ไม่มี structured_output ทุกรอบ: error บอกชัดว่าไม่ได้ส่ง structured output (ไม่ใช่ "pm: success")', async () => {
    const noOutput = { type: 'result', subtype: 'success', session_id: 's1' };
    const { runner } = makeRunner([[initMsg(), noOutput], [initMsg(), noOutput], [initMsg(), noOutput]]);
    await expect(runner.pmTurn({ prompt: 'hi' })).rejects.toThrow(
      'pm: จบงานโดยไม่ได้ส่ง structured output (ดูสาเหตุด้วย agent-team logs)',
    );
  });

  it('error_max_structured_output_retries: resume session เดิม 1 ครั้งเพื่อให้ส่ง JSON ใหม่', async () => {
    const { runner, calls } = makeRunner([
      [initMsg('s1'), errResult('error_max_structured_output_retries')],
      [initMsg('s1'), okResult(validTurn)],
    ]);
    const out = await runner.pmTurn({ prompt: 'hi' });

    expect(out.turn).toEqual(validTurn);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.options.resume).toBe('s1');
    expect(calls[1]!.prompt).toContain('StructuredOutput');
  });

  it('error_max_structured_output_retries ซ้ำหลังกู้คืน: throw ไม่วนต่อ', async () => {
    const { runner, calls } = makeRunner([
      [initMsg('s1'), errResult('error_max_structured_output_retries')],
      [initMsg('s1'), errResult('error_max_structured_output_retries')],
    ]);
    await expect(runner.pmTurn({ prompt: 'hi' })).rejects.toThrow('error_max_structured_output_retries');
    expect(calls).toHaveLength(2);
  });

  it('output ผิด schema: ถาม agent เดิมซ้ำ 1 ครั้งด้วย resume', async () => {
    const { runner, calls } = makeRunner([
      [initMsg('s1'), okResult({ message: '', status: 'asking' })],
      [initMsg('s2'), okResult(validTurn, 's2')],
    ]);
    const out = await runner.pmTurn({ prompt: 'hi' });

    expect(out.sessionId).toBe('s2');
    expect(calls).toHaveLength(2);
    expect(calls[1]!.options.resume).toBe('s1');
    expect(calls[1]!.prompt).toContain('schema');
  });

  it('output ผิด schema ซ้ำ: โยน RoleOutputError', async () => {
    const bad = { message: '', status: 'asking' };
    const { runner } = makeRunner([
      [initMsg(), okResult(bad)],
      [initMsg(), okResult(bad)],
    ]);
    await expect(runner.pmTurn({ prompt: 'hi' })).rejects.toBeInstanceOf(RoleOutputError);
  });

  it('planning ใช้ model ของ planning และ prompt มี requirements', async () => {
    const { runner, calls } = makeRunner([[initMsg(), okResult(makeDesign())]]);
    const design = await runner.plan({ requirements: makeRequirements() });

    expect(design.tasks).toHaveLength(2);
    expect(calls[0]!.options.model).toBe('claude-opus-5');
    expect(calls[0]!.prompt).toContain('todo list');
  });

  it('worker เลือก role ตาม task.owner และคืน result พร้อม sessionId', async () => {
    const result = { taskId: 'ui', summary: 'เสร็จ', filesChanged: [], howToVerify: '' };
    const { runner, calls } = makeRunner([[initMsg(), okResult(result)]]);
    const out = await runner.work({
      task: makeTask('ui', 'frontend'),
      design: makeDesign(),
      requirements: makeRequirements(),
    });

    expect(out.result).toEqual(result);
    expect(typeof out.sessionId).toBe('string');
    expect(calls[0]!.options.tools).toContain('Edit');
    expect(calls[0]!.options.systemPrompt).toContain('frontend worker');
    expect(calls[0]!.options.resume).toBeUndefined();
  });

  it('worker resume: ส่ง resume = resumeSessionId และใช้ prompt รอบแก้ (ไม่มี Design)', async () => {
    const result = { taskId: 'api', summary: 'แก้แล้ว', filesChanged: [], howToVerify: '' };
    const { runner, calls } = makeRunner([[initMsg(), okResult(result)]]);
    await runner.work({
      task: makeTask('api'),
      design: makeDesign(),
      requirements: makeRequirements(),
      previousReport: failReport('api'),
      resumeSessionId: 'worker-session-1',
    });

    expect(calls[0]!.options.resume).toBe('worker-session-1');
    expect(calls[0]!.prompt).toContain('Fix every blocker and major issue');
    expect(calls[0]!.prompt).not.toContain('Design:');
  });

  it('securityDesign คืน securityNotes จาก structured output', async () => {
    const { runner, calls } = makeRunner([[initMsg(), okResult({ securityNotes: ['เก็บ password แบบ hash'] })]]);
    const notes = await runner.securityDesign({ design: makeDesign(), requirements: makeRequirements() });

    expect(notes).toEqual(['เก็บ password แบบ hash']);
    expect(calls[0]!.options.model).toBe('claude-sonnet-5');
  });

  it('security คืน SecurityReport จาก structured output', async () => {
    const report = { taskId: 'api', verdict: 'PASS', issues: [] };
    const { runner } = makeRunner([[initMsg(), okResult(report)]]);
    const out = await runner.security({
      task: makeTask('api'),
      design: makeDesign(),
      requirements: makeRequirements(),
      result: { taskId: 'api', summary: 'เสร็จ', filesChanged: ['src/api.ts'], howToVerify: 'npm test' },
    });

    expect(out).toEqual(report);
  });

  it('log บรรทัด retry พร้อม kind warn', async () => {
    const lines: Array<[string, string | undefined]> = [];
    const scripts: Array<Msg[] | Error> = [new Error('boom'), [initMsg(), okResult(validTurn)]];
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn: (() => {
        const script = scripts.shift();
        return (async function* () {
          if (script instanceof Error) throw script;
          for (const message of script ?? []) yield message;
        })();
      }) as never,
      sleep: async () => {},
      log: (line, kind) => void lines.push([line, kind]),
    });
    await runner.pmTurn({ prompt: 'hi' });
    expect(lines).toHaveLength(1);
    expect(lines[0]![0]).toContain('retry ครั้งที่ 1');
    expect(lines[0]![1]).toBe('warn');
  });

  const textResult = (text: string, sid = 's1'): Msg => ({
    type: 'result',
    subtype: 'success',
    session_id: sid,
    result: text,
    total_cost_usd: 0.01,
  });

  it('advise: ไม่ส่ง outputFormat คืนข้อความจาก result และใช้ config ของ advisor', async () => {
    const { runner, calls } = makeRunner([[initMsg('a1'), textResult('ตอบ', 'a1')]]);
    const out = await runner.advise({ prompt: 'ถาม' });
    expect(out).toEqual({ text: 'ตอบ', sessionId: 'a1' });
    expect(calls[0]!.prompt).toBe('ถาม');
    expect(calls[0]!.options.outputFormat).toBeUndefined();
    expect(calls[0]!.options.model).toBe('claude-sonnet-5');
    expect(calls[0]!.options.tools).toEqual(['Read', 'Glob', 'Grep']);
    expect(calls[0]!.options.maxTurns).toBe(40);
    expect(calls[0]!.options.resume).toBeUndefined();
  });

  it('advise: ส่ง sessionId เดิมเป็น resume', async () => {
    const { runner, calls } = makeRunner([[initMsg('a1'), textResult('ตอบ', 'a1')]]);
    await runner.advise({ prompt: 'ถามต่อ', sessionId: 'a1' });
    expect(calls[0]!.options.resume).toBe('a1');
  });

  it('advise: success แต่ข้อความว่าง -> retry', async () => {
    const { runner, calls } = makeRunner([
      [initMsg(), textResult('  ')],
      [initMsg(), textResult('ตอบ')],
    ]);
    expect((await runner.advise({ prompt: 'ถาม' })).text).toBe('ตอบ');
    expect(calls).toHaveLength(2);
  });

  it('advise: error_max_turns ไม่ retry และโยน RoleRunError', async () => {
    const { runner, calls } = makeRunner([[initMsg(), errResult('error_max_turns')]]);
    await expect(runner.advise({ prompt: 'ถาม' })).rejects.toBeInstanceOf(RoleRunError);
    expect(calls).toHaveLength(1);
  });

  it('handoff: resume session เดิมด้วย HANDOFF_REQUEST และคืน structured output', async () => {
    const handoff = { title: 'เรื่อง', markdown: '## เป้าหมาย\n-' };
    const { runner, calls } = makeRunner([[initMsg('a2'), okResult(handoff, 'a2')]]);
    const out = await runner.handoff('a1');
    expect(out).toEqual({ handoff, sessionId: 'a2' });
    expect(calls[0]!.options.resume).toBe('a1');
    expect(calls[0]!.options.outputFormat.type).toBe('json_schema');
    expect(calls[0]!.prompt).toContain('handoff');
  });
});

describe('SdkRoleRunner: สถานะระหว่าง agent ทำงาน', () => {
  function runnerWithStatus(scripts: Array<Msg[] | Error>) {
    const events: string[] = [];
    const queryFn = (() => {
      const script = scripts.shift();
      if (!script) throw new Error('queryFn: script หมด');
      return (async function* () {
        if (script instanceof Error) throw script;
        for (const message of script) yield message;
      })();
    }) as never;
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn,
      sleep: async () => {},
      status: {
        start: (label) => void events.push(`start ${label}`),
        update: (detail) => void events.push(`update ${detail}`),
        stop: () => void events.push('stop'),
      },
    });
    return { runner, events };
  }

  const toolUse = (name: string, input: unknown): Msg => ({
    type: 'assistant',
    session_id: 's1',
    parent_tool_use_id: null,
    message: { content: [{ type: 'text', text: 'ขอดูไฟล์ก่อน' }, { type: 'tool_use', id: 't1', name, input }] },
  });

  it('start → update ทุก tool_use → stop', async () => {
    const { runner, events } = runnerWithStatus([
      [initMsg(), toolUse('Read', { file_path: 'src/a.ts' }), toolUse('Bash', { command: 'npm test' }), okResult(validTurn)],
    ]);

    await runner.pmTurn({ prompt: 'hi' });

    expect(events).toEqual([
      'start [PM-Ben] กำลังคิด',
      'update อ่านไฟล์ src/a.ts',
      'update รันคำสั่ง npm test',
      'stop',
    ]);
  });

  it('label ของ worker และ security มี task id', async () => {
    const result = { taskId: 'ui', summary: 'เสร็จ', filesChanged: [], howToVerify: '' };
    const report = { taskId: 'api', verdict: 'PASS', issues: [] };
    const { runner, events } = runnerWithStatus([
      [initMsg(), okResult(result)],
      [initMsg(), okResult(report)],
    ]);

    await runner.work({ task: makeTask('ui', 'frontend'), design: makeDesign(), requirements: makeRequirements() });
    await runner.security({
      task: makeTask('api'),
      design: makeDesign(),
      requirements: makeRequirements(),
      result: { taskId: 'api', summary: 'เสร็จ', filesChanged: ['src/api.ts'], howToVerify: 'npm test' },
    });

    expect(events).toEqual([
      'start [Worker-Yim/frontend] ui: กำลังทำงาน',
      'stop',
      'start [Security] api: กำลังตรวจความปลอดภัย',
      'stop',
    ]);
  });

  it('stop เสมอแม้ agent ล้ม และ retry เริ่มนับใหม่', async () => {
    const { runner, events } = runnerWithStatus([new Error('network'), [initMsg(), errResult('error_max_turns')]]);

    await expect(runner.pmTurn({ prompt: 'hi' })).rejects.toThrow('error_max_turns');

    expect(events).toEqual(['start [PM-Ben] กำลังคิด', 'stop', 'start [PM-Ben] กำลังคิด', 'stop']);
  });
});

describe('SdkRoleRunner: เลือกโมเดลตามระดับงาน', () => {
  const requirements = makeRequirements();
  const design = makeDesign();
  const task = makeTask('api');
  const workerResult = { taskId: 'api', summary: 'เสร็จ', filesChanged: ['src/api.ts'], howToVerify: 'npm test' };

  it('Planning: standard ใช้ Sonnet, full และไม่มี level ใช้ Opus', async () => {
    const { runner, calls } = makeRunner([
      [initMsg(), okResult(design)],
      [initMsg(), okResult(design)],
      [initMsg(), okResult(design)],
    ]);
    await runner.plan({ requirements, level: 'standard' });
    await runner.plan({ requirements, level: 'full' });
    await runner.plan({ requirements });
    expect(calls.map((c) => c.options.model)).toEqual(['claude-sonnet-5', 'claude-opus-5', 'claude-opus-5']);
  });

  it('worker/QA/Security ใช้ modelByLevel ของ role ตัวเอง', async () => {
    const calls: Array<{ options: Record<string, any> }> = [];
    const outputs: unknown[] = [workerResult, passReportFor('api'), { taskId: 'api', verdict: 'PASS', issues: [] }, { securityNotes: [] }];
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: {
        ...DEFAULT_CONFIG,
        roles: {
          ...DEFAULT_CONFIG.roles,
          backend: { ...DEFAULT_CONFIG.roles.backend, modelByLevel: { quick: 'm-backend-quick' } },
          qa: { ...DEFAULT_CONFIG.roles.qa, modelByLevel: { quick: 'm-qa-quick' } },
          security: { ...DEFAULT_CONFIG.roles.security, modelByLevel: { full: 'm-sec-full' } },
        },
      },
      queryFn: ((args: { options: Record<string, any> }) => {
        calls.push(args);
        const output = outputs.shift();
        return (async function* () {
          yield initMsg();
          yield okResult(output);
        })();
      }) as never,
      sleep: async () => {},
    });
    await runner.work({ task, design, requirements, level: 'quick' });
    await runner.qa({ task, design, requirements, result: workerResult, level: 'quick' });
    await runner.security({ task, design, requirements, result: workerResult });
    await runner.securityDesign({ design, requirements, level: 'full' });
    expect(calls.map((c) => c.options.model)).toEqual(['m-backend-quick', 'm-qa-quick', 'm-sec-full', 'm-sec-full']);
  });

  it('work รอบแก้ (resume) ยังใช้ modelByLevel ของ level และส่ง resume', async () => {
    const { runner, calls } = makeRunner(
      [[initMsg('s0'), okResult(workerResult, 's0')]],
      { ...DEFAULT_CONFIG, roles: { ...DEFAULT_CONFIG.roles, backend: { ...DEFAULT_CONFIG.roles.backend, modelByLevel: { quick: 'm-q' } } } },
    );
    await runner.work({ task, design, requirements, previousReport: failReport('api'), resumeSessionId: 's0', level: 'quick' });
    expect(calls[0]!.options.model).toBe('m-q');
    expect(calls[0]!.options.resume).toBe('s0');
  });

  it('pmTurn ใช้ model ของ pm เสมอ แม้ role อื่นมี modelByLevel', async () => {
    const { runner, calls } = makeRunner([[initMsg(), okResult(validTurn)]]);
    await runner.pmTurn({ prompt: 'hi' });
    expect(calls[0]!.options.model).toBe('claude-sonnet-5');
  });

  it('log agent.start บันทึกโมเดลที่ resolve แล้วและ level', async () => {
    const events: Array<{ event: string; data: Record<string, unknown> }> = [];
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn: (() =>
        (async function* () {
          yield initMsg();
          yield okResult(design);
        })()) as never,
      sleep: async () => {},
      logger: { log: (_level, event, data) => void events.push({ event, data: data as never }) },
    });
    await runner.plan({ requirements, level: 'standard' });
    const start = events.find((e) => e.event === 'agent.start')!;
    expect(start.data).toMatchObject({ role: 'planning', model: 'claude-sonnet-5', level: 'standard' });
  });

  it('รอบ re-ask เมื่อ output ผิด schema ยังใช้โมเดลตามระดับเดิม', async () => {
    const { runner, calls } = makeRunner([
      [initMsg(), okResult({ nope: true })],
      [initMsg(), okResult(design)],
    ]);
    await runner.plan({ requirements, level: 'standard' });
    expect(calls.map((c) => c.options.model)).toEqual(['claude-sonnet-5', 'claude-sonnet-5']);
  });
});

describe('SdkRoleRunner: โควตา', () => {
  it('rate_limit_event ใน stream -> monitor ได้ข้อมูล และ log quota.event', async () => {
    const quota = new QuotaMonitor();
    const events: string[] = [];
    const queryFn = (() =>
      (async function* () {
        yield {
          type: 'rate_limit_event',
          rate_limit_info: { status: 'allowed_warning', utilization: 0.85, resetsAt: 1_790_000_000, rateLimitType: 'five_hour' },
          uuid: 'u1',
          session_id: 's1',
        };
        yield okResult(validTurn);
      })()) as never;
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn,
      quota,
      logger: { log: (_level, event) => void events.push(event) },
    });
    await runner.pmTurn({ prompt: 'x' });
    expect(quota.last).toMatchObject({ status: 'allowed_warning', utilization: 0.85, rateLimitType: 'five_hour' });
    expect(events).toContain('quota.event');
  });

  it('โควตาเต็ม (rejected) แล้วการเรียกล้ม: ไม่ retry', async () => {
    const quota = new QuotaMonitor();
    let calls = 0;
    const queryFn = (() => {
      calls += 1;
      return (async function* () {
        yield { type: 'rate_limit_event', rate_limit_info: { status: 'rejected' }, uuid: 'u1', session_id: 's1' };
        throw new Error('rate limited');
      })();
    }) as never;
    const runner = new SdkRoleRunner({ projectDir: 'proj', config: DEFAULT_CONFIG, queryFn, quota, sleep: async () => {} });
    await expect(runner.pmTurn({ prompt: 'x' })).rejects.toThrow('rate limited');
    expect(calls).toBe(1);
  });
});

describe('SdkRoleRunner: บล็อก agent', () => {
  const readTool: Msg = {
    type: 'assistant',
    session_id: 's1',
    parent_tool_use_id: null,
    message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'src/a.ts' } }] },
  };

  function run(script: Array<Msg | Error>) {
    const stops: Array<boolean | undefined> = [];
    const events: Array<{ event: string; data?: Record<string, unknown> }> = [];
    const queryFn = (() =>
      (async function* () {
        for (const m of script) {
          if (m instanceof Error) throw m;
          yield m;
        }
      })()) as never;
    const runner = new SdkRoleRunner({
      projectDir: 'proj',
      config: DEFAULT_CONFIG,
      queryFn,
      sleep: async () => {},
      logger: { log: (_level, event, data) => void events.push({ event, data }) },
      status: { start: () => {}, update: () => {}, stop: (ok) => void stops.push(ok) },
    });
    return { runner, stops, events };
  }

  it('สำเร็จ: stop(true) และบันทึก agent.tool', async () => {
    const { runner, stops, events } = run([readTool, okResult(validTurn)]);
    await runner.pmTurn({ prompt: 'x' });
    expect(stops).toEqual([true]);
    expect(events.find((e) => e.event === 'agent.tool')?.data).toEqual({ role: 'pm', tool: 'Read', detail: 'อ่านไฟล์ src/a.ts' });
  });

  it('ล้ม: stop(false)', async () => {
    const { runner, stops } = run([new RoleRunError('boom', false)]);
    await expect(runner.pmTurn({ prompt: 'x' })).rejects.toThrow('boom');
    expect(stops).toEqual([false]);
  });
});
