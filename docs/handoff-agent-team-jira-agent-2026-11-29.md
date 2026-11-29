# Handoff — agent-team: ออกแบบ Jira agent (2026-11-29)

Repo: `C:\work\my\agent-team` · ผู้ใช้คุยภาษาไทย

## สรุปสถานะ
อยู่ระหว่าง brainstorming ของ Jira agent ยังไม่มี approach ที่เลือก, design doc, plan หรือโค้ด
ผู้ใช้ยังไม่ได้ตอบคำถามล่าสุด และยังไม่ได้ยืนยันข้อเสนอใดด้านล่าง

## คำขอของผู้ใช้ตามลำดับ
1. ตรวจว่าโปรเจกต์เป็นเวอร์ชันล่าสุดไหม มี branch ค้าง merge ไหม — เสร็จ
2. "update รันเทสต์" — เสร็จ
3. อ่าน spec ว่าทำอะไรได้ และ AI ตัวไหนใช้ skill อะไร — ตอบแล้ว
4. อยากทำ agent Jira (ถามว่าควรทำไหม/ทำอย่างไร) ที่อ่านแบบ read-jira และเขียน/แก้ไข/update Jira โดยเฉพาะ — กำลังคุย
5. ขอ handoff

(มีข้อความ `[]` คั่นหนึ่งครั้ง ไม่ได้ถือเป็นการอนุมัติอะไร)

## สถานะ repo
- `main` = `origin/main` = `99f5d32` ไม่มี branch ค้าง merge
  - `origin/feat/skills-jira-quota` merge แล้ว แต่ยังไม่ลบบน remote (เสนอลบแล้ว ผู้ใช้ไม่ได้ตอบ)
  - head ของ PR #1 อยู่ใน main แล้ว เครื่องนี้ไม่มี `gh` จึงไม่รู้สถานะ open/closed
- `npm test` 1414/1414 ผ่าน (70 ไฟล์), typecheck ผ่าน (2026-11-29) ยังไม่ได้เปิด TUI หรือรัน agent จริง
- pull แบบ fast-forward เกิดก่อนคำสั่งของ session นี้ (reflog 10:28:11) ไม่ทราบว่ามาจากไหน
- `package-lock.json` แก้ค้างไฟล์เดียว เกิดหลัง `npm install` (npm 11.7.0): diff ที่ดูเป็น flag `"peer": true` ไม่เห็นเวอร์ชันเปลี่ยน เสนอ `git restore` แล้ว ผู้ใช้ไม่ได้ตอบ
- `npm audit`: 12 รายการ (5 high, 7 moderate), `--omit=dev` 8 รายการ (3 high, 5 moderate) เสนอลอง `npm audit fix` บน branch แยก ผู้ใช้ไม่ได้ตอบ
- session นี้ไม่ได้แก้ source, commit หรือ push

## workflow ของผู้ใช้ (ผู้ใช้เล่าเอง)
read-jira ให้ AI รู้งาน → gen-subtasks วางแผน → AI เขียนบอร์ด Miro → เอาแผนไปคุยกับทีมจนโอเค → AI สร้าง subtask ใน Jira ตามที่ gen → หยิบการ์ดทำ

## ข้อเสนอของ agent (ผู้ใช้ยังไม่ยืนยัน)
- agent แค่ร่างการเขียน โค้ดแสดงก่อน/หลัง และส่งเข้า Jira หลังผู้ใช้ยืนยัน โดย agent ไม่เห็น token
- คำสั่งแยก เช่น `agent-team jira`
- เก็บแผนใน `.agent-team/` เพื่อกลับมาทำต่อหลังคุยกับทีม
- สร้างการ์ดตรงตามแผนที่ยืนยัน ไม่ให้ AI เขียนใหม่ตอนสร้าง
- จำใบที่สร้างแล้ว กันการ์ดซ้ำ และเก็บคู่เลขในแผน (`KEY-1`) กับ key จริง
- ดึงการ์ดใหม่ก่อนเขียน
- รอบแรกไม่ทำ Miro แค่ส่งออกแผนเป็นข้อความ

