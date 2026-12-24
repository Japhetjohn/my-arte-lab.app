import { useState, useEffect, useRef, useCallback } from 'react';
import { RowListSkeleton } from '@/components/ui/skeletons';
import { api, useAuth } from '@/contexts/AuthContext';
import { ArrowLeft, Check, CheckCheck, Download, Reply, X } from 'lucide-react';
import { Gallery, Messages2, More, Profile, SearchNormal1, Send2, Slash } from 'iconsax-reactjs';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { getAvatarUrl, getImageUrl } from '@/lib/imageUrl';
import { useSEO } from '@/hooks/useSEO';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { uploadService } from '@/lib/api';
import { isSameAccount } from '@/lib/ownership';
import { AppSidebar } from '@/components/layout/Rail';
import { ActionScreen, ErrorLine, MenuRow } from '@/components/booking/BookingScreen';
import { DANGER_BUTTON, SECONDARY_BUTTON } from '@/components/booking/bookingStyles';

interface Participant {
  _id: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  avatar?: string;
  username?: string;
  role?: string;
  isVerified?: boolean;
}

interface MessageReaction {
  userId: string;
  emoji: string;
  createdAt?: string;
}

interface Message {
  _id: string;
  senderId: string | Participant;
  recipientId: string | Participant;
  content: string;
  imageUrl?: string | null;
  reactions?: MessageReaction[];
  createdAt: string;
  read?: boolean;
  readAt?: string | null;
  isPending?: boolean;
  replyTo?: string | null;
  replyPreview?: { senderId?: string; content?: string; hasImage?: boolean } | null;
}

interface Conversation {
  _id: string;
  otherUser: Participant;
  lastMessage: {
    content: string;
    imageUrl?: string | null;
    createdAt: string;
    senderId?: string;
  };
  unreadCount: number;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];

const otherId = (c: Conversation) => c.otherUser?._id || c._id;
const nameOf = (p?: Participant) =>
  (p && (p.name || `${p.firstName || ''} ${p.lastName || ''}`.trim())) || 'Member';
const errorText = (error: any, fallback: string) => error?.response?.data?.message || error?.response?.data?.error || fallback;

const listTime = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return 'Now';
  if (mins < 60) return `${mins}m`;
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(today);
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  });
};

/** Swipe a message to the right to reply to it (phones). The bubble follows the finger a little. */
function SwipeToReply({ onReply, disabled, children }: { onReply: () => void; disabled?: boolean; children: React.ReactNode }) {
  const TRIGGER = 56;
  const start = useRef<{ x: number; y: number; dir?: 'h' | 'v' } | null>(null);
  const armed = useRef(false);
  const [dx, setDx] = useState(0);
  const end = () => {
    if (armed.current) onReply();
    armed.current = false;
    start.current = null;
    setDx(0);
  };
  return (
    <div
      className="relative"
      style={{ touchAction: 'pan-y' }}
      onTouchStart={(e) => {
        if (disabled || e.touches.length !== 1) return;
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        armed.current = false;
      }}
      onTouchMove={(e) => {
        const st = start.current;
        if (!st) return;
        const mx = e.touches[0].clientX - st.x;
        const my = e.touches[0].clientY - st.y;
        if (!st.dir && (Math.abs(mx) > 8 || Math.abs(my) > 8)) st.dir = Math.abs(mx) > Math.abs(my) ? 'h' : 'v';
        if (st.dir !== 'h') return;
        const d = Math.max(0, Math.min(mx, 84));
        setDx(d);
        if (d >= TRIGGER && !armed.current) {
          armed.current = true;
          navigator.vibrate?.(10);
        } else if (d < TRIGGER) armed.current = false;
      }}
      onTouchEnd={end}
      onTouchCancel={() => { armed.current = false; end(); }}
    >
      <span
        aria-hidden
        className="absolute left-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center"
        style={{ opacity: Math.min(1, dx / TRIGGER), transform: `translateY(-50%) scale(${0.6 + 0.4 * Math.min(1, dx / TRIGGER)})` }}
      >
        <Reply className="w-4 h-4" />
      </span>
      <div style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : 'transform 0.2s ease-out' }}>{children}</div>
    </div>
  );
}

