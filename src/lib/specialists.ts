/** Picks which specialist should answer. Word based, so it costs nothing and is predictable. */
import type { AssistantMode } from '@/prompts';

type BuiltIn = Exclude<AssistantMode, 'auto'>;

const SIGNALS: Record<Exclude<BuiltIn, 'general'>, Array<[RegExp, number]>> = {
  tester: [[/\btest(s|ing|ed|er|able)?\b/g, 3], [/\b(qa|uat|sit|regression|coverage|scenario|boundary|negative case|edge case)s?\b/g, 3], [/\b(verify|validate|reproduce)\b/g, 1], [/\b(defect|bug)s?\b/g, 1]],
  developer: [[/\b(code|api|endpoint|database|table|column|sql|schema|query|service|integration|component|repo|repository|commit|deploy|stack trace|exception)s?\b/g, 2], [/\b(root cause|refactor|implement|debug|technical)\b/g, 3], [/\b(defect|bug)s?\b/g, 1]],
  analyst: [[/\b(requirement|user stor(y|ies)|acceptance criteri(a|on)|business rule|process|stakeholder|frd|brd|scope|gap)s?\b/g, 3], [/\b(as a|so that|rule|policy|workflow|approval)\b/g, 1], [/\bimpact\b/g, 2], [/\bchange request\b/g, 2]],
  delivery: [[/\b(status|progress|blocker|risk|timeline|deadline|milestone|release|go.?live|sprint|plan|priorit(y|ise|ize)|report)s?\b/g, 2], [/\b(fix first|next steps?|on track|behind|ready to release)\b/g, 3], [/\bwhat should (i|we)\b/g, 2]],
};

export function pickSpecialist(question: string): BuiltIn {
  const q = question.toLowerCase();
  let best: BuiltIn = 'general';
  let top = 1; // a single weak hint is not enough to leave the general view
  for (const [mode, signals] of Object.entries(SIGNALS) as Array<[BuiltIn, Array<[RegExp, number]>]>) {
    const score = signals.reduce((sum, [re, weight]) => sum + (q.match(re)?.length ?? 0) * weight, 0);
    if (score > top) {
      best = mode;
      top = score;
    }
  }
  return best;
}
