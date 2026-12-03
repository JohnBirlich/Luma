import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Globe2, LoaderCircle, LockKeyhole, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, X } from 'lucide-react';
import { useText } from '../i18n/context';
import type { WebSiteController } from '../player/useWebSite';
import { WEB_SITE_CONFIG } from '../shared/web-site';
import type { WebBounds, WebSiteAction } from '../shared/web-site';
import './vk-site.css';
import './web-site.css';

/** The native guest is a sibling view: only the part actually on screen may be laid out. */
function showBounds(slot: HTMLElement, pane: Element): WebBounds | null {
  const box = slot.getBoundingClientRect(), clip = pane.getBoundingClientRect();
  const x = Math.max(box.left, clip.left, 0), y = Math.max(box.top, clip.top, 0);
  const width = Math.min(box.right, clip.right, innerWidth) - x, height = Math.min(box.bottom, clip.bottom, innerHeight) - y;
  return width >= 170 && height >= 82 ? { x, y, width, height } : null;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function WebSitePanel({ controller, connected, close }: {
  controller?: Pick<WebSiteController, 'view' | 'layout' | 'command' | 'reset'>;
  connected: boolean;
  close(): void;
}) {
  const t = useText();
  const view = controller?.view;
  const panel = useRef<HTMLElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState('');
  // A page that never leaves "loading" is as broken as a failed one: offer a retry.
  const [stalled, setStalled] = useState(false);
  const phase = view?.state.phase;
  useEffect(() => {
    setStalled(false);
    if (phase !== 'loading') return;
    const timer = window.setTimeout(() => setStalled(true), 20_000);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const id = view?.id;
  const layoutView = controller?.layout;
  useLayoutEffect(() => {
    const node = slot.current, section = panel.current, pane = node?.closest('.main-pane');
    if (!node || !section || !pane || id === undefined || !layoutView) return;
    pane.scrollTop = 0;
    let frame = 0, last = '';
    const layout = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const bounds = showBounds(node, pane);
        const key = JSON.stringify(bounds);
        if (key !== last) { last = key; layoutView(id, bounds, true); }
      });
    };
    const resize = new ResizeObserver(layout);
    resize.observe(node); resize.observe(section); resize.observe(pane);
    window.addEventListener('resize', layout);
    layout();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener('resize', layout);
      layoutView(id, null, false);
    };
  }, [id, layoutView]);

  if (!view || !controller) {
    return <p className="vk-site-placeholder" role="status">{t(!window.luma?.webSite
      ? 'Веб-плеер Яндекс Музыки и Spotify доступен в приложении для Windows.'
      : !connected ? 'Для веб-плеера нужно подключение к интернету.' : 'Выберите вкладку сервиса, чтобы открыть его сайт.')}</p>;
  }

  const { state, resetting, site } = view;
  const config = WEB_SITE_CONFIG[site];
  const track = state.track;
  const send = (action: WebSiteAction, fraction?: number) => {
    setNotice('');
    void controller.command(action, fraction).then((ok) => {
      if (!ok) setNotice(action === 'seek' ? 'Перемотка сейчас недоступна на сайте.' : 'Эта команда сейчас недоступна на сайте.');
    });
  };
  const progress = track?.duration && track.duration > 0 ? Math.min(1, (track.position ?? 0) / track.duration) : 0;
  return <section className="web-site" ref={panel} aria-label={t('Веб-плеер {0}', config.label)} onKeyDown={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  }}>
    <header className="vk-site-bar">
      <button className="icon-button" type="button" disabled={!state.back || resetting} aria-label={t('Назад по сайту')} title={t('Назад по сайту')} onClick={() => send('back')}><ArrowLeft size={17} /></button>
      <button className="icon-button" type="button" disabled={resetting} aria-label={t('Обновить страницу сайта')} title={t('Обновить страницу сайта')} onClick={() => send('reload')}><RotateCw size={16} /></button>
      <span className="vk-site-origin" role="status"><LockKeyhole size={13} /><strong>{state.host || config.label}</strong>
        <small>{t(state.phase === 'loading' ? 'Загружаем…' : state.phase === 'failed' ? 'Недоступно' : 'Официальный сайт')}</small></span>
      <button className="icon-button" type="button" disabled={state.phase !== 'ready' || resetting} aria-label={t('На главную сайта')} title={t('На главную сайта')} onClick={() => send('home')}><Globe2 size={17} /></button>
      <button className="icon-button" type="button" disabled={resetting || state.phase === 'loading'} aria-label={t('Сбросить сессию сайта')} title={t('Сбросить сессию сайта')}
        onClick={() => { setNotice(''); void controller.reset(); }}><RotateCcw size={17} /></button>
      <button className="icon-button" type="button" aria-label={t('Закрыть веб-плеер')} title={t('Закрыть веб-плеер')} onClick={close}><X size={19} /></button>
    </header>
    {state.signIn && <div className="vk-site-login">
      <span className="vk-site-mark"><LockKeyhole size={19} aria-hidden="true" /></span>
      <div><strong>{t('Войдите в {0}', config.label)}</strong><p>{t('Вход проходит на официальном сайте внутри Luma. Luma не читает и не отправляет данные входа — их обрабатывает сам сервис, а сессия хранится отдельно от обычного браузера.')}</p></div>
    </div>}
    {notice && <p role="status" className="vk-site-notice">{t(notice)}</p>}
    <div className="vk-site-slot" ref={slot} aria-busy={state.phase === 'loading' || resetting}>
      {state.phase === 'loading' && !stalled && <p className="vk-site-loading" role="status"><LoaderCircle size={16} aria-hidden="true" />{t('Загружаем сайт…')}</p>}
      {(state.phase === 'failed' || (state.phase === 'loading' && stalled)) && <div className="vk-site-error" role="status">
        <h3>{t(state.phase === 'failed' ? 'Сайт не загрузился' : 'Сайт долго не отвечает')}</h3>
        <p>{t('Проверьте сеть и повторите попытку.')}</p>
        <button className="button primary-button" type="button" onClick={() => { setStalled(false); send('reload'); }}>{t('Повторить')}</button></div>}
    </div>
    {track && <footer className="web-site-now" aria-label={t('Сейчас играет на сайте')}>
      {state.cover ? <img className="web-site-cover" src={state.cover} alt="" />
        : <span className="web-site-cover is-empty" aria-hidden="true"><LockKeyhole size={15} /></span>}
      <div className="web-site-meta"><strong>{track.title}</strong><small>{track.artist || config.label}</small></div>
      <div className="web-site-controls">
        <button className="icon-button" type="button" aria-label={t('Предыдущий трек')} title={t('Предыдущий трек')} onClick={() => send('previous')}><SkipBack size={16} /></button>
        <button className="icon-button web-site-toggle" type="button" aria-label={t(track.playing ? 'Пауза' : 'Играть')} title={t(track.playing ? 'Пауза' : 'Играть')} onClick={() => send('toggle')}>
          {track.playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}</button>
        <button className="icon-button" type="button" aria-label={t('Следующий трек')} title={t('Следующий трек')} onClick={() => send('next')}><SkipForward size={16} /></button>
      </div>
      <div className="web-site-timeline">
        <span>{clock(track.position ?? 0)}</span>
        <label className="web-site-track"><span className="sr-only">{t('Перемотка')}</span>
          <input type="range" min="0" max="1000" value={Math.round(progress * 1000)} disabled={!track.duration}
            onChange={(event) => send('seek', Number(event.currentTarget.value) / 1000)} /></label>
        <span>{track.duration ? clock(track.duration) : '--:--'}</span>
      </div>
    </footer>}
  </section>;
}
