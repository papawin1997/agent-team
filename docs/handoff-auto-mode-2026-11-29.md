# Handoff: โหมด auto (คุยจบที่ PM แล้วทีมจบงานเอง)

ผู้ใช้พิมพ์ไทย ตอบเป็นไทย อธิบายแบบเข้าใจง่าย

## โจทย์
"ให้สร้าง agent ที่คุยจบตั้งแต่รอบ PM และ agent สามารถจบงานด้วยตัวเอง"

## อ่านก่อน (ไม่สรุปซ้ำที่นี่)
- Design ที่เลือก: `docs/superpowers/specs/2026-11-29-auto-mode-design.md` (**ยังไม่ commit**, ยังไม่มีผลทดลองอยู่ในนั้น)
- งานที่ merge แล้ว: `git log --oneline 2254996..main` (Jira RTRPMS, วินัย worker, `team-planning`, ชื่อ bot)
- Jira: `docs/superpowers/specs/2026-11-29-jira-read-rtrpms-design.md` และ plan ชื่อเดียวกันใน `plans/`
- skill ของ Planning: `skills/skills/team-planning/SKILL.md` ; ชื่อ bot: `src/bot-names.ts`

## สถานะ git
- อยู่บน `feat/auto-mode` (แตกจาก `main` ที่ `688e80f`) ยังไม่มีโค้ดของโหมด auto
- `main` ในเครื่องนำ `origin/main` 8 commits **ยังไม่ push** ผู้ใช้ยังไม่ได้สั่ง push
- `package-lock.json` modified จาก `npm install` (แค่ flag `peer`) **ห้ามรวมใน commit** ถ้าผู้ใช้ไม่สั่ง
- ตรวจล่าสุดบน `main` `688e80f`: เทสต์ 1,496/1,496 และ typecheck ผ่าน
- `HANDOFF.md` ที่ราก repo เป็นไฟล์เก่าคนละเรื่อง

## การตัดสินใจของผู้ใช้
- แนวทาง B: โหมด auto บน orchestrator เดิม ไม่เขียนใหม่
- ตกลง test case กับ PM-Ben ตั้งแต่แรก ผ่านครบ = สำเร็จ (ความคิดของผู้ใช้)
- ลดรูปเป็น "ข้อสอบชุดเดียว" และทดลองจริงก่อนเขียนโค้ด
- Jira อ่านอย่างเดียว เฉพาะ RTRPMS ; ชื่อ: PM-Ben, Planing-Teddy (สะกดตามที่ผู้ใช้พิมพ์ ยังไม่ได้ยืนยันว่าตั้งใจ), Worker-Yim, QA-Nan
- ผู้ใช้ไม่ได้เลือกย้ายโมเดลเป็น 5.5 (เสนอไว้แล้ว ยังค้าง)

## ผลทดลองจริงครั้งที่ 1 (2026-11-29)
โปรเจกต์แยก `C:\work\my\agent-team-trial` (Node, ไม่มี dependency, โจทย์และ test case อยู่ใน `REQUEST.md`, baseline commit `773098a`) job `20261129-220650` ระดับ standard หยุดไว้ที่ DELIVER **จงใจไม่ accept** ทำต่อได้

- ขั้นออกข้อสอบยังไม่มีในระบบ: รันด้วยสคริปต์ชั่วคราวที่เรียก SDK ผ่าน `buildQueryOptions` ของ role `qa` (tools/guard เดิม) + system prompt เฉพาะ + schema ที่คืน command/cases/concerns ได้ไฟล์ `tests/acceptance/exam.test.js`
  sha256 ที่ล็อก: `ffc80f6b5873cec7eaad2576eed9fbd95c896d9b8b0a76e5ab41464ea28240b9`
- ข้อสอบก่อนทำ 2/11 (regression สองข้อ) หลังทำ 11/11 ในรอบแรก hash ไม่เปลี่ยน ; `npm test` ผ่าน ; สุ่มเทียบการปัดเศษ 3,000 ค่าถูกหมด
- 7:32 นาที, SDK ประเมินราว $1.0–1.2 (ไม่แน่ใจว่า `costUsd` ของ session ที่ resume เป็นยอดสะสม ต้องเช็กก่อนทำเพดานงบ)
- **บั๊กที่หลุดทั้งข้อสอบและ QA:** `GET /employees/%/score` ทำให้ process ตายด้วย `URIError` เพราะ `decodeURIComponent` อยู่นอก try/catch (Teddy แนะนำไว้ใน design) ยืนยันใน process ปกติแล้ว ; กรณีเบากว่า: `find` คืน `null`, object หรือ entry เป็น `null`
- รายงานของ QA ผิด: ติดป้าย TC09 เป็น `new`, บอกว่า `npm test` ครอบคลุมข้อสอบ (glob ไม่ถึงโฟลเดอร์), และกล่าวหา worker ว่าสร้างไฟล์ข้อสอบ
- Security ถูกข้าม (`security.trigger` = none) ทั้งที่รับ input ภายนอก
- คำเตือนเสี่ยง `auth` น่าจะมาจากคำใน out of scope ; `shell` ยังไม่ได้หาสาเหตุ
- บาง field ของ design มี `\\n` ซ้อนแสดงเป็นตัวอักษรบนจอ

