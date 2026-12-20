import { GlassNavOptics } from './GlassNavOptics';
import { useText } from '../i18n/context';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpCircle, AudioLines, Bug, Copy, Heart, House, ListMusic, Menu, Minus, Music2, PanelLeftClose, PanelLeftOpen, Plus, Radio, Search, Settings2, SlidersHorizontal, Square, X } from 'lucide-react';

import { APP_NAME } from '../shared/app-info';
import { formatCount } from '../shared/customization';
import { useConnectionPhase } from '../data/network';

export type Page = 'player' | 'search' | 'library' | 'favorites' | 'menu' | 'settings' | 'diagnostics' | 'recent' | 'mixes';

interface RadioShortcutProps { openRadio(): void; radioActive: boolean }

// Luma's own radio is offered in every section, the VK Music pane included; only
// the guest's own «Радио» entry is hidden inside the embedded site.
function RadioShortcut({ place, openRadio, radioActive }: RadioShortcutProps & { place: 'sidebar' | 'title' }) {
  const t = useText();
  const label = t('Радио');
  const icon = <Radio size={18} aria-hidden="true" />;
  return <button type="button" className={`radio-shortcut radio-${place}${place === 'sidebar' ? ' nav-item' : place === 'title' ? ' icon-button' : ''}`}
    aria-label={label} title={label} aria-current={radioActive ? 'page' : undefined} onClick={openRadio}>
    {place === 'sidebar' ? <><span className="nav-glyph">{icon}</span><span className="nav-copy">{label}</span></> : icon}
  </button>;
}

interface TitleBarProps extends RadioShortcutProps {
  openSettings(): void;
  settingsActive: boolean;
  glass: boolean;
  addMusic(): void;
  busy: boolean;
}

export function TitleBar({ openSettings, settingsActive, glass, addMusic, busy, openRadio, radioActive }: TitleBarProps) {
  const t = useText();
  const api = window.luma?.window;
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!api) return;
    void api.isMaximized().then(setMaximized).catch(() => undefined);
    return api.onMaximized(setMaximized);
  }, [api]);
  const windowButtons = api && <div className="window-buttons">
    <button type="button" onClick={api.minimize} title={t("Свернуть")} aria-label={t("Свернуть")}><Minus size={15} /></button>
    <button type="button" onClick={api.toggleMaximize} title={maximized ? t("Восстановить окно") : t("Развернуть")} aria-label={maximized ? t("Восстановить окно") : t("Развернуть")}>
      {maximized ? <Copy size={13} /> : <Square size={12} />}
    </button>
    <button type="button" className="window-close" onClick={api.close} title={t("Закрыть окно")} aria-label={t("Закрыть окно")}><X size={16} /></button>
  </div>;
  return (
    <header className={`title-bar${api ? ' native-title-bar' : ''}`}>
      {glass && (windowButtons ?? <span className="mac-lights" aria-hidden="true"><i /><i /><i /></span>)}
      <div className="wordmark" aria-label={APP_NAME}>
        <div className="brand-mark" aria-hidden="true"><AudioLines size={20} strokeWidth={2.05} /></div>
        <strong>{APP_NAME}</strong>
      </div>
      <div className="title-actions">
        <RadioShortcut place="title" openRadio={openRadio} radioActive={radioActive} />
        <button type="button" className="icon-button title-import" onClick={addMusic} disabled={busy}
          aria-label={busy ? t("Добавляем музыку") : t("Добавить музыку")} title={t("Добавить музыку (Ctrl+O)")}><Plus size={19} /></button>
        <button type="button" className="icon-button title-settings" onClick={openSettings} aria-current={settingsActive ? 'page' : undefined}
          aria-label={t("Настройки")} title={t("Настройки (Ctrl+,)")}><Settings2 size={18} /></button>
        {api ? !glass && windowButtons : <div className="web-status"><span />{t("Веб-превью")}</div>}
      </div>
    </header>
  );
}

const PRIMARY_PAGES = [
  { id: 'player', label: 'Главная', icon: House },
  { id: 'search', label: 'Поиск', icon: Search },
  { id: 'library', label: 'Медиатека', icon: Music2 },
] as const;
const MENU_PAGE = { id: 'menu', label: 'Меню', icon: Menu } as const;
const NAVIGATION = [...PRIMARY_PAGES, MENU_PAGE];

interface SidebarProps extends RadioShortcutProps {
  page: Page;
  navigate(page: Page): void;
  addMusic(): void;
  busy: boolean;
  count: number;
  fullNumbers: boolean;
  favoriteCount: number;
  queued: number;
  queueOpen: boolean;
  toggleQueue(): void;
  openEqualizer(): void;
  eqEnabled: boolean;
  compact: boolean;
  toggleCompact(): void;
  openUpdates(): void;
  updatesActive: boolean;
  updateAvailable: boolean;
}

