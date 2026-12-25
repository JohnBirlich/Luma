import { Repeat2 } from 'lucide-react';
import { APP_NAME } from '../shared/app-info';
import { useText } from '../i18n/context';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { ServiceLogo, VideoSlot, type VideoView } from './ServiceUI';
import { Share2, Video, AudioLines, ChevronDown, Globe2, ListMusic, MicVocal, Palette, SlidersHorizontal } from 'lucide-react';
import type { TrackLyrics } from '../player/useTrackLyrics';
import type { ReadSpectrum } from '../player/useAudio';
import { liquidGlassEnabled } from '../shared/customization';
import type { Appearance } from '../shared/customization';
import type { KaraokeStyle } from '../shared/karaoke-style';
import type { Track, TrackDisplay } from '../shared/media';
import { OnlineCredit } from './OnlineMusic';
import { sessionCatalogId } from '../shared/online';
import { LyricsPanel } from './LyricsPanel';
import './karaoke.css';
import { Artwork } from './Artwork';
import { DislikeButton, FavoriteButton } from './FavoriteButton';
import { SeekTimeline, TransportControls, VkDislikeControl, VkFavoriteControl, VkLikeControl, VolumeControl } from './PlaybackControls';
import type { PlaybackProps } from './PlaybackControls';
import { SceneBackground } from './SceneBackground';
import { VinylRecord } from './VinylRecord';
import { UpcomingTracks } from './UpcomingTracks';
import { GlassDeckOptics, GlassHeaderOptics } from './GlassNavOptics';

interface FullscreenPlayerProps extends PlaybackProps {
  track: TrackDisplay;
  sourceName?: string;
  serviceId?: string;
  repost?: () => void;
  shareSite?: ()=>void;
  serviceQueue?: React.ReactNode;
  videoView?: VideoView;
  karaoke: boolean;
  karaokeStyle: KaraokeStyle;
  changeKaraokeStyle(style: KaraokeStyle): void;
  lyrics: TrackLyrics;
  clock?: () => number;
  toggleKaraoke(): void;
  tint: string;
  appearance: Appearance;
  favorite: boolean;
  disliked: boolean;
  toggleDislike(id: string): void;
  readSpectrum: ReadSpectrum;
  sceneVisible: boolean;
  upcoming: Track[];
  autoNext: boolean;
  playUpcoming(id: string): void;
  stage: RefObject<HTMLDivElement | null>;
  close(): void;
  toggleFavorite(id: string): void;
  toggleQueue(): void;
  openAppearance(): void;
  openEqualizer(): void;
  openVk(): void;
}

