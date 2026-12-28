import { useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/Tabs';
import TabPanel from '@/components/ui/TabPanel';
import GitHubPanel from './GitHubPanel';
import ToolsPanel from './ToolsPanel';

type Tab = 'github' | 'tools';

export default function ConnectionsPage() {
  const [params, setParams] = useSearchParams();
  const ref = useRef<HTMLDivElement>(null);
  const tab: Tab = params.get('tab') === 'tools' ? 'tools' : 'github';
  return (
    <div ref={ref} className="space-y-6">
      <PageHeader title="Connections" description="Link this workspace to the tools your delivery already runs on." />
      <Tabs<Tab> label="Connections" active={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} tabs={[{ id: 'github', label: 'GitHub' }, { id: 'tools', label: 'Company tools' }]} />
      <TabPanel id={tab}>{tab === 'github' ? <GitHubPanel /> : <ToolsPanel />}</TabPanel>
    </div>
  );
}
