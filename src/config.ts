import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { type Level, LevelSchema } from './schemas';

export type RoleName = 'pm' | 'planning' | 'frontend' | 'backend' | 'qa' | 'security' | 'advisor';
export const ROLE_NAMES: readonly RoleName[] = ['pm', 'planning', 'frontend', 'backend', 'qa', 'security', 'advisor'];

export interface RoleConfig {
  model: string;
  /** โมเดลต่อระดับงาน ไม่มี key ของระดับนั้น = ใช้ model (level undefined ถือเป็น full) */
  modelByLevel?: Partial<Record<Level, string>>;
  maxTurns: number;
  maxBudgetUsd: number;
  tools: string[];
  allowedTools: string[];
  skills: string[];
}

/** เลือกโมเดลของ role ตามระดับงาน — state เก่าที่ไม่มี level ถือเป็น full */
export function resolveModel(role: RoleConfig, level: Level | undefined): string {
  return role.modelByLevel?.[level ?? 'full'] ?? role.model;
}

/** ส่วนที่ 2: อ่านการ์ด Jira (โค้ดดึงเอง agent ไม่เห็น token) */
export interface JiraConfig {
  /** host ของ Jira Cloud ไม่มี https:// */
  site: string;
  /** project ที่อนุญาตให้ดึง (ทั้ง key เปล่าและ URL) — project อื่นไม่แตะเลย */
  projects: string[];
  /** custom field ที่เป็น "Key details" (Background Story + Acceptance Criteria) */
  keyDetailsFields: string[];
  /** ไฟล์ email + API token (อยู่นอก repo) ไม่ตั้งหรือไม่มีไฟล์ = ใช้ env JIRA_EMAIL / JIRA_TOKEN */
  tokenFile?: string;
}

export interface TeamConfig {
  maxQaRounds: number;
  extraRoundsOnContinue: number;
  quickMaxQaRounds: number;
  /** โหมด headless: รอคำตอบนานสุดกี่นาทีก่อนจบงาน (resume ต่อได้) กัน process ค้างถ้าไม่มีใครตอบ */
  headlessIdleMinutes: number;
  jira: JiraConfig;
  roles: Record<RoleName, RoleConfig>;
}

export const TEAM_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SKILLS_PLUGIN_DIR = path.join(TEAM_ROOT, 'skills');

export const TEST_PATH_PATTERNS: readonly RegExp[] = [
  /(^|\/)(tests?|__tests__|spec)\//,
  /\.(test|spec)\.[cm]?[jt]sx?$/,
  /(^|\/)test_[^/]+\.py$/,
  /_test\.(py|go)$/,
];

const READ_TOOLS = ['Read', 'Glob', 'Grep'];
const WORK_TOOLS = [...READ_TOOLS, 'Edit', 'Write', 'Bash'];
const BASH_ALLOW = [
  'Bash(npm *)',
  'Bash(npx *)',
  'Bash(pnpm *)',
  'Bash(yarn *)',
  'Bash(node *)',
  'Bash(python *)',
  'Bash(pytest *)',
  'Bash(pip *)',
  'Bash(go *)',
  'Bash(docker compose *)',
  'Bash(docker ps)',
  'Bash(docker ps *)',
  'Bash(docker logs *)',
];
const GIT_READ_ONLY = ['status', 'diff', 'log', 'show', 'ls-files', 'rev-parse', 'blame'];
const GIT_ALLOW = GIT_READ_ONLY.flatMap((sub) => [`Bash(git ${sub})`, `Bash(git ${sub} *)`]);
const WORK_ALLOWED = [...READ_TOOLS, 'Edit', 'Write', ...BASH_ALLOW, ...GIT_ALLOW];

const SONNET = 'claude-sonnet-5';
const OPUS = 'claude-opus-5';

export const DEFAULT_CONFIG: TeamConfig = {
  maxQaRounds: 5,
  extraRoundsOnContinue: 5,
  quickMaxQaRounds: 2,
  headlessIdleMinutes: 120,
  jira: {
    site: 'digital-and-technology.atlassian.net',
    projects: ['RTRPMS'],
    keyDetailsFields: ['customfield_10119', 'customfield_10121'],
  },
  roles: {
    pm: { model: SONNET, maxTurns: 20, maxBudgetUsd: 2, tools: READ_TOOLS, allowedTools: READ_TOOLS, skills: [] },
    planning: {
      model: OPUS,
      modelByLevel: { standard: SONNET },
      maxTurns: 40,
      maxBudgetUsd: 5,
      tools: READ_TOOLS,
      allowedTools: READ_TOOLS,
      skills: [],
    },
    frontend: { model: SONNET, maxTurns: 80, maxBudgetUsd: 5, tools: WORK_TOOLS, allowedTools: WORK_ALLOWED, skills: [] },
    backend: { model: SONNET, maxTurns: 80, maxBudgetUsd: 5, tools: WORK_TOOLS, allowedTools: WORK_ALLOWED, skills: [] },
    qa: { model: SONNET, maxTurns: 60, maxBudgetUsd: 4, tools: WORK_TOOLS, allowedTools: WORK_ALLOWED, skills: [] },
    security: { model: SONNET, maxTurns: 60, maxBudgetUsd: 4, tools: READ_TOOLS, allowedTools: READ_TOOLS, skills: [] },
    // agent-team ask: ปรึกษาเรื่องโค้ด อ่านอย่างเดียว maxTurns นับต่อหนึ่งข้อความที่ถาม
    advisor: { model: SONNET, maxTurns: 40, maxBudgetUsd: 2, tools: READ_TOOLS, allowedTools: READ_TOOLS, skills: [] },
  },
};

