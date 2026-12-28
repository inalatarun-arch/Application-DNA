import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { getRules } from '@/db/templates';
import { useTeam } from '@/hooks/useTeam';
import { canManageTeams, canPublish, usable } from '@/lib/templates/model';
import type { OrganizationTemplate, TemplateScope } from '@/db/types';

export function useTemplateData() {
  const { config } = useTeam();
  const role = config.workspace?.role;
  const rows = useLiveQuery(async () => usable(await db.organizationTemplates.toArray()).sort((a, b) => a.name.localeCompare(b.name)), []);
  const teams = useLiveQuery(() => db.teams.orderBy('name').toArray(), []);
  const applications = useLiveQuery(() => db.applications.orderBy('name').toArray(), []);
  const projects = useLiveQuery(() => db.projects.orderBy('name').toArray(), []);
  const rules = useLiveQuery(getRules, []);
  const place = (t: Pick<OrganizationTemplate, 'scope' | 'scopeId'>) =>
    t.scope === 'organisation' ? 'Whole organisation' : t.scope === 'team' ? teams?.find((x) => x.id === t.scopeId)?.name ?? 'Deleted team' : applications?.find((x) => x.id === t.scopeId)?.name ?? 'Deleted application';
  return {
    role, shared: !!config.workspace, rows, teams, applications, projects, rules, place, loaded: !!rows && !!teams && !!applications,
    mayPublish: (scope: TemplateScope) => canPublish(role, scope, rules), mayManage: canManageTeams(role), viewOnly: role === 'viewer',
  };
}
export type TemplateData = ReturnType<typeof useTemplateData>;
