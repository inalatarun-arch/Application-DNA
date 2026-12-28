/** Runs around every AI request: applies the monthly limit, renews gateway access, and counts what was used. */
import { db, newId, nowIso } from '@/db/db';
import { getSetting } from '@/db/settings';
import { budgetState, LIMIT_KEY, monthOf, NO_LIMIT, summarise, type AiLimit } from '@/lib/aiBudget';
import { GeminiError } from './aiErrors';

const KEEP_MONTHS = 13;
let renewGateway: () => Promise<void> = async () => undefined;

/** The gateway client registers itself here, so this module does not depend on it. */
export function onBeforeAiCall(fn: () => Promise<void>): void {
  renewGateway = fn;
}

export const getAiLimit = async (): Promise<AiLimit> => ({ ...NO_LIMIT, ...(await getSetting<Partial<AiLimit>>(LIMIT_KEY, {})) });

export async function beforeAiCall(spends = true): Promise<void> {
  if (spends) {
    const limit = await getAiLimit();
    if (limit.monthlyTokens > 0) {
      const used = summarise(await db.aiUsage.where('month').equals(monthOf()).toArray()).total;
      if (budgetState(used, limit) === 'reached') {
        throw new GeminiError('LIMIT', `You have reached your monthly AI limit of ${limit.monthlyTokens.toLocaleString()} tokens. Raise it in Settings, or wait until next month.`);
      }
    }
  }
  await renewGateway();
}

const textLength = (prompt: unknown): number => {
  if (typeof prompt === 'string') return prompt.length;
  if (!Array.isArray(prompt)) return 0;
  return prompt.reduce((n: number, m: { parts?: Array<{ text?: string }> }) => n + (m.parts ?? []).reduce((k, p) => k + (p.text?.length ?? 0), 0), 0);
};

export function recordUsage(
  provider: string, model: string, feature: string | undefined,
  usage: { promptTokens?: number; outputTokens?: number; totalTokens?: number } | undefined,
  prompt: unknown, reply = '',
): void {
  const reported = usage?.promptTokens !== undefined;
  const promptTokens = usage?.promptTokens ?? Math.ceil(textLength(prompt) / 4);
  // Gemini reports thinking tokens only in the total, and they are billed as output.
  const outputTokens = reported ? Math.max(usage?.outputTokens ?? 0, (usage?.totalTokens ?? 0) - promptTokens) : Math.ceil(reply.length / 4);
  const month = monthOf();
  // Counting must never fail the work it counts.
  void (async () => {
    await db.aiUsage.add({ id: newId(), at: nowIso(), month, feature: feature ?? 'other', provider, model, promptTokens, outputTokens, estimated: !reported });
    if (Math.random() < 0.02) await db.aiUsage.where('month').below(monthOf(new Date(new Date().setMonth(new Date().getMonth() - KEEP_MONTHS, 1)))).delete();
  })().catch(() => undefined);
}
