'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { nextFocusIndex } from '@/lib/nav-rail';

const GAP = 6;
const EDGE = 8;

/**
 * Khung nổi cạnh thanh icon: tiêu đề + danh sách mục (role="menuitem").
 *
 * - Vẽ qua portal nên không bị cắt bởi vùng cuộn của sidebar.
 * - Mở ra là focus vào mục đang chọn (hoặc mục đầu); ↑/↓/Home/End di chuyển,
 *   Esc / ← / Tab đóng và trả focus về icon; bấm ra ngoài thì đóng.
 * - Cuộn trang hay đổi kích thước cửa sổ thì đóng, vì toạ độ đã đo không còn đúng.
 */
export function NavFlyout({
  id, anchor, title, subtitle, align = 'top', onClose, children,
}: {
  id: string;
  anchor: HTMLElement;
  title: string;
  subtitle?: string;
  /** 'top': mép trên ngang icon (menu nhóm). 'bottom': mép dưới ngang icon (menu tài khoản ở đáy). */
  align?: 'top' | 'bottom';
  /** restoreFocus = true khi đóng bằng bàn phím: focus quay về icon mở menu. */
  onClose: (restoreFocus: boolean) => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a = anchor.getBoundingClientRect();
    const rail = anchor.closest('.sidebar')?.getBoundingClientRect();
    const h = el.offsetHeight;
    const wanted = align === 'top' ? a.top - GAP : a.bottom - h + GAP;
    const top = Math.max(EDGE, Math.min(wanted, window.innerHeight - h - EDGE));
    setPos({ top, left: (rail?.right ?? a.right) + GAP });
  }, [anchor, align]);

  // Focus mục đang chọn, không có thì mục đầu tiên
  useEffect(() => {
    if (!pos) return;
    const el = ref.current;
    const target = el?.querySelector<HTMLElement>('[role="menuitem"][aria-current="page"]')
      ?? el?.querySelector<HTMLElement>('[role="menuitem"]');
    target?.focus({ preventScroll: true });
  }, [pos !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.contains(t)) return;
      onCloseRef.current(false);
    };
    const onViewportChange = (e: Event) => {
      if (e.type === 'scroll' && ref.current?.contains(e.target as Node)) return;
      onCloseRef.current(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [anchor]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
      return;
    }
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = nextFocusIndex(current, e.key, items.length);
    if (next === null) return;
    e.preventDefault();
    items[next].focus();
  };

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-labelledby={`${id}-title`}
      className="nav-flyout"
      style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}
      onKeyDown={onKeyDown}
    >
      <div className="nav-flyout-head" role="none">
        <div id={`${id}-title`} className="nav-flyout-title">{title}</div>
        {subtitle && <div className="nav-flyout-sub">{subtitle}</div>}
      </div>
      <div className="nav-flyout-list" role="none">{children}</div>
    </div>,
    document.body,
  );
}
