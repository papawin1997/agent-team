import * as fs from 'node:fs';

export interface JiraCredentials {
  email: string;
  token: string;
}

function readIfExists(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return undefined;
    throw new Error(`อ่านไฟล์ token ไม่ได้ (${code ?? 'ไม่ทราบสาเหตุ'})`);
  }
}

/**
 * ไฟล์ token ก่อน (บรรทัดไม่ว่างแรก = email, ที่สอง = token) ไม่มีไฟล์จึงใช้ env
 * ไฟล์ที่มีแต่อ่านไม่ได้/ผิดรูปแบบ = error ไม่ถอยไป env เงียบ ๆ ; ข้อความ error ห้ามมีเนื้อหาหรือ path ของไฟล์
 */
export function loadJiraCredentials(tokenFile: string | undefined, env: NodeJS.ProcessEnv): JiraCredentials {
  const text = tokenFile === undefined ? undefined : readIfExists(tokenFile);
  if (text !== undefined) {
    // trim() ตัด BOM และ CR ด้วย
    const [email, token] = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    if (!email || !token) throw new Error('ไฟล์ token ของ Jira ต้องมี 2 บรรทัด: email แล้วตามด้วย API token');
    return { email, token };
  }
  const { JIRA_EMAIL: email, JIRA_TOKEN: token } = env;
  if (!email || !token) {
    throw new Error(
      'ยังไม่ได้ตั้ง jira.tokenFile ใน agent-team.config.json (หรือไม่พบไฟล์) และไม่มี JIRA_EMAIL / JIRA_TOKEN (สร้าง token ที่ https://id.atlassian.com/manage-profile/security/api-tokens)',
    );
  }
  return { email, token };
}