export function Sidebar(props: SidebarProps) {
  const t = useText();
  const { page, navigate, addMusic, busy, count, favoriteCount, queued, queueOpen, toggleQueue, openEqualizer, compact, toggleCompact, openRadio, radioActive } = props;
  const connection = useConnectionPhase();
  const active = page === 'settings' || page === 'diagnostics' || page === 'favorites' || page === 'recent' ? 'menu' : page === 'mixes' ? 'library' : page;
  const expandLabel = compact ? t("Развернуть боковую панель") : t("Свернуть боковую панель");
  const railRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const rail = railRef.current;
    const lens = lensRef.current;
    if (!rail || !lens) return;
    // A selected shortcut takes precedence over its umbrella section (e.g. Favorites over Menu).
    const target = rail.querySelector<HTMLElement>('.sidebar-shortcuts .nav-item[aria-current="page"]')
      ?? rail.querySelector<HTMLElement>('.nav-group .nav-item[aria-current="page"]');
    if (!target) {
      lens.removeAttribute('data-aligned');
      return;
    }
    const align = () => {
      const railBox = rail.getBoundingClientRect();
      const bounds = target.getBoundingClientRect();
      if (!bounds.width || !bounds.height) {
        lens.removeAttribute('data-aligned');
        return;
      }
      lens.style.setProperty('--rail-lens-x', `${bounds.left - railBox.left + 1}px`);
      lens.style.setProperty('--rail-lens-y', `${bounds.top - railBox.top}px`);
      lens.style.setProperty('--rail-lens-width', `${Math.max(0, bounds.width - 2)}px`);
      lens.style.setProperty('--rail-lens-height', `${bounds.height}px`);
      lens.setAttribute('data-aligned', '');
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(rail);
    observer.observe(target);
    return () => observer.disconnect();
  }, [page, compact, radioActive, props.updatesActive]);
  return (
    <aside className="sidebar" aria-label={t("Навигация")}>
      <div className="sidebar-sections" ref={railRef}>
        <nav className="navigation" aria-label={t("Разделы плеера")}>
          <div className="nav-heading"><p className="overline nav-label">{t("Коллекция")}</p>
            <button type="button" className="icon-button sidebar-collapse" onClick={toggleCompact} aria-label={expandLabel} title={expandLabel} aria-pressed={compact}>
              {compact ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>
          <div className="nav-group">
            {NAVIGATION.map(({ id, icon: Icon, label }) => <button key={id} type="button" className="nav-item"
              title={t(label)} aria-label={t(label)} aria-current={active === id && !(id === 'player' && radioActive) ? 'page' : undefined} onClick={() => navigate(id)}>
              <span className="nav-glyph" aria-hidden="true"><Icon size={19} strokeWidth={1.8} /></span><span className="nav-copy">{t(label)}</span>
              {id === 'library' && <small className="nav-count" aria-hidden="true">{formatCount(count, props.fullNumbers, t.language)}</small>}
            </button>)}
            <span className="glass-nav-lens" aria-hidden="true" />
            <GlassNavOptics />
          </div>
        </nav>
        <section className="sidebar-shortcuts" aria-label={t("Быстрый доступ")}>
          <p className="overline nav-label">{t("Быстрый доступ")}</p>
          <button type="button" className="nav-item" title={t("Избранное")} aria-label={t("Избранное")} aria-current={page === 'favorites' ? 'page' : undefined} onClick={() => navigate('favorites')}>
            <Heart className="nav-glyph" size={17} /><span className="nav-copy">{t("Избранное")}</span>{favoriteCount > 0 && <small className="nav-count" aria-hidden="true">{formatCount(favoriteCount, props.fullNumbers, t.language)}</small>}
          </button>
          <button type="button" className="nav-item" title={t("Очередь")} aria-label={t("Очередь из боковой панели")}
            aria-pressed={queueOpen} aria-controls={queueOpen ? 'play-queue' : undefined} onClick={toggleQueue}>
            <ListMusic className="nav-glyph" size={18} /><span className="nav-copy">{t("Очередь")}</span>{queued > 0 && <small className="nav-count" aria-hidden="true">{formatCount(queued, props.fullNumbers, t.language)}</small>}
          </button>
          <button type="button" className="nav-item" title={t("Эквалайзер")} aria-label={t("Эквалайзер из боковой панели")} aria-haspopup="dialog" onClick={openEqualizer}>
            <SlidersHorizontal className="nav-glyph" size={17} /><span className="nav-copy">{t("Эквалайзер")}</span>{props.eqEnabled && <i className="enabled-dot" />}
          </button>
          <RadioShortcut place="sidebar" openRadio={openRadio} radioActive={radioActive} />
          <button type="button" className="nav-item" title={props.updateAvailable ? t("Доступно обновление Luma") : t("Обновления")}
            aria-label={props.updateAvailable ? t("Обновления приложения: доступна новая версия") : t("Обновления приложения")}
            aria-current={props.updatesActive ? 'page' : undefined} onClick={props.openUpdates}>
            <ArrowUpCircle className="nav-glyph" size={17} /><span className="nav-copy">{t("Обновления")}</span>
            {props.updateAvailable && <i className="update-dot" aria-hidden="true" />}
          </button>
        </section>
        <span className="sidebar-glass-lens" ref={lensRef} aria-hidden="true" />
      </div>
      <div className="sidebar-footer">
        <button type="button" className="button add-button" title={t("Добавить музыку (Ctrl+O)")} aria-label={busy ? t("Добавляем музыку") : t("Добавить музыку")} onClick={addMusic} disabled={busy}>
          <Plus size={18} /><span>{busy ? t("Добавляем…") : t("Добавить музыку")}</span>
        </button>
        <button type="button" className={`sidebar-diagnostic connection-${connection}`} aria-label={t("Диагностика из боковой панели")} title={t("Диагностика (Ctrl+Shift+L)")}
          aria-current={page === 'diagnostics' ? 'page' : undefined} onClick={() => navigate('diagnostics')}>
          <Bug size={17} /><span className="sidebar-diagnostic-copy"><strong>{t("Диагностика")}</strong><small><i />{connection === 'checking' ? t("Подключение..") : connection === 'online' ? t("Подключено") : t("Нет Соединения")}</small></span>
        </button>
      </div>
    </aside>
  );
}
