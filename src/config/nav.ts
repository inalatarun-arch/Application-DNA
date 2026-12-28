import {
  Bell,
  Blocks,
  Bot,
  Cable,
  FileText,
  FlaskConical,
  FolderKanban,
  History,
  LayoutDashboard,
  LayoutTemplate,
  Network,
  Settings,
  Timer,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  description: string;
  icon: LucideIcon;
  group: 'main' | 'footer';
  /** Heading shown above this item in the expanded sidebar; items without one continue the previous section. */
  section?: string;
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', description: 'Overview of the workspace', icon: LayoutDashboard, group: 'main', section: 'Workspace' },
  { to: '/applications', label: 'Applications', description: 'Applications, modules, screens and functionalities', icon: Blocks, group: 'main' },
  { to: '/knowledge-graph', label: 'Knowledge Graph', description: 'Relationship map across the repository', icon: Network, group: 'main' },
  { to: '/projects', label: 'Projects & Delivery', description: 'Projects, transcripts, requirements and approvals', icon: FolderKanban, group: 'main', section: 'Delivery' },
  { to: '/studio', label: 'Document Studio', description: 'Write BRDs, functional and technical designs', icon: FileText, group: 'main' },
  { to: '/templates', label: 'Templates', description: 'Your own document and test case formats', icon: LayoutTemplate, group: 'main' },
  { to: '/testing', label: 'Testing & RTM', description: 'Test cases, traceability and defects', icon: FlaskConical, group: 'main' },
  { to: '/assistant', label: 'Assistant', description: 'Ask questions and draft work, with your approval', icon: Bot, group: 'main', section: 'Assist' },
  { to: '/alerts', label: 'Alerts', description: 'Gaps and risks across your records', icon: Bell, group: 'main' },
  { to: '/time', label: 'Time saved', description: 'How long work takes by hand and with the app', icon: Timer, group: 'main' },
  { to: '/history', label: 'Change history', description: 'What changed, and when', icon: History, group: 'main' },
  { to: '/connections', label: 'Connections', description: 'GitHub, Jira and other tools', icon: Cable, group: 'main', section: 'Share' },
  { to: '/team', label: 'Team', description: 'Sign in, share this workspace, members and roles', icon: Users, group: 'main' },
  { to: '/settings', label: 'Settings', description: 'AI configuration and data management', icon: Settings, group: 'footer' },
];
