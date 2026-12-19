import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Globe2, LoaderCircle, LockKeyhole, RotateCcw, RotateCw, ScanLine, X } from 'lucide-react';
import { useText } from '../i18n/context';
import type { VkSiteController } from '../player/useVkSite';
import type { VkBounds, VkSiteAction } from '../shared/vk-site';
import './vk-site.css';

function showBounds(slot: HTMLElement, pane: Element): VkBounds | null {
  const box = slot.getBoundingClientRect(), clip = pane.getBoundingClientRect();
  const x = Math.max(box.left, clip.left, 0), y = Math.max(box.top, clip.top, 0);
  const width = Math.min(box.right, clip.right, innerWidth) - x, height = Math.min(box.bottom, clip.bottom, innerHeight) - y;
  return width >= 170 && height >= 82 ? { x, y, width, height } : null;
}

type PanelController = Pick<VkSiteController, 'view' | 'layout' | 'command' | 'retry' | 'reset'>;

/** The official QR and password screen is the site's own page inside the sandboxed view. */
function SiteView({ view, layout: layoutView, command: send, retry, reset, close }:
  PanelController & { close(): void; view: NonNullable<PanelController['view']> }) {
  const t = useText();
  const panel = useRef<HTMLElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const { id, state, resetting } = view;
  const [notice, setNotice] = useState('');
  // VK sometimes answers slowly: a stuck "loading" screen must offer a way out.
  const [stalled, setStalled] = useState(false);
  const phase = state.phase;
  useEffect(() => {
    setStalled(false);
    if (phase !== 'loading') return;
    const timer = window.setTimeout(() => setStalled(true), 20_000);
    return () => window.clearTimeout(timer);
  }, [phase]);
  useLayoutEffect(() => {
    const node = slot.current, section = panel.current, pane = node?.closest('.main-pane');
    if (!node || !section || !pane) return;
    pane.scrollTop = 0;
    const shell = pane.closest('.app-shell');
    let frame = 0, settledFrame = 0;
    let last = '';
    const sync = (force = false) => {
      const bounds = showBounds(node, pane);
      const key = JSON.stringify(bounds);
      if (force || key !== last) { last = key; layoutView(id, bounds, true); }
    };
    const layout = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; sync(); });
    };
    // Docking/undocking the queue changes the grid, not the native window. A
    // shell change also gets a post-layout acknowledgement, even if an earlier
    // measurement for this frame happened to have identical rounded bounds.
    const reflow = () => {
      layout();
      cancelAnimationFrame(settledFrame);
      settledFrame = requestAnimationFrame(() => {
        settledFrame = requestAnimationFrame(() => { settledFrame = 0; sync(true); });
      });
    };
    const resize = new ResizeObserver(layout);
    resize.observe(node); resize.observe(section); resize.observe(pane);
    const shellLayout = new MutationObserver(reflow);
    if (shell) shellLayout.observe(shell, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-layout', 'data-sidebar'] });
    const transitionEnd = (event: Event) => {
      if (event.target === shell || event.target === pane) reflow();
    };
    shell?.addEventListener('transitionend', transitionEnd);
    window.addEventListener('resize', reflow);
    reflow();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(settledFrame);
      resize.disconnect();
      shellLayout.disconnect();
      shell?.removeEventListener('transitionend', transitionEnd);
      window.removeEventListener('resize', reflow);
      layoutView(id, null, false);
    };
  }, [id, layoutView]);
  const command = (action: VkSiteAction, ratio?: number) => {
    setNotice('');
    void send(action, ratio).then((ok) => { if (!ok) setNotice('Эта команда сейчас недоступна в плеере VK.'); });
  };
  function resetSession() {
    setNotice('');
    void reset().catch(() => setNotice('Не удалось очистить сессию VK.'));
  }
  const resetLabel = t('Сбросить сессию VK');
  return <section className="vk-site" ref={panel} aria-label={t('Официальный сайт VK')} onKeyDown={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  }}>
    <header className="vk-site-bar">
      <button className="icon-button" type="button" disabled={!state.back || resetting} aria-label={t('Назад по сайту VK')} title={t('Назад по сайту VK')} onClick={() => command('back')}><ArrowLeft size={17} /></button>
      <button className="icon-button" type="button" disabled={resetting} aria-label={t('Обновить страницу VK')} title={t('Обновить страницу VK')} onClick={() => state.phase === 'failed' ? retry() : command('reload')}><RotateCw size={16} /></button>
      <span className="vk-site-origin" role="status"><LockKeyhole size={13} /><strong>{state.host || 'VK Музыка'}</strong>
        <small>{t(state.phase === 'loading' ? 'Загружаем…' : state.phase === 'failed' ? 'Недоступно' : 'Официальный сайт')}</small></span>
      <button className="icon-button" type="button" disabled={state.phase !== 'ready' || state.signIn || resetting} title={t('К музыке VK')} aria-label={t('К музыке VK')} onClick={() => command('music')}><Globe2 size={17} /></button>
      <button className="icon-button" type="button" data-vk-reset disabled={resetting || state.phase === 'loading'} title={resetLabel} aria-label={resetLabel} onClick={resetSession}><RotateCcw size={17} /></button>
      <button className="icon-button" type="button" title={t('Закрыть сайт VK')} aria-label={t('Закрыть сайт VK')} onClick={close}><X size={19} /></button>
    </header>
    {state.signIn ? <div className="vk-site-login">
      <span className="vk-site-mark"><ScanLine size={19} aria-hidden="true" /></span>
      <div><strong>{t('Войдите в VK по QR-коду')}</strong><p>{t('Чтобы музыка VK и Luma не мешали друг другу, войдите на официальном сайте ниже. Отсканируйте QR-код в приложении VK. Luma не читает и не отправляет данные входа — их обрабатывает сайт VK.')}</p></div>
    </div> : null}
    {notice && <p role="status" className="vk-site-notice">{t(notice)}</p>}
    <div className="vk-site-slot" ref={slot} aria-busy={state.phase === 'loading' || resetting}>
      {state.phase === 'loading' && !stalled && <p className="vk-site-loading" role="status"><LoaderCircle size={16} aria-hidden="true" />{t('Загружаем сайт VK…')}</p>}
      {state.phase === 'loading' && stalled && <div className="vk-site-error" role="status"><h3>{t('Сайт VK долго не отвечает')}</h3>
        <p>{t('Проверьте сеть и повторите попытку.')}</p>
        <button className="button primary-button" type="button" onClick={() => { setStalled(false); command('reload'); }}>{t('Повторить')}</button></div>}
      {state.phase === 'failed' && <div className="vk-site-error" role="status"><h3>{t('Сайт VK не загрузился')}</h3><p>{t('Проверьте сеть и повторите попытку.')}</p>
        <button className="button primary-button" type="button" onClick={retry}>{t('Повторить')}</button></div>}
    </div>
  </section>;
}

export function VkSitePanel({ controller, connected, close }: { controller?: PanelController; connected: boolean; close(): void }) {
  const t = useText();
  const api = window.luma?.vkSite;
  if (controller?.view && api) return <SiteView key={controller.view.id} {...controller} close={close} view={controller.view} />;
  return <p className="vk-site-placeholder" role="status">{t(!api ? 'Сайт VK внутри Luma доступен в приложении для Windows.'
    : !connected ? 'Для VK Музыки нужно подключение к интернету.' : 'Выберите вкладку VK Музыка, чтобы открыть сайт.')}</p>;
}
