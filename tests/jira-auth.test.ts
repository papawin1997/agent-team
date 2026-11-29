import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/config';
import type { HttpFetch } from '../src/jira';
import { loadJiraCredentials } from '../src/jira-auth';
import { JiraCards } from '../src/jira-cards';
import { ScriptedIO } from './helpers/fakes';
import { httpRes, issueJson } from './helpers/jira';

const env = { JIRA_EMAIL: 'env@x.test', JIRA_TOKEN: 'env-tok' };
const fromEnv = { email: 'env@x.test', token: 'env-tok' };
const BOM = String.fromCharCode(0xfeff);
const CRLF = String.fromCharCode(13, 10);
let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jira-auth-'));
  file = path.join(dir, 'token.txt');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('loadJiraCredentials', () => {
  it('ไฟล์มาก่อน env และรับ BOM/CRLF/บรรทัดว่าง', () => {
    fs.writeFileSync(file, BOM + ['', ' me@x.test ', '', 'file-tok', 'อื่น ๆ'].join(CRLF));
    expect(loadJiraCredentials(file, env)).toEqual({ email: 'me@x.test', token: 'file-tok' });
  });

  it('ไม่ได้ตั้งไฟล์ หรือไฟล์ไม่มีอยู่ ใช้ env', () => {
    expect(loadJiraCredentials(undefined, env)).toEqual(fromEnv);
    expect(loadJiraCredentials(path.join(dir, 'none.txt'), env)).toEqual(fromEnv);
  });

  it('ไฟล์ผิดรูปแบบ: error ไม่มีเนื้อหา และไม่ถอยไป env', () => {
    fs.writeFileSync(file, 'secret-only');
    let message = '';
    try {
      loadJiraCredentials(file, env);
    } catch (e) {
      message = String(e);
    }
    expect(message).toMatch(/2 บรรทัด/);
    expect(message).not.toContain('secret-only');
  });

  it('path เป็นโฟลเดอร์: อ่านไม่ได้ ไม่ถอยไป env', () => {
    expect(() => loadJiraCredentials(dir, env)).toThrow(/อ่านไฟล์ token ไม่ได้/);
  });

  it('ไม่มีทั้งคู่: บอกวิธีตั้ง', () => {
    expect(() => loadJiraCredentials(undefined, {})).toThrow(/tokenFile.*JIRA_EMAIL/);
  });
});

describe('JiraCards กับไฟล์ token', () => {
  const run = async (content: string) => {
    fs.writeFileSync(file, content);
    const auth: Array<string | undefined> = [];
    const logs: unknown[] = [];
    const io = new ScriptedIO([]);
    const fetch: HttpFetch = async (_url, init) => {
      auth.push(init.headers.Authorization);
      return httpRes(200, issueJson());
    };
    const out = await new JiraCards({
      settings: { ...DEFAULT_CONFIG.jira, tokenFile: file },
      env,
      fetch,
      projectDir: dir,
      dir: path.join(dir, 'jira'),
      io,
      log: { log: (...args) => void logs.push(args) },
    }).enrich('RTRPMS-1');
    return { out, auth, io, shown: JSON.stringify(logs) + io.said.join() };
  };

  it('ใช้ token จากไฟล์ก่อน env', async () => {
    const { auth } = await run(['f@x.test', 'file-tok'].join(CRLF));
    expect(auth[0]).toBe(`Basic ${Buffer.from('f@x.test:file-tok').toString('base64')}`);
  });

  it('ไฟล์ผิดรูปแบบ: เตือน ส่งข้อความเดิม ไม่เรียก Jira และไม่เผยเนื้อหาไฟล์', async () => {
    const { out, auth, io, shown } = await run('secret-only');
    expect(out).toEqual({ prompt: 'RTRPMS-1' });
    expect(auth).toEqual([]);
    expect(io.kinds.at(-1)).toBe('warn');
    expect(shown).not.toContain('secret-only');
  });
});

describe('config: jira.tokenFile', () => {
  it('ตั้งได้ แต่ห้ามว่าง', async () => {
    const { mergeConfig } = await import('../src/config');
    expect(mergeConfig(DEFAULT_CONFIG, { jira: { tokenFile: 'C:/x.txt' } }).jira.tokenFile).toBe('C:/x.txt');
    expect(() => mergeConfig(DEFAULT_CONFIG, { jira: { tokenFile: '' } })).toThrow();
  });
});
