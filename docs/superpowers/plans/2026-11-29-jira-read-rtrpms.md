# อ่าน Jira เฉพาะ RTRPMS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** รับ key ได้หลายรูปแบบ อ่านได้เฉพาะ RTRPMS และใช้ token จากไฟล์เดียวกับ skill read-jira

**Architecture:** แก้ `src/jira.ts` / `src/jira-cards.ts` เดิม แยก credentials เป็น `src/jira-auth.ts` ไม่มีการเรียกโมเดลเพิ่ม

**Tech Stack:** TypeScript (tsx), zod, vitest, Node fs/fetch

**Spec:** `docs/superpowers/specs/2026-11-29-jira-read-rtrpms-design.md`

## Global Constraints

- ไม่มี dependency ใหม่, คอมเมนต์และข้อความถึงผู้ใช้เป็นไทย, เทสต์ไม่ต่อ Jira จริงและไม่อ่านไฟล์ token จริง
- ค่าเริ่มต้น `jira.projects` คง `["RTRPMS"]`, อ่านอย่างเดียว (GET)
- ห้ามฝัง path ของไฟล์ token ในโค้ด/เอกสาร ห้ามแสดงหรือ log email/token/เนื้อหาไฟล์
- ไม่ commit ระหว่าง task: ผู้ใช้ตรวจ diff ก่อน (ธรรมเนียมของ repo) และไม่รวม `package-lock.json`

## Review Focus

1. เลขสั้นในประโยค (`RTRPMS 3 ไฟล์`, `การ์ด 3 ใบ`, ตอบแค่ `1`) ต้องไม่กลายเป็นการ์ด (Task 1)
2. สี CSS `#333333`, `#333` ต้องไม่กลายเป็นการ์ด (Task 1)
3. URL ติดข้อความไทยโดยไม่เว้นวรรค ต้องยังอ่านได้ (Task 1)
4. คำทั่วไปอย่าง `UTF-8`, `SHA-256` ต้องไม่ถูกแจ้งว่านอก scope (Task 1)
5. ไฟล์ token แบบ BOM/CRLF หรืออ่านไม่ได้ ต้องไม่ทำให้งานล้ม (Task 3)

---

### Task 1: รูปแบบ key

**Files:** Modify `src/jira.ts` (`findIssueKeys`) · Test `tests/jira.test.ts`

**Interfaces — Produces:**
- `findIssueKeys(text: string, settings: JiraConfig): string[]` (เดิม: ตัวใหญ่, ไม่ซ้ำ, ตามลำดับที่พบ, สูงสุด `MAX_CARDS`)
- `findOutOfScope(text: string, settings: JiraConfig): string[]` (key นอก projects, ไม่ซ้ำ)

- [ ] **Step 1: เขียนเทสต์**

```ts
const site = 'https://digital-and-technology.atlassian.net';
it.each([
  ['RTRPMS-3468'], ['rtrpms-3468'], ['rtrpms 3468'], ['RTRPMS3468'],
  ['#3468'], ['การ์ด 3468'], ['การ์ด3468'], ['card 3468'], [' 3468 '],
  [`${site}/browse/rtrpms-3468`], [`ดู${site}/browse/RTRPMS-3468หน่อย`],
  [`${site}/jira/software/projects/RTRPMS/boards/1?selectedIssue=RTRPMS-3468`],
])('อ่าน %s', (t) => expect(findIssueKeys(t, settings)).toEqual(['RTRPMS-3468']));

it.each([
  ['แก้ 3 ไฟล์'], ['แก้ 3468 ไฟล์'], ['RTRPMS 3 ไฟล์'], ['การ์ด 3 ใบ'], ['1'],
  ['#333333'], ['#333'], ['xRTRPMS-1'], ['RTRED-1'], ['https://evil.test/browse/RTRPMS-1'],
  [`${site}.evil.test/browse/RTRPMS-1`], [`${site}/browse/RTRED-5?x=RTRPMS-9`],
])('ไม่อ่าน %s', (t) => expect(findIssueKeys(t, settings)).toEqual([]));

it('แจ้งนอก scope', () => {
  expect(findOutOfScope(`RTRED-26 ${site}/browse/ABC-7`, settings)).toEqual(['RTRED-26', 'ABC-7']);
  expect(findOutOfScope('UTF-8 SHA-256 RTRPMS-1', settings)).toEqual([]);
});
it('ใช้ site และ project จาก config', () => {
  const s = { ...settings, site: 'a.test', projects: ['PMS', 'RTRPMS'] };
  expect(findIssueKeys('https://a.test/browse/pms-7 #3468', s)).toEqual(['PMS-7', 'PMS-3468']);
});
```

