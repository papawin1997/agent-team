import { BOT_NAME } from './bot-names';
import type { Deps, UserIO } from './deps';
import { rethrowQuotaStop } from './errors';
import type { PmTurn } from './schemas';
import type { State } from './state';

export async function askNonEmpty(io: UserIO, prompt: string): Promise<string> {
  for (;;) {
    const answer = (await io.ask(prompt)).trim();
    if (answer !== '') return answer;
    io.say('กรุณาพิมพ์ข้อความ (ห้ามเว้นว่าง)', 'warn');
  }
}

export async function confirmYesNo(io: UserIO, question: string): Promise<boolean> {
  for (;;) {
    const answer = (await io.ask(question)).trim().toLowerCase();
    if (answer === 'y' || answer === 'yes') return true;
    if (answer === 'n' || answer === 'no') return false;
    io.say('กรุณาตอบ y หรือ n', 'warn');
  }
}

export async function decide<T extends string>(
  deps: Deps,
  state: State,
  prompt: string,
  options: readonly T[],
  onTurn?: (turn: PmTurn) => void,
): Promise<T> {
  const { runner, io, store } = deps;
  for (;;) {
    const result = await io.chooseOrText(prompt, options);
    if (typeof result === 'string') return result;
    if (result.text.trim() === '') continue;
    const context = `[ระหว่างรอการตัดสินใจ: "${prompt}" ตัวเลือกที่มี: ${options.join(', ')}]\n\n${result.text}`;
    let turn: PmTurn;
    try {
      const response = await runner.pmTurn({ sessionId: state.pmSessionId, prompt: context });
      turn = response.turn;
      state.pmSessionId = response.sessionId;
    } catch (e) {
      rethrowQuotaStop(e);
      io.say(`\n[${BOT_NAME.pm}] ถาม ${BOT_NAME.pm} ไม่สำเร็จ (${e instanceof Error ? e.message : String(e)}) — ลองถามใหม่หรือเลือกตัวเลือกได้เลย\n`, 'error');
      continue;
    }
    io.say(turn.message, 'pm');
    onTurn?.(turn);
    try {
      await store.save(state);
    } catch (e) {
      io.say(`\n[${BOT_NAME.pm}] บันทึกสถานะไม่สำเร็จ (${e instanceof Error ? e.message : String(e)}) — คำตอบข้างบนยังใช้ได้ แต่อาจไม่ถูกบันทึกลงดิสก์\n`, 'error');
    }
  }
}
