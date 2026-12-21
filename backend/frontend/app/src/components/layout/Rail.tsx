import { SidebarNav } from './Sidebar';

/*
 * Side-column ("rail") building blocks shared by every desktop page.
 *
 * Design rules (NN/g right-rail guidance + Refactoring UI):
 * - Content sits directly on the page background: no cards, shadows or nested boxes.
 * - Hierarchy comes from type and grey tones, not colour or decorative icons.
 * - Purple is reserved for links/actions and the active state; no other accent colours.
 * - Sections are separated by spacing and a single hairline, with a small uppercase heading.
 */

/**
 * Left column shared by every desktop page: just the menu, as tall as the window,
 * with Log out at the bottom. Who you are is the avatar in the header.
 */
export function AppSidebar() {
  return (
    <div className="h-[calc(100vh-112px)] min-h-[440px]">
      <SidebarNav fill />
    </div>
  );
}