- [ ] **Step 2:** `npx vitest run tests/jira.test.ts` → FAIL เฉพาะกรณีใหม่
- [ ] **Step 3: Implement** ตามกฎนี้
  - แยก URL ออกก่อนด้วย `/https?:\/\/[^\s\u0E00-\u0E7F<>"']+/g` แล้ว parse ด้วย `new URL` ; host ต้องเท่ากับ `site` พอดี ; ใช้ path `/browse/<KEY>` ก่อน ไม่มีจึงใช้ `selectedIssue` ; ข้อความใน URL ไม่ถูกค้นซ้ำ
  - ข้อความที่เหลือ (ไม่สนตัวพิมพ์): `<PROJECT>-<เลข>` เลขกี่หลักก็ได้ ; คั่นด้วยช่องว่างหรือไม่คั่น ต้อง 3–5 หลัก
  - ไม่มี prefix: `การ์ด|card` + 3–5 หลัก, `#` + 4–5 หลัก, ทั้งข้อความเป็นเลข 3–5 หลัก → ใช้ `projects[0]`
  - ขอบซ้ายห้ามติด `[A-Za-z0-9_]` ขอบขวาห้ามติด `[A-Za-z0-9_]`
  - `findOutOfScope`: URL ของ site ทุก project และ key เปล่าตัวใหญ่ `[A-Z]{4,}-\d{2,}`
- [ ] **Step 4:** รันซ้ำ → PASS ทั้งไฟล์

### Task 2: จำกัด scope ตอนดึง

**Files:** Modify `src/jira.ts`, `src/jira-cards.ts` · Test `tests/jira.test.ts`, `tests/jira-cards.test.ts`, `tests/helpers/jira.ts`

**Interfaces — Consumes:** `findOutOfScope` · **Produces:** `inScope(key: string, settings: JiraConfig): boolean`

- [ ] **Step 1: ปรับ fixture** เปลี่ยน URL รูปจาก `https://x.test/att/` เป็น `https://digital-and-technology.atlassian.net/att/` ใน helper และเทสต์เดิม (โค้ดใหม่จะไม่ยอม host อื่น)
- [ ] **Step 2: เขียนเทสต์**

```ts
it.each(['RTRED-1', 'RTRPMSX-1', '../RTRPMS-1'])('fetchIssue ไม่เรียก Jira: %s', async (key) => {
  let calls = 0;
  const fetch: HttpFetch = async () => { calls++; return httpRes(200, issueJson()); };
  await expect(fetchIssue(key, { settings, env, fetch })).rejects.toThrow(/นอก scope/);
  expect(calls).toBe(0);
});
it('การ์ดที่ย้ายไป project อื่นถูกทิ้ง', async () => {
  const fetch: HttpFetch = async () => httpRes(200, issueJson({ key: 'RTRED-77' }));
  await expect(fetchIssue('RTRPMS-1', { settings, env, fetch })).rejects.toThrow(/นอก scope/);
});
it.each(['https://evil.test/a', 'http://digital-and-technology.atlassian.net/a', 'bad'])('ไม่ส่ง token ไป %s', async (url) => {
  let calls = 0;
  const fetch: HttpFetch = async () => { calls++; return httpRes(200); };
  await expect(downloadAttachment(url, { settings, env, fetch })).rejects.toThrow();
  expect(calls).toBe(0);
});
// tests/jira-cards.test.ts
it('การ์ดย้าย project: ไม่แนบและไม่เขียน cache', async () => {
  const out = await cards(fakeFetch({ 'RTRPMS-1': issueJson({ key: 'RTRED-77' }) })).enrich('RTRPMS-1');
  expect(out).toEqual({ prompt: 'RTRPMS-1' });
  expect(fs.existsSync(path.join(dir, 'RTRPMS-1.json'))).toBe(false);
});
it('cache นอก scope ไม่ถูกใช้', async () => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'RTRPMS-1.json'), JSON.stringify({ issue: { key: 'RTRED-77', summary: 'ลับ' }, images: [] }));
  const out = await cards(fakeFetch({ 'RTRPMS-1': issueJson() })).enrich('RTRPMS-1');
  expect(out.prompt).toContain('# RTRPMS-1');
  expect(out.prompt).not.toContain('ลับ');
});
it('นอก scope: แจ้ง ไม่เรียก Jira ส่งข้อความเดิม', async () => {
  const out = await cards(fakeFetch({})).enrich('ดู RTRED-26');
  expect(out).toEqual({ prompt: 'ดู RTRED-26' });
  expect(urls).toEqual([]);
  expect(io.said.at(-1)).toBe('ไม่อ่าน RTRED-26: อยู่นอก scope (อ่านได้เฉพาะ RTRPMS)');
});
```

