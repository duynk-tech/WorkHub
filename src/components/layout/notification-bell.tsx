'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  Bell, BellOff, CheckCheck, Settings, Package, ListChecks, MessageSquare, FileCheck2,
  CalendarDays, ShieldAlert, Wallet, BarChart3, CalendarClock, Inbox,
} from 'lucide-react';
import { Spinner } from '@/components/ui';
import { useToast } from '@/components/ui/toast';
import {
  inferNotificationKind, cleanNotificationBody, groupNotificationsByDay, shortRelativeTime, internalHref,
  NOTIFICATION_KIND_LABEL, type NotificationKind,
} from '@/lib/notification-display';
import { markNotificationReadAction, markAllNotificationsReadAction } from '@/server/modules/notify/actions';
import { fmtDate } from '@/lib/date';
import type { TopbarNotification } from './topbar';

const KIND_ICON: Record<NotificationKind, React.ComponentType<{ size?: number }>> = {
  inventory: Package,
  task: ListChecks,
  comment: MessageSquare,
  approval: FileCheck2,
  leave: CalendarDays,
  security: ShieldAlert,
  debt: Wallet,
  report: BarChart3,
  calendar: CalendarClock,
  system: Bell,
};

type Filter = 'all' | 'unread';

/**
 * Chuông + khung thông báo trên thanh trên cùng.
 * Đánh dấu đã đọc cập nhật giao diện ngay (lạc quan), máy chủ ghi sau;
 * lượt làm mới định kỳ của app-shell sẽ mang số liệu thật về.
 */
