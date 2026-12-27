import {
  Bell,
  Blocks,
  Bot,
  FileText,
  FlaskConical,
  FolderKanban,
  History,
  LayoutDashboard,
  MessageSquareText,
  Network,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { FEATURES } from './features';

export interface NavItem {
  to: string;
  label: string;
  description: string;
  icon: LucideIcon;
  group: 'main' | 'footer';
  /** Heading shown above this item in the expanded sidebar; items without one continue the previous section. */
  section?: string;
}

const ALL_NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', description: 'Overview of the workspace', icon: LayoutDashboard, group: 'main', section: 'Workspace' },
  { to: '/applications', label: 'Applications', description: 'Applications, modules, screens and functionalities', icon: Blocks, group: 'main' },
  { to: '/knowledge-graph', label: 'Knowledge Graph', description: 'Relationship map across the repository', icon: Network, group: 'main' },
  { to: '/projects', label: 'Projects & Delivery', description: 'Projects, transcripts, requirements and approvals', icon: FolderKanban, group: 'main', section: 'Delivery' },
  { to: '/studio', label: 'FRD/TDD Studio', description: 'Generate and edit design documents', icon: FileText, group: 'main' },
  { to: '/testing', label: 'Testing & RTM', description: 'Test cases, traceability and defects', icon: FlaskConical, group: 'main' },
  { to: '/assistant', label: 'Assistant', description: 'Ask questions and draft work, with your approval', icon: Bot, group: 'main', section: 'Assist' },
  { to: '/alerts', label: 'Alerts', description: 'Gaps and risks across your records', icon: Bell, group: 'main' },
  { to: '/history', label: 'Change history', description: 'What changed, and when', icon: History, group: 'main' },
  { to: '/copilot', label: 'Copilot', description: 'Ask questions about your documented systems', icon: MessageSquareText, group: 'main', section: 'Assist' },
  { to: '/settings', label: 'Settings', description: 'AI configuration and data management', icon: Settings, group: 'footer' },
];

/** Navigation entries for features that are switched on (see config/features.ts). */
export const NAV_ITEMS: NavItem[] = ALL_NAV_ITEMS.filter((i) => i.to !== '/copilot' || FEATURES.copilot);
