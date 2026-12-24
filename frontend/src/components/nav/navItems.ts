import { workbenchEnabled } from '../../lib/flags';

export interface NavItem {
  label: string;
  icon: string;
  to: string;
}

const RESEARCH: NavItem = { label: 'Research', icon: 'search', to: '/app/research' };
const WORKBENCH: NavItem = { label: 'Workbench', icon: 'science', to: '/app/workbench' };
export const SETTINGS: NavItem = { label: 'Settings', icon: 'settings', to: '/app/settings' };

/** Places only: what a page creates is started on that page. */
export const navItems = (): NavItem[] => [RESEARCH, ...(workbenchEnabled() ? [WORKBENCH] : []), SETTINGS];
