import { describe, expect, it } from 'vitest';
import { makePack, readPack, type AppPack } from '@/lib/appPack';

const pack = makePack({
  application: { id: 'a', name: 'ERP', businessOwner: 'Asha', technicalOwner: 'Ravi', criticalTier: 'tier-1', technicalStack: ['SQL'], tags: [] },
  modules: [{ id: 'm', name: 'AP', owner: 'Asha', applicationId: 'a' }], screens: [{ id: 's', name: 'Invoice', moduleId: 'm', relatedScreenIds: ['gone'], businessOwner: 'Asha' }],
  functionalities: [{ id: 'f', name: 'Approve', screenId: 's', moduleId: 'm' }], technicalComponents: [{ id: 'c', name: 'INV', kind: 'table', functionalityIds: ['f', 'elsewhere'], screenIds: ['s'] }],
} as unknown as Omit<AppPack, 'format' | 'version'>);

describe('application blueprint', () => {
  it('leaves people out', () => expect(JSON.stringify(pack)).not.toMatch(/Asha|Ravi/));
  it('gives new ids, keeps links inside the file and drops links that lead out of it', () => {
    let n = 0;
    const out = readPack(JSON.parse(JSON.stringify(pack)), () => `new${n++}`, 'now');
    expect(out.screens[0].moduleId).toBe(out.modules[0].id);
    expect(out.functionalities[0].screenId).toBe(out.screens[0].id);
    expect(out.technicalComponents[0].functionalityIds).toEqual([out.functionalities[0].id]);
    expect(out.screens[0].relatedScreenIds).toEqual([]);
    expect(out.functionalities[0].exceptions.business).toEqual([]);
    expect(new Set([out.application.id, out.modules[0].id, out.screens[0].id]).size).toBe(3);
    expect(out.application.id.startsWith('new')).toBe(true);
  });
  it('refuses other files', () => {
    expect(() => readPack({ format: 'eih-backup' }, () => 'x', 'now')).toThrow(/not an application blueprint/);
    expect(() => readPack(null, () => 'x', 'now')).toThrow();
  });
});