export function NotificationBell({
  notifications, unreadCount, open, onOpenChange,
}: {
  notifications: TopbarNotification[];
  unreadCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [localRead, setLocalRead] = useState<Set<number>>(() => new Set());
  const [allReadAt, setAllReadAt] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const [now, setNow] = useState(() => new Date());
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const isRead = (n: TopbarNotification) =>
    !!n.readAt || localRead.has(n.id) || (allReadAt !== null && new Date(n.createdAt).getTime() <= allReadAt);

  // Số chưa đọc: lấy số của máy chủ, trừ những cái vừa đánh dấu ở máy này mà máy chủ chưa kịp báo lại
  const shownUnread = allReadAt !== null
    ? notifications.filter((n) => !isRead(n)).length
    : Math.max(0, unreadCount - notifications.filter((n) => !n.readAt && localRead.has(n.id)).length);

  // Máy chủ đã xác nhận hết chưa đọc → bỏ lớp lạc quan
  useEffect(() => {
    if (allReadAt !== null && unreadCount === 0) setAllReadAt(null);
  }, [unreadCount, allReadAt]);

  useEffect(() => {
    if (!open) return;
    setNow(new Date());
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    // Đưa focus vào khung để dùng phím ngay
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[data-notif-tab][aria-selected="true"]')?.focus());
    return () => window.clearInterval(t);
  }, [open]);

  const visible = useMemo(
    () => (filter === 'unread' ? notifications.filter((n) => !isRead(n)) : notifications),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filter, notifications, localRead, allReadAt],
  );
  const groups = useMemo(() => groupNotificationsByDay(visible, now), [visible, now]);

  const close = (refocus = true) => {
    onOpenChange(false);
    if (refocus) buttonRef.current?.focus();
  };

  const markRead = (n: TopbarNotification) => {
    if (isRead(n)) return;
    setLocalRead((s) => new Set(s).add(n.id));
    markNotificationReadAction(n.id).catch(() => {
      setLocalRead((s) => { const next = new Set(s); next.delete(n.id); return next; });
    });
  };

  const markAll = () => {
    const stamp = Date.now();
    setAllReadAt(stamp);
    startTransition(async () => {
      try {
        const res = await markAllNotificationsReadAction();
        if (!res.ok) throw new Error(res.message);
      } catch {
        setAllReadAt(null);
        toast.error('Chưa đánh dấu được, vui lòng thử lại');
      }
    });
  };

  const openItem = (n: TopbarNotification) => {
    markRead(n);
    const href = internalHref(n.linkUrl);
    if (href) {
      close(false);
      router.push(href);
    }
  };

  // Phím mũi tên đi giữa các thông báo; Esc đóng khung
  const onPanelKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[data-notif-item]') ?? []);
    if (!items.length) return;
    e.preventDefault();
    const idx = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'Home' ? 0
      : e.key === 'End' ? items.length - 1
      : e.key === 'ArrowDown' ? (idx < 0 ? 0 : Math.min(idx + 1, items.length - 1))
      : Math.max(idx - 1, 0);
    items[next].focus();
  };

  const onTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const nextFilter: Filter = filter === 'all' ? 'unread' : 'all';
    setFilter(nextFilter);
    panelRef.current?.querySelector<HTMLElement>(`[data-notif-tab="${nextFilter}"]`)?.focus();
  };

  const badgeText = shownUnread > 99 ? '99+' : String(shownUnread);

  return (
    <div style={{ position: 'relative' }}>
      <button
        ref={buttonRef}
        type="button"
        className="btn btn-ghost btn-sm btn-icon"
        onClick={() => onOpenChange(!open)}
        aria-label={shownUnread > 0 ? `Thông báo, ${shownUnread} chưa đọc` : 'Thông báo'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? 'notif-panel' : undefined}
      >
        <Bell />
        {shownUnread > 0 && <span className="notif-count" aria-hidden>{badgeText}</span>}
      </button>

      {open && (
        <div
          ref={panelRef}
          id="notif-panel"
          role="dialog"
          aria-label="Thông báo"
          className="dropdown notif-panel"
          onKeyDown={onPanelKeyDown}
        >
          <div className="notif-head">
            <div className="notif-title">
              Thông báo
              {shownUnread > 0 && <span className="badge badge-brand">{badgeText} mới</span>}
            </div>
            <div className="notif-head-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm notif-mark-all"
                onClick={markAll}
                disabled={shownUnread === 0 || pending}
                title="Đánh dấu tất cả là đã đọc"
              >
                {pending ? <Spinner /> : <CheckCheck size={15} />}
                <span className="notif-mark-all-text">Đọc tất cả</span>
              </button>
              <Link
                href="/profile?tab=notifications"
                className="btn btn-ghost btn-sm btn-icon"
                aria-label="Cài đặt thông báo"
                title="Cài đặt thông báo"
                onClick={() => close(false)}
              >
                <Settings size={15} />
              </Link>
            </div>
          </div>

          <div className="notif-tabs" role="tablist" aria-label="Lọc thông báo">
            {(['all', 'unread'] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                data-notif-tab={f}
                aria-selected={filter === f}
                aria-controls="notif-list"
                tabIndex={filter === f ? 0 : -1}
                className="notif-tab"
                onClick={() => setFilter(f)}
                onKeyDown={onTabKeyDown}
              >
                {f === 'all' ? 'Tất cả' : 'Chưa đọc'}
                {f === 'unread' && shownUnread > 0 && <span className="notif-tab-count">{badgeText}</span>}
              </button>
            ))}
          </div>

          <div id="notif-list" role="tabpanel" className="notif-list" aria-busy={pending || undefined}>
            {groups.length === 0 ? (
              <div className="notif-empty">
                <div className="empty-state-icon">{filter === 'unread' ? <Inbox size={20} /> : <BellOff size={20} />}</div>
                <div className="notif-empty-title">{filter === 'unread' ? 'Bạn đã xem hết thông báo' : 'Chưa có thông báo nào'}</div>
                <div className="hint">
                  {filter === 'unread'
                    ? 'Thông báo mới về công việc, phê duyệt hay kho sẽ hiện ở đây.'
                    : 'Khi có việc mới, đơn cần duyệt hay cảnh báo kho, bạn sẽ thấy ở đây.'}
                </div>
              </div>
            ) : (
              groups.map((g) => (
                <section key={g.key} aria-labelledby={`notif-group-${g.key}`}>
                  <h3 className="notif-group-label" id={`notif-group-${g.key}`}>{g.label}</h3>
                  <ul className="notif-items">
                    {g.items.map((n) => {
                      const kind = inferNotificationKind(n);
                      const Icon = KIND_ICON[kind];
                      const read = isRead(n);
                      const summary = cleanNotificationBody(n.body);
                      return (
                        <li key={n.id}>
                          <button
                            type="button"
                            data-notif-item
                            className="notif-item"
                            data-unread={!read || undefined}
                            onClick={() => openItem(n)}
                            aria-label={`${read ? '' : 'Chưa đọc. '}${NOTIFICATION_KIND_LABEL[kind]}: ${n.title}. ${shortRelativeTime(n.createdAt, now)}`}
                          >
                            <span className="notif-icon" data-kind={kind} aria-hidden><Icon size={16} /></span>
                            <span className="notif-body">
                              <span className="notif-item-top">
                                <span className="notif-item-title">{n.title}</span>
                                <time className="notif-time" dateTime={new Date(n.createdAt).toISOString()} title={fmtDate(n.createdAt, 'HH:mm dd/MM/yyyy')}>
                                  {shortRelativeTime(n.createdAt, now)}
                                </time>
                              </span>
                              {summary && <span className="notif-item-desc">{summary}</span>}
                              <span className="notif-item-kind">{NOTIFICATION_KIND_LABEL[kind]}</span>
                            </span>
                            {!read && <span className="notif-unread-dot" aria-hidden />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))
            )}
          </div>

          {notifications.length > 0 && (
            <div className="notif-foot">
              <span className="hint">Hiển thị {notifications.length} thông báo gần nhất</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
