import { useState } from 'react';
import { WifiOff, Search, FileX, Package, MessageSquare, Bell, Wallet, User, FolderOpen } from 'lucide-react';
import { PRIMARY_BUTTON } from '@/components/booking/bookingStyles';

interface EmptyStateProps {
  image?: string;
  icon?: 'offline' | 'search' | 'file' | 'package' | 'message' | 'notification' | 'wallet' | 'user' | 'folder';
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

const iconMap = {
  offline: WifiOff,
  search: Search,
  file: FileX,
  package: Package,
  message: MessageSquare,
  notification: Bell,
  wallet: Wallet,
  user: User,
  folder: FolderOpen,
};

/** An empty or error page in the app's own style: illustration, title, one line, one button. */
export function EmptyState({ image, icon, title, description, actionLabel, onAction }: EmptyStateProps) {
  const [imgError, setImgError] = useState(false);
  const IconComponent = icon ? iconMap[icon] : image && !imgError ? null : WifiOff;

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center py-12 px-6 text-center" data-testid="empty-state">
      {IconComponent ? (
        <span aria-hidden="true" className="w-[104px] h-[104px] mb-6 rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
          <IconComponent className="w-10 h-10" strokeWidth={2} />
        </span>
      ) : (
        <img src={image} alt="" aria-hidden="true" className="w-44 h-44 mb-4 object-contain select-none" draggable={false} onError={() => setImgError(true)} />
      )}
      <p className="text-[24px] leading-8 font-bold text-[#111827] dark:text-[#e7e9ea]">{title}</p>
      {description && <p className="mt-2 max-w-[320px] text-[15px] leading-relaxed text-gray-500 dark:text-[#71767b]">{description}</p>}
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className={`${PRIMARY_BUTTON} mt-8 max-w-[320px]`}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/** Kept for callers: the service worker now precaches the offline illustration, so nothing to do here. */
export function preloadOfflineImage(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('myartelab_offline_image'); // old base64 copy, no longer used
  } catch {
    // storage unavailable
  }
}
