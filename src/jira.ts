import type { JiraConfig } from './config';
import { type JiraCredentials, loadJiraCredentials } from './jira-auth';

// ตรรกะจาก tb-read-jira/scripts/fetch_jira.py (skill-ai-naja) พอร์ตเป็น TypeScript — โค้ดดึงเอง agent ไม่เห็น token

export const MAX_CARDS = 3;

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** key ต้องเป็น <PROJECT>-<เลข> ทั้ง string และ project อยู่ใน scope */
export function inScope(key: string, settings: JiraConfig): boolean {
  return /^[A-Z][A-Z0-9]+-\d+$/.test(key) && settings.projects.includes(key.slice(0, key.indexOf('-')));
}

// หยุดที่อักษรไทย เพราะมักพิมพ์ต่อท้ายลิงก์โดยไม่เว้นวรรค
const URL_PATTERN = /https?:\/\/[^\s\p{Script=Thai}<>"']+/gu;
const KEY_PATTERN = /^([A-Z][A-Z0-9]+-\d+)(?![A-Z0-9_])/i;

/** key จาก URL ของ site (host ตรงพอดี): /browse/<KEY> ก่อน แล้วจึง ?selectedIssue=<KEY> — key อื่นใน URL ไม่นับ */
function keyFromUrl(raw: string, site: string): string | undefined {
  if (!URL.canParse(raw)) return undefined;
  const url = new URL(raw);
  if (url.host !== site.toLowerCase()) return undefined;
  const candidate = url.pathname.startsWith('/browse/')
    ? url.pathname.slice('/browse/'.length)
    : (url.searchParams.get('selectedIssue') ?? '');
  return KEY_PATTERN.exec(candidate)?.[1]?.toUpperCase();
}

interface Found {
  index: number;
  key: string;
}

/** แยก key ที่อยู่ใน URL ออกจากข้อความ ; rest = ข้อความที่ URL ถูกแทนด้วยช่องว่าง (ตำแหน่งตัวอักษรคงเดิม) */
function splitUrls(text: string, site: string): { found: Found[]; rest: string } {
  const found: Found[] = [];
  const rest = text.replace(URL_PATTERN, (raw, index: number) => {
    const key = keyFromUrl(raw, site);
    if (key) found.push({ index, key });
    return ' '.repeat(raw.length);
  });
  return { found, rest };
}

const orderedKeys = (found: Found[]): string[] => [
  ...new Set([...found].sort((a, b) => a.index - b.index).map((f) => f.key)),
];

/**
 * issue key ในข้อความ เฉพาะ project ใน scope — ไม่ซ้ำ สูงสุด MAX_CARDS ใบตามลำดับที่พบ
 * แบบที่ไม่มีขีดจำกัดจำนวนหลัก กันจับผิดกับ "RTRPMS 3 ไฟล์", "การ์ด 3 ใบ" และสี #333
 */
export function findIssueKeys(text: string, settings: JiraConfig): string[] {
  const { found, rest } = splitUrls(text, settings.site);
  const projects = settings.projects.map(escapeRegExp).join('|');
  const collect = (pattern: RegExp, toKey: (m: RegExpMatchArray) => string): void => {
    for (const m of rest.matchAll(pattern)) found.push({ index: m.index ?? 0, key: toKey(m) });
  };
  const full = (m: RegExpMatchArray): string => `${m[1]}-${m[2]}`.toUpperCase();
  const numberOnly = (m: RegExpMatchArray): string => `${settings.projects[0]}-${m[1]}`;
  collect(new RegExp(`(?<![A-Za-z0-9_])(${projects})-([0-9]+)(?![A-Za-z0-9_])`, 'gi'), full);
  collect(new RegExp(`(?<![A-Za-z0-9_])(${projects}) *([0-9]{3,5})(?![A-Za-z0-9_])`, 'gi'), full);
  collect(/(?:การ์ด|(?<![A-Za-z0-9_])card) *(\d{3,5})(?![A-Za-z0-9_])/gi, numberOnly);
  collect(/(?<![A-Za-z0-9_])#(\d{4,5})(?![A-Za-z0-9_])/g, numberOnly);
  collect(/^\s*(\d{3,5})\s*$/g, numberOnly);
  return orderedKeys(found.filter((f) => inScope(f.key, settings))).slice(0, MAX_CARDS);
}

/** key นอก scope ที่ผู้ใช้น่าจะตั้งใจให้อ่าน (ใช้แจ้งเท่านั้น) — key เปล่านับเฉพาะ project 4 ตัวอักษรขึ้นไป กัน UTF-8 / SHA-256 */
export function findOutOfScope(text: string, settings: JiraConfig): string[] {
  const { found, rest } = splitUrls(text, settings.site);
  for (const m of rest.matchAll(/(?<![A-Za-z0-9_])[A-Z]{4,}-\d{2,}(?![A-Za-z0-9_])/g)) {
    found.push({ index: m.index ?? 0, key: m[0] });
  }
  return orderedKeys(found.filter((f) => !inScope(f.key, settings)));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntity(match: string, entity: string): string {
  if (entity.startsWith('#')) {
    const code =
      entity[1]?.toLowerCase() === 'x' ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : match;
  }
  return ENTITIES[entity.toLowerCase()] ?? match;
}

/** renderedFields (HTML) → ข้อความอ่านได้: list เป็น "  - ", ช่องตารางเป็น "  | " */
export function htmlToText(raw: string | null | undefined): string {
  if (!raw) return '';
  const text = raw
    // ช่องว่างที่มีขึ้นบรรทัดใหม่ระหว่าง tag เป็นแค่การจัดหน้า HTML (ช่องว่างในบรรทัดเดียวกันเก็บไว้)
    .replace(/>[ \t]*\r?\n\s*</g, '><')
    .replace(/<li(\s[^>]*)?>/g, '\n  - ')
    .replace(/<\/li>/g, '')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<p(\s[^>]*)?>/g, '\n')
    .replace(/<\/p>/g, '\n')
    .replace(/<\/?(ol|ul|div|table|tbody|thead|tr)(\s[^>]*)?>/g, '')
    .replace(/<t[dh](\s[^>]*)?>/g, '\n  | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, decodeEntity);
  // ตัดเฉพาะบรรทัดว่างหัวท้าย (trim() จะกินย่อหน้าของ list ตัวแรก ทำให้ย่อหน้าไม่เท่ากัน)
  return text
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '')
    .trimEnd();
}

export interface JiraAttachment {
  filename: string;
  mimeType: string;
  size: number;
  url: string;
}

export interface JiraIssue {
  key: string;
  summary: string;
  type: string;
  status: string;
  priority: string;
  reporter: string;
  assignee: string;
  link: string;
  details: string;
  /** true = Key details ว่างทั้งหมด จึงใช้ description แทน */
  fromDescription: boolean;
  /** เฉพาะไฟล์แนบที่เป็นรูป */
  images: JiraAttachment[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const named = (v: unknown, field = 'name'): string => str(obj(v)[field]) || '-';

export function parseIssue(key: string, data: unknown, settings: JiraConfig): JiraIssue {
  const root = obj(data);
  const fields = obj(root.fields);
  const rendered = obj(root.renderedFields);
  const realKey = str(root.key) || key;
  const parts = settings.keyDetailsFields.map((f) => htmlToText(str(rendered[f]))).filter((p) => p !== '');
  const fromDescription = parts.length === 0;
  const attachments = Array.isArray(fields.attachment) ? fields.attachment.map(obj) : [];
  return {
    key: realKey,
    summary: str(fields.summary),
    type: named(fields.issuetype),
    status: named(fields.status),
    priority: named(fields.priority),
    reporter: named(fields.reporter, 'displayName'),
    assignee: named(fields.assignee, 'displayName'),
    link: `https://${settings.site}/browse/${realKey}`,
    details: fromDescription ? htmlToText(str(rendered.description)) : parts.join('\n\n'),
    fromDescription,
    images: attachments
      .filter((a) => str(a.mimeType).startsWith('image/'))
      .map((a) => ({
        filename: str(a.filename),
        mimeType: str(a.mimeType),
        size: typeof a.size === 'number' ? a.size : 0,
        url: str(a.content),
      })),
  };
}

/** การ์ดหนึ่งใบสำหรับแนบใน prompt (หัวข้อเป็นอังกฤษสำหรับ agent; เนื้อหาการ์ดคงตามต้นฉบับ) */
export function formatIssue(issue: JiraIssue, imagePaths: readonly string[]): string {
  const lines = [
    `# ${issue.key} — ${issue.summary}`,
    '',
    `- Type: ${issue.type}`,
    `- Status: ${issue.status}`,
    `- Priority: ${issue.priority}`,
    `- Reporter: ${issue.reporter}`,
    `- Assignee: ${issue.assignee}`,
    `- Link: ${issue.link}`,
    '',
    issue.fromDescription ? '## Description (Key details is empty)' : '## Key details',
    issue.details || '(empty)',
  ];
  if (imagePaths.length > 0) {
    lines.push('', '## Attached images (open them with Read)', ...imagePaths.map((p) => `- ${p}`));
  }
  return lines.join('\n');
}

export interface HttpResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** รูปเดียวกับ globalThis.fetch แบบย่อ — เทสต์ฉีดตัวปลอมแทน */
export type HttpFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<HttpResponse>;

/** error ที่ข้อความแสดงผู้ใช้ได้ตรง ๆ (ไม่มี token/header) */
export class JiraError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'JiraError';
  }
}

export interface JiraClientOptions {
  settings: JiraConfig;
  env: NodeJS.ProcessEnv;
  fetch: HttpFetch;
  /** ค่าเริ่มต้น 15 วินาที */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

function authHeader(opts: JiraClientOptions): string {
  let cred: JiraCredentials;
  try {
    cred = loadJiraCredentials(opts.settings.tokenFile, opts.env);
  } catch (e) {
    throw new JiraError(e instanceof Error ? e.message : String(e));
  }
  return `Basic ${Buffer.from(`${cred.email}:${cred.token}`).toString('base64')}`;
}

/** token ส่งได้เฉพาะ https ไปยัง site ที่ตั้งไว้ (URL ของไฟล์แนบมาจากคำตอบของ Jira) */
function assertSiteUrl(url: string, site: string): void {
  const ok = URL.canParse(url) && new URL(url).protocol === 'https:' && new URL(url).host === site.toLowerCase();
  if (!ok) throw new JiraError('ปลายทางไม่ใช่ site ของ Jira ที่ตั้งไว้ จึงไม่ส่ง token');
}

function outOfScope(settings: JiraConfig): JiraError {
  return new JiraError(`การ์ดอยู่นอก scope (อ่านได้เฉพาะ ${settings.projects.join(', ')})`);
}

async function request(url: string, opts: JiraClientOptions, accept: string): Promise<HttpResponse> {
  assertSiteUrl(url, opts.settings.site);
  const authorization = authHeader(opts);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await opts.fetch(url, {
      headers: { Authorization: authorization, Accept: accept },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new JiraError(`ไม่มีสิทธิ์อ่าน (HTTP ${res.status}) — ตรวจไฟล์ token หรือ JIRA_EMAIL / JIRA_TOKEN`, res.status);
    }
    if (res.status === 404) throw new JiraError('ไม่พบการ์ด หรือไม่มีสิทธิ์เห็น (HTTP 404)', 404);
    if (!res.ok) throw new JiraError(`Jira ตอบ HTTP ${res.status}`, res.status);
    return res;
  } catch (e) {
    if (e instanceof JiraError) throw e;
    if (controller.signal.aborted) throw new JiraError(`หมดเวลา ${Math.round(timeoutMs / 1000)} วินาที`);
    throw new JiraError(`เชื่อมต่อ Jira ไม่ได้ (${e instanceof Error ? e.message : String(e)})`);
  } finally {
    clearTimeout(timer);
  }
}

const BASE_FIELDS = ['summary', 'issuetype', 'status', 'priority', 'reporter', 'assignee', 'description', 'attachment'];

export async function fetchIssue(key: string, opts: JiraClientOptions): Promise<JiraIssue> {
  if (!inScope(key, opts.settings)) throw outOfScope(opts.settings);
  const fields = [...BASE_FIELDS, ...opts.settings.keyDetailsFields].join(',');
  const url = `https://${opts.settings.site}/rest/api/3/issue/${key}?expand=renderedFields&fields=${fields}`;
  const res = await request(url, opts, 'application/json');
  const issue = parseIssue(key, await res.json(), opts.settings);
  // การ์ดที่ย้าย project แล้ว Jira ยังตอบด้วย key เดิม — ตรวจ key จริงด้วย
  if (!inScope(issue.key, opts.settings)) throw outOfScope(opts.settings);
  return issue;
}

export async function downloadAttachment(url: string, opts: JiraClientOptions): Promise<Buffer> {
  const res = await request(url, opts, '*/*');
  return Buffer.from(await res.arrayBuffer());
}