function PersonAvatar({ person, size = 48 }: { person?: Participant; size?: number }) {
  return (
    <span
      className="rounded-full overflow-hidden bg-gray-200/70 dark:bg-[#16181c] shrink-0 flex items-center justify-center font-semibold text-gray-600 dark:text-[#e7e9ea]"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {person?.avatar ? <img src={getAvatarUrl(person.avatar)} alt="" className="w-full h-full object-cover" /> : nameOf(person).charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * Phones: the part of the screen not covered by the keyboard. The chat is sized to it so the keyboard
 * never sits on top of the typing box or the latest messages.
 */
function useVisibleViewport(active: boolean) {
  const [vp, setVp] = useState<{ height: number; top: number; keyboard: boolean } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv || !window.matchMedia('(max-width: 1023px)').matches) return;
    const update = () =>
      setVp({ height: Math.round(vv.height), top: Math.round(vv.offsetTop), keyboard: window.innerHeight - vv.height > 120 });
    // The keyboard slides in over a few hundred ms: measure again once it has settled.
    const timers: number[] = [];
    const settle = () => { update(); timers.push(window.setTimeout(update, 150), window.setTimeout(update, 400)); };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    window.addEventListener('resize', settle);
    document.addEventListener('focusin', settle);
    document.addEventListener('focusout', settle);
    // Only in a chat should the keyboard push the screen up (so the typing box sits on top of it).
    // Everywhere else the page keeps its size and bottom buttons stay put behind the keyboard.
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const prevMeta = meta?.content;
    if (meta && prevMeta && !prevMeta.includes('interactive-widget')) meta.content = `${prevMeta}, interactive-widget=resizes-content`;
    // The page behind must not scroll while the chat is open.
    const html = document.documentElement;
    const prev = [html.style.overflow, document.body.style.overflow];
    html.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      window.removeEventListener('resize', settle);
      document.removeEventListener('focusin', settle);
      document.removeEventListener('focusout', settle);
      timers.forEach(clearTimeout);
      if (meta && prevMeta !== undefined) meta.content = prevMeta;
      [html.style.overflow, document.body.style.overflow] = prev;
      setVp(null);
    };
  }, [active]);
  return active ? vp : null;
}

