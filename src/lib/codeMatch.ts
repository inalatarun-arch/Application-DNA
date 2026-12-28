/** Suggests which repository file implements which documented component, by name. */
import type { TechnicalComponent } from '@/db/types';

export interface CodeSuggestion {
  componentId: string;
  path: string;
  /** 0 to 1 */
  score: number;
}

const IGNORED = /(^|\/)(node_modules|dist|build|vendor|target|\.git|coverage|__pycache__)\/|\.(png|jpe?g|gif|svg|ico|lock|map|min\.js|woff2?|ttf|pdf|zip|md|txt)$|(^|\/)(package-lock\.json|yarn\.lock)$/i;
const TEST_FILE = /(\.|_|-)(test|spec)s?\.|(^|\/)(tests?|__tests__)\//i;

const parts = (s: string) =>
  s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !['the', 'src', 'main', 'java', 'com', 'org', 'index'].includes(w));

export function suggestFiles(components: TechnicalComponent[], paths: string[], minimum = 0.6): CodeSuggestion[] {
  const files = paths.filter((p) => !IGNORED.test(p)).map((path) => {
    const name = path.split('/').pop()!.replace(/\.[^.]+$/, '');
    return { path, name: parts(name), folder: new Set(parts(path.split('/').slice(0, -1).join('/'))), squashed: name.toLowerCase().replace(/[^a-z0-9]/g, '') };
  });
  const out: CodeSuggestion[] = [];
  for (const c of components) {
    const want = parts(c.name);
    const squashed = want.join('');
    if (!squashed || squashed.length < 4) continue;
    let best: CodeSuggestion | undefined;
    for (const f of files) {
      let score: number;
      if (f.squashed === squashed) score = 1;
      else {
        const have = new Set(f.name);
        const shared = want.filter((w) => have.has(w)).length;
        const inFolder = want.filter((w) => !have.has(w) && f.folder.has(w)).length;
        score = (shared + inFolder * 0.5) / Math.max(want.length, f.name.length);
        // PKG.update_supplier and pkg.suspend_supplier share most words but are different things.
        if (want.some((w) => !have.has(w) && !f.folder.has(w)) && f.name.some((w) => !want.includes(w))) score -= 0.25;
      }
      if (TEST_FILE.test(f.path)) score -= 0.3;
      if (score >= minimum && (!best || score > best.score || (score === best.score && f.path.length < best.path.length))) best = { componentId: c.id, path: f.path, score };
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => b.score - a.score);
}
