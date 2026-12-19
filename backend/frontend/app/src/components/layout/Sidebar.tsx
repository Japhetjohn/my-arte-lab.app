import { MenuList } from './AppMenu';

/** Desktop navigation in each page's left column: the same list as the side menu. */
export function SidebarNav({ className, fill = false }: { className?: string; fill?: boolean }) {
  return <MenuList className={className} fill={fill} />;
}
