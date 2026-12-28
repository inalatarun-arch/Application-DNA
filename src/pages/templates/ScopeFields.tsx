import type { TemplateScope } from '@/db/types';
import { SCOPES, SCOPE_LABEL } from '@/lib/templates/model';
import type { TemplateData } from './useTemplateData';

interface Props { id: string; scope: TemplateScope; scopeId: string; data: TemplateData; disabled?: boolean; onChange: (scope: TemplateScope, scopeId: string) => void }

/** Who the template is for: everyone, one team or one application. */
export default function ScopeFields({ id, scope, scopeId, data, disabled, onChange }: Props) {
  const list = scope === 'team' ? data.teams : data.applications;
  return (
    <>
      <div>
        <label htmlFor={`${id}-scope`} className="field-label">Used by</label>
        <select id={`${id}-scope`} className="input" disabled={disabled} value={scope} onChange={(e) => onChange(e.target.value as TemplateScope, '')}>{SCOPES.map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}</select>
      </div>
      {scope !== 'organisation' && (
        <div>
          <label htmlFor={`${id}-place`} className="field-label">{scope === 'team' ? 'Team' : 'Application'}</label>
          <select id={`${id}-place`} className="input" disabled={disabled || !list?.length} value={scopeId} onChange={(e) => onChange(scope, e.target.value)}>
            <option value="">Choose {scope === 'team' ? 'a team' : 'an application'}</option>
            {list?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          {!list?.length && <p className="field-hint">{scope === 'team' ? 'Add a team first, in the Teams tab of Templates.' : 'Document an application first.'}</p>}
        </div>
      )}
    </>
  );
}