- [ ] **Step 3:** `npx vitest run tests/jira.test.ts tests/jira-cards.test.ts` → FAIL กรณีใหม่
- [ ] **Step 4: Implement** `inScope` ต้องตรงทั้ง string `^[A-Z][A-Z0-9]+-\d+$` และ prefix อยู่ใน projects ; `fetchIssue` ตรวจก่อนเรียกและตรวจ key ที่ตอบกลับ ; `request` ตรวจ `https:` และ host ก่อนสร้าง auth header ; `JiraCards.load` ตรวจ cache ; `enrich` แจ้งนอก scope ด้วย kind `warn`
- [ ] **Step 5:** รันซ้ำ → PASS

### Task 3: ไฟล์ token

**Files:** Create `src/jira-auth.ts`, `tests/jira-auth.test.ts` · Modify `src/jira.ts` (`authHeader`), `src/config.ts`, `tests/config.test.ts`, `.gitignore`

**Interfaces — Produces:** `loadJiraCredentials(tokenFile: string | undefined, env: NodeJS.ProcessEnv): { email: string; token: string }` (ผิดพลาด throw `Error` ข้อความไทย, `jira.ts` แปลงเป็น `JiraError`) ; `JiraConfig.tokenFile?: string`

- [ ] **Step 1: เขียนเทสต์** (`file` = ไฟล์ใน temp dir)

```ts
const env = { JIRA_EMAIL: 'env@x.test', JIRA_TOKEN: 'env-tok' };
it('ไฟล์มาก่อน env และรับ BOM/CRLF/บรรทัดว่าง', () => {
  fs.writeFileSync(file, '\uFEFF\r\n me@x.test \r\n\r\nfile-tok\r\nอื่น ๆ');
  expect(loadJiraCredentials(file, env)).toEqual({ email: 'me@x.test', token: 'file-tok' });
});
it.each([undefined, 'no-such-file.txt'])('ไม่มีไฟล์ใช้ env (%s)', (f) =>
  expect(loadJiraCredentials(f, env)).toEqual({ email: 'env@x.test', token: 'env-tok' }));
it('ไฟล์ผิดรูปแบบ: error ไม่มีเนื้อหา และไม่ถอยไป env', () => {
  fs.writeFileSync(file, 'secret-only');
  expect(() => loadJiraCredentials(file, env)).toThrow(/2 บรรทัด/);
  try { loadJiraCredentials(file, env); } catch (e) { expect(String(e)).not.toContain('secret-only'); }
});
it('path เป็นโฟลเดอร์ (อ่านไม่ได้) → error', () => expect(() => loadJiraCredentials(dir, env)).toThrow(/อ่านไฟล์ token ไม่ได้/));
it('ไม่มีทั้งคู่ → บอกวิธีตั้ง', () => expect(() => loadJiraCredentials(undefined, {})).toThrow(/tokenFile.*JIRA_EMAIL/));
// tests/config.test.ts
expect(mergeConfig(DEFAULT_CONFIG, { jira: { tokenFile: 'C:/x.txt' } }).jira.tokenFile).toBe('C:/x.txt');
expect(() => mergeConfig(DEFAULT_CONFIG, { jira: { tokenFile: '' } })).toThrow();
// tests/jira-cards.test.ts: ไฟล์ผิดรูปแบบ → enrich คืน prompt เดิม, kind 'warn',
// และ JSON.stringify(logs) + io.said.join() ไม่มี 'secret-only'
```

- [ ] **Step 2:** `npx vitest run tests/jira-auth.test.ts tests/config.test.ts tests/jira-cards.test.ts` → FAIL
- [ ] **Step 3: Implement** ตาม signature ; ENOENT เท่านั้นที่ถอยไป env ; schema `tokenFile: z.string().min(1).optional()` ; เพิ่มบรรทัด `agent-team.config.json` ใน `.gitignore`
- [ ] **Step 4:** รันซ้ำ → PASS และ `git check-ignore agent-team.config.json` พิมพ์ชื่อไฟล์

### Task 4: เอกสารและตรวจรวม

**Files:** Modify `README.md` (หัวข้อ "อ่านการ์ด Jira"), `docs/superpowers/specs/2026-10-29-team-skills-jira-quota-design.md`

- [ ] **Step 1:** README: ตารางรูปแบบ key ของ spec พร้อมจำนวนหลักจาก Task 1, `jira.tokenFile` (รูปแบบไฟล์, ไฟล์ก่อน env), ข้อจำกัดเรื่อง worker/QA รัน node/python ได้
- [ ] **Step 2:** spec เดิม: ข้อ "เลขเปล่าไม่นับ" ชี้มาที่ spec ใหม่
- [ ] **Step 3:** `npm test` และ `npm run typecheck` → ผ่านทั้งหมด
- [ ] **Step 4:** ให้ผู้ใช้ดู diff ; หลังอนุมัติ ผู้ใช้สร้าง `agent-team.config.json` และทดลองกับการ์ด RTRPMS จริงหนึ่งใบด้วย `agent-team ask`
