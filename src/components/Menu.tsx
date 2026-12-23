import { GlassDeckOptics } from './GlassNavOptics';
import { APP_NAME } from '../shared/app-info';
import { useText } from '../i18n/context';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, AudioLines, BarChart3, Bug, ChevronRight, Heart, History, Info, Music2, Radio, Settings2, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { formatCount } from '../shared/customization';
import { About } from './About';
import { Statistics } from './Statistics';
import type { StatisticsData } from './Statistics';

interface MenuItemProps {
  icon: LucideIcon;
  title: string;
  detail: string;
  select(): void;
  disabled?: boolean;
  dialog?: boolean;
  /** Extra marker next to the chevron, e.g. the orange dot for a new release. */
  flag?: string;
  section?: string;
}

export function MenuItem({ icon: Icon, title, detail, select, disabled, dialog, flag, section }: MenuItemProps) {
  const description = useId();
  return (
    <button type="button" className="menu-item" data-menu-section={section} onClick={select} disabled={disabled} aria-label={title} aria-describedby={description} aria-haspopup={dialog ? 'dialog' : undefined}>
      <span className="menu-item-icon" aria-hidden="true"><Icon size={19} strokeWidth={1.75} /></span>
      <span className="menu-item-copy"><strong>{title}</strong><small id={description}>{detail}</small></span>
      {flag && <i className={flag} aria-hidden="true" />}
      <ChevronRight className="menu-chevron" size={17} aria-hidden="true" />
    </button>
  );
}

export function MenuGroup({ label, children }: { label: string; children: ReactNode }) {
  return <section className="menu-group" aria-label={label}><h2 className="overline">{label}</h2><div className="menu-items">{children}</div></section>;
}


interface MenuPageProps {
  localCount: number;
  demoCount: number;
  fullNumbers: boolean;
  openSettings(): void;
  openLibrary(): void;
  openFavorites(): void;
  openRecent(): void;
  openMixes(): void;
  openDiagnostics(): void;
  openEqualizer(): void;
  openRadio(): void;
  statistics: StatisticsData;
}

export function MenuPage(props: MenuPageProps) {
  const t = useText();
  const [section, setSection] = useState<'about' | 'statistics'>();
  const heading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<{ top: number; section: 'about' | 'statistics' }>(null);
  function open(next: 'about' | 'statistics') {
    returnTo.current = { top: heading.current?.closest('main')?.scrollTop ?? 0, section: next };
    setSection(next);
  }
  useLayoutEffect(() => {
    const main = heading.current?.closest('main');
    if (!main || !returnTo.current) return;
    if (section) {
      main.scrollTo({ top: 0, behavior: 'instant' });
      heading.current?.focus({ preventScroll: true });
    } else {
      main.scrollTo({ top: returnTo.current.top, behavior: 'instant' });
      main.querySelector<HTMLButtonElement>(`[data-menu-section="${returnTo.current.section}"]`)?.focus({ preventScroll: true });
      returnTo.current = null;
    }
  }, [section]);
  return (
    <div className="page menu-page">
      {section && <GlassDeckOptics id="luma-menu-info-refraction" />}
      <header className="page-header">
        {section && <button type="button" className="icon-button hub-back" onClick={() => setSection(undefined)}
          aria-label={t("В меню")} title={t("В меню")}><ArrowLeft size={18} /></button>}
        <div><p className="overline page-kicker"><span />{APP_NAME}</p><h1 ref={heading} tabIndex={section ? -1 : undefined}>{section === 'about' ? t("О приложении") : section === 'statistics' ? t("Статистика") : t("Меню")}</h1></div>
      </header>
      <div className="menu-body">
        {section === 'about' ? <About /> : section === 'statistics' ? <Statistics data={props.statistics} /> : <>
          <section className="menu-profile" aria-label={t("Профиль Luma")}>
            <div className="menu-profile-logo"><AudioLines size={27} strokeWidth={1.85} /></div>
            <div>
              <h2>{APP_NAME}</h2>
              <p className="menu-profile-counts">
                <span>{t("Файлы на устройстве")}: {formatCount(props.localCount, props.fullNumbers, t.language)}</span>
                <span>{t("Демотреки")}: {formatCount(props.demoCount, props.fullNumbers, t.language)}</span>
              </p>
            </div>
            <span className="menu-profile-status"><i />{" "}{t("Локальный профиль")}</span>
          </section>
          <MenuGroup label={t("Коллекция")}>
            <MenuItem icon={Music2} title={t("Моя медиатека")} detail={t("Файлы, онлайн-ссылки и коллекции")} select={props.openLibrary} />
            <MenuItem icon={Heart} title={t("Избранное")} detail={t("Треки, отмеченные сердцем")} select={props.openFavorites} />
            <MenuItem icon={Sparkles} title={t("Миксы")} detail={t("Подборки из медиатеки, избранного и истории")} select={props.openMixes} />
            <MenuItem icon={History} title={t("Недавно слушали")} detail={t("История воспроизведения на этом устройстве")} select={props.openRecent} />
          </MenuGroup>
          <MenuGroup label={t("Плеер")}>

            <MenuItem icon={Radio} title={t("Радио")} detail={t("Радиостанции")} select={props.openRadio} />
            <MenuItem icon={Settings2} title={t("Настройки")} detail={t("Внешний вид, медиатека и воспроизведение")} select={props.openSettings} />
            <MenuItem icon={Bug} title={t("Диагностика")} detail={t("Журнал событий, подключение и сведения о системе")} select={props.openDiagnostics} />
            <MenuItem icon={SlidersHorizontal} title={t('Эквалайзер')} detail={t('Настройте частоты и предусиление')} select={props.openEqualizer} dialog />
            <MenuItem icon={BarChart3} title={t("Статистика")} detail={t("Прослушано треков, время в плеере и размер медиатеки")} section="statistics" select={() => open('statistics')} />
            <MenuItem icon={Info} title={t("О приложении")} detail={t("Версия Luma, возможности и релизы")} section="about" select={() => open('about')} />
          </MenuGroup>
        </>}
      </div>
    </div>
  );
}
