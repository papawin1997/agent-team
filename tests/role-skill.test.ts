import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROLE_NAMES, SKILLS_PLUGIN_DIR } from '../src/config';
import { SYSTEM_PROMPTS } from '../src/prompts';
import { readRoleSkill } from '../src/role-skill';

describe('readRoleSkill', () => {
  let dir: string;
  const write = (text: string) => {
    fs.mkdirSync(path.join(dir, 'skills', 'x'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'skills', 'x', 'SKILL.md'), text);
  };
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'role-skill-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it.each([
    ['LF', '\n', ''],
    ['CRLF และ BOM', '\r\n', String.fromCharCode(0xfeff)],
  ])('ตัด frontmatter (%s) แต่เก็บ --- ในเนื้อหา', (_name, eol, bom) => {
    write(bom + ['---', 'name: x', 'description: d', '---', '', '# Body', 'a', '---', 'b', ''].join(eol));
    expect(readRoleSkill('x', dir)).toBe('# Body\na\n---\nb');
  });

  it('ไม่มี frontmatter ใช้ทั้งไฟล์', () => {
    write('# Body');
    expect(readRoleSkill('x', dir)).toBe('# Body');
  });

  it('ไฟล์หาย: error บอกชื่อ skill และ path', () => {
    expect(() => readRoleSkill('x', dir)).toThrow(/อ่าน skill x ไม่ได้.*SKILL\.md/);
  });

  it.each([
    ['ว่าง', ''],
    ['มีแต่ frontmatter', '---\nname: x\n---\n'],
    ['frontmatter ไม่ปิด', '---\nname: x\n# Body'],
  ])('ไฟล์ใช้ไม่ได้ (%s): error ไม่ทำงานต่อแบบไม่มีกฎ', (_name, text) => {
    write(text);
    expect(() => readRoleSkill('x', dir)).toThrow(/skill x/);
  });
});

describe('team-planning', () => {
  const skill = () => readRoleSkill('team-planning');

  it('Planning ได้เนื้อหาทั้งหมด ไม่มี frontmatter', () => {
    expect(SYSTEM_PROMPTS.planning).toContain(skill());
    expect(SYSTEM_PROMPTS.planning).not.toContain('name: team-planning');
  });

  it.each(ROLE_NAMES.filter((r) => r !== 'planning'))('%s ไม่ได้ skill นี้', (role) => {
    expect(SYSTEM_PROMPTS[role]).not.toContain('# Team planning');
  });

  it.each([
    'Explore',
    'Alternatives',
    'Split',
    'Interfaces',
    'Failure cases',
    'Exact values',
    'Revise',
    'Examples',
    'Before answering',
  ])('มีหัวข้อ %s', (title) => {
    expect(skill()).toContain(`## ${title}`);
  });

  it('กฎที่ผูกกับโค้ด: owner เดียว, เห็นแค่ task ที่พึ่งพาโดยตรง, changed=false ไม่ถูกทำซ้ำ', () => {
    expect(skill()).toContain('exactly one owner');
    expect(skill()).toContain('DIRECTLY');
    expect(skill()).toContain('is not built again');
  });

  it('ไม่สั่งสิ่งที่ระบบห้าม และไม่ยาวเกิน 6 KB', () => {
    expect(skill()).not.toMatch(/html|git commit|subagent|ask the user/i);
    expect(Buffer.byteLength(skill())).toBeLessThanOrEqual(6 * 1024);
  });

  it('เป็น skill ที่เขียนเอง sync ไม่ทับ', () => {
    const synced: unknown = JSON.parse(fs.readFileSync(path.join(SKILLS_PLUGIN_DIR, 'synced.json'), 'utf8'));
    expect(synced).not.toContain('team-planning');
  });
});
