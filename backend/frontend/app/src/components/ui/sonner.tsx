import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { Danger, InfoCircle, TickCircle } from 'iconsax-reactjs';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

// ============================================================================
// Types & Defaults
// ============================================================================

export type ToastType = 'success' | 'error' | 'info' | 'warning' | 'update' | 'loading' | 'default';

export interface ToastAction {
  label: string;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

export interface ToastOptions {
  id?: string | number;
  title?: React.ReactNode;
  description?: React.ReactNode;
  duration?: number;
  action?: ToastAction;
  cancel?: ToastAction;
  onDismiss?: (toast: ToastItem) => void;
  onAutoClose?: (toast: ToastItem) => void;
  dismissible?: boolean;
  type?: ToastType;
  icon?: React.ReactNode;
  className?: string;
}

export interface ToastItem extends ToastOptions {
  id: string | number;
  createdAt: number;
  duration: number;
  type: ToastType;
  title: React.ReactNode;
  description?: React.ReactNode;
  isExiting?: boolean;
}

export interface ToasterProps {
  position?: 'top-right' | 'top-center' | 'top-left' | 'bottom-right' | 'bottom-center' | 'bottom-left';
  visibleToasts?: number;
  duration?: number;
  closeButton?: boolean;
  gap?: number;
  className?: string;
  theme?: 'light' | 'dark' | 'system';
  toastOptions?: any;
  icons?: any;
  expand?: boolean;
}

export const TOAST_DURATIONS: Record<ToastType, number> = {
  success: 3000,
  info: 3500,
  update: 4500,
  warning: 4500,
  error: 5000,
  loading: Infinity,
  default: 3500,
};

// ============================================================================
// Store & State Management
// ============================================================================

let toastCounter = 0;
const recentToasts = new Map<string, number>();
const DEDUPE_WINDOW_MS = 1500;

class ToastStore {
  private toasts: ToastItem[] = [];
  private listeners: Set<() => void> = new Set();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => {
    return this.toasts;
  };

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  add(item: Omit<ToastItem, 'id' | 'createdAt'> & { id?: string | number }): string | number {
    const id = item.id ?? `toast-${Date.now()}-${++toastCounter}`;
    const newItem: ToastItem = {
      ...item,
      id,
      createdAt: Date.now(),
      duration: item.duration ?? TOAST_DURATIONS[item.type] ?? 4500,
      isExiting: false,
    };

    // When a new notification happens, immediately clear any previous notification and show the new one
    this.toasts = [newItem];
    this.notify();
    return id;
  }

  update(id: string | number, updates: Partial<ToastItem>) {
    this.toasts = this.toasts.map((t) => (t.id === id ? { ...t, ...updates } : t));
    this.notify();
  }

  markExiting(id: string | number) {
    this.toasts = this.toasts.map((t) => (t.id === id ? { ...t, isExiting: true } : t));
    this.notify();
  }

  remove(id: string | number) {
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.notify();
  }

