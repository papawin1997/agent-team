import type { RoleName } from './config';

/** ชื่อที่แสดงให้ผู้ใช้เห็น (จอ, headless, log) แก้ชื่อที่นี่ที่เดียว ส่วนรหัส role ใน config/state/schema คงเดิม */
export const BOT_NAME: Readonly<Record<RoleName, string>> = {
  pm: 'PM-Ben',
  planning: 'Planing-Teddy',
  // worker ใช้ชื่อเดียวกัน ต่อท้ายด้วยฝั่งให้รู้ว่าใครทำ task ไหน
  frontend: 'Worker-Yim/frontend',
  backend: 'Worker-Yim/backend',
  qa: 'QA-Nan',
  security: 'Security',
  advisor: 'ADVISOR',
};
