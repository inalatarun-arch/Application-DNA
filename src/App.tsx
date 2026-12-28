import React from 'react';
import { Route, Routes } from 'react-router-dom';
import AppShell from '@/components/layout/AppShell';
import { migrateLegacyDelivery } from '@/db/deliveryMigration';

// Each page loads when it is first opened, so the app itself starts quickly.
const DashboardPage = React.lazy(() => import('@/pages/DashboardPage'));
const SettingsPage = React.lazy(() => import('@/pages/SettingsPage'));
const ApplicationsPage = React.lazy(() => import('@/pages/applications/ApplicationsPage'));
const CatalogSearchPage = React.lazy(() => import('@/pages/applications/CatalogSearchPage'));
const ApplicationWorkspace = React.lazy(() => import('@/pages/applications/ApplicationWorkspace'));
const ApplicationOverview = React.lazy(() => import('@/pages/applications/ApplicationOverview'));
const ModuleDetailPage = React.lazy(() => import('@/pages/applications/ModuleDetailPage'));
const ScreenWorkspace = React.lazy(() => import('@/pages/applications/ScreenWorkspace'));
const TechnicalRegistryPage = React.lazy(() => import('@/pages/applications/TechnicalRegistryPage'));
const TechnicalComponentPage = React.lazy(() => import('@/pages/applications/TechnicalComponentPage'));
const KnowledgeGraphPage = React.lazy(() => import('@/pages/graph/KnowledgeGraphPage'));
const ProcessFlowsPage = React.lazy(() => import('@/pages/graph/ProcessFlowsPage'));
const ProjectsPage = React.lazy(() => import('@/pages/projects/ProjectsPage'));
const ProjectWorkspace = React.lazy(() => import('@/pages/projects/ProjectWorkspace'));
const TestingPage = React.lazy(() => import('@/pages/TestingPage'));
const AssistantPage = React.lazy(() => import('@/pages/AssistantPage'));
const InsightsPage = React.lazy(() => import('@/pages/InsightsPage'));
const HistoryPage = React.lazy(() => import('@/pages/HistoryPage'));
const StudioPage = React.lazy(() => import('@/pages/studio/StudioPage'));
const TemplatesPage = React.lazy(() => import('@/pages/templates/TemplatesPage'));
const TemplateEditorPage = React.lazy(() => import('@/pages/templates/TemplateEditorPage'));
const ConnectionsPage = React.lazy(() => import('@/pages/connections/ConnectionsPage'));
const TeamPage = React.lazy(() => import('@/pages/team/TeamPage'));
const TimeSavedPage = React.lazy(() => import('@/pages/TimeSavedPage'));

export default function App() {
  React.useEffect(() => { void migrateLegacyDelivery(); }, []);
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="applications">
          <Route index element={<ApplicationsPage />} />
          <Route path="catalog" element={<CatalogSearchPage />} />
          <Route path=":appId" element={<ApplicationWorkspace />}>
            <Route index element={<ApplicationOverview />} />
            <Route path="modules/:moduleId" element={<ModuleDetailPage />} />
            <Route path="screens/:screenId" element={<ScreenWorkspace />} />
            <Route path="technical" element={<TechnicalRegistryPage />} />
            <Route path="technical/:componentId" element={<TechnicalComponentPage />} />
          </Route>
        </Route>
        <Route path="knowledge-graph">
          <Route index element={<KnowledgeGraphPage />} />
          <Route path="flows" element={<ProcessFlowsPage />} />
        </Route>
        <Route path="projects">
          <Route index element={<ProjectsPage />} />
          <Route path=":projectId" element={<ProjectWorkspace />} />
        </Route>
        <Route path="studio" element={<StudioPage />} />
        <Route path="templates" element={<TemplatesPage />} />
        <Route path="templates/:templateId" element={<TemplateEditorPage />} />
        <Route path="testing" element={<TestingPage />} />
        <Route path="assistant" element={<AssistantPage />} />
        <Route path="alerts" element={<InsightsPage />} />
        <Route path="time" element={<TimeSavedPage />} />
        <Route path="connections" element={<ConnectionsPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="*"
          element={
            <div className="card">
              <h1 className="text-headline-md">Page not found</h1>
              <p className="mt-1 text-on-surface-variant">Use the sidebar to pick a module.</p>
            </div>
          }
        />
      </Route>
    </Routes>
  );
}