  clear() {
    this.toasts = [];
    this.notify();
  }
}

const store = new ToastStore();

function shouldFilterDuplicate(type: ToastType, title: any, description?: any): boolean {
  try {
    const key = `${type}:${typeof title === 'string' ? title : JSON.stringify(title)}:${
      typeof description === 'string' ? description : JSON.stringify(description || '')
    }`;
    const now = Date.now();
    const lastTime = recentToasts.get(key);
    if (lastTime && now - lastTime < DEDUPE_WINDOW_MS) {
      return true;
    }
    recentToasts.set(key, now);
    if (recentToasts.size > 50) {
      for (const [k, time] of recentToasts.entries()) {
        if (now - time > 10000) recentToasts.delete(k);
      }
    }
  } catch {
    // If serialization fails, do not drop toast
  }
  return false;
}

function parseToastArgs(
  type: ToastType,
  titleOrOptions: any,
  options?: ToastOptions
): { title: React.ReactNode; options: ToastOptions } {
  if (typeof titleOrOptions === 'object' && titleOrOptions !== null && !React.isValidElement(titleOrOptions)) {
    if ('title' in titleOrOptions || 'message' in titleOrOptions) {
      const { title, message, ...rest } = titleOrOptions;
      return {
        title: title || message,
        options: { ...rest, ...options, type },
      };
    }
  }

  return {
    title: titleOrOptions,
    options: { ...options, type },
  };
}

// ============================================================================
// Public Toast Emitter
// ============================================================================

function createToastMethod(type: ToastType) {
  return (titleOrOptions: any, options?: ToastOptions): string | number => {
    const parsed = parseToastArgs(type, titleOrOptions, options);
    if (shouldFilterDuplicate(type, parsed.title, parsed.options.description)) {
      return '';
    }
    return store.add({
      type,
      title: parsed.title,
      description: parsed.options.description,
      duration: parsed.options.duration ?? TOAST_DURATIONS[type],
      action: parsed.options.action,
      cancel: parsed.options.cancel,
      onDismiss: parsed.options.onDismiss,
      onAutoClose: parsed.options.onAutoClose,
      dismissible: parsed.options.dismissible ?? true,
      icon: parsed.options.icon,
      id: parsed.options.id,
      className: parsed.options.className,
    });
  };
}

export const toast = Object.assign(
  (titleOrOptions: any, options?: ToastOptions) => {
    return createToastMethod('default')(titleOrOptions, options);
  },
  {
    success: createToastMethod('success'),
    error: createToastMethod('error'),
    info: createToastMethod('info'),
    warning: createToastMethod('warning'),
    update: createToastMethod('update'),
    loading: createToastMethod('loading'),
    message: createToastMethod('default'),
    dismiss: (id?: string | number) => {
      if (id !== undefined) {
        store.markExiting(id);
        setTimeout(() => store.remove(id), 220);
      } else {
        const current = store.getSnapshot();
        current.forEach((t) => store.markExiting(t.id));
        setTimeout(() => store.clear(), 220);
      }
    },
    promise: <T,>(
      promise: Promise<T>,
      data: {
        loading: React.ReactNode;
        success: React.ReactNode | ((result: T) => React.ReactNode);
        error: React.ReactNode | ((err: any) => React.ReactNode);
        description?: React.ReactNode;
      }
    ) => {
      const id = toast.loading(data.loading, { description: data.description });
      promise
        .then((res) => {
          const successTitle = typeof data.success === 'function' ? data.success(res) : data.success;
          store.add({
            id,
            type: 'success',
            title: successTitle,
            duration: TOAST_DURATIONS.success,
          });
        })
        .catch((err) => {
          const errorTitle = typeof data.error === 'function' ? data.error(err) : data.error;
          store.add({
            id,
            type: 'error',
            title: errorTitle,
            duration: TOAST_DURATIONS.error,
          });
        });
      return id;
    },
    custom: (render: (id: string | number) => React.ReactNode, options?: ToastOptions) => {
      const id = options?.id ?? `toast-custom-${Date.now()}-${++toastCounter}`;
      store.add({
        id,
        type: 'default',
        title: render(id),
        duration: options?.duration ?? 4500,
        ...options,
      });
      return id;
    },
  }
);

// ============================================================================
// Toast card: a small white card, a coloured icon, one short line
// ============================================================================

interface ToastCardProps {
  toast: ToastItem;
  onDismiss: (id: string | number) => void;
}

const ICON_COLOR: Record<ToastType, string> = {
  success: 'text-[#16a34a]',
  error: 'text-[#dc2626]',
  warning: 'text-[#d97706]',
  info: 'text-[#9747FF]',
  update: 'text-[#9747FF]',
  loading: 'text-[#9747FF]',
  default: 'text-[#9747FF]',
};

const ToastCard = React.memo(function ToastCard({ toast: item, onDismiss }: ToastCardProps) {
  const [closing, setIsExiting] = useState(false);
  // Closing here, or closed from outside (toast.dismiss).
  const isExiting = closing || !!item.isExiting;
  const [isMounted, setIsMounted] = useState(false);
  const startTimeRef = useRef<number>(0);
  const remainingTimeRef = useRef<number>(item.duration);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setIsMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const handleDismiss = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (isExiting) return;
    setIsExiting(true);
    setTimeout(() => {
      onDismiss(item.id);
      item.onDismiss?.(item);
    }, 200);
  }, [isExiting, item, onDismiss]);

  const startTimer = useCallback(
    (ms: number) => {
      if (ms === Infinity || ms <= 0) return;
      startTimeRef.current = Date.now();
      timerRef.current = setTimeout(() => {
        item.onAutoClose?.(item);
        handleDismiss();
      }, ms);
    },
    [handleDismiss, item]
  );

