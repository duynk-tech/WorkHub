'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  PanelLeft, X, ChevronRight, ChevronsUpDown, LogOut, UserRound,
  ShoppingCart, Boxes, Wrench, ListChecks, Users, BarChart3, Laptop, ShieldCheck, Folder,
  type LucideIcon,
} from 'lucide-react';
import type { NavItem, NavSection } from '@/lib/nav';
import {
  NAV_CATEGORIES, sectionCategory, findActiveHref, buildRailEntries, findActiveEntryKey, entryBadgeCount,
  type RailEntry,
} from '@/lib/nav-rail';
import { Avatar } from '@/components/ui';
import { logoutAction } from '@/server/modules/auth/actions';
import type { TopbarUser } from './topbar';
import { NAV_ICONS } from './icons';
import { NavFlyout } from './nav-flyout';
import { cn } from '@/lib/utils';

/** Icon nav kiểu fmp-web: 18px, nét 1.5px tuyệt đối — sắc nét, không bị CSS scale. */
const NAV_ICON_PROPS = { size: 18, strokeWidth: 1.5, absoluteStrokeWidth: true } as const;
const RAIL_ICON_PROPS = { size: 20, strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

const GROUP_ICONS: Record<string, LucideIcon> = {
  'Kinh doanh': ShoppingCart,
  'Mua hàng & Kho': Boxes,
  'Dịch vụ': Wrench,
  'Công việc': ListChecks,
  'Nhân sự': Users,
  'Báo cáo': BarChart3,
  'Báo cáo & Chứng từ': BarChart3,
  'Tiện ích': Laptop,
  'Quản trị': ShieldCheck,
};

const USER_MENU_KEY = 'user';

interface Props {
  sections: NavSection[];
  appName: string;
  logoUrl?: string | null;
  logoText?: string;
  badges: Record<string, number>;
  user?: TopbarUser;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  /** true = thanh icon hẹp + flyout (mặc định); false = danh sách rộng có nhãn. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

const badgeText = (n: number) => (n > 99 ? '99+' : String(n));
const withCount = (label: string, n: number) => (n > 0 ? `${label} (${n})` : label);

export function Sidebar({
  sections, appName, logoUrl, logoText, badges, user, mobileOpen, onCloseMobile, collapsed, onToggleCollapsed,
}: Props) {
  const pathname = usePathname();
  const [isMobile, setIsMobile] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{ top: number; text: string } | null>(null);
  /** Chỉ một flyout mở mỗi lúc: key của ô đang mở (nhóm hoặc menu tài khoản). */
  const [openKey, setOpenKey] = useState<string | null>(null);
  const anchors = useRef(new Map<string, HTMLElement>());
  const idBase = useId().replace(/:/g, '');

  // matchMedia chỉ báo khi thật sự qua ngưỡng 1024px, không chạy lại ở mỗi sự kiện resize
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Drawer mobile: Esc để đóng, khoá cuộn trang phía sau
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseMobile(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trên điện thoại luôn là ngăn kéo danh sách rộng, không dùng thanh icon + flyout
  const isRail = collapsed && !mobileOpen && !isMobile;

  useEffect(() => {
    onCloseMobile();
    setTooltip(null);
    setPendingHref(null);
    setOpenKey(null);
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setTooltip(null);
    setOpenKey(null);
  }, [isRail]);

  const current = pendingHref ?? pathname;
  const menuSections = useMemo(() => sections.filter((s) => s.items.length > 0), [sections]);
  const activeHref = useMemo(() => findActiveHref(menuSections, current), [menuSections, current]);
  const isActive = (href: string) => href === activeHref;

  const navigate = (href: string) => {
    if (pathname !== href) setPendingHref(href);
    setOpenKey(null);
  };

  const showTooltip = (e: React.SyntheticEvent<HTMLElement>, text: string) => {
    if (!isRail) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltip({ top: rect.top + rect.height / 2, text });
  };
  const hideTooltip = () => setTooltip(null);

  const registerAnchor = (key: string) => (el: HTMLElement | null) => {
    if (el) anchors.current.set(key, el);
    else anchors.current.delete(key);
  };
  const toggleFlyout = (key: string) => {
    setTooltip(null);
    setOpenKey((k) => (k === key ? null : key));
  };
  const closeFlyout = (restoreFocus: boolean) => {
    const key = openKey;
    setOpenKey(null);
    if (restoreFocus && key) anchors.current.get(key)?.focus();
  };

  const displayLogoLetter = logoText?.trim() || appName.slice(0, 1).toUpperCase() || 'W';
  const logo = (
    <span
      className={`login-logo ${logoUrl ? 'has-image' : ''}`}
      style={{ overflow: 'hidden', ...(logoUrl ? { background: 'transparent', boxShadow: 'none' } : {}) }}
    >
      {isRail ? (
        <>
          <span className="logo-letter">
            {logoUrl ? <img src={logoUrl} alt={appName} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : displayLogoLetter}
          </span>
          {!logoUrl && <PanelLeft className="logo-expand-icon" size={18} />}
        </>
      ) : logoUrl ? (
        <img src={logoUrl} alt={appName} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      ) : (
        displayLogoLetter
      )}
    </span>
  );

  const userMenuAnchor = openKey === USER_MENU_KEY ? anchors.current.get(USER_MENU_KEY) : undefined;

  return (
    <>
      {mobileOpen && <div className="sidebar-backdrop" onClick={onCloseMobile} aria-hidden />}

      <aside
        className={cn('sidebar', isRail && 'sidebar-collapsed', mobileOpen && 'sidebar-mobile-open')}
        aria-label="Menu chính"
        // Drawer đang ẩn ngoài màn hình thì không cho Tab vào các link bên trong
        inert={isMobile && !mobileOpen ? true : undefined}
      >
        <div className="sidebar-head">
          {isRail ? (
            <button
              type="button"
              className="sidebar-brand-btn"
              onClick={onToggleCollapsed}
              onMouseEnter={(e) => showTooltip(e, 'Mở rộng menu')}
              onMouseLeave={hideTooltip}
              onFocus={(e) => showTooltip(e, 'Mở rộng menu')}
              onBlur={hideTooltip}
              aria-label="Mở rộng menu"
            >
              {logo}
            </button>
          ) : (
            <Link href="/dashboard" className="sidebar-brand">
              {logo}
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span className="sidebar-brand-text">{appName}</span>
                <span className="sidebar-brand-sub">Operations console</span>
              </span>
            </Link>
          )}
          <button className="btn btn-ghost btn-sm btn-icon sidebar-close-btn" onClick={onCloseMobile} aria-label="Đóng menu">
            <X />
          </button>
        </div>

        <nav className="sidebar-nav scrollbar-none" onScroll={hideTooltip} aria-label="Điều hướng">
          {isRail ? (
            <RailNav
              sections={menuSections}
              badges={badges}
              activeHref={activeHref}
              openKey={openKey}
              idBase={idBase}
              anchors={anchors.current}
              registerAnchor={registerAnchor}
              onToggle={toggleFlyout}
              onClose={closeFlyout}
              onNavigate={navigate}
              showTooltip={showTooltip}
              hideTooltip={hideTooltip}
            />
          ) : (
            <WideNav sections={menuSections} badges={badges} pathname={pathname} isActive={isActive} onNavigate={navigate} />
          )}
        </nav>

        <div className="sidebar-footer">
          {user && (
            <button
              ref={registerAnchor(USER_MENU_KEY)}
              type="button"
              className="sidebar-user-btn"
              data-open={openKey === USER_MENU_KEY}
              aria-haspopup="menu"
              aria-expanded={openKey === USER_MENU_KEY}
              aria-controls={openKey === USER_MENU_KEY ? `${idBase}-user` : undefined}
              aria-label={`Tài khoản: ${user.fullName}`}
              onClick={() => toggleFlyout(USER_MENU_KEY)}
              onMouseEnter={(e) => openKey !== USER_MENU_KEY && showTooltip(e, user.fullName)}
              onMouseLeave={hideTooltip}
              onFocus={(e) => openKey !== USER_MENU_KEY && showTooltip(e, user.fullName)}
              onBlur={hideTooltip}
            >
              <Avatar name={user.fullName} src={user.avatarUrl} size="sm" />
              {!isRail && (
                <>
                  <span className="sidebar-user-meta">
                    <span className="sidebar-user-name">{user.fullName}</span>
                    <span className="sidebar-user-handle">{user.username}</span>
                  </span>
                  <ChevronsUpDown size={15} className="sidebar-user-chevron" aria-hidden />
                </>
              )}
            </button>
          )}
        </div>

        {/* Tooltip nổi ngoài container cuộn, không bị che khuất và cho phép sidebar cuộn tự do */}
        {isRail && tooltip && (
          <div className="sidebar-floating-tooltip" style={{ top: tooltip.top }} aria-hidden>
            {tooltip.text}
          </div>
        )}
      </aside>

      {user && userMenuAnchor && (
        <NavFlyout
          id={`${idBase}-user`}
          anchor={userMenuAnchor}
          title={user.fullName}
          subtitle={`@${user.username}`}
          align="bottom"
          onClose={closeFlyout}
        >
          <Link href="/profile" prefetch={false} role="menuitem" tabIndex={-1} className="nav-flyout-item"
            aria-current={pathname === '/profile' ? 'page' : undefined} data-active={pathname === '/profile'}
            onClick={() => navigate('/profile')}>
            <UserRound {...NAV_ICON_PROPS} aria-hidden />
            <span className="nav-flyout-label">Hồ sơ cá nhân</span>
          </Link>
          <form action={logoutAction} role="none">
            <button type="submit" role="menuitem" tabIndex={-1} className="nav-flyout-item nav-flyout-item-danger">
              <LogOut {...NAV_ICON_PROPS} aria-hidden />
              <span className="nav-flyout-label">Đăng xuất</span>
            </button>
          </form>
        </NavFlyout>
      )}
    </>
  );
}

/* ── Thanh icon hẹp + flyout ─────────────────────────────── */

function RailNav({
  sections, badges, activeHref, openKey, idBase, anchors, registerAnchor, onToggle, onClose, onNavigate,
  showTooltip, hideTooltip,
}: {
  sections: NavSection[];
  badges: Record<string, number>;
  activeHref: string | null;
  openKey: string | null;
  idBase: string;
  anchors: Map<string, HTMLElement>;
  registerAnchor: (key: string) => (el: HTMLElement | null) => void;
  onToggle: (key: string) => void;
  onClose: (restoreFocus: boolean) => void;
  onNavigate: (href: string) => void;
  showTooltip: (e: React.SyntheticEvent<HTMLElement>, text: string) => void;
  hideTooltip: () => void;
}) {
  const entries = useMemo(() => buildRailEntries(sections), [sections]);
  const activeKey = findActiveEntryKey(entries, activeHref);
  const flyoutId = (i: number) => `${idBase}-flyout-${i}`;

  return (
    <ul className="nav-rail" role="list">
      {entries.map((entry, i) => {
        const divider = i > 0 && entries[i - 1].category !== entry.category;
        const count = entryBadgeCount(entry, badges);
        const active = entry.key === activeKey;

        if (entry.kind === 'link') {
          const Icon = NAV_ICONS[entry.item.icon] ?? Folder;
          const label = withCount(entry.item.label, count);
          return (
            <li key={entry.key} className={cn(divider && 'nav-rail-divided')}>
              <Link
                href={entry.item.href}
                prefetch={false}
                className="nav-rail-btn"
                data-active={active}
                aria-current={active ? 'page' : undefined}
                aria-label={label}
                onClick={() => onNavigate(entry.item.href)}
                onMouseEnter={(e) => showTooltip(e, label)}
                onMouseLeave={hideTooltip}
                onFocus={(e) => showTooltip(e, label)}
                onBlur={hideTooltip}
              >
                <Icon {...RAIL_ICON_PROPS} aria-hidden />
                {count > 0 && <span className="nav-rail-dot" aria-hidden />}
              </Link>
            </li>
          );
        }

        const Icon = GROUP_ICONS[entry.title] ?? Folder;
        const open = openKey === entry.key;
        const label = withCount(entry.title, count);
        const anchor = open ? anchors.get(entry.key) : undefined;
        return (
          <li key={entry.key} className={cn(divider && 'nav-rail-divided')}>
            <button
              ref={registerAnchor(entry.key)}
              type="button"
              className="nav-rail-btn"
              data-active={active}
              data-open={open}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-controls={open ? flyoutId(i) : undefined}
              aria-label={active ? `${label}, đang ở nhóm này` : label}
              onClick={() => onToggle(entry.key)}
              onKeyDown={(e) => {
                if ((e.key === 'ArrowRight' || e.key === 'ArrowDown') && !open) {
                  e.preventDefault();
                  onToggle(entry.key);
                }
              }}
              onMouseEnter={(e) => !open && showTooltip(e, label)}
              onMouseLeave={hideTooltip}
              onFocus={(e) => !open && showTooltip(e, label)}
              onBlur={hideTooltip}
            >
              <Icon {...RAIL_ICON_PROPS} aria-hidden />
              {count > 0 && <span className="nav-rail-dot" aria-hidden />}
            </button>
            {anchor && (
              <NavFlyout id={flyoutId(i)} anchor={anchor} title={entry.title} onClose={onClose}>
                {entry.items.map((item) => (
                  <FlyoutLink key={item.href} item={item} badges={badges} active={item.href === activeHref} onNavigate={onNavigate} />
                ))}
              </NavFlyout>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function FlyoutLink({ item, badges, active, onNavigate }: {
  item: NavItem; badges: Record<string, number>; active: boolean; onNavigate: (href: string) => void;
}) {
  const Icon = NAV_ICONS[item.icon] ?? Folder;
  const count = item.badgeKey ? badges[item.badgeKey] ?? 0 : 0;
  return (
    <Link
      href={item.href}
      prefetch={false}
      role="menuitem"
      tabIndex={-1}
      className="nav-flyout-item"
      data-active={active}
      aria-current={active ? 'page' : undefined}
      onClick={() => onNavigate(item.href)}
    >
      <Icon {...NAV_ICON_PROPS} aria-hidden />
      <span className="nav-flyout-label">{item.label}</span>
      {count > 0 && <span className="nav-badge" aria-label={`${count} mục`}>{badgeText(count)}</span>}
    </Link>
  );
}

/* ── Danh sách rộng có nhãn (tuỳ chọn trên máy tính, luôn dùng trong ngăn kéo điện thoại) ── */

function WideNav({ sections, badges, pathname, isActive, onNavigate }: {
  sections: NavSection[];
  badges: Record<string, number>;
  pathname: string;
  isActive: (href: string) => boolean;
  onNavigate: (href: string) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const activeRouteHref = findActiveHref(sections, pathname);

  // Tự mở nhóm chứa trang đang xem
  useEffect(() => {
    const section = sections.find((s) => s.title && s.items.some((i) => i.href === activeRouteHref));
    if (section?.title) setExpanded((prev) => (prev[section.title!] ? prev : { ...prev, [section.title!]: true }));
  }, [activeRouteHref, sections]);

  return (
    <>
      {NAV_CATEGORIES.map((cat) => {
        const catSections = sections.filter((s) => sectionCategory(s) === cat);
        if (catSections.length === 0) return null;
        return (
          <div key={cat} className="nav-category-block">
            <div className="nav-category">{cat}</div>
            {catSections.map((section, idx) => {
              if (!section.title) {
                return section.items.map((item) => {
                  const Icon = NAV_ICONS[item.icon];
                  const count = item.badgeKey ? badges[item.badgeKey] ?? 0 : 0;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      prefetch={false}
                      className="nav-item"
                      data-active={isActive(item.href)}
                      aria-current={isActive(item.href) ? 'page' : undefined}
                      onClick={() => onNavigate(item.href)}
                    >
                      {Icon && <Icon {...NAV_ICON_PROPS} aria-hidden />}
                      <span style={{ flex: 1 }}>{item.label}</span>
                      {count > 0 && <span className="nav-badge" aria-label={`${count} mục`}>{badgeText(count)}</span>}
                    </Link>
                  );
                });
              }

              const GroupIcon = GROUP_ICONS[section.title] ?? Folder;
              const isOpen = expanded[section.title] ?? false;
              const hasActiveChild = section.items.some((item) => isActive(item.href));
              const groupBadgeCount = section.items.reduce(
                (sum, item) => sum + (item.badgeKey ? badges[item.badgeKey] ?? 0 : 0),
                0,
              );
              const groupId = `nav-group-${cat}-${idx}`;

              return (
                <div key={`${cat}-${section.title}`} className="nav-group">
                  <button
                    type="button"
                    className="nav-group-toggle"
                    data-open={isOpen}
                    data-has-active={hasActiveChild}
                    aria-expanded={isOpen}
                    aria-controls={groupId}
                    onClick={() => setExpanded((prev) => ({ ...prev, [section.title!]: !prev[section.title!] }))}
                  >
                    <GroupIcon className="nav-group-icon" {...NAV_ICON_PROPS} aria-hidden />
                    <span className="nav-group-label">{section.title}</span>
                    {!isOpen && groupBadgeCount > 0 && <span className="nav-badge">{badgeText(groupBadgeCount)}</span>}
                    <ChevronRight className="nav-group-chevron" aria-hidden />
                  </button>

                  {isOpen && (
                    <div id={groupId} className="nav-submenu">
                      {section.items.map((item) => {
                        const count = item.badgeKey ? badges[item.badgeKey] ?? 0 : 0;
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            prefetch={false}
                            className="nav-subitem"
                            data-active={isActive(item.href)}
                            aria-current={isActive(item.href) ? 'page' : undefined}
                            onClick={() => onNavigate(item.href)}
                          >
                            <span style={{ flex: 1 }}>{item.label}</span>
                            {count > 0 && <span className="nav-badge" aria-label={`${count} mục`}>{badgeText(count)}</span>}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}
