/** An application blueprint: one application's documented knowledge as a file another workspace can import as a starting point. */
import type { Application, AppModule, Functionality, Screen, TechnicalComponent } from '@/db/types';
import { cleanRows } from './sanitizeImport';

export const PACK_FORMAT = 'application-dna-blueprint';

export interface AppPack {
  format: typeof PACK_FORMAT;
  version: 1;
  application: Application;
  modules: AppModule[];
  screens: Screen[];
  functionalities: Functionality[];
  technicalComponents: TechnicalComponent[];
}

/** People's names stay behind: a blueprint describes the system, not who runs it here. */
export function makePack(p: Omit<AppPack, 'format' | 'version'>): AppPack {
  return {
    format: PACK_FORMAT, version: 1,
    application: { ...p.application, businessOwner: '', technicalOwner: '' },
    modules: p.modules.map((m) => ({ ...m, owner: '' })),
    screens: p.screens.map((s) => ({ ...s, businessOwner: '', functionalOwner: '' })),
    functionalities: p.functionalities, technicalComponents: p.technicalComponents,
  };
}

const KEYS = ['modules', 'screens', 'functionalities', 'technicalComponents'] as const;
const SHAPE: Record<(typeof KEYS)[number], { strings: string[]; lists: string[] }> = {
  modules: { strings: ['description', 'owner'], lists: [] },
  screens: { strings: ['purpose', 'description', 'businessProcess', 'businessOwner', 'functionalOwner', 'navigationPath', 'approvalLogic'], lists: ['fieldDescriptions', 'uiElements', 'validationRules', 'workflowSteps', 'exceptionHandling', 'upstreamSystems', 'downstreamSystems', 'relatedScreenIds'] },
  functionalities: { strings: ['description', 'businessPurpose', 'processFlow'], lists: ['userRoles', 'triggers', 'inputs', 'outputs', 'relatedFunctionalityIds', 'upstreamSystems', 'downstreamSystems'] },
  technicalComponents: { strings: ['description', 'definition'], lists: ['functionalityIds', 'screenIds', 'relatedComponentIds', 'columns'] },
};

/** Reads a blueprint file and gives every record a new id, keeping the links between them. */
export function readPack(raw: unknown, newId: () => string, at: string): AppPack {
  const p = raw as Partial<AppPack> | null;
  if (typeof p !== 'object' || p === null || p.format !== PACK_FORMAT) throw new Error('That is not an application blueprint file.');
  const [application] = cleanRows('application', [p.application], 'id') as unknown as Application[];
  const tables = Object.fromEntries(KEYS.map((k) => [k, cleanRows(k, Array.isArray(p[k]) ? p[k]! : [], 'id')])) as Record<(typeof KEYS)[number], Array<Record<string, unknown>>>;
  const ids = new Map<string, string>([[application.id, newId()]]);
  for (const k of KEYS) for (const r of tables[k]) ids.set(String(r.id), newId());

  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const link = (v: unknown) => (typeof v === 'string' ? ids.get(v) : undefined);
  const links = (v: unknown) => strings(v).flatMap((x) => ids.get(x) ?? []);
  const row = (k: (typeof KEYS)[number], r: Record<string, unknown>) => {
    const out: Record<string, unknown> = { ...r, id: ids.get(String(r.id)), createdAt: at, updatedAt: at, applicationId: ids.get(application.id), name: text(r.name) || 'Untitled' };
    // Files can be edited by hand, so anything a screen relies on is given a safe value.
    for (const s of SHAPE[k].strings) out[s] = text(r[s]);
    for (const l of SHAPE[k].lists) out[l] = /Ids$/.test(l) ? links(r[l]) : Array.isArray(r[l]) ? r[l] : [];
    if (k !== 'modules') out.moduleId = link(r.moduleId);
    if (k === 'functionalities') {
      const e = (typeof r.exceptions === 'object' && r.exceptions ? r.exceptions : {}) as Record<string, unknown>;
      out.screenId = link(r.screenId);
      out.exceptions = { validation: strings(e.validation), error: strings(e.error), business: strings(e.business), system: strings(e.system) };
    }
    if (k === 'technicalComponents') {
      out.kind = text(r.kind) || 'service';
      out.metadata = typeof r.metadata === 'object' && r.metadata && !Array.isArray(r.metadata) ? r.metadata : {};
      delete out.moduleId;
    }
    return out;
  };
  return {
    format: PACK_FORMAT, version: 1,
    application: {
      id: ids.get(application.id)!, createdAt: at, updatedAt: at, name: text(application.name) || 'Imported application', vendor: text(application.vendor), domain: text(application.domain),
      technicalStack: strings(application.technicalStack), criticalTier: (['tier-1', 'tier-2', 'tier-3', 'tier-4'] as const).find((t) => t === application.criticalTier) ?? 'tier-3',
      description: text(application.description), businessOwner: '', technicalOwner: '', tags: strings(application.tags),
    },
    ...(Object.fromEntries(KEYS.map((k) => [k, tables[k].map((r) => row(k, r))])) as unknown as Pick<AppPack, (typeof KEYS)[number]>),
  };
}
