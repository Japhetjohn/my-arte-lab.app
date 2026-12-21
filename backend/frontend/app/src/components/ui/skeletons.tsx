import { cn } from '@/lib/utils';

/*
 * Loading placeholders in the shape of what is coming (soft grey shapes that gently pulse),
 * so a page keeps its layout while it loads instead of showing a spinner in an empty page.
 */

export function Bone({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden="true" style={style} className={cn('block bg-gray-200/80 dark:bg-[#202327] rounded-full animate-pulse motion-reduce:animate-none', className)} />;
}

function Busy({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className={className} data-testid="skeleton">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Feed posts: avatar, name, two lines of text, a photo, the icon row. */
export function PostSkeleton({ count = 3, className }: { count?: number; className?: string }) {
  return (
    <Busy label="Loading posts" className={cn('flex flex-col gap-10', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-start gap-3">
          <Bone className="w-11 h-11 shrink-0" />
          <div className="flex-1 min-w-0 pt-1">
            <Bone className="h-3.5 w-36" />
            <Bone className="mt-2 h-3 w-24" />
            <Bone className="mt-4 h-3.5 w-[92%]" />
            <Bone className="mt-2 h-3.5 w-[64%]" />
            {i % 2 === 0 && <Bone className="mt-4 w-full aspect-[4/3] rounded-[18px]" />}
            <div className="mt-4 flex gap-8">
              <Bone className="h-5 w-5" />
              <Bone className="h-5 w-5" />
              <Bone className="h-5 w-5" />
            </div>
          </div>
        </div>
      ))}
    </Busy>
  );
}

/** Booking, creator and opportunity cards: a line, a thumbnail with two lines, two buttons. */
export function CardListSkeleton({ count = 3, buttons = true, className }: { count?: number; buttons?: boolean; className?: string }) {
  return (
    <Busy label="Loading" className={cn('flex flex-col gap-10 pt-2', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Bone className="h-3.5 w-40" />
          <div className="mt-4 flex items-start gap-4">
            <Bone className="w-[76px] h-[76px] rounded-[16px] shrink-0" />
            <div className="flex-1 min-w-0 pt-1">
              <Bone className="h-4 w-[60%]" />
              <Bone className="mt-3 h-3 w-[40%]" />
              <div className="mt-4 grid grid-cols-2 gap-4">
                <Bone className="h-3 w-[70%]" />
                <Bone className="h-3 w-[60%]" />
              </div>
            </div>
          </div>
          {buttons && (
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Bone className="h-[48px] rounded-[12px]" />
              <Bone className="h-[48px] rounded-[12px]" />
            </div>
          )}
        </div>
      ))}
    </Busy>
  );
}

/** Conversations and notifications: a round picture and two lines. */
export function RowListSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <Busy label="Loading" className={cn('flex flex-col gap-5 pt-2', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Bone className="w-12 h-12 shrink-0" />
          <div className="flex-1 min-w-0">
            <Bone className="h-3.5" style={{ width: `${55 - (i % 3) * 10}%` }} />
            <Bone className="mt-2.5 h-3" style={{ width: `${80 - (i % 2) * 20}%` }} />
          </div>
        </div>
      ))}
    </Busy>
  );
}

/** A profile: the centred picture, name and buttons, then posts. */
export function ProfileSkeleton({ className }: { className?: string }) {
  return (
    <Busy label="Loading profile" className={cn('w-full max-w-xl mx-auto px-1 lg:px-0 pt-4', className)}>
      <div className="flex flex-col items-center">
        <Bone className="w-[88px] h-[88px]" />
        <Bone className="mt-4 h-5 w-44" />
        <Bone className="mt-3 h-3.5 w-28" />
        <Bone className="mt-5 h-3 w-[70%]" />
        <Bone className="mt-2 h-3 w-[50%]" />
        <Bone className="mt-6 h-[52px] w-full rounded-[12px]" />
      </div>
      <PostSkeleton count={2} className="mt-12" />
    </Busy>
  );
}

/** Wallet: the balance, the round action buttons, recent activity. */
export function WalletSkeleton({ className }: { className?: string }) {
  return (
    <Busy label="Loading wallet" className={cn('w-full max-w-xl mx-auto px-1 lg:px-0 pt-6', className)}>
      <div className="flex flex-col items-center">
        <Bone className="h-3.5 w-24" />
        <Bone className="mt-4 h-10 w-48" />
        <div className="mt-8 flex gap-8">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col items-center">
              <Bone className="w-14 h-14" />
              <Bone className="mt-2.5 h-3 w-12" />
            </div>
          ))}
        </div>
      </div>
      <RowListSkeleton count={4} className="mt-12" />
    </Busy>
  );
}

/** A detail page (a booking): title, picture and lines, a block of facts, buttons. */
export function DetailSkeleton({ className }: { className?: string }) {
  return (
    <Busy label="Loading" className={cn('w-full max-w-xl mx-auto px-1 lg:px-0 pt-4', className)}>
      <Bone className="h-5 w-40" />
      <div className="mt-8 flex items-start gap-4">
        <Bone className="w-[76px] h-[76px] rounded-[16px] shrink-0" />
        <div className="flex-1 pt-1">
          <Bone className="h-4 w-[60%]" />
          <Bone className="mt-3 h-3 w-[40%]" />
        </div>
      </div>
      <div className="mt-10 flex flex-col gap-5">
        {[70, 55, 80, 45].map((w, i) => (
          <div key={i} className="flex justify-between gap-6">
            <Bone className="h-3.5 w-24" />
            <Bone className="h-3.5" style={{ width: `${w / 2}%` }} />
          </div>
        ))}
      </div>
      <Bone className="mt-10 h-[52px] w-full rounded-[12px]" />
    </Busy>
  );
}

/** Settings: picture and name, then grouped menu rows. */
export function SettingsSkeleton({ className }: { className?: string }) {
  return (
    <Busy label="Loading settings" className={cn('w-full max-w-xl mx-auto px-1 lg:px-0 pt-4', className)}>
      <div className="flex items-center gap-4">
        <Bone className="w-16 h-16 shrink-0" />
        <div className="flex-1">
          <Bone className="h-[18px] w-40" />
          <Bone className="mt-2.5 h-3 w-28" />
        </div>
      </div>
      {[4, 4].map((n, g) => (
        <div key={g} className="pt-8">
          <Bone className="h-3.5 w-24" />
          <div className="mt-3 flex flex-col">
            {Array.from({ length: n }, (_, i) => (
              <div key={i} className="h-[60px] flex items-center gap-4">
                <Bone className="w-[22px] h-[22px] shrink-0" />
                <Bone className="h-3.5" style={{ width: `${40 + (i % 3) * 12}%` }} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </Busy>
  );
}

/** A page title over a list, for list pages while the app starts. */
export function TitledListSkeleton({ cards = false, className }: { cards?: boolean; className?: string }) {
  return (
    <div className={cn('w-full max-w-xl mx-auto px-1 lg:px-0 pt-2', className)}>
      <Bone className="h-[22px] w-36" />
      {cards ? <CardListSkeleton className="mt-6" /> : <RowListSkeleton className="mt-6" count={7} />}
    </div>
  );
}