สมมติฐานที่พบในโค้ด ยังไม่แก้: `isPass` ให้ผ่านแม้ทุก check เป็น `skipped` หรือไม่มี check (`src/domain.ts`) ; Security error ถือว่ารอบนั้นผ่าน (`src/phases/build.ts`) ; จุดถามหลังรอบ PM มี 4 จุด: `phases/design.ts`, `phases/build.ts` (escalate), `phases/deliver.ts`, `quota-gate.ts`

## ขั้นต่อไป (เสนอแล้ว ผู้ใช้ยังไม่ตอบ อย่าเริ่มก่อนได้รับคำตอบ)
1. **ทดลอง "รอบลองพัง" กับ job เดิม**: QA session ใหม่อ่านโค้ดจริงแล้วเขียนเทสต์ที่พยายามทำให้พัง ระบบรันเอง นับเฉพาะที่รันแล้วพังจริงและขัด requirement หรือทำให้ล่ม/ค้าง สูงสุด 2 รอบ
   **ห้ามใบ้บั๊ก `%`** ให้ agent: อย่าใส่ข้อความจากไฟล์นี้ลงใน prompt หรือในโปรเจกต์ทดลอง ไม่งั้นวัดผลไม่ได้
2. Nan หาเจอและ Yim แก้ได้ → เพิ่มผลทดลองและขั้นลองพังลง spec ขออนุมัติ แล้ววางแผนและสร้าง
3. หาไม่เจอ → ลองให้ Security หรือโมเดลที่ต่างจาก Yim ทำขั้นนี้

แก้เล็กที่เสนอคู่กัน: ชนิด `new/regression` อ่านจาก test case ที่ล็อก, บอก Yim/Nan ว่าโฟลเดอร์ข้อสอบเป็นของระบบ, ไม่สแกนความเสี่ยงจากส่วน "ไม่ทำ", กฎ "input ภายนอกต้องไม่ทำให้ process ล่ม" ใน `team-planning` และ QA

## วิธีรัน trial
- headless ตาม `claude-skill/agent-team/SKILL.md` ; skill นั้นห้ามตอบแทนผู้ใช้ ใน trial ครั้งที่ 1 ผู้ใช้ตกลงให้ตอบแทนเฉพาะงานทดลองนี้ ครั้งต่อไปถามใหม่
- ถ้ารันจากใน Claude Code ให้ unset ตัวแปร `CLAUDE*` ใน process ลูกก่อน (ใช้ทำแล้วใน trial เพราะ `agentEnv()` ส่งต่อทั้งหมด รวมตัวแปร token ของ session)
- ใช้โควตา subscription ; ถ้าระบบถามเรื่องโควตาให้ผู้ใช้ตัดสิน
- สคริปต์ชั่วคราวของ trial อยู่ใน scratchpad ของ session เดิม อาจหายไปแล้ว เขียนใหม่ตามคำอธิบายข้างบนได้

## งานค้างอื่น
- อ่าน Jira จริงยังไม่เคยลอง ต้องตั้ง `jira.tokenFile` ใน `agent-team.config.json` (ไฟล์ถูก gitignore) ห้ามเปิด พิมพ์ หรือใส่ path/ค่า token ใน repo
- README: ตัวอย่าง skill ที่ไม่มีจริง (`team:frontend-conventions`, `team:security-checklist`) และจำนวน role บางจุด
- `gen-subtasks` ใน `skills/skills` เป็นรุ่นเก่า เสนอให้เอาออกและใส่ deny ; `review-angular` ให้ QA และ `team:pms-backend` จาก skill `implement-code` ของโปรเจกต์ PMS (ต้องถามก่อนว่าจะเก็บ convention บริษัทใน repo ไหม)
- `npm audit` 12 รายการ, ลบ branch ที่ merge แล้ว, OpenBot: เสนอไว้ ยังไม่ตอบ
- `docs/backlog.md`: path ที่ลงท้ายด้วย `>` และ log rotation

## กติกาการทำงาน
- ผู้ใช้ดู diff ก่อน commit ; commit/merge/push เฉพาะเมื่อสั่ง ; merge ด้วย `--no-ff`
- คอมเมนต์และข้อความผู้ใช้เป็นไทย prompt เป็นอังกฤษ ไม่เพิ่ม dependency เทสต์ไม่เรียก SDK/Jira จริง เขียนเทสต์ก่อน
- ไม่ spawn subagent ถ้าผู้ใช้ไม่ขอ
- heredoc ยาวหรือมี backslash ใน Git Bash เคยพังหลายครั้ง ให้เขียนไฟล์ด้วย Write/Edit
- ชื่อ bot ที่แสดงมีเทสต์ยึดไว้ แก้แล้วต้องปรับเทสต์

## Suggested skills
- `superpowers:brainstorming` ตอนปรับ design จากผลทดลอง
- `superpowers:writing-plans` หลัง spec ได้รับอนุมัติ แล้ว `superpowers:executing-plans` (ผู้ใช้เคยเลือก Native)
- `superpowers:test-driven-development` และ `superpowers:verification-before-completion` ตอนสร้างและก่อนบอกว่าเสร็จ
- `superpowers:systematic-debugging` หรือ `debug-mantra` เมื่อ trial ล้ม
- `superpowers:finishing-a-development-branch` ตอน merge
- `claude-api` ก่อนแก้เรื่องโมเดล/effort
- `read-jira` เฉพาะเมื่อผู้ใช้ขออ่านการ์ด RTRPMS
