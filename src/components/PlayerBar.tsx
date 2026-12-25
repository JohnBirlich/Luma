import { Repeat2 } from 'lucide-react';
import { useText } from '../i18n/context';
import { ListMusic, Maximize2, MicVocal } from 'lucide-react';
import type { TrackDisplay } from '../shared/media';
import { sessionCatalogId } from '../shared/online';
import { Artwork } from './Artwork';
import { GlassTransportOptics } from './GlassNavOptics';
import { ServiceLogo } from './ServiceUI';
import { Share2 } from 'lucide-react';
import { VkLikeControl, VkDislikeControl, SeekTimeline, TransportControls, VolumeControl } from './PlaybackControls';
import type { PlaybackProps } from './PlaybackControls';

interface PlayerBarProps extends PlaybackProps {
  serviceId?: string; repost?: () => void;
  shareSite?:()=>void;
  track: TrackDisplay | null;
  queueOpen: boolean;
  classic: boolean;
  glassOptics?: boolean;
  goToPlayer(): void;
  openPresentation(): void;
  openKaraoke(): void;
  toggleQueue(): void;
}

export function PlayerBar(props: PlayerBarProps) {
  const t = useText();
  const { track } = props;
  const site = !!props.source;
  const siteName = props.track && 'sourceName' in props.track && typeof props.track.sourceName === 'string' ? props.track.sourceName : undefined;
  const artist = site ? [track?.artist, t(siteName || 'VK Музыка')].filter(Boolean).join(' · ') : track?.artist ?? t('Добавьте музыку');
  return (
    <footer className={`player-bar${props.classic ? ' classic-player-bar' : ''}`} data-playback-source={props.source} aria-label={t("Управление воспроизведением")}>
      <button className="playing-mini" type="button" onClick={props.goToPlayer} aria-label={t("Открыть экран «Сейчас играет»")}>
        <Artwork track={track} />
        <span><strong title={track?.title}>{track?.title ?? t("Нет трека")}</strong><small title={artist}><ServiceLogo id={props.serviceId}/> {site ? <>{track?.artist && track.artist + ' · '}<span data-brand={props.serviceId}>{t(siteName || 'VK Музыка')}</span></> : artist}</small></span>
      </button>
      <div className="transport"><TransportControls {...props} /><SeekTimeline {...props} /></div>
      <div className="player-side-controls">
        {props.siteLike && <VkLikeControl {...props.siteLike}/>}
        {props.siteDislike && <VkDislikeControl {...props.siteDislike}/>}
        {props.repost && <button type="button" className="icon-button" title={t.language === 'ru' ? 'Репост в SoundCloud' : 'Repost on SoundCloud'} onClick={props.repost}><Repeat2 size={17}/></button>}
        {props.shareSite && <button className="icon-button" title={t('Поделиться треком')} onClick={props.shareSite}><Share2 size={17}/></button>}
        <VolumeControl {...props} />
        {!site && <><span className="utility-divider" />
          <button type="button" className="icon-button karaoke-toggle" aria-haspopup="dialog" disabled={!track || props.live || sessionCatalogId(track.id)} onClick={props.openKaraoke}
            title={t("Караоке (L)")} aria-label={t("Караоке")}><MicVocal size={18} /></button></>}
        <button type="button" className="icon-button presentation-toggle" aria-haspopup="dialog" disabled={!track} onClick={props.openPresentation}
          title={t("Во весь экран (F)")} aria-label={t("Развернуть трек во весь экран")}><Maximize2 size={18} /></button>
        <button type="button" className="icon-button queue-toggle" onClick={props.toggleQueue} aria-pressed={props.queueOpen} aria-controls="play-queue"
          title={props.queueOpen ? t("Скрыть очередь") : t("Открыть очередь")} aria-label={props.queueOpen ? t("Скрыть очередь") : t("Открыть очередь")}><ListMusic size={20} /></button>
      </div>
      {props.glassOptics && <GlassTransportOptics />}
    </footer>
  );
}