export function FullscreenPlayer(props: FullscreenPlayerProps) {
  const t = useText();
  const { track, tint, appearance, playing, favorite, close, karaoke } = props;
  const site = !!props.source;
  // VK keeps its own short name; the other services are named in full.
  const returnLabel = props.source === 'vk' ? t('Вернуться к сайту VK') : t('Вернуться к сайту {0}', props.sourceName ?? t('Сервис'));
  const { hero, effect: scene, effectStrength, motion } = appearance;
  const ambient = karaoke || appearance.theme === 'macos';
  const sharedGlassScene = liquidGlassEnabled(appearance) && scene !== 'off';
  const artworkBackdrop = track.backdropUrl ?? track.artworkUrl;
  const ref = useRef<HTMLDialogElement>(null);
  const [karaokeQueue, setKaraokeQueue] = useState(false);
  const swipe = useRef<{ x: number; y: number } | undefined>(undefined);
  const [karaokeTools, setKaraokeTools] = useState<HTMLDivElement | null>(null);
  const [video, setVideo] = useState(false);
  const queueVisible = site ? appearance.fullscreenQueue : (karaoke ? karaokeQueue : appearance.fullscreenQueue);
  function jumpToQueue() {
    const panel = ref.current?.querySelector<HTMLElement>('#immersive-upcoming');
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: 'nearest' });
  }
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return <dialog ref={ref} className="immersive-player" data-playback-source={props.source} aria-labelledby="immersive-title" onCancel={(event) => { event.preventDefault(); close(); }}>
    <div ref={props.stage} data-effect={scene} data-ambient={ambient || undefined} className={`immersive-stage ${karaoke ? 'karaoke-stage' : `immersive-${hero}`}`}
      style={{ '--immersive-tone': tint } as CSSProperties}
      onPointerDown={(event) => {
        // A slide across the stage moves the queue; controls keep their own gestures.
        if (!appearance.swipeTracks || karaoke || event.button !== 0) return;
        if (event.target instanceof Element && event.target.closest('button, input, select, a, textarea, [role="slider"]')) return;
        swipe.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const start = swipe.current;
        swipe.current = undefined;
        if (!start || !appearance.swipeTracks) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
        if (dx < 0 && props.hasNext) props.next();
        else if (dx > 0 && props.hasPrevious) props.previous();
      }}
      onPointerCancel={() => { swipe.current = undefined; }}>
      {!ambient && scene === 'off' && artworkBackdrop && (hero === 'cover' || appearance.coverColors) &&
        <Artwork track={track} className="immersive-backdrop" imageUrl={artworkBackdrop} />}
      <SceneBackground effect={scene} track={scene === 'track-art' ? track : undefined} tone={tint} strength={effectStrength} tempo={appearance.effectTempo}
        animate={playing} visible={motion && props.sceneVisible} sample={!site && playing && appearance.audioReactive && !track.online ? props.readSpectrum : undefined} />
      {(!ambient || scene !== 'off') && <div aria-hidden="true" className="immersive-scrim" />}
      {sharedGlassScene && <GlassDeckOptics />}
      {sharedGlassScene && (!karaoke || appearance.theme !== 'macos') && <GlassHeaderOptics />}
      <header className="immersive-header">
        <button type="button" className="icon-button immersive-collapse" onClick={close} title={t("Свернуть (Esc)")} aria-label={t("Свернуть полноэкранный плеер")}><ChevronDown size={24} /></button>
        <div><p className="overline">{t(karaoke ? "Караоке" : "Сейчас играет")}</p><strong><ServiceLogo id={props.serviceId}/>{site ? <span data-brand={props.serviceId}>{t(props.sourceName ?? 'VK Музыка')}</span> : props.live ? t("Прямой эфир") : track.online ? t("Онлайн-трек") : track.demo ? t("Демотреки Luma") : t("Локальная медиатека")}</strong></div>
        <div className="immersive-header-actions">
          {site && <button className="icon-button" aria-pressed={queueVisible} title={t('Очередь')} onClick={props.toggleQueue}><ListMusic size={20}/></button>}
          {props.repost && <button type="button" className="icon-button" title={t.language === 'ru' ? 'Репост в SoundCloud' : 'Repost on SoundCloud'} onClick={props.repost}><Repeat2 size={17}/></button>}
        {props.shareSite && <button className="icon-button" title={t('Поделиться треком')} onClick={props.shareSite}><Share2 size={20}/></button>}
          {props.videoView && <button className="icon-button" title="YouTube Music · Video" aria-pressed={video} onClick={()=>setVideo(!video)}><Video size={20}/></button>}
          {site ? <button type="button" className="icon-button immersive-vk-return" onClick={props.openVk} aria-label={returnLabel} title={returnLabel}><Globe2 size={20} /></button> : <>
            <button type="button" className="icon-button immersive-karaoke-toggle" onClick={props.toggleKaraoke} disabled={!karaoke && (props.live || sessionCatalogId(track.id))}
              aria-pressed={karaoke} aria-label={t('Караоке')} title={t(karaoke ? 'Вернуться к обложке' : 'Караоке (L)')}><MicVocal size={20} /></button>
            <button type="button" className="icon-button immersive-queue-toggle" onClick={karaoke ? () => setKaraokeQueue(!karaokeQueue) : props.toggleQueue}
              aria-expanded={queueVisible} aria-controls={queueVisible ? 'immersive-upcoming' : undefined} aria-label={queueVisible ? t("Скрыть следующие треки") : t("Показать следующие треки")}
              title={queueVisible ? t("Скрыть следующие треки") : t("Показать следующие треки")}><ListMusic size={20} /></button>
          </>}
          {karaoke ? <div ref={setKaraokeTools} /> : <div className="immersive-brand" aria-hidden="true"><AudioLines size={19} /><span>{APP_NAME}</span></div>}
        </div>
      </header>
      <div className="immersive-scroll">{karaoke ? <div className={`karaoke-grid${queueVisible ? ' karaoke-with-queue' : ''}`}>
        <div className="karaoke-card">
          <div className="karaoke-deck">
            <div className="karaoke-track"><Artwork track={track} />
              <div className="karaoke-meta"><h1 id="immersive-title" title={track.title}>{track.title}</h1><p title={track.artist}>{track.artist}</p>
                {track.online && <OnlineCredit track={{ online: track.online }} />}</div>
            </div>
            <div className="immersive-content karaoke-controls"><SeekTimeline {...props} /><TransportControls {...props} />
              {(appearance.showTools || appearance.showVolume) && <div className="immersive-tools karaoke-tools">
                {appearance.showTools && <>
                  <button type="button" className="icon-button" onClick={props.openEqualizer} aria-label={t('Эквалайзер')} title={t('Эквалайзер')} aria-haspopup="dialog"><SlidersHorizontal size={19} /></button>
                  <FavoriteButton track={track} selected={favorite} toggle={props.toggleFavorite} immersive />
                  {queueVisible && <button type="button" className="icon-button immersive-queue-jump" aria-label={t('Перейти к следующим трекам')} onClick={jumpToQueue}><ListMusic size={20} /></button>}
                </>}
                {appearance.showVolume && <VolumeControl {...props} />}
              </div>}
            </div>
          </div>
          <LyricsPanel key={track.id} state={props.lyrics} elapsed={props.elapsed} clock={props.clock} seek={props.seek} karaoke={{ style: props.karaokeStyle, change: props.changeKaraokeStyle, tools: karaokeTools }} demo={track.demo} />
        </div>
        {queueVisible && !site && <UpcomingTracks tracks={props.upcoming} repeat={props.repeat} autoNext={props.autoNext} fullNumbers={appearance.fullNumbers} play={props.playUpcoming} />}
      </div> : <div className={`immersive-main${queueVisible ? ' immersive-with-queue' : ''}`}>
        <div className="immersive-art">
          {video && props.videoView && props.sceneVisible ? <VideoSlot {...props.videoView}/> : hero === 'vinyl' ? <VinylRecord track={track} animate={motion && playing && props.sceneVisible} /> : <Artwork track={track} />}
        </div>
        <div className="immersive-content">
          <div className="immersive-meta">
            <div key={`${track.title}\n${track.artist}`} className="track-swap"><h1 id="immersive-title" title={track.title}>{track.title}</h1>{track.artist && <p title={track.artist}>{track.artist}</p>}
              {(track.online || track.album) && <small title={track.album}>{track.online ? <OnlineCredit track={{ online: track.online }} /> : track.album}</small>}</div>
            {site ? (props.siteLike || props.siteDislike || props.siteFavorite) && <div className="immersive-feedback">
              {props.siteLike && <VkLikeControl {...props.siteLike} />}
              {props.siteDislike && <VkDislikeControl {...props.siteDislike} />}
              {props.siteFavorite && <VkFavoriteControl {...props.siteFavorite} />}</div> : <div className="immersive-feedback">
              <FavoriteButton track={track} selected={favorite} toggle={props.toggleFavorite} immersive />
              {!props.live && <DislikeButton track={track} selected={props.disliked} toggle={props.toggleDislike} immersive />}
            </div>}
          </div>
          <SeekTimeline {...props} />
          <TransportControls {...props} />
          {(appearance.showTools || appearance.showVolume) && <div className="immersive-tools">
            {appearance.showTools && <>
              <button type="button" className="icon-button" onClick={props.openAppearance} aria-label={t("Оформление полноэкранного плеера")} title={t("Оформление")} aria-haspopup="dialog"><Palette size={20} /></button>
              <button type="button" className="icon-button" onClick={props.openEqualizer} aria-label={t("Эквалайзер")} title={t("Эквалайзер")} aria-haspopup="dialog"><SlidersHorizontal size={20} /></button>
              {queueVisible && <button type="button" className="icon-button immersive-queue-jump" aria-label={t("Перейти к следующим трекам")} title={t("Перейти к следующим трекам")} onClick={jumpToQueue}><ListMusic size={20} /></button>}
            </>}
            {appearance.showVolume && <VolumeControl {...props} />}
          </div>}
        </div>
        {queueVisible && site && <div id="immersive-upcoming">{props.serviceQueue}</div>}
        {queueVisible && !site && <UpcomingTracks tracks={props.upcoming} repeat={props.repeat} autoNext={props.autoNext} fullNumbers={appearance.fullNumbers} play={props.playUpcoming} />}
      </div>}</div>
    </div>
  </dialog>;
}
