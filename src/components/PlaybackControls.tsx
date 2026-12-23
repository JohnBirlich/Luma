import { useText } from '../i18n/context';
import { Check, Heart, Plus, Pause, Play, Radio, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, ThumbsDown, Volume2, VolumeX, Volume1 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PlaybackClock } from '../player/playbackClock';
import type { CSSProperties } from 'react';
import { formatTime } from '../shared/media';
import type { Repeat as RepeatMode } from '../shared/queue';
import { popFeedback } from './FavoriteButton';

export interface TransportProps {
  hasTrack: boolean;
  hotkeys?: boolean;
  canToggle?: boolean;
  canShuffle?: boolean;
  canRepeat?: boolean;
  repeatKnown?: boolean;
  shuffleKnown?: boolean;
  source?: 'vk' | 'web';
  live?: boolean;
  playing: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  hasPrevious: boolean;
  hasNext: boolean;
  togglePlay(): void;
  toggleShuffle(): void;
  toggleRepeat(): void;
  previous(): void;
  next(): void;
}

export interface TimelineProps { live?: boolean; elapsed: number; progress?: PlaybackClock; duration: number; seekable?: boolean; deferredSeek?: boolean; seek(seconds: number): void }
export interface VolumeProps { source?: 'vk' | 'web'; volume: number; muted?: boolean; canVolume?: boolean; canMute?: boolean; toggleMute(): void; setVolume(volume: number): void }
export interface SiteFavoriteProps { selected: boolean; providerName?: string; toggle(): void }
/** A service's own feedback pair, mirrored so Luma offers the same controls as its library player. */
export interface SiteLikeProps { liked?: boolean; providerName?: string; toggle(): void }
export interface SiteDislikeProps { disliked?: boolean; providerName?: string; toggle(): void }
export type PlaybackProps = TransportProps & TimelineProps & VolumeProps & {
  siteFavorite?: SiteFavoriteProps; siteLike?: SiteLikeProps; siteDislike?: SiteDislikeProps;
};

export function TransportControls({ hasTrack, hotkeys = true, canToggle, canShuffle, canRepeat, repeatKnown, shuffleKnown, source, live, playing, shuffle, repeat, hasPrevious, hasNext, togglePlay, toggleShuffle, toggleRepeat, previous, next }: TransportProps) {
  const t = useText();
  const playLabel = live ? t(playing ? "Остановить эфир" : "Слушать эфир") : t(playing ? "Пауза" : "Воспроизвести");
  const repeatLabel = repeatKnown === false ? t('Повтор не подтверждён') : repeat === 'one' ? t("Повтор: один трек") : repeat === 'all' ? t(source === 'vk' ? 'Повтор: все треки VK' : source === 'web' ? 'Повтор: все треки сервиса' : 'Повтор: вся очередь') : t("Повтор выключен");
  const previousLabel = t(live ? 'Предыдущая станция' : 'Предыдущий трек');
  const nextLabel = t(live ? 'Следующая станция' : 'Следующий трек');
  const shuffleLabel = shuffleKnown === false ? t('Перемешивание не подтверждено') : t(source === 'vk' ? 'Перемешать треки VK' : source === 'web' ? 'Перемешать треки сервиса' : 'Перемешать очередь');
  return <div className="transport-controls">
    {(!source || canShuffle || (source === 'vk' && shuffleKnown === false)) && <button type="button" className="icon-button mode-button" onClick={toggleShuffle} aria-pressed={shuffleKnown === false ? undefined : !live && shuffle}
      title={shuffleLabel} aria-label={shuffleLabel} disabled={!hasTrack || live || (!!source && !canShuffle)}><Shuffle size={17} /></button>}
    <button type="button" className="icon-button step-button" onClick={previous} title={previousLabel} aria-label={previousLabel} disabled={!hasPrevious}><SkipBack size={19} fill="currentColor" /></button>
    <button type="button" className="play-button" onClick={togglePlay} title={live || !hotkeys ? playLabel : t(playing ? "Пауза (Пробел)" : "Воспроизвести (Пробел)")} aria-label={playLabel} disabled={!hasTrack || canToggle === false}>
      {playing ? <Pause size={18} fill="currentColor" /> : <Play className="play-icon" size={18} fill="currentColor" />}
    </button>
    <button type="button" className="icon-button step-button" onClick={next} title={nextLabel} aria-label={nextLabel} disabled={!hasNext}><SkipForward size={19} fill="currentColor" /></button>
    {(!source || canRepeat || (source === 'vk' && repeatKnown === false)) && <button type="button" className="icon-button mode-button" onClick={toggleRepeat} aria-pressed={repeatKnown === false ? undefined : !live && repeat !== 'off'}
      title={repeatLabel} aria-label={repeatLabel} disabled={!hasTrack || live || (!!source && !canRepeat)}>{repeatKnown !== false && repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}</button>}
  </div>;
}

const subscribeToNothing = () => () => {};

