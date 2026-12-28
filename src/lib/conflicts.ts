/** Finds pairs of rules that disagree: the same subject with a different number, or "must" against "must not". No AI. */
import type { Functionality, Requirement } from '@/db/types';

export interface RuleStatement {
  recordId: string;
  recordLabel: string;
  to: string;
  /** Only statements in the same group are compared. */
  group: string;
  text: string;
}

export interface RuleConflict {
  a: RuleStatement;
  b: RuleStatement;
  reason: string;
}

const STOP = new Set('the a an and or of to in on for with by is are be been was were it its this that these those as at from into than then when if any all each every per via must shall should will may can cannot not no never only also has have had do does user users system application'.split(' '));
const SAME_SUBJECT = 0.6;
const MAX_STATEMENTS = 600;

/** Word endings are trimmed so "approvals", "approved" and "approve" count as one subject. */
const stem = (w: string) => (w.length > 4 ? w.replace(/(ations?|ings?|ments?|als?|ers?|ed|es|s|e)$/, '') : w);

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const UNIT = /(%|percent|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|characters?|chars?|digits?|mb|kb|gb|usd|inr|eur|gbp|dollars?|rupees?|attempts?|times?|approvers?|approvals?|levels?|records?|items?)/;

interface Quantity {
  value: number;
  unit: string;
}

const unitOf = (raw: string) => {
  const u = raw.toLowerCase();
  if (u === '%' || u === 'percent') return '%';
  if (/^sec/.test(u)) return 'second';
  if (/^min/.test(u)) return 'minute';
  if (/^(hour|hr)/.test(u)) return 'hour';
  if (/^char/.test(u)) return 'character';
  if (/^(usd|dollar)/.test(u)) return 'usd';
  if (/^(inr|rupee)/.test(u)) return 'inr';
  return u.replace(/s$/, '');
};

export function quantities(text: string): Quantity[] {
  const out: Quantity[] = [];
  const t = text.toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => String(NUMBER_WORDS[w]));
  const re = new RegExp(`([$€£₹])?\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k|m|lakhs?|crores?)?\\b\\s*-?\\s*${UNIT.source}?(?![a-z])`, 'g');
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const scale = m[3]?.startsWith('k') ? 1e3 : m[3]?.startsWith('m') ? 1e6 : m[3]?.startsWith('lakh') ? 1e5 : m[3]?.startsWith('crore') ? 1e7 : 1;
    const currency = m[1] ? { $: 'usd', '€': 'eur', '£': 'gbp', '₹': 'inr' }[m[1]] : '';
    out.push({ value: Number(m[2].replace(/,/g, '')) * scale, unit: currency || (m[4] ? unitOf(m[4]) : '') });
  }
  return out;
}

const subject = (text: string) =>
  new Set((text.toLowerCase().replace(/\d[\d,.]*/g, ' ').match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w) && !UNIT.test(w) && !(w in NUMBER_WORDS)).map(stem));

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size < 2 || b.size < 2) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / Math.min(a.size, b.size) >= 0.75 ? both / (a.size + b.size - both) + 0.15 : both / (a.size + b.size - both);
}

const FORBIDS = /\b(must not|shall not|should not|may not|cannot|can't|can not|never|not (?:be )?(?:allowed|permitted|required|possible)|is not|are not|does not|do not|prohibited|forbidden|without (?:approval|review))\b/i;
const REQUIRES = /\b(must|shall|should|may|can|is|are|always|allowed|permitted|required|requires?|needs?)\b/i;

/** Splits a record's text into single rules. */
export function sentences(text: string): string[] {
  return text.split(/(?<=[.;!?])\s+|\n+/).map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim()).filter((s) => s.length >= 12 && s.length <= 400);
}

export function collectStatements(requirements: Requirement[], functionalities: Functionality[]): RuleStatement[] {
  const out: RuleStatement[] = [];
  const projectsOf = new Map<string, Set<string>>();
  for (const r of requirements) {
    if (r.status === 'rejected') continue;
    for (const text of new Set([...sentences(r.title), ...sentences(r.description), ...r.acceptanceCriteria.flatMap(sentences)])) {
      out.push({ recordId: r.id, recordLabel: r.title, to: `/projects/${r.projectId}?tab=requirements`, group: r.projectId, text });
    }
    for (const f of r.functionalityIds) projectsOf.set(f, (projectsOf.get(f) ?? new Set()).add(r.projectId));
  }
  // Documented rules are compared with every project that touches the functionality.
  for (const f of functionalities) {
    for (const project of projectsOf.get(f.id) ?? []) {
      for (const text of new Set([...f.exceptions.business, ...f.exceptions.validation].flatMap(sentences))) {
        out.push({ recordId: f.id, recordLabel: f.name, to: `/applications/${f.applicationId}`, group: project, text });
      }
    }
  }
  return out.slice(0, MAX_STATEMENTS);
}

export function findConflicts(statements: RuleStatement[]): RuleConflict[] {
  const prepared = statements.map((s) => ({ s, words: subject(s.text), numbers: quantities(s.text), forbids: FORBIDS.test(s.text), requires: REQUIRES.test(s.text) }));
  const found: RuleConflict[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const [x, y] = [prepared[i], prepared[j]];
      if (x.s.group !== y.s.group || x.s.recordId === y.s.recordId) continue;
      if (overlap(x.words, y.words) < SAME_SUBJECT) continue;
      const pair = [x.s.recordId, y.s.recordId].sort().join('|');
      if (seen.has(pair)) continue;
      const clash = x.numbers.flatMap((p) => y.numbers.filter((q) => q.unit === p.unit).map((q) => [p, q] as const));
      const agree = clash.some(([p, q]) => p.value === q.value);
      let reason = '';
      if (clash.length && !agree) {
        const [p, q] = clash[0];
        const show = (n: Quantity) => `${n.value.toLocaleString('en-US')}${n.unit === '%' ? '%' : n.unit ? ` ${n.unit}` : ''}`;
        reason = `One says ${show(p)}, the other ${show(q)}`;
      } else if (!clash.length && x.forbids !== y.forbids && (x.forbids ? y.requires : x.requires)) {
        reason = 'One allows or requires what the other rules out';
      }
      if (!reason) continue;
      seen.add(pair);
      found.push({ a: x.s, b: y.s, reason });
    }
  }
  return found;
}