const roleOverrideShape = {
  model: z.string().optional(),
  maxTurns: z.number().int().positive().optional(),
  maxBudgetUsd: z.number().positive().optional(),
  skills: z.array(z.string()).optional(),
};

// PM และ advisor ไม่ผูกกับระดับงาน (PM ทำงานก่อนรู้ระดับ, advisor ไม่มีงาน) จึงไม่รับ modelByLevel
const PmOverrideSchema = z.object(roleOverrideShape).strict();

const RoleOverrideSchema = z
  .object({
    ...roleOverrideShape,
    modelByLevel: z.partialRecord(LevelSchema, z.string()).optional(),
  })
  .strict();

const ConfigOverrideSchema = z
  .object({
    maxQaRounds: z.number().int().positive().optional(),
    extraRoundsOnContinue: z.number().int().positive().optional(),
    quickMaxQaRounds: z.number().int().positive().optional(),
    headlessIdleMinutes: z.number().int().positive().optional(),
    jira: z
      .object({
        site: z.string().min(1).optional(),
        projects: z
          .array(z.string().regex(/^[A-Z][A-Z0-9]+$/))
          .min(1)
          .optional(),
        keyDetailsFields: z.array(z.string().min(1)).optional(),
        tokenFile: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    roles: z
      .object({
        pm: PmOverrideSchema.optional(),
        planning: RoleOverrideSchema.optional(),
        frontend: RoleOverrideSchema.optional(),
        backend: RoleOverrideSchema.optional(),
        qa: RoleOverrideSchema.optional(),
        security: RoleOverrideSchema.optional(),
        // advisor ไม่มีระดับงาน จึงใช้ schema แบบ pm
        advisor: PmOverrideSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export function mergeConfig(base: TeamConfig, override: unknown): TeamConfig {
  const parsed = ConfigOverrideSchema.parse(override);
  const roles = { ...base.roles };
  for (const name of ROLE_NAMES) {
    const patch = parsed.roles?.[name];
    if (!patch) continue;
    const defined = Object.fromEntries(
      Object.entries(patch).filter(([key, value]) => value !== undefined && key !== 'modelByLevel'),
    );
    const next: RoleConfig = { ...roles[name], ...defined };
    // 'in' ใช้ narrow type ของ patch: schema ของ pm ไม่มี modelByLevel
    const levelPatch = 'modelByLevel' in patch ? patch.modelByLevel : undefined;
    if (levelPatch) {
      // merge รายระดับ: override แค่ full แล้วค่า default ของ standard ยังอยู่
      next.modelByLevel = { ...roles[name].modelByLevel, ...levelPatch };
    } else if (defined.model !== undefined) {
      // ตั้ง model อย่างเดียว = ใช้กับทุกระดับ จึงทิ้ง modelByLevel ที่สืบมา
      delete next.modelByLevel;
    }
    roles[name] = next;
  }
  return {
    maxQaRounds: parsed.maxQaRounds ?? base.maxQaRounds,
    extraRoundsOnContinue: parsed.extraRoundsOnContinue ?? base.extraRoundsOnContinue,
    quickMaxQaRounds: parsed.quickMaxQaRounds ?? base.quickMaxQaRounds,
    headlessIdleMinutes: parsed.headlessIdleMinutes ?? base.headlessIdleMinutes,
    jira: {
      ...base.jira,
      ...Object.fromEntries(Object.entries(parsed.jira ?? {}).filter(([, value]) => value !== undefined)),
    },
    roles,
  };
}

/** ชื่อ skill ต้องเป็น team:<ชื่อ> และมี skills/skills/<ชื่อ>/SKILL.md — กันพิมพ์ผิดแล้ว agent ไม่ได้ skill แบบเงียบ ๆ */
export function checkSkillNames(config: TeamConfig, pluginDir: string): void {
  const dir = path.join(pluginDir, 'skills');
  const available = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((n) => fs.existsSync(path.join(dir, n, 'SKILL.md')))
        .sort()
    : [];
  const bad: string[] = [];
  for (const role of ROLE_NAMES) {
    for (const skill of config.roles[role].skills) {
      const name = skill.startsWith('team:') ? skill.slice('team:'.length) : '';
      if (!available.includes(name)) bad.push(`${role}: ${skill}`);
    }
  }
  if (bad.length === 0) return;
  const list =
    available.length > 0 ? available.map((n) => `team:${n}`).join(', ') : '(ยังไม่มี — รัน npm run sync-skills)';
  throw new Error(`agent-team.config.json เปิด skill ที่ไม่มี: ${bad.join(', ')}\nskill ที่มี: ${list}`);
}

export function loadConfig(
  file: string = path.join(TEAM_ROOT, 'agent-team.config.json'),
  pluginDir: string = SKILLS_PLUGIN_DIR,
): TeamConfig {
  if (!fs.existsSync(file)) return DEFAULT_CONFIG;
  const config = mergeConfig(DEFAULT_CONFIG, JSON.parse(fs.readFileSync(file, 'utf8')));
  checkSkillNames(config, pluginDir);
  return config;
}
