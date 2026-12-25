import { useEffect, useRef, useState } from 'react';


import type { EdgeCommand, EdgeMediaBridge, EdgeSnapshot } from '../shared/edge-media';
import './edge-media.css';


export function useEdgeMedia(api: EdgeMediaBridge | undefined, language: string) {
  const text = (ru: string, en: string) => language === 'ru' ? ru : en;
  const [state, setState] = useState<EdgeSnapshot | null>();
  const [target, setTarget] = useState<number>();
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const inflight = useRef(false);
  const latest = useRef<EdgeSnapshot | null>(null);
  const art = useRef<{ revision: number; url: string } | null>(null);

  async function run(command: EdgeCommand, target = 0, allowed = () => true) {
    if (!api) return;
    const runGeneration = generation.current;
    const revision = latest.current?.revision;
    if (command !== 'read' && inflight.current) {
      const until = Date.now() + 1200;
      while (inflight.current && generation.current === runGeneration && allowed() && Date.now() < until) {
        await new Promise(resolve => window.setTimeout(resolve, 30));
      }
    }
    if (generation.current !== runGeneration || inflight.current || !allowed() ||
      (command !== 'read' && latest.current?.revision !== revision)) return;
    if (command !== 'read') setBusy(true);
    inflight.current = true;
    try {
      const current = latest.current;
      const next = await api.request(command, current?.revision ?? -1, art.current?.revision ?? -1, target);
      if (runGeneration !== generation.current) return;
      if (current?.revision !== next?.revision || command === 'seek' || !next?.seek) setTarget(undefined);
      if (next?.art) art.current = { revision: next.artRevision, url: next.art };
      else if (art.current?.revision !== next?.artRevision) art.current = null;
      latest.current = next;
      setState(next);
      return next;
    } catch {
      if (runGeneration === generation.current) { latest.current = null; art.current = null; setState(null); setTarget(undefined); }
    } finally {
      if (runGeneration === generation.current) { inflight.current = false; setBusy(false); }
    }
  }

  useEffect(() => {
    generation.current++;
    latest.current = null; art.current = null; inflight.current = false;
    setState(undefined); setTarget(undefined); setBusy(false);
    if (!api) return;
    const start = window.setTimeout(() => void run('read'), 0);
    const interval = window.setInterval(() => void run('read'), 900);
    return () => {
      generation.current++;
      window.clearTimeout(start);
      window.clearInterval(interval);
      void api.close().catch(() => undefined);
    };
  }, [api]);

  const result = state?.result;
  const locked = busy || result === 'pending';
  const notice = state === undefined ? text('Подключение к Windows…', 'Connecting to Windows…') :
    state === null ? text('Медиасессии Windows пока недоступны.', 'Windows media sessions are unavailable.') :
    state.ambiguous ? text('В браузере несколько медиасессий. Оставь воспроизведение только в Spotify.', 'There are multiple browser media sessions. Leave only Spotify playing.') :
    !state.available ? text('Запусти трек в Spotify в браузере.', 'Start a track in Spotify in your browser.') :
    locked ? text('Ждём подтверждения…', 'Waiting for confirmation…') :
    result === 'confirmed' ? text('Действие подтверждено.', 'Action confirmed.') :
    result === 'unconfirmed' ? text('Действие не подтверждено. Повторно его не отправляли.', 'Action not confirmed. It was not retried.') :
    result === 'rejected' ? text('Браузер не принял команду.', 'The browser did not accept the command.') :
    result === 'changed' ? text('Трек или сессия изменились. Подтверди новый выбор.', 'The track or session changed. Confirm your selection again.') :
    state.bound ? text('Управление включено для этого трека.', 'Controls are enabled for this track.') :
    text('Если этот трек играет в Spotify, нажми «Выбрать трек».', 'If this track is playing in Spotify, select it.');

  return { state, target, setTarget, locked, notice, run, current: () => latest.current, artUrl: art.current?.url, text };
}


export function SpotifySourcePicker({ model, choosing, open, select, disconnect, embedded }: {
  embedded?(): void;
  model: ReturnType<typeof useEdgeMedia>;
  choosing: boolean;
  open(): void;
  select(): void;
  disconnect(): void;
}) {
  const { state, notice, text, artUrl, locked } = model;
  return <section className="edge-media-panel spotify-source-picker" aria-label="Spotify">
    <h2>Spotify</h2>
    <p>{text('Выбери трек на сайте Spotify. После подключения им можно управлять из «Сейчас играет» и нижнего плеера.', 'Choose a track on Spotify. Once connected, control it from Now Playing and the bottom player.')}</p>
    <button type="button" className="edge-media-button" onClick={open}>{text('Открыть Spotify', 'Open Spotify')}</button>
    {embedded && !state?.bound && <button className="edge-media-button" disabled={choosing || locked} onClick={embedded}>
      {text('Открыть сайт внутри Luma · экспериментально','Open inside Luma · experimental')}
    </button>}
    {state?.available && <div className="edge-media-track">
      {artUrl && <img src={artUrl} alt="" draggable={false} />}
      <div><strong>{state.title}</strong><small>{state.artist}</small></div>
    </div>}
    {state?.bound && state.available && <div>
      {state.duration > 0 && <input type="range" min={0} max={state.duration} step={1} aria-label={text('Позиция трека','Track position')}
        disabled={!state.seek || locked} value={model.target ?? state.position} style={{width:'100%'}}
        onChange={event=>model.setTarget(event.currentTarget.valueAsNumber)}
        onPointerUp={event=>void model.run('seek',event.currentTarget.valueAsNumber)}
        onKeyUp={event=>{if(event.key.startsWith('Arrow') || ['Home','End'].includes(event.key)) void model.run('seek',event.currentTarget.valueAsNumber);}}/>}
      <div className="edge-media-actions">
        <button className="edge-media-button" disabled={locked || !state.previous} onClick={()=>void model.run('previous')}>{text('Назад','Previous')}</button>
        <button className="edge-media-button" disabled={locked || !(state.status==='playing'?state.pause:state.play)}
          onClick={()=>void model.run(state.status==='playing'?'pause':'play')}>{state.status==='playing'?text('Пауза','Pause'):text('Играть','Play')}</button>
        <button className="edge-media-button" disabled={locked || !state.next} onClick={()=>void model.run('next')}>{text('Далее','Next')}</button>
      </div>
    </div>}
    <div className="edge-media-actions">
      <button type="button" className="edge-media-button" disabled={!state?.available || locked || choosing}
        onClick={state?.bound ? disconnect : select}>
        {state?.bound ? text('Отключить управление', 'Disconnect controls') : text('Выбрать трек', 'Select track')}
      </button>
    </div>
    <p role="status">{notice}</p>
  </section>;
}