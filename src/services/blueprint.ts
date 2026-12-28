import { db, newId, nowIso } from '@/db/db';
import { applicationNameExists } from '@/db/catalog';
import { makePack, readPack } from '@/lib/appPack';
import { downloadBlob, slug } from '@/lib/download';

const MAX_FILE = 20 * 1024 * 1024;

export async function exportBlueprint(applicationId: string): Promise<void> {
  const application = await db.applications.get(applicationId);
  if (!application) return;
  const of = { applicationId };
  const [modules, screens, functionalities, technicalComponents] = await Promise.all([db.modules.where(of).toArray(), db.screens.where(of).toArray(), db.functionalities.where(of).toArray(), db.technicalComponents.where(of).toArray()]);
  downloadBlob(new Blob([JSON.stringify(makePack({ application, modules, screens, functionalities, technicalComponents }), null, 2)], { type: 'application/json' }), `${slug(application.name)}-blueprint.json`);
}

/** Adds the application in the file as a new one. Returns its id and name. */
export async function importBlueprint(file: File): Promise<{ id: string; name: string }> {
  if (file.size > MAX_FILE) throw new Error('That file is larger than 20 MB.');
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw new Error('That file is not a blueprint. Choose the .json file made with "Save as blueprint".');
  }
  const pack = readPack(raw, newId, nowIso());
  const base = pack.application.name;
  for (let n = 2; await applicationNameExists(pack.application.name); n++) pack.application.name = `${base} (${n})`;
  await db.transaction('rw', [db.applications, db.modules, db.screens, db.functionalities, db.technicalComponents], async () => {
    await db.applications.add(pack.application);
    await db.modules.bulkAdd(pack.modules);
    await db.screens.bulkAdd(pack.screens);
    await db.functionalities.bulkAdd(pack.functionalities);
    await db.technicalComponents.bulkAdd(pack.technicalComponents);
  });
  return { id: pack.application.id, name: pack.application.name };
}
