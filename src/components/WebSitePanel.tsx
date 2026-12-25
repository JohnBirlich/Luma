import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Globe2, LoaderCircle, LockKeyhole, RotateCcw, RotateCw, X } from 'lucide-react';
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
  const protectedAudioMissing = site === 'spotify' && state.spotifyProtectedAudioUnavailable
    && state.phase === 'ready' && state.host === 'open.spotify.com' && !state.playbackPlaying;
  const send = (action: WebSiteAction, fraction?: number) => {
    setNotice('');
    void controller.command(action, fraction).then((ok) => {
      if (!ok) setNotice(action === 'browser' || action === 'retry-web' ? 'Не удалось открыть ссылку.'
        : action === 'seek' ? 'Перемотка сейчас недоступна на сайте.' : 'Эта команда сейчас недоступна на сайте.');
    });
  };
  return <section className="web-site" ref={panel} aria-label={t('Веб-плеер {0}', config.label)} onKeyDown={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  }}>
    <header className="vk-site-bar">
      <button className="icon-button" type="button" disabled={!state.back || resetting} aria-label={t('Назад по сайту')} title={t('Назад по сайту')} onClick={() => send('back')}><ArrowLeft size={17} /></button>
      <button className="icon-button" type="button" disabled={resetting || state.resetFailed || state.appHandoff} aria-label={t('Обновить страницу сайта')} title={t('Обновить страницу сайта')} onClick={() => send('reload')}><RotateCw size={16} /></button>
      <span className="vk-site-origin" role="status"><LockKeyhole size={13} /><strong>{state.host || config.label}</strong>
        <small>{t(state.phase === 'loading' ? 'Загружаем…' : state.phase === 'failed' ? 'Недоступно' : 'Официальный сайт')}</small></span>
      {(site === 'youtube' || site === 'soundcloud' || site === 'apple') &&
        <button type="button" className="text-button" disabled={resetting} onClick={() => send('browser')}
          title={t.language === 'ru' ? 'Если вход или воспроизведение недоступны, откройте сайт отдельно. Управление останется на сайте.' : 'Open the official site separately. Playback controls stay in the browser.'}>
          {t.language === 'ru' ? 'В браузере' : 'Browser'}
        </button>}
      <button className="icon-button" type="button" disabled={state.phase !== 'ready' || resetting} aria-label={t('На главную сайта')} title={t('На главную сайта')} onClick={() => send('home')}><Globe2 size={17} /></button>
      <button className="icon-button" type="button" disabled={resetting || state.phase === 'loading'} aria-label={t('Сбросить сессию сайта')} title={t('Сбросить сессию сайта')}
        onClick={() => {
          setNotice('');
          void controller.reset().then((ok) => { if (!ok) setNotice('Не удалось подтвердить очистку сессии сайта.'); });
        }}><RotateCcw size={17} /></button>
      <button className="icon-button" type="button" aria-label={t('Закрыть веб-плеер')} title={t('Закрыть веб-плеер')} onClick={close}><X size={19} /></button>
    </header>
    {state.signIn && <div className="vk-site-login">
      <span className="vk-site-mark"><LockKeyhole size={19} aria-hidden="true" /></span>
      <div><strong>{t('Войдите в {0}', config.label)}</strong><p>{t('Вход проходит на официальном сайте внутри Luma. Luma не читает и не отправляет данные входа — их обрабатывает сам сервис, а сессия хранится отдельно от обычного браузера.')}</p></div>
    </div>}
    {notice && <p role="status" className="vk-site-notice">{t(notice)}</p>}
    {(state.warn === 'player-missing' || state.appHandoff || state.spotifyWebRetryAwaitingPlayback || protectedAudioMissing) && !state.signIn && <div className="vk-site-warning" role="status">
      <p>{t(site !== 'spotify' ? 'Сервис не показывает свой плеер: изменился его интерфейс или вы вышли из аккаунта. Треки и управление из Luma недоступны, сама страница работает.'
        : protectedAudioMissing ? 'Встроенный браузер Luma не поддерживает Widevine. Откройте эту запись в Spotify в обычном браузере.'
        : state.appHandoff ? state.appHandoffRetryUsed
          ? 'Spotify не запустил веб-плеер внутри Luma. Откройте эту запись в обычном браузере.'
          : 'Spotify предложил открыть своё приложение. Воспроизведение внутри Luma не началось.'
          : state.spotifyWebRetryAwaitingPlayback
            ? 'Страница Spotify загрузилась, но музыка не играет. Откройте запись в браузере.'
            : 'Spotify не показал веб-плеер в этом окне. Сайт доступен, но управление воспроизведением из Luma сейчас недоступно.')}</p>
      {site === 'spotify' && <button className={state.appHandoff || state.spotifyWebRetryAwaitingPlayback || protectedAudioMissing ? 'button primary-button' : 'text-button'} type="button"
        disabled={resetting || state.phase !== 'ready'} onClick={() => send('browser')}>{t('Открыть в браузере')} <ArrowUpRight size={14} aria-hidden="true" /></button>}
      {state.appHandoff
        ? (!state.appHandoffRetryUsed && <button className="text-button" type="button" disabled={resetting || state.phase !== 'ready'}
          onClick={() => send('retry-web')}>{t(protectedAudioMissing ? 'Вернуться к записи в Luma' : 'Попробовать веб-плеер в Luma')}</button>)
        : !protectedAudioMissing && !state.spotifyWebRetryAwaitingPlayback && <button className="text-button" type="button" disabled={resetting} onClick={() => send('reload')}>{t('Перезагрузить страницу')}</button>}
    </div>}
    {site === 'yandex' && state.track?.playing && (!state.track.canRepeat || !state.track.canShuffle)
      && !state.signIn && !state.warn && <div className="vk-site-warning web-compact-help">
        <p>{t('Если в мини-плеере нет нужных кнопок, раскройте его на сайте или увеличьте окно Luma.')}</p>
      </div>}
    <div className="vk-site-slot" ref={slot} aria-busy={state.phase === 'loading' || resetting}>
      {state.phase === 'loading' && !stalled && <p className="vk-site-loading" role="status"><LoaderCircle size={16} aria-hidden="true" />{t('Загружаем сайт…')}</p>}
      {(state.phase === 'failed' || (state.phase === 'loading' && stalled)) && <div className="vk-site-error" role="status">
        <h3>{t(state.resetFailed ? 'Не удалось подтвердить очистку сессии сайта.' : state.phase === 'failed' ? 'Сайт не загрузился' : 'Сайт долго не отвечает')}</h3>
        <p>{t(state.resetFailed ? 'Повторите сброс. До завершения сайт не будет открыт.' : 'Проверьте сеть и повторите попытку.')}</p>
        {state.error && <p className="vk-site-error-code">{state.error}</p>}
        {!state.resetFailed && <button className="button primary-button" type="button" onClick={() => { setStalled(false); send('reload'); }}>{t('Повторить')}</button>}</div>}
    </div>
  </section>;
}
