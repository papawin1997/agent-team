import * as fs from 'node:fs';
import * as path from 'node:path';
import { SKILLS_PLUGIN_DIR } from './config';

/**
 * เนื้อหา skill ประจำ role สำหรับต่อใน system prompt (มีผลทุกครั้ง ไม่รอ agent เลือกเรียก)
 * อ่านไม่ได้หรือไม่มีเนื้อหา = error ไม่ให้ role ทำงานแบบไม่มีกฎ
 */
export function readRoleSkill(name: string, pluginDir: string = SKILLS_PLUGIN_DIR): string {
  const file = path.join(pluginDir, 'skills', name, 'SKILL.md');
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new Error(`อ่าน skill ${name} ไม่ได้ (${(e as NodeJS.ErrnoException).code ?? 'ไม่ทราบสาเหตุ'}): ${file}`);
  }
  // trim() ตัด BOM ด้วย
  const lines = text.trim().split(/\r?\n/);
  const hasFrontmatter = lines[0] === '---';
  const end = hasFrontmatter ? lines.indexOf('---', 1) : -1;
  const body = hasFrontmatter && end === -1 ? '' : lines.slice(end + 1).join('\n').trim();
  if (body === '') throw new Error(`skill ${name} ไม่มีเนื้อหาหรือ frontmatter ไม่ปิด: ${file}`);
  return body;
}
