import { MenuList } from './AppMenu';

interface SidebarNavProps {
  className?: string;
}

/**
 * Desktop navigation in each page's left column: the same list as the side menu
 * (pages, Messages, Notifications | Profile & Settings, Help & Support, Log out / Log in, Sign up).
 */
export function SidebarNav({ className }: SidebarNavProps) {
  return <MenuList className={className} />;
}