export function SeekTimeline({ elapsed, progress, duration, seek, live, seekable, deferredSeek, showRemaining }: TimelineProps & { showRemaining?: boolean }) {
  const clockPosition = useSyncExternalStore(progress?.subscribe ?? subscribeToNothing, progress?.read ?? (() => elapsed));
  const t = useText();
  const [preview, setPreview] = useState<number>();
  const pending = useRef<number | undefined>(undefined);
  const clear = () => { pending.current = undefined; setPreview(undefined); };
  useEffect(() => { clear(); }, [deferredSeek, seekable, duration]);
  const position = Math.min(deferredSeek ? preview ?? clockPosition : clockPosition, duration);
  const commit = () => {
    const value = pending.current;
    clear();
    if (deferredSeek && seekable !== false && duration > 0 && value !== undefined) seek(value);
  };
  if (live) return <div className="live-timeline" title={t('Прямой эфир без перемотки')}><Radio size={14} aria-hidden="true" />{t('Прямой эфир')}</div>;
  return <div className="timeline">
    <span>{formatTime(position)}</span>
    <input type="range" className="range" aria-label={t("Позиция воспроизведения")}
      aria-valuetext={t("{0} из {1}", formatTime(position), formatTime(duration))}
      min={0} max={duration || 1} step={0.1} value={position} disabled={!duration || seekable === false}
            onChange={(event) => {
        const value = event.currentTarget.valueAsNumber;
        if (!deferredSeek) seek(value);
        else { pending.current = value; setPreview(value); }
      }}
      onPointerUp={deferredSeek ? commit : undefined}
      onPointerCancel={deferredSeek ? clear : undefined}
      onBlur={deferredSeek ? clear : undefined}
      onKeyUp={deferredSeek ? (event) => {
        if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown','Enter'].includes(event.key)) commit();
      } : undefined}
      style={{ '--filled': `${duration ? Math.min(position / duration, 1) * 100 : 0}%` } as CSSProperties} />
    <span>{showRemaining && duration > position ? `−${formatTime(duration - position)}` : formatTime(showRemaining ? 0 : duration)}</span>
  </div>;
}

export function VolumeControl({ source, volume, muted, canVolume, canMute, setVolume, toggleMute }: VolumeProps) {
  const t = useText();
  if (source && !canVolume && !canMute) return null;
  const percent = Math.round(volume * 100);
  const quiet = muted ?? volume === 0;
  const label = quiet ? t("Включить звук") : t("Выключить звук");
  const Volume = quiet ? VolumeX : volume <= 0.45 ? Volume1 : Volume2;
  return <div className="volume">
    {(!source || canMute) && <button type="button" className="icon-button" onClick={toggleMute} title={`${label} (M)`} aria-label={label}><Volume size={19} /></button>}
    {(!source || canVolume) && <input type="range" className="range" min={0} max={100} value={percent} aria-label={t("Громкость")} aria-valuetext={`${percent}%`}
      onChange={(event) => setVolume(event.currentTarget.valueAsNumber / 100)} style={{ '--filled': `${percent}%` } as CSSProperties} />}
  </div>;
}

export function VkLikeControl({ liked, providerName, toggle }: SiteLikeProps) {
  const t = useText();
  const label = providerName ? t(liked ? '{0}: убрать лайк' : '{0}: нравится', t(providerName))
    : t(liked ? 'Убрать лайк в VK' : 'Нравится в VK');
  return <button type="button" className="icon-button like-button immersive-favorite vk-like" aria-pressed={liked === true} aria-label={label} title={label}
    onClick={({ currentTarget }) => { toggle(); popFeedback(currentTarget, liked === true); }}>
    <Heart size={23} fill={liked ? 'currentColor' : 'none'} aria-hidden="true" />
    <span className="like-sparks" aria-hidden="true" />
  </button>;
}

export function VkDislikeControl({ disliked, providerName, toggle }: SiteDislikeProps) {
  const t = useText();
  const label = providerName ? t(disliked ? '{0}: убрать дизлайк' : '{0}: не нравится', t(providerName))
    : t(disliked ? 'Убрать дизлайк в VK' : 'Не нравится в VK');
  return <button type="button" className="icon-button dislike-toggle immersive-favorite vk-dislike" aria-pressed={disliked === true} aria-label={label} title={label} onClick={toggle}>
    <ThumbsDown size={21} fill={disliked ? 'currentColor' : 'none'} aria-hidden="true" />
  </button>;
}

export function VkFavoriteControl({ selected, providerName, toggle }: SiteFavoriteProps) {
  const t = useText();
  const label = providerName ? t(selected ? '{0}: убрать из медиатеки' : '{0}: добавить в медиатеку', t(providerName))
    : t(selected ? 'Удалить из Моей музыки VK' : 'Добавить в Мою музыку VK');
  return <button type="button" className="icon-button favorite-toggle" aria-pressed={selected} aria-label={label} title={label} onClick={toggle}>
    {selected ? <Check size={17} /> : <Plus size={17} />}
  </button>;
}
