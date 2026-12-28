/** Finds earlier defects like this one, by shared words, components and requirement. No AI. */
import type { Defect } from '@/db/types';

export interface SimilarDefect {
  defect: Defect;
  /** 0 to 1 */
  score: number;
  why: string;
}

const STOP = new Set('the and for with from that this when then not but was are has have does into onto after before user screen page error issue defect bug wrong fails failed failing'.split(' '));
const tokens = (d: Pick<Defect, 'title' | 'description'>) => {
  const count = new Map<string, number>();
  const add = (text: string, weight: number) => {
    for (const w of text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []) if (!STOP.has(w)) count.set(w, (count.get(w) ?? 0) + weight);
  };
  add(d.title, 2);
  add(d.description, 1);
  return count;
};

export function similarDefects(target: Defect, all: Defect[], limit = 3): SimilarDefect[] {
  const others = all.filter((d) => d.id !== target.id);
  if (!others.length) return [];
  const docs = [target, ...others].map(tokens);
  const seenIn = new Map<string, number>();
  for (const doc of docs) for (const w of doc.keys()) seenIn.set(w, (seenIn.get(w) ?? 0) + 1);
  // Words found in most defects say little about what makes two of them alike.
  const vector = (doc: Map<string, number>) => new Map([...doc].map(([w, n]) => [w, n * Math.log(1 + docs.length / seenIn.get(w)!)]));
  const norm = (v: Map<string, number>) => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)) || 1;
  const base = vector(docs[0]);
  const baseNorm = norm(base);

  return others
    .map((defect, i): SimilarDefect => {
      const v = vector(docs[i + 1]);
      let dot = 0;
      for (const [w, x] of base) dot += x * (v.get(w) ?? 0);
      const text = dot / (baseNorm * norm(v));
      const components = defect.technicalComponentIds.filter((id) => target.technicalComponentIds.includes(id)).length;
      const sameRequirement = !!target.requirementId && target.requirementId === defect.requirementId;
      const why = [text >= 0.2 ? 'similar wording' : '', components ? 'same component' : '', sameRequirement ? 'same requirement' : ''].filter(Boolean).join(', ');
      return { defect, score: Math.min(1, text + (components ? 0.25 : 0) + (sameRequirement ? 0.15 : 0)), why };
    })
    .filter((s) => s.score >= 0.25 && s.why)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