  useEffect(() => {
    remainingTimeRef.current = item.duration;
    startTimer(item.duration);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [item.duration, startTimer]);

  // Hovering keeps it on screen; leaving resumes the countdown.
  const pause = () => {
    if (item.duration === Infinity || !timerRef.current) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
    remainingTimeRef.current = Math.max(remainingTimeRef.current - (Date.now() - startTimeRef.current), 800);
  };
  const resume = () => {
    if (item.duration === Infinity || timerRef.current) return;
    startTimer(remainingTimeRef.current);
  };

  const icon = (() => {
    if (item.icon) return item.icon;
    if (item.type === 'loading') return <Spinner size="sm" variant="primary" />;
    const I = item.type === 'success' ? TickCircle : item.type === 'error' || item.type === 'warning' ? Danger : InfoCircle;
    return <I size={22} color="currentColor" variant="Bold" />;
  })();

  return (
    <div
      role={item.type === 'error' ? 'alert' : 'status'}
      aria-live={item.type === 'error' ? 'assertive' : 'polite'}
      onMouseEnter={pause}
      onMouseLeave={resume}
      onClick={() => !item.action && item.dismissible !== false && handleDismiss()}
      data-testid="toast"
      data-type={item.type}
      className={cn(
        'mx-auto w-fit max-w-full flex items-center gap-3 pl-3.5 pr-4 py-3 rounded-[16px] bg-white dark:bg-black shadow-[0_10px_34px_rgba(17,24,39,0.14)] dark:shadow-[0_0_15px_rgba(255,255,255,0.2),0_0_3px_1px_rgba(255,255,255,0.15)] select-none transition-all duration-200 ease-out',
        item.action ? 'cursor-default' : 'cursor-pointer',
        !isMounted && '-translate-y-3 opacity-0',
        isMounted && !isExiting && 'translate-y-0 opacity-100',
        isExiting && '-translate-y-2 opacity-0 pointer-events-none',
        item.className
      )}
    >
      <span className={cn('shrink-0 inline-flex', ICON_COLOR[item.type])}>{icon}</span>
      <div className="min-w-0">
        <div className="text-[15px] font-medium leading-snug text-[#111827] dark:text-[#e7e9ea] break-words">{item.title}</div>
        {item.description && <div className="mt-0.5 text-[14px] leading-snug text-gray-500 dark:text-[#71767b] break-words">{item.description}</div>}
      </div>
      {item.action && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            item.action?.onClick(e);
            handleDismiss();
          }}
          className="ml-1 shrink-0 text-[15px] font-semibold text-[#9747FF] cursor-pointer"
        >
          {item.action.label}
        </button>
      )}
    </div>
  );
});

// ============================================================================
// Toaster Container Component
// ============================================================================

export function Toaster({
  position = 'top-right',
  gap = 10,
  className,
}: ToasterProps) {
  const toasts = useSyncExternalStore(store.subscribe, store.getSnapshot);

  const handleDismiss = useCallback((id: string | number) => {
    store.remove(id);
  }, []);

  if (toasts.length === 0) return null;

  const isBottom = position.startsWith('bottom');
  let desktopPositionClasses = 'sm:left-auto sm:right-6 sm:top-6 sm:w-[380px] sm:items-end';
  if (position === 'top-center') {
    desktopPositionClasses = 'sm:left-1/2 sm:-translate-x-1/2 sm:top-6 sm:w-[380px] sm:items-center';
  } else if (position === 'top-left') {
    desktopPositionClasses = 'sm:left-6 sm:right-auto sm:top-6 sm:w-[380px] sm:items-start';
  } else if (position === 'bottom-right') {
    desktopPositionClasses = 'sm:left-auto sm:right-6 sm:bottom-6 sm:w-[380px] sm:items-end';
  } else if (position === 'bottom-center') {
    desktopPositionClasses = 'sm:left-1/2 sm:-translate-x-1/2 sm:bottom-6 sm:w-[380px] sm:items-center';
  } else if (position === 'bottom-left') {
    desktopPositionClasses = 'sm:left-6 sm:right-auto sm:bottom-6 sm:w-[380px] sm:items-start';
  }

  return (
    <div
      aria-label="Notifications"
      tabIndex={-1}
      className={cn(
        'fixed z-[99999] pointer-events-none flex flex-col',
        // Mobile positioning: Top or bottom with safe-area spacing and side padding
        isBottom
          ? 'bottom-[max(1rem,env(safe-area-inset-bottom,1rem))] left-4 right-4 items-center'
          : 'top-[max(1rem,env(safe-area-inset-top,1rem))] left-4 right-4 items-center',
        // Desktop positioning: Anchored per position prop
        desktopPositionClasses,
        className
      )}
      style={{ gap: `${gap}px` }}
    >
      {toasts.map((item) => (
        <div key={item.id} className="w-full max-w-[420px] pointer-events-auto">
          <ToastCard toast={item} onDismiss={handleDismiss} />
        </div>
      ))}
    </div>
  );
}