## คำถามที่ค้าง
ถามล่าสุด: หลังสร้าง subtask ตอนหยิบการ์ดทำจนเสร็จ ต้องเปลี่ยนอะไรในการ์ด และใครเปลี่ยนตอนนี้?
ผลของคำตอบ: ถ้ามี ต้องผูกงานกับการ์ดและเสนออัปเดตช่วง BUILD/DELIVER ถ้าไม่มี แยกจากทีมเดิมได้และเล็กกว่ามาก

## สิ่งที่พบในโค้ด
- ส่วนอ่าน: `src/jira.ts`, `src/jira-cards.ts` ใช้โดย PM และ ask ; มีแต่ GET, fetch type ย่อไม่มี method/body, จำกัด project ตาม config (ค่าเริ่มต้น RTRPMS), สูงสุด 3 ใบต่อข้อความ
- `JiraCards.load` ใช้ cache ไฟล์ต่องาน ไม่มีหมดอายุ
- `src/env.ts` ตัด `JIRA_TOKEN`/`JIRA_EMAIL` ออกจาก env ของ agent ; ทั้งสองตัวไม่ได้ตั้งใน shell ของ session นี้
- เนื้อหาการ์ดถูกห่อเป็น untrusted
- `docs/superpowers/specs/2026-10-29-team-skills-jira-quota-design.md` ระบุ "ไม่เขียน Jira — อ่านอย่างเดียว" จึงขัดกับคำขอใหม่
- ทุก role `skills: []` (`src/config.ts`) และไม่มี `agent-team.config.json` ; วินัยย่ออยู่ใน `src/prompts.ts`
- `skills/skills/gen-subtasks/SKILL.md`: เฉพาะ Database/Backend (Go), output เป็น plain text ไม่สร้าง ticket ; เรียก skill `read-jira` ซึ่งไม่มีใน plugin ของทีม (`tb-read-jira` อยู่ใน deny list) และ `SKILLS_RULES` ใน `src/options.ts` ห้ามเรียก skill ซ้อน ; มีขั้นรอผู้ใช้ยืนยันก่อนออกผล
- ไฟล์ gen-subtasks ใน repo กับ `~/.claude/skills/gen-subtasks` ต่างกัน ยังไม่ได้ดูเนื้อหา diff
- ไม่พบคำว่า miro ใน `src`, README, backlog และ `docs/superpowers`
- ยังไม่รู้สิทธิ์ ช่องบังคับ issue type และ transition ของบอร์ด Jira จริง

เรื่องเอกสารที่พบ (เสนอแก้แล้ว ผู้ใช้ไม่ได้ตอบ): README อ้าง `team:frontend-conventions`/`team:security-checklist` ที่ไม่มีจริง, นับ 6 บทบาททั้งที่มี advisor เป็นตัวที่ 7, spec ข้างต้นยังเขียน "รออนุมัติ"

## ขั้นต่อไป
1. รับคำตอบของคำถามที่ค้าง และการแก้ไขข้อเสนอด้านบน
2. เทียบ gen-subtasks สองฉบับ (บอกผู้ใช้ไว้ว่าจะทำก่อนออกแบบ)
3. เสนอ approaches 2–3 แบบให้เลือก → design doc → ผู้ใช้อนุมัติ → writing-plans → ลงมือ (ลำดับตาม skill brainstorming)

backlog อื่น: `docs/backlog.md`

## Suggested skills
- `superpowers:brainstorming` — ทำต่อจากจุดนี้
- `gen-subtasks`, `read-jira` — อ้างอิง format และ workflow จริง
- `anthropic-skills:miro-ticket-breakdown` — อ้างอิงขั้น Miro
- `superpowers:writing-plans` — หลัง design ได้รับอนุมัติ
- `superpowers:test-driven-development` — ตอน implement
- `superpowers:verification-before-completion` — ก่อนสรุปว่าเสร็จ