export function Messages() {
  const { user: currentUser } = useAuth();
  useSEO({ title: 'Messages', noindex: true });
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [openError, setOpenError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [isBlocked, setIsBlocked] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isBlockOpen, setIsBlockOpen] = useState(false);
  const [isBlocking, setIsBlocking] = useState(false);
  const [blockError, setBlockError] = useState('');

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [viewingImageUrl, setViewingImageUrl] = useState<string | null>(null);
  const [reactingTo, setReactingTo] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const draftsRef = useRef<Record<string, string>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const myId = currentUser?.id || (currentUser as any)?._id;
  const senderOf = (m: Message) => (typeof m.senderId === 'string' ? m.senderId : m.senderId?._id) || '';
  const isMine = (m: Message) => senderOf(m) === myId;
  const startReply = (m: Message) => {
    if (m.isPending) return;
    setReactingTo(null);
    setReplyingTo(m);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };
  const jumpTo = (id?: string | null) => {
    if (!id) return;
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlightId(id);
    window.setTimeout(() => setHighlightId((h) => (h === id ? null : h)), 1200);
  };

  const clearUserParam = () => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('user')) return;
    url.searchParams.delete('user');
    window.history.replaceState({}, '', url);
  };

  const select = useCallback(
    (conv: Conversation, push = true) => {
      setSelected((prev) => {
        if (prev) draftsRef.current[otherId(prev)] = textareaRef.current?.value || '';
        return conv;
      });
      setNewMessage(draftsRef.current[otherId(conv)] || '');
      setMessages([]);
      setImageFile(null);
      setImagePreview(null);
      setReplyingTo(null);
      setSendError('');
      setReactingTo(null);
      if (push) {
        const url = new URL(window.location.href);
        url.searchParams.set('user', otherId(conv));
        window.history.pushState({ selectedUserId: otherId(conv) }, '', url);
      }
    },
    []
  );

  // Load conversations; ?user=<id> opens (or starts) a chat with that person, creator or client.
  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    const userId = new URLSearchParams(window.location.search).get('user');
    let convs: Conversation[] = [];
    try {
      const res = await api.get('/messages/conversations');
      convs = res.data.data?.conversations || [];
      setConversations(convs);
    } catch {
      setLoadError("We couldn't load your messages.");
    }

    if (userId) {
      if (currentUser && isSameAccount(currentUser, { id: userId, _id: userId })) {
        clearUserParam();
      } else {
        const existing = convs.find((c) => otherId(c) === userId);
        if (existing) {
          select(existing, false);
        } else {
          try {
            const res = await api.get(`/messages/contact/${userId}`);
            const person: Participant = res.data.data.user;
            const conv: Conversation = {
              _id: person._id,
              otherUser: person,
              lastMessage: { content: '', createdAt: new Date().toISOString() },
              unreadCount: 0,
            };
            setConversations((prev) => [conv, ...prev.filter((c) => otherId(c) !== person._id)]);
            select(conv, false);
          } catch {
            setOpenError("We couldn't open this chat.");
            clearUserParam();
          }
        }
      }
    }
    setIsLoading(false);
  }, [currentUser, select]);

  useEffect(() => {
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchMessages = useCallback(async (conv: Conversation) => {
    try {
      const res = await api.get(`/messages/${otherId(conv)}`);
      const fetched: Message[] = res.data.data?.messages || [];
      setMessages((prev) => [...fetched, ...prev.filter((m) => m.isPending)]);
    } catch {
      // Keep what is on screen; the next poll tries again.
    }
  }, []);

  useEffect(() => {
    if (!selected) return;
    const id = otherId(selected);
    fetchMessages(selected);
    api
      .get(`/blocks/${id}/status`)
      .then((r) => setIsBlocked(!!r.data.data?.isBlocked))
      .catch(() => setIsBlocked(false));
    if (selected.unreadCount > 0) {
      api
        .patch(`/messages/${id}/read`)
        .then(() => {
          setConversations((prev) => prev.map((c) => (otherId(c) === id ? { ...c, unreadCount: 0 } : c)));
          window.dispatchEvent(new CustomEvent('messagesRead', { detail: { userId: id } }));
        })
        .catch(() => {});
    }
    const t = setInterval(() => {
      if (!document.hidden) fetchMessages(selected);
    }, 10000);
    return () => clearInterval(t);
  }, [selected, fetchMessages]);

  // Back / forward
  useEffect(() => {
    const onPop = () => {
      const userId = new URLSearchParams(window.location.search).get('user');
      if (!userId) setSelected(null);
      else {
        const match = conversations.find((c) => otherId(c) === userId);
        if (match) select(match, false);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [conversations, select]);

  useEffect(() => {
    if (selected && messages.length) messagesEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, selected]);

  const viewport = useVisibleViewport(!!selected);
  // Keyboard opening or closing: keep the latest message in view.
  useEffect(() => {
    if (viewport) messagesEndRef.current?.scrollIntoView({ block: 'end' });
  }, [viewport?.height]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!reactingTo) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-reactions]')) setReactingTo(null);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [reactingTo]);

  const backToList = () => {
    if (selected) draftsRef.current[otherId(selected)] = newMessage;
    setSelected(null);
    clearUserParam();
  };

  const resizeTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };

  const onPickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return setSendError('Pick a JPEG, PNG or WebP image.');
    if (file.size > 20 * 1024 * 1024) return setSendError('The image must be under 20 MB.');
    setSendError('');
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const removeImage = () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(null);
    setImagePreview(null);
  };

  const send = async () => {
    const text = newMessage.trim();
    if ((!text && !imageFile) || !selected || isSending || isBlocked) return;
    const to = otherId(selected);
    const file = imageFile;
    const preview = imagePreview;
    setIsSending(true);
    setSendError('');
    setNewMessage('');
    setImageFile(null);
    setImagePreview(null);
    const reply = replyingTo && !replyingTo.isPending ? replyingTo : null;
    setReplyingTo(null);
    requestAnimationFrame(resizeTextarea);
    delete draftsRef.current[to];

    const tempId = `temp-${Date.now()}`;
    const replyPreview = reply ? { senderId: senderOf(reply), content: reply.content?.slice(0, 200), hasImage: !!reply.imageUrl } : null;
    setMessages((prev) => [
      ...prev,
      { _id: tempId, senderId: myId || '', recipientId: to, content: text, imageUrl: preview, reactions: [], createdAt: new Date().toISOString(), isPending: true, replyTo: reply?._id || null, replyPreview },
    ]);

    try {
      let imageUrl: string | null = null;
      if (file) {
        setUploadProgress(10);
        const up = await uploadService.uploadImage(file, (p: number) => setUploadProgress(p));
        imageUrl = up.data?.data?.url || up.data?.url || null;
      }
      const res = await api.post('/messages', { recipientId: to, content: text, imageUrl, ...(reply ? { replyTo: reply._id } : {}) });
      const saved: Message | undefined = res.data.data?.message;
      if (saved) {
        setMessages((prev) => prev.map((m) => (m._id === tempId ? saved : m)));
        setConversations((prev) => {
          const list = prev.map((c) =>
            otherId(c) === to
              ? { ...c, lastMessage: { content: saved.content, imageUrl: saved.imageUrl, createdAt: saved.createdAt, senderId: myId } }
              : c
          );
          const i = list.findIndex((c) => otherId(c) === to);
          if (i > 0) list.unshift(list.splice(i, 1)[0]);
          return list;
        });
      }
    } catch (error: any) {
      setMessages((prev) => prev.filter((m) => m._id !== tempId));
      setNewMessage(text);
      setImageFile(file);
      setImagePreview(preview);
      setReplyingTo(reply);
      setSendError(errorText(error, "Your message wasn't sent. Try again."));
    } finally {
      setIsSending(false);
      setUploadProgress(0);
    }
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!myId) return;
    setReactingTo(null);
    setMessages((prev) =>
      prev.map((m) => {
        if (m._id !== messageId) return m;
        const list = [...(m.reactions || [])];
        const i = list.findIndex((r) => r.userId === myId);
        if (i > -1 && list[i].emoji === emoji) list.splice(i, 1);
        else if (i > -1) list[i] = { userId: myId, emoji };
        else list.push({ userId: myId, emoji });
        return { ...m, reactions: list };
      })
    );
    try {
      const res = await api.post(`/messages/${messageId}/reactions`, { emoji });
      if (res.data.data?.reactions) {
        setMessages((prev) => prev.map((m) => (m._id === messageId ? { ...m, reactions: res.data.data.reactions } : m)));
      }
    } catch {
      if (selected) fetchMessages(selected);
    }
  };

  const groupReactions = (reactions?: MessageReaction[]) => {
    const map = new Map<string, { emoji: string; count: number; mine: boolean }>();
    for (const r of reactions || []) {
      if (!r.emoji) continue;
      const g = map.get(r.emoji) || { emoji: r.emoji, count: 0, mine: false };
      g.count += 1;
      if (r.userId === myId) g.mine = true;
      map.set(r.emoji, g);
    }
    return [...map.values()];
  };

  const block = async () => {
    if (!selected) return;
    const id = otherId(selected);
    setIsBlocking(true);
    setBlockError('');
    try {
      await api.post(`/blocks/${id}`);
      setIsBlocked(true);
      setConversations((prev) => prev.filter((c) => otherId(c) !== id));
      setIsBlockOpen(false);
      setIsMenuOpen(false);
      backToList();
    } catch (error: any) {
      setBlockError(errorText(error, "We couldn't block them. Try again."));
    } finally {
      setIsBlocking(false);
    }
  };

  const unblock = async () => {
    if (!selected) return;
    try {
      await api.delete(`/blocks/${otherId(selected)}`);
      setIsBlocked(false);
      setIsMenuOpen(false);
    } catch (error: any) {
      setSendError(errorText(error, "We couldn't unblock them. Try again."));
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const visible = conversations.filter(
    (c) => !q || nameOf(c.otherUser).toLowerCase().includes(q) || (c.lastMessage?.content || '').toLowerCase().includes(q)
  );

  const lastMineIndex = messages.map(isMine).lastIndexOf(true);
  const otherName = selected ? nameOf(selected.otherUser) : '';
  const firstName = selected ? selected.otherUser?.firstName || otherName.split(' ')[0] : '';
  const profileHref = selected?.otherUser?.role === 'creator' ? `/creator/${otherId(selected)}` : null;

  if (isLoading) {
    return (
      <div className="w-full max-w-xl mx-auto px-1 lg:px-0 pt-2">
        <span className="block text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea] lg:text-[30px] lg:font-normal">Messages</span>
        <RowListSkeleton className="mt-6" />
      </div>
    );
  }

  /* ---------- the list ---------- */
  const list = (
    <div className={cn('flex flex-col min-h-0 w-full lg:w-[340px] lg:shrink-0 lg:h-full', selected && 'hidden lg:flex')}>
      <div className="shrink-0 pt-2">
        <h1 className="text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea] lg:text-[30px] lg:font-normal">Messages</h1>
        <label className="mt-4 h-[48px] flex items-center gap-3 px-4 rounded-full bg-white dark:bg-[#202327] cursor-text">
          <SearchNormal1 size={20} color="currentColor" variant="Linear" className="shrink-0 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search messages"
            className="flex-1 min-w-0 bg-transparent border-0 outline-none focus:outline-none focus-visible:outline-none text-[16px] text-[#111827] dark:text-[#e7e9ea] placeholder:text-gray-400"
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search" className="text-gray-400 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          )}
        </label>
        {(loadError || openError) && <ErrorLine>{loadError || openError}</ErrorLine>}
      </div>

      <div className="mt-3 flex-1 min-h-0 lg:overflow-y-auto lg:pr-2">
        {visible.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {visible.map((c) => {
              const unread = c.unreadCount || 0;
              const active = selected && otherId(selected) === otherId(c);
              const preview = c.lastMessage?.content || (c.lastMessage?.imageUrl ? 'Photo' : '');
              const mineLast = c.lastMessage?.senderId && String(c.lastMessage.senderId) === String(myId);
              return (
                <li key={otherId(c)}>
                  <button
                    type="button"
                    onClick={() => select(c)}
                    data-testid="conversation"
                    className={cn(
                      'w-full px-2 py-3 -mx-2 flex items-center gap-3.5 text-left rounded-[16px] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 transition-colors',
                      active ? 'bg-[#9747FF]/[0.08]' : 'hover:bg-gray-100/70 dark:hover:bg-white/[0.04]'
                    )}
                    style={{ width: 'calc(100% + 16px)' }}
                  >
                    <PersonAvatar person={c.otherUser} size={52} />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center justify-between gap-3">
                        <span className="flex items-baseline gap-1 min-w-0">
                          <span className={cn('text-[17px] truncate text-[#111827] dark:text-[#e7e9ea]', unread ? 'font-semibold' : 'font-medium')}>{nameOf(c.otherUser)}</span>
                          {c.otherUser?.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
                        </span>
                        <span className={cn('text-[13px] shrink-0', unread ? 'text-[#9747FF] font-medium' : 'text-gray-500 dark:text-[#71767b]')}>
                          {preview ? listTime(c.lastMessage?.createdAt) : ''}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-3">
                        <span className={cn('text-[15px] truncate', unread ? 'text-[#111827] dark:text-[#e7e9ea]' : 'text-gray-500 dark:text-[#71767b]')}>
                          {preview ? `${mineLast ? 'You: ' : ''}${preview}` : 'New chat'}
                        </span>
                        {unread > 0 && (
                          <span className="h-[22px] min-w-[22px] px-1.5 rounded-full bg-[#9747FF] text-white text-[12px] font-semibold flex items-center justify-center shrink-0" aria-label={`${unread} unread`}>
                            {unread}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="py-16 flex flex-col items-center text-center" data-testid="messages-empty">
            <span className="w-[72px] h-[72px] rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
              <Messages2 size={32} color="currentColor" variant="Linear" />
            </span>
            <p className="mt-4 text-[17px] font-semibold text-[#111827] dark:text-[#e7e9ea]">{q ? 'No matches' : 'No messages yet'}</p>
            {!q && (
              <a href="/creators" className={cn(SECONDARY_BUTTON, 'mt-5 w-auto px-6 h-[44px]')}>
                Find creators
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );

  /* ---------- the chat ---------- */
  const chat = selected ? (
    <section
      aria-label={`Chat with ${otherName}`}
      data-testid="chat"
      style={viewport ? { top: viewport.top, height: viewport.height, bottom: 'auto' } : undefined}
      className="fixed inset-x-0 top-0 bottom-0 z-[60] h-[100dvh] flex flex-col bg-gray-50 dark:bg-black lg:static lg:z-auto lg:h-full lg:flex-1 lg:min-w-0 lg:rounded-[24px] lg:bg-white lg:dark:bg-[#18191a] lg:overflow-hidden"
    >
      {/* Header */}
      <div className="shrink-0 pt-[env(safe-area-inset-top)] px-3 lg:px-5">
        <div className="h-[64px] flex items-center gap-3">
          <button
            type="button"
            onClick={backToList}
            aria-label="Back"
            className="lg:hidden w-[44px] h-[44px] -ml-[6px] flex items-center justify-center rounded-full text-gray-800 dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <ArrowLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
          </button>
          {/* A creator's name and photo open their profile; anyone else's open the chat options. */}
          {(() => {
            const inner = (
              <>
                <PersonAvatar person={selected.otherUser} size={40} />
                <span className="min-w-0 flex items-baseline gap-1">
                  <span className="text-[17px] font-semibold text-[#111827] dark:text-[#e7e9ea] truncate">{otherName}</span>
                  {selected.otherUser?.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
                </span>
              </>
            );
            const cls = 'flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer outline-none';
            return profileHref ? (
              <a href={profileHref} className={cls} data-testid="chat-profile-link">{inner}</a>
            ) : (
              <button type="button" onClick={() => setIsMenuOpen(true)} className={cls}>{inner}</button>
            );
          })()}
          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            aria-label="Chat options"
            className="w-[44px] h-[44px] -mr-[6px] flex items-center justify-center rounded-full text-gray-700 dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <More size={22} color="currentColor" variant="Linear" className="rotate-90" />
          </button>
        </div>
      </div>

      {/* Thread */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 lg:px-6 pb-2" data-testid="thread">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <PersonAvatar person={selected.otherUser} size={72} />
            <p className="mt-4 text-[17px] font-semibold text-[#111827] dark:text-[#e7e9ea]">{otherName}</p>
            <p className="mt-1 text-[15px] text-gray-500 dark:text-[#71767b]">Say hi to {firstName}.</p>
          </div>
        ) : (
          messages.map((m, i) => {
            const mine = isMine(m);
            const prev = messages[i - 1];
            const next = messages[i + 1];
            const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
            const sameAsPrev = !newDay && prev && isMine(prev) === mine;
            const endOfRun =
              !next || isMine(next) !== mine || dayLabel(next.createdAt) !== dayLabel(m.createdAt) ||
              new Date(next.createdAt).getTime() - new Date(m.createdAt).getTime() > 5 * 60000;
            const reactions = groupReactions(m.reactions);
            const photoOnly = !!m.imageUrl && !m.content;
            return (
              <div key={m._id}>
                {newDay && <p className="pt-4 pb-2 text-center text-[13px] text-gray-500 dark:text-[#71767b]">{dayLabel(m.createdAt)}</p>}
                <SwipeToReply onReply={() => startReply(m)} disabled={m.isPending}>
                <div
                  id={`msg-${m._id}`}
                  className={cn('flex rounded-[20px] transition-colors duration-500', mine ? 'justify-end' : 'justify-start', sameAsPrev ? 'mt-1' : 'mt-3', highlightId === m._id && 'bg-[#9747FF]/10')}
                  data-testid="message"
                >
                  <div className={cn('relative min-w-0 max-w-[80%] lg:max-w-[70%] flex flex-col', mine ? 'items-end' : 'items-start')} data-reactions>
                    {reactingTo === m._id && (
                      <div
                        className={cn(
                          'absolute bottom-full mb-2 z-20 flex items-center gap-0.5 p-1 rounded-full bg-white dark:bg-[#16181c] shadow-lg',
                          mine ? 'right-0' : 'left-0'
                        )}
                        data-testid="reaction-bar"
                      >
                        {QUICK_REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => toggleReaction(m._id, emoji)}
                            className="w-10 h-10 flex items-center justify-center rounded-full text-[20px] hover:bg-gray-100 dark:hover:bg-white/[0.08] active:scale-110 transition-transform cursor-pointer"
                          >
                            {emoji}
                          </button>
                        ))}
                        <span className="w-px h-6 mx-0.5 bg-gray-200 dark:bg-white/10" aria-hidden />
                        <button
                          type="button"
                          onClick={() => startReply(m)}
                          aria-label="Reply"
                          className="w-10 h-10 flex items-center justify-center rounded-full text-gray-700 dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.08] cursor-pointer"
                          data-testid="reply-button"
                        >
                          <Reply className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                    )}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => !m.isPending && setReactingTo(reactingTo === m._id ? null : m._id)}
                      onKeyDown={(e) => e.key === 'Enter' && !m.isPending && setReactingTo(m._id)}
                      className={cn(
                        'max-w-full min-w-0 text-[16px] leading-[1.45] [overflow-wrap:anywhere] whitespace-pre-wrap cursor-pointer outline-none',
                        mine
                          ? 'bg-[#9747FF] text-white rounded-[20px] rounded-br-[6px]'
                          : 'bg-white lg:bg-gray-100 dark:bg-[#16181c] lg:dark:bg-[#232425] text-[#111827] dark:text-[#e7e9ea] rounded-[20px] rounded-bl-[6px]',
                        sameAsPrev && (mine ? 'rounded-tr-[6px]' : 'rounded-tl-[6px]'),
                        photoOnly ? 'p-1' : 'px-4 py-2.5',
                        m.isPending && 'opacity-70'
                      )}
                    >
                      {m.replyPreview && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            jumpTo(m.replyTo);
                          }}
                          className={cn(
                            'block w-full min-w-0 mb-1.5 px-3 py-1.5 rounded-[12px] border-l-[3px] text-left cursor-pointer',
                            mine ? 'bg-white/15 border-white/70' : 'bg-gray-100 dark:bg-white/[0.06] lg:bg-white lg:dark:bg-white/[0.06] border-[#9747FF]'
                          )}
                          data-testid="reply-quote"
                        >
                          <span className={cn('block text-[13px] font-semibold', mine ? 'text-white' : 'text-[#9747FF]')}>
                            {m.replyPreview.senderId === myId ? 'You' : firstName}
                          </span>
                          <span className={cn('block text-[14px] truncate', mine ? 'text-white/85' : 'text-gray-600 dark:text-[#71767b]')}>
                            {m.replyPreview.content || (m.replyPreview.hasImage ? 'Photo' : 'Message')}
                          </span>
                        </button>
                      )}
                      {m.imageUrl && (
                        <img
                          src={m.isPending ? m.imageUrl : getImageUrl(m.imageUrl)}
                          alt="Photo"
                          loading="lazy"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!m.isPending) setViewingImageUrl(getImageUrl(m.imageUrl));
                          }}
                          className={cn('max-h-72 w-auto max-w-full rounded-[16px] object-cover', m.content && 'mb-2')}
                        />
                      )}
                      {m.content}
                    </div>
                    {reactions.length > 0 && (
                      <div className={cn('-mt-1.5 flex gap-1 z-10', mine ? 'mr-2' : 'ml-2')}>
                        {reactions.map((g) => (
                          <button
                            key={g.emoji}
                            type="button"
                            onClick={() => toggleReaction(m._id, g.emoji)}
                            aria-pressed={g.mine}
                            className={cn(
                              'h-[26px] px-2 inline-flex items-center gap-1 rounded-full text-[14px] shadow-sm cursor-pointer',
                              g.mine ? 'bg-[#9747FF]/15 text-[#7a2fe0]' : 'bg-white dark:bg-[#16181c] text-gray-700 dark:text-[#e7e9ea]'
                            )}
                          >
                            {g.emoji}
                            {g.count > 1 && <span className="text-[12px]">{g.count}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                    {(endOfRun || i === lastMineIndex) && (
                      <span className={cn('mt-1 flex items-center gap-1 text-[12px] text-gray-500 dark:text-[#71767b]', mine ? 'mr-1' : 'ml-1')}>
                        {m.isPending ? (
                          'Sending…'
                        ) : (
                          <>
                            {clock(m.createdAt)}
                            {mine && i === lastMineIndex &&
                              (m.read ? (
                                <span className="inline-flex items-center gap-0.5 text-[#9747FF]">
                                  <CheckCheck className="w-3.5 h-3.5" /> Seen
                                </span>
                              ) : (
                                <Check className="w-3.5 h-3.5" aria-label="Sent" />
                              ))}
                          </>
                        )}
                      </span>
                    )}
                  </div>
                </div>
                </SwipeToReply>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      <div className={cn('shrink-0 px-3 lg:px-5 pt-2 lg:pb-4', viewport?.keyboard ? 'pb-2' : 'pb-[max(12px,env(safe-area-inset-bottom))]')}>
        {sendError && (
          <p role="alert" className="mb-2 px-1 text-[14px] text-red-600 dark:text-red-400" data-testid="send-error">
            {sendError}
          </p>
        )}
        {isBlocked ? (
          <div className="py-3 flex flex-col items-center gap-1 text-center">
            <p className="text-[15px] text-gray-500 dark:text-[#71767b]">You blocked {firstName}.</p>
            <button type="button" onClick={unblock} className="h-[40px] px-3 text-[15px] font-medium text-[#9747FF] cursor-pointer">
              Unblock
            </button>
          </div>
        ) : (
          <>
            {replyingTo && (
              <div className="mb-2 mx-1 flex items-center gap-3 pl-3 pr-1 py-1.5 rounded-[14px] bg-white lg:bg-gray-100 dark:bg-[#16181c] lg:dark:bg-[#232425] border-l-[3px] border-[#9747FF]" data-testid="replying-to">
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] font-semibold text-[#9747FF]">Replying to {isMine(replyingTo) ? 'yourself' : firstName}</span>
                  <span className="block text-[14px] text-gray-600 dark:text-[#71767b] truncate">{replyingTo.content || (replyingTo.imageUrl ? 'Photo' : '')}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  aria-label="Cancel reply"
                  className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            {imagePreview && (
              <div className="relative inline-block mb-2 ml-1">
                <img src={imagePreview} alt="" className="w-20 h-20 object-cover rounded-[16px]" />
                <button
                  type="button"
                  onClick={removeImage}
                  disabled={isSending}
                  aria-label="Remove photo"
                  className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-gray-900 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                {isSending && uploadProgress > 0 && uploadProgress < 100 && (
                  <span className="absolute inset-0 rounded-[16px] bg-black/50 text-white text-[12px] font-semibold flex items-center justify-center">{uploadProgress}%</span>
                )}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
              className="flex items-end gap-2"
            >
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={onPickImage} />
              <div className="flex-1 min-w-0 flex items-end gap-1 pl-1.5 pr-4 rounded-[26px] bg-white lg:bg-gray-100 dark:bg-[#16181c] lg:dark:bg-[#232425]">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isSending}
                  aria-label="Add photo"
                  className="w-[44px] h-[48px] shrink-0 flex items-center justify-center text-gray-500 dark:text-[#71767b] hover:text-[#9747FF] cursor-pointer disabled:opacity-50"
                >
                  <Gallery size={22} color="currentColor" variant="Linear" />
                </button>
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={newMessage}
                  placeholder="Message"
                  aria-label="Message"
                  onChange={(e) => {
                    setNewMessage(e.target.value);
                    if (sendError) setSendError('');
                    resizeTextarea();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 1024) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  className="flex-1 min-w-0 py-[13px] max-h-[120px] bg-transparent border-0 outline-none focus:outline-none focus-visible:outline-none focus:ring-0 shadow-none resize-none text-[16px] leading-[22px] text-[#111827] dark:text-[#e7e9ea] placeholder:text-gray-400"
                  data-testid="composer"
                />
              </div>
              <button
                type="submit"
                disabled={isSending || (!newMessage.trim() && !imageFile)}
                aria-label="Send"
                className="w-[48px] h-[48px] shrink-0 rounded-full bg-[#9747FF] hover:bg-[#8534f0] text-white flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-default transition-colors"
                data-testid="send"
              >
                {isSending ? <Spinner size="sm" variant="white" /> : <Send2 size={22} color="currentColor" variant="Bold" />}
              </button>
            </form>
          </>
        )}
      </div>
    </section>
  ) : (
    <div className="hidden lg:flex flex-1 min-w-0 h-full rounded-[24px] bg-white dark:bg-black flex-col items-center justify-center text-center p-8">
      <span className="w-[72px] h-[72px] rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
        <Messages2 size={32} color="currentColor" variant="Linear" />
      </span>
      <p className="mt-4 text-[17px] font-semibold text-[#111827] dark:text-[#e7e9ea]">Pick a chat</p>
    </div>
  );

  return (
    <div className="w-full">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>
        <main className="col-span-1 lg:col-span-9 min-w-0 px-1 lg:px-0">
          <div className="flex flex-col lg:flex-row lg:gap-6 lg:h-[calc(100dvh-112px)] lg:min-h-[520px]">
            {list}
            {chat}
          </div>
        </main>
      </div>

      {/* Chat options */}
      <ActionScreen open={isMenuOpen} onClose={() => setIsMenuOpen(false)} title="" testId="chat-options">
        {selected && (
          <>
            <div className="flex flex-col items-center text-center pt-2">
              <PersonAvatar person={selected.otherUser} size={80} />
              <p className="mt-4 text-[20px] font-semibold text-[#111827] dark:text-[#e7e9ea] flex items-baseline gap-1.5">
                {otherName}
                {selected.otherUser?.isVerified && <VerifiedBadge size="md" showTooltip={false} />}
              </p>
              {selected.otherUser?.role && (
                <p className="mt-1 text-[15px] text-gray-500 dark:text-[#71767b] capitalize">{selected.otherUser.role}</p>
              )}
            </div>
            <div className="mt-6 flex flex-col">
              {profileHref && <MenuRow icon={Profile} label="View profile" href={profileHref} testId="view-profile" />}
              {isBlocked ? (
                <MenuRow icon={Slash} label="Unblock" onClick={unblock} testId="unblock" />
              ) : (
                <MenuRow
                  icon={Slash}
                  label={`Block ${firstName}`}
                  danger
                  onClick={() => {
                    setBlockError('');
                    setIsBlockOpen(true);
                  }}
                  testId="block"
                />
              )}
            </div>
          </>
        )}
      </ActionScreen>

      {/* Block */}
      <ActionScreen
        open={isBlockOpen}
        onClose={() => setIsBlockOpen(false)}
        title=""
        center
        busy={isBlocking}
        testId="block-screen"
        footer={
          <button type="button" onClick={block} disabled={isBlocking} className={DANGER_BUTTON} data-testid="confirm-block">
            {isBlocking ? <Spinner size="sm" variant="white" /> : 'Block'}
          </button>
        }
      >
        <div className="flex flex-col items-center text-center">
          <span className="w-[88px] h-[88px] rounded-full bg-red-50 dark:bg-red-500/10 text-red-600 flex items-center justify-center">
            <Slash size={36} color="currentColor" variant="Linear" />
          </span>
          <p className="mt-6 text-[24px] font-bold text-[#111827] dark:text-[#e7e9ea]">Block {firstName}?</p>
          <p className="mt-2 max-w-[300px] text-[15px] text-gray-500 dark:text-[#71767b]">They won't be able to message you.</p>
        </div>
        {blockError && <ErrorLine>{blockError}</ErrorLine>}
      </ActionScreen>

      {/* Photo */}
      {viewingImageUrl && (
        <div className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4" onClick={() => setViewingImageUrl(null)}>
          <div className="absolute top-[max(16px,env(safe-area-inset-top))] right-4 flex items-center gap-2">
            <a
              href={viewingImageUrl}
              download
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              aria-label="Download"
            >
              <Download className="w-5 h-5" />
            </a>
            <button type="button" onClick={() => setViewingImageUrl(null)} className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer" aria-label="Close">
              <X className="w-5 h-5" />
            </button>
          </div>
          <img src={viewingImageUrl} alt="" className="max-w-full max-h-[85vh] object-contain rounded-[16px]" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
