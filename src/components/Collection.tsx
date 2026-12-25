import { Repeat2 } from 'lucide-react';
import { useWindowRows } from './useWindowRows';
import { useText } from '../i18n/context';
import { GlassDeckOptics } from './GlassNavOptics';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { Check, Cloud, CloudOff, Clock3, Link2, Sparkles, UserRound, ArrowRight, Disc3, ExternalLink, Globe2, Headphones, Heart, History, ImagePlus, LayoutGrid, List, ListPlus, Maximize2, MicVocal, Music2, Palette, Pause, Pencil, Play, Plus, Radio, Search, Share2, SquareDashedMousePointer, Trash2, X } from 'lucide-react';
import type { CSSProperties } from 'react';
import { connectionState, subscribeConnection } from '../data/diagnostics';
import { formatCount } from '../shared/customization';
import { musicGroups, tracksInGroup } from '../shared/mix';
import { formatTime, trackCount } from '../shared/media';
import { sessionCatalogId } from '../shared/online';
import type { OnlineTrack } from '../shared/online';
import { SearchHistory } from './SearchHistory';
import type { SearchHistoryProps } from './SearchHistory';
import { OnlineCredit, OnlineImport, OnlineSearch } from './OnlineMusic';
import type { CatalogSearchPreferences } from './OnlineMusic';
import { catalogQuery } from '../data/catalog-search';
import type { OnlineAction } from './OnlineMusic';
import type { PlayingTrack, Track } from '../shared/media';
import type { Appearance, LibraryLayout } from '../shared/customization';
import { musicSearchKey, searchWords } from '../shared/russian';
import { ServiceLogo } from './ServiceUI';
import { Artwork } from './Artwork';
import { VkHistoryRows } from './VkHistory';
import type { VkHistoryActions } from './VkHistory';
import type { VkHistoryEntry } from '../shared/vk-history';
import { WEB_SITE_CONFIG, webTrackLink } from '../shared/web-site';
import type { WebListen, WebSiteId } from '../shared/web-site';
import { DislikeButton, FavoriteButton } from './FavoriteButton';
import { livingSelection, pruneSelection, selectEvery, selectRange, toggleSelection } from '../shared/selection';
import type { Selection } from '../shared/selection';
import { Signal } from './QueuePanel';
import { SceneBackground } from './SceneBackground';
import { VinylRecord } from './VinylRecord';
import { SeekTimeline, TransportControls, VkDislikeControl, VkFavoriteControl, VkLikeControl, VolumeControl } from './PlaybackControls';
import type { PlaybackProps } from './PlaybackControls';
import type { ReadSpectrum } from '../player/useAudio';
import { useVisualMotion } from '../player/useVisualMotion';

interface TrackCardProps {
  windowMeta?: ReturnType<ReturnType<typeof useWindowRows>['meta']>;
  track: Track;
  active: boolean;
  playing: boolean;
  row?: boolean;
  play(id: string): void;
  add?(id: string): void;
  editCover?(id: string): void;
  editDetails?(id: string): void;
  remove?(id: string): void;
  favorite?: boolean;
  disliked?: boolean;
  toggleDislike?(id: string): void;
  toggleFavorite?(id: string): void;
  /** While the library is in edit mode the card selects instead of playing. */
  selecting?: boolean;
  selected?: boolean;
  select?(id: string, shift: boolean): void;
}

function TrackCard({ windowMeta, track, active, playing, row, play, add, editCover, editDetails, remove, favorite, disliked, toggleFavorite, toggleDislike, selecting, selected, select }: TrackCardProps) {
  const t = useText();
  return (
    <article {...windowMeta} role={windowMeta ? 'listitem' : undefined} className={`track-card${row ? ' track-list-item' : ''}${active ? ' track-card-active' : ''}${active && playing ? ' track-card-playing' : ''}${selecting ? ' track-card-selecting' : ''}${selecting && selected ? ' track-card-selected' : ''}`}>
      <button type="button" className="card-play" aria-pressed={selecting ? Boolean(selected) : undefined}
        onClick={(event) => { if (selecting && select) select(track.id, event.shiftKey); else play(track.id); }}
        aria-label={selecting ? (selected ? t("Убрать {0} из выделения", track.title) : t("Выбрать {0}", track.title)) : `${active && playing ? t("Приостановить") : t("Воспроизвести")} ${track.title}`}>
        <div className="card-image">
          {selecting && <span className="card-select" aria-hidden="true">{selected ? <Check size={13} strokeWidth={3} /> : null}</span>}
          <Artwork track={track} />
          <span className="card-play-icon">{active && playing ? <Pause size={17} fill="currentColor" /> : <Play className="play-icon" size={17} fill="currentColor" />}</span>
          {add && !row && !selecting && (track.demo || track.online) && <span className="card-demo">{track.online ? t("Онлайн") : t("Демо")}</span>}
        </div>
        <div className="card-text">
          <strong>{track.title}</strong>
          <small>{track.artist}{row && <span className="track-row-album"> · {track.album}</span>}{track.online && t(" · Онлайн")}</small>
        </div>
      </button>
      {add && <div className="card-details">
        <span className="track-length" title={track.album}>{!row && <>{track.album} <span aria-hidden="true">·</span> </>}{formatTime(track.duration)}</span>
        {selecting ? null : <>
        {toggleFavorite && <FavoriteButton track={track} selected={Boolean(favorite)} toggle={toggleFavorite} />}
        {toggleDislike && <DislikeButton track={track} selected={Boolean(disliked)} toggle={toggleDislike} />}
        {editDetails && !track.demo && !track.online && <button type="button" className="icon-button" onClick={() => editDetails(track.id)} title={t("Редактировать данные трека")} aria-label={t("Данные трека: {0}", track.title)} aria-haspopup="dialog"><Pencil size={15} /></button>}
        {editCover && <button type="button" className="icon-button" onClick={() => editCover(track.id)} title={t("Редактировать обложку")} aria-label={t("Обложка: {0}", track.title)} aria-haspopup="dialog"><ImagePlus size={16} /></button>}
        <button type="button" className="icon-button" onClick={() => add(track.id)} title={t("В очередь")} aria-label={t("Добавить {0} в очередь", track.title)}><ListPlus size={17} /></button>
        {remove && !track.demo && <button type="button" className="icon-button delete-button" onClick={() => remove(track.id)}
          title={track.online ? t("Убрать онлайн-ссылку") : t("Убрать из медиатеки (файл не удаляется)")} aria-label={t("Убрать {0} из медиатеки", track.title)}><Trash2 size={15} /></button>}
        </>}
      </div>}
    </article>
  );
}




interface NowPlayingProps {
  track: PlayingTrack | null;
  /** The playing service's own controls, when a guest owns the sound. */
  serviceId?: string;
  siteControls?: PlaybackProps;
  disliked: ReadonlySet<string>;
  toggleDislike(id: string): void;
  tint: string;
  appearance: Appearance;
  favorite: boolean;
  toggleFavorite(id: string): void;
  readSpectrum: ReadSpectrum;
  openSleepTimer(): void;
  sleepActive: boolean;
  shareTrack(track: Track): void;
  openAppearance(): void;
  openPresentation(): void;
  openKaraoke(): void;
  openVk(): void;
  closeVk(): void;
  closeSourceLabel?: string;
  /** ВК/Яндекс/Spotify: «поделиться» copies the service's own page of the track. */
  repost?: () => void;
  shareSite?(): void;
  sceneVisible: boolean;
  playing: boolean;
  loading: boolean;
  canToggle?: boolean;
  position: number;
  count: number;
  toggle(): void;
  editCover(id: string): void;
  editDetails(id: string): void;
  addMusic(): void;
}

export function NowPlayingCard(props: NowPlayingProps) {
  const t = useText();
  const { track, tint, playing, appearance } = props;
  const { hero, effect, effectStrength, motion } = appearance;
  const reveal = useVisualMotion(motion && props.sceneVisible);
  const trackKey = track && ('source' in track ? JSON.stringify([track.source, track.title, track.artist]) : track.id);
  const site = !!track && 'source' in track;
  const siteName = track && 'sourceName' in track && typeof track.sourceName === 'string' ? track.sourceName : undefined;
  const remote = track && 'source' in track ? track.source : undefined;
  const native = site ? null : track;
  // VK keeps its own short name; the other services are named in full.
  const returnLabel = remote === 'vk' ? t('Вернуться к сайту VK') : t('Вернуться к сайту {0}', siteName ?? t('Сервис'));
  const closeLabel = props.closeSourceLabel ?? (remote === 'vk' ? t('Закрыть сайт VK и остановить воспроизведение')
    : t('Закрыть сайт {0} и остановить воспроизведение', siteName ?? t('Сервис')));
  const radio = track?.online?.source === 'broadcast';
  const centered = hero === 'center';
  const featured = (radio || site) && (hero === 'cover' || hero === 'blur');
  // Use the approved Cover layout itself (72% square / full-width panoramic with the native crop).
  const referenceCover = effect === 'track-art' && hero === 'cover' && !featured && !!(track?.backdropUrl || track?.artworkUrl || track?.fallbackArtworkUrl);
  const showPicture = !!track && ((effect === 'off' && (hero === 'cover' || hero === 'blur')) || referenceCover);
  const toggleLabel = track ? props.loading ? t('Отменить загрузку') : playing ? t('Пауза') : t('Воспроизвести') : t('Добавить музыку');
  return (
    <section className="home-now" aria-labelledby="home-now-title" data-playback-source={remote ?? (radio ? 'radio' : undefined)}>
      <header className="home-now-header">
        <h2 id="home-now-title">{t("Сейчас играет")}</h2>

        <div className="page-actions">
          <button type="button" className="button outline-button scene-open" onClick={props.openAppearance} aria-label={t("Оформление экрана «Сейчас играет»")} title={t("Оформление")} aria-haspopup="dialog"><Palette size={17} /></button>
          <button type="button" className="button outline-button sleep-timer-open" onClick={props.openSleepTimer} aria-pressed={props.sleepActive}
            aria-label={t('Таймер сна')} title={t('Таймер сна')}><Clock3 size={17} /></button>
          {site && <button type="button" className="button outline-button" onClick={props.closeVk}
            aria-label={closeLabel} title={closeLabel}><X size={17} /></button>}
          {props.repost && <button type="button" className="icon-button" title={t.language === 'ru' ? 'Репост в SoundCloud' : 'Repost on SoundCloud'} onClick={props.repost}><Repeat2 size={17}/></button>}
        {track && !radio && (site ? !!props.shareSite : (native && !native.demo && !sessionCatalogId(native.id))) && <button type="button" className="button outline-button"
            onClick={() => { if (site) props.shareSite?.(); else if (native) props.shareTrack(native); }}
            aria-label={t('Поделиться треком')} title={site ? t('Скопировать ссылку на трек') : t('Поделиться треком')}><Share2 size={16} /></button>}
          {native && !native.demo && !native.online && <button type="button" className="button outline-button track-details-button" onClick={() => props.editDetails(native.id)}
            aria-label={t("Редактировать данные трека")} title={t("Редактировать данные трека")} aria-haspopup="dialog"><Pencil size={16} /></button>}
          {native && !radio && !sessionCatalogId(native.id) && <button type="button" className="button outline-button track-cover-button" onClick={() => props.editCover(native.id)}
            aria-label={t("Редактировать обложку")} title={t("Редактировать обложку")} aria-haspopup="dialog"><ImagePlus size={17} /></button>}

        </div>
      </header>
      <section aria-label={t("Текущий трек")} data-effect={effect} data-track-art-cover={referenceCover || undefined} data-track-motion={reveal || undefined} className={`hero hero-style-${hero}${effect !== 'off' && !referenceCover ? ' hero-with-effect' : ''}${track?.backdropUrl ? ' hero-wide' : ''}${!track ? ' hero-empty' : ''}${featured ? ' hero-featured-art' : ''}`} style={{ '--hero-track-tone': tint, '--hero-tone': 'var(--hero-track-tone)', '--track-cover-filter': effectStrength === 0.75 ? 'none' : 'brightness(' + (0.4 + 0.8 * effectStrength) + ')' } as CSSProperties}>
        <SceneBackground effect={referenceCover ? 'off' : effect} track={effect === 'track-art' ? track : undefined} tone={track ? 'var(--hero-track-tone)' : undefined} strength={effectStrength} tempo={appearance.effectTempo} animate={playing} visible={motion && props.sceneVisible} sample={!site && playing && appearance.audioReactive && !track?.online ? props.readSpectrum : undefined} />
        {showPicture && !featured && <Artwork key={referenceCover ? JSON.stringify([track?.backdropUrl, track?.artworkUrl, track?.fallbackArtworkUrl]) : undefined} className={referenceCover ? "hero-image track-art-cover-image" : "hero-image"} track={track} imageUrl={track?.backdropUrl} reveal={reveal} />}
        {hero === 'vinyl' && <VinylRecord className="hero-disc" track={track ?? null} reveal={reveal} animate={hero === 'vinyl' && motion && playing && props.sceneVisible} />}
        <div className="hero-scrim" aria-hidden="true" />
        {centered && <Artwork track={track} className="hero-center-art" reveal={reveal} />}
        <div className="hero-content">
          <div className="hero-label"><Signal playing={playing} /> <ServiceLogo id={props.serviceId}/> {site ? <span data-brand={props.serviceId}>{t(siteName ?? 'VK Музыка')}</span> : radio ? t("Прямой эфир") : track?.demo ? t("Демо-трек") : track?.online ? t("Онлайн-трек") : track ? t("Воспроизведение") : t("Ваша коллекция")}</div>
          <div className="hero-track track-swap" key={trackKey}>
            <h2 title={track?.title}>{track?.title ?? t("Время для музыки")}</h2>
            <div className="hero-meta">
              {track ? <>{track.artist && <span>{track.artist}</span>}{(track.online || track.album) && <>
                {track.artist && <span className="hero-dot" />}{track.online ? <OnlineCredit track={{ online: track.online }} /> : <span>{track.album}</span>}</>}</> : <span>{t("Добавьте аудиофайлы, чтобы начать.")}</span>}
            </div>
          </div>
                    {site && props.siteControls && <div className="hero-vk-timeline"><SeekTimeline {...props.siteControls} /></div>}
          <div className="hero-actions-row">
                        {props.siteControls ? <TransportControls {...props.siteControls} /> : <button type="button" className="button primary-button hero-action" aria-label={toggleLabel} disabled={props.canToggle === false} onClick={track ? props.toggle : props.addMusic}>
              {track ? playing || props.loading ? <Pause size={16} fill="currentColor" /> : <Play className="play-icon" size={16} fill="currentColor" /> : <Plus size={18} />}
              <span>{toggleLabel}</span>
            </button>}
            {track && <>
              {site ? <>{props.siteControls?.siteLike && <VkLikeControl {...props.siteControls.siteLike} />}
                {props.siteControls?.siteDislike && <VkDislikeControl {...props.siteControls.siteDislike} />}
                {props.siteControls?.siteFavorite && <VkFavoriteControl {...props.siteControls.siteFavorite} />}
                <button type="button" className="icon-button hero-vk-return" onClick={props.openVk} aria-label={returnLabel} title={returnLabel}><Globe2 size={17} /></button></> : <>
                <FavoriteButton track={track} selected={props.favorite} toggle={props.toggleFavorite} />
                {!radio && <DislikeButton track={track} selected={props.disliked.has(track.id)} toggle={props.toggleDislike} />}
                <button type="button" className="icon-button hero-karaoke" disabled={radio || sessionCatalogId(track.id)} onClick={props.openKaraoke} aria-label={t("Караоке")} title={t("Караоке (L)")} aria-haspopup="dialog"><MicVocal size={17} /></button>
              </>}
              <button type="button" className="icon-button hero-fullscreen" onClick={props.openPresentation} aria-label={t("Развернуть текущий трек")} title={t("Во весь экран (F)")} aria-haspopup="dialog"><Maximize2 size={17} /></button>
            </>}
            {props.siteControls && appearance.showVolume && <VolumeControl {...props.siteControls} />}
          </div>
        </div>
        {featured && <Artwork track={track} className="hero-featured-cover" reveal={reveal} />}
        {native && <span className="hero-index" title={t("Позиция в очереди")}><span>{formatCount(props.position, appearance.fullNumbers, t.language).padStart(2, '0')}</span><b>/</b>{formatCount(props.count, appearance.fullNumbers, t.language).padStart(2, '0')}</span>}
      </section>
    </section>
  );
}

interface LibraryPageProps extends CatalogSearchPreferences, SearchHistoryProps {
  visible: boolean;
  tracks: Track[];
  currentId: string | null;
  playing: boolean;
  showDemos: boolean;
  busy: boolean;
  mode: 'library' | 'search' | 'favorites' | 'recent';
  vkRecent: readonly VkHistoryEntry[];
  webRecent: readonly WebListen[];
  openWebRecent?(site: WebSiteId, url: string): void;
  openVkRecent?(url: string): void;
  vkActions?: VkHistoryActions;
  initialScope?: 'all' | 'offline';
  fullNumbers: boolean;
  favorites: ReadonlySet<string>;
  disliked: ReadonlySet<string>;
  toggleDislike(id: string): void;
  toggleFavorite(id: string): void;
  goToLibrary(): void;
  layout: LibraryLayout;
  changeLayout(layout: LibraryLayout): void;
  openHome(): void;
  openMixes(): void;
  openRecent(): void;
  openFavorites(): void;
  openSearch(): void;
  chooseOnline(track: OnlineTrack, action: OnlineAction): void;
  searchVk?(query: string): void;
  addMusic(): void;
  toggleDemos(): void;
  play(id: string): void;
  playAll(tracks: Track[]): void;
  add(id: string): void;
  editCover(id: string): void;
  editDetails(id: string): void;
  remove(id: string): void;
  /** Edit mode: several tracks at once, without a dialog per track. */
  removeMany(ids: readonly string[]): Promise<void>;
  addMany(ids: readonly string[]): void;
}

export function LibraryPage(props: LibraryPageProps) {
  const t = useText();
  const isLibrary = props.mode === 'library';
  const isSearch = props.mode === 'search';
  const isFavorites = props.mode === 'favorites';
  const isRecent = props.mode === 'recent';
  const connected = useSyncExternalStore(subscribeConnection, connectionState);
  const [search, setSearch] = useState('');
  const [composing, setComposing] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<Selection>(() => new Set());
  const [anchor, setAnchor] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [scopeId, setScope] = useState<'all' | 'offline' | 'online'>(props.initialScope ?? 'all');
  const files = useMemo(() => props.tracks.filter(({ online }) => !online), [props.tracks]);
  const online = useMemo(() => props.tracks.filter(({ online }) => online), [props.tracks]);
  const saved = useMemo(() => new Set(online.map(({ id }) => id)), [online]);
  const [groupKind, setGroupKind] = useState<'artist' | 'album'>();
  const [groupId, setGroupId] = useState('');
  const groups = useMemo(() => groupKind ? musicGroups(props.tracks, groupKind) : [], [props.tracks, groupKind]);
  const scope = useMemo(() => scopeId === 'offline' ? files : scopeId === 'online' ? online
    : groupKind && groupId ? tracksInGroup(props.tracks, { kind: groupKind, id: groupId }) : props.tracks,
    [files, online, scopeId, props.tracks, groupKind, groupId]);
  const indexed = useMemo(() => scope.map((track) => ({ track, text: musicSearchKey(`${track.title} ${track.artist} ${track.album} ${track.genres?.join(' ') ?? ''}`) })), [scope]);
  const term = musicSearchKey(search);
  const catalogTerm = isSearch ? catalogQuery(search) : '';
  const results = useMemo(() => {
    if (!term) return isSearch ? [] : scope;
    const words = searchWords(term);
    return words.length ? indexed.filter(({ text }) => words.every((word) => text.includes(word))).map(({ track }) => track) : [];
  }, [scope, indexed, term, isSearch]);
  const ids = useMemo(() => results.map(({ id }) => id), [results]);
  // A track can leave the library while the list is open; the selection follows the live ids.
  const chosen = useMemo(() => pruneSelection(selection, ids), [selection, ids]);
  if (chosen !== selection) setSelection(chosen);
  const selectedIds = useMemo(() => livingSelection(chosen, ids), [chosen, ids]);
  const pick = (id: string, shift: boolean) => {
    setSelection((previous) => shift ? selectRange(previous, ids, anchor, id) : toggleSelection(previous, id));
    setAnchor(id);
  };
  const leaveEditMode = () => { setSelecting(false); setSelection(new Set()); setAnchor(undefined); setConfirming(false); };
  const vkResults = useMemo(() => {
    if (!isRecent) return [];
    if (!term) return props.vkRecent;
    const words = searchWords(term);
    return words.length ? props.vkRecent.filter(({ title, artist }) => {
      const key = musicSearchKey(`${title} ${artist}`);
      return words.every((word) => key.includes(word));
    }) : [];
  }, [isRecent, props.vkRecent, term]);
  const webResults = useMemo(() => {
    if (!isRecent) return [];
    if (!term) return props.webRecent;
    const words = searchWords(term);
    return words.length ? props.webRecent.filter(({ title, artist, site }) => {
      const key = musicSearchKey(`${title} ${artist} ${WEB_SITE_CONFIG[site].label}`);
      return words.every((word) => key.includes(word));
    }) : [];
  }, [isRecent, props.webRecent, term]);
  const hasGuestHistory = vkResults.length > 0 || webResults.length > 0;
  const isList = props.layout === 'list';
  const listRows = useWindowRows<Track, HTMLDivElement>(results, '.main-pane', 66, 62, isList);
  const libraryResults = (items: Track[]) => <>
      {(!isSearch || items.length > 0) && (items.length > 0 || !hasGuestHistory) && <div className="library-caption">
        <div><Disc3 size={16} />{trackCount(items.length, props.fullNumbers, t.language)}</div>
        <div className="library-actions">
          {selecting ? <>
            <span className="library-selected-count" role="status">{t('Выбрано: {0}', selectedIds.length)}</span>
            {confirming ? <>
              <span className="library-confirm">{t('Убрать из медиатеки: {0}? Файлы на диске останутся.', selectedIds.length)}</span>
              <button className="text-button delete-button" type="button" disabled={removing} onClick={() => {
                const ids = selectedIds;
                setRemoving(true);
                void props.removeMany(ids).finally(() => { setRemoving(false); setConfirming(false); leaveEditMode(); });
              }}>{removing ? t('Убираем…') : t('Убрать')}</button>
              <button className="text-button" type="button" onClick={() => setConfirming(false)}>{t('Отмена')}</button>
            </> : <>
              <button className="text-button" type="button" onClick={() => setSelection(selectEvery(ids))} disabled={!ids.length}>{t('Выбрать все')}</button>
              <button className="text-button" type="button" disabled={!selectedIds.length} onClick={() => { props.addMany(selectedIds); leaveEditMode(); }}>
                <ListPlus size={14} />{t('В очередь')}
              </button>
              <button className="text-button" type="button" aria-pressed={selectedIds.length > 0} disabled={!selectedIds.length} onClick={() => setConfirming(true)}>
                <Trash2 size={14} />{t('Убрать из медиатеки')}
              </button>
              <button className="text-button" type="button" onClick={leaveEditMode}>{t('Готово')}</button>
            </>}
          </> : <>
            <button className="text-button library-play-all" onClick={() => { if (isSearch) props.rememberSearch(search); props.playAll(items); }} type="button" aria-label={t("Воспроизвести все")} title={t("Воспроизвести все")} disabled={!items.length}>
              <Play size={14} fill="currentColor" /> <span>{t("Воспроизвести все")}</span>
            </button>
            {!isSearch && <button className="icon-button library-edit-toggle" type="button" aria-pressed={false} aria-label={t("Режим редактирования")}
              title={t("Режим редактирования")} disabled={!items.length} onClick={() => { setSelecting(true); setAnchor(undefined); }}><SquareDashedMousePointer size={16} /></button>}
            <div className="layout-toggle" role="group" aria-label={t("Вид медиатеки")}>
              <button className="icon-button" type="button" aria-pressed={isList} aria-label={t("Списком")} title={t("Списком")} onClick={() => props.changeLayout('list')}><List size={17} /></button>
              <button className="icon-button" type="button" aria-pressed={!isList} aria-label={t("Плиткой")} title={t("Плиткой")} onClick={() => props.changeLayout('grid')}><LayoutGrid size={16} /></button>
            </div>
          </>}
        </div>
      </div>}
      {items.length ? <div className={isList ? 'track-list' : 'track-grid library-grid'} {...(listRows.virtual ? listRows.containerProps : {})} role={listRows.virtual ? 'list' : undefined}>
        {(listRows.virtual && items === results ? listRows.entries : items.map((_, index) => index)).map(index => { const track = items[index]; return <TrackCard key={track.id} windowMeta={items === results ? listRows.meta(index) : undefined} track={track} active={track.id === props.currentId} playing={props.playing} row={isList}
          play={(id) => { if (isSearch) props.rememberSearch(search); props.play(id); }} add={props.add} editCover={props.editCover} editDetails={props.editDetails} remove={props.remove}
          favorite={props.favorites.has(track.id)} toggleFavorite={props.toggleFavorite} disliked={props.disliked.has(track.id)} toggleDislike={props.toggleDislike}
          selecting={selecting && !isSearch} selected={chosen.has(track.id)} select={pick} />; })}
      </div> : isSearch && term && !results.length ? <p className="search-local-empty">{t("В медиатеке нет совпадений.")}</p> : !isSearch && !hasGuestHistory && <div className="empty-library">
        <div>{isRecent ? <History size={27} /> : isFavorites ? <Heart size={27} /> : scopeId === 'online' ? <Cloud size={27} /> : <Music2 size={27} />}</div><h2>{term ? t("Ничего не нашлось") : isRecent ? t("История пока пуста") : isFavorites ? t("Сохраните любимые треки") : scopeId === 'online' ? t("Нет сохранённых онлайн-треков") : t("Здесь будет ваша музыка")}</h2>
        <p>{term ? t("Попробуйте поискать по части названия или имени исполнителя.") : isRecent ? t("Прослушанные треки появятся здесь, если в настройках включена история.") : isFavorites ? t("Нажмите на сердце рядом с треком или на экране «Сейчас играет».") : scopeId === 'online' ? t("Найдите запись в онлайн-поиске или вставьте ссылку Openverse выше.") : t("Перетащите аудиофайлы в окно или выберите их на компьютере.")}</p>
        {!term && (isFavorites || isRecent ? <button type="button" className="button outline-button" onClick={props.goToLibrary}>{t("Открыть медиатеку")}{" "}<ArrowRight size={16} /></button>
          : scopeId === 'online' ? <button type="button" className="button outline-button" onClick={props.openSearch}>{t("Открыть поиск")}{" "}<Search size={16} /></button>
          : <button type="button" className="button outline-button" onClick={props.addMusic} disabled={props.busy}><Plus size={17} />{" "}{t("Выбрать файлы")}</button>)}
      </div>}
  </>;
  return (
    <div className="page library-page" data-library-mode={props.mode}>
      {!isSearch && <GlassDeckOptics id="luma-library-refraction" />}
      <header className="page-header">
        <div><p className="overline page-kicker"><span />{isSearch ? t("Найти трек") : t("Коллекция Luma")}</p><h1>{isRecent ? t("Недавно слушали") : isFavorites ? t("Избранное") : isSearch ? t("Поиск") : t("Медиатека")}</h1></div>
        {isLibrary && <button type="button" className="button primary-button" onClick={props.addMusic} disabled={props.busy}><Plus size={18} />{" "}{t("Добавить музыку")}</button>}
      </header>
      {isRecent && <p className="recent-intro">{t("Локальные треки и прослушивания из музыкальных сервисов. История хранится на устройстве.")}</p>}
      {isLibrary && <div className="collection-tabs" role="group" aria-label={t("Разделы медиатеки")}>
        <button type="button" aria-pressed={scopeId === 'all'} onClick={() => { setScope('all'); setGroupKind(undefined); setGroupId(''); }}>{t("Все треки")}{" "}<small>{formatCount(props.tracks.length, props.fullNumbers, t.language)}</small></button>
        <button type="button" aria-pressed={scopeId === 'offline'} onClick={() => setScope('offline')}>{t("Без сети")}{" "}<small>{formatCount(files.length, props.fullNumbers, t.language)}</small></button>
        <button type="button" aria-pressed={scopeId === 'online'} onClick={() => setScope('online')}>{t("Из интернета")}{" "}<small>{formatCount(online.length, props.fullNumbers, t.language)}</small></button>
      </div>}
      {isLibrary && scopeId === 'all' && !term && <div className="collection-shortcuts" aria-label={t("Каталоги медиатеки")}>
        <button type="button" onClick={props.openMixes}><span><Sparkles size={18} />{t("Микс Luma")}</span><small>{t("Подборка ваших треков")}</small></button>
        <button type="button" onClick={props.openRecent}><span><History size={18} />{t("Недавно слушали")}</span><small>{t("История на устройстве")}</small></button>
        <button type="button" onClick={props.openFavorites}><span><Heart size={18} />{t("Избранное")}</span><small>{t("Любимые треки")}</small></button>
        <button type="button" aria-pressed={groupKind === 'album'} onClick={() => { setGroupKind('album'); setGroupId(''); }}><span><Disc3 size={18} />{t("Альбомы")}</span><small>{t("Сгруппированы по тегам")}</small></button>
        <button type="button" aria-pressed={groupKind === 'artist'} onClick={() => { setGroupKind('artist'); setGroupId(''); }}><span><UserRound size={18} />{t("Исполнители")}</span><small>{t("Найти музыку артиста")}</small></button>
        <button type="button" onClick={() => setScope('online')}><span><Link2 size={18} />{t("Перенос музыки")}</span><small>{t("Добавить ссылку на запись")}</small></button>
      </div>}
      {isLibrary && scopeId === 'all' && groupKind && <label className="collection-facet">{groupKind === 'artist' ? t("Исполнитель") : t("Альбом")}
        <select aria-label={groupKind === 'artist' ? t("Исполнитель") : t("Альбом")} value={groupId} onChange={(event) => setGroupId(event.currentTarget.value)}>
          <option value="">{groupKind === 'artist' ? t("Все исполнители") : t("Все альбомы")}</option>
          {groups.map(({ id, label, count }) => <option key={id} value={id}>{label} · {formatCount(count, props.fullNumbers, t.language)}</option>)}
        </select>
      </label>}
      {isLibrary && scopeId !== 'offline' && !connected && <p className="online-offline" role="status"><CloudOff size={17} />{" "}{t("Устройство вне сети. Файлы доступны во вкладке «Без сети».")}</p>}
      {isLibrary && scopeId === 'online' && <OnlineImport disabled={props.busy} save={(track) => props.chooseOnline(track, 'save')} />}
      {isLibrary && scopeId === 'offline' && <p className="recent-intro">{t("Файлы с устройства и встроенная музыка. Онлайн-треки сюда не копируются.")}</p>}
      <div className="library-toolbar">
        <div className="library-search">
          <Search size={18} />
          <input type="search" placeholder={t("Трек, исполнитель, альбом или жанр…")} aria-label={t(isSearch ? "Поиск музыки" : isRecent ? "Поиск по истории" : "Поиск по медиатеке")} maxLength={140} value={search}
            onKeyDown={(event) => { if (isSearch && event.key === 'Enter' && !composing && !event.nativeEvent.isComposing) props.rememberSearch(search); }}
            onChange={(event) => setSearch(event.currentTarget.value)} onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} />
          {search && <button className="icon-button" type="button" onClick={() => setSearch('')} aria-label={t("Очистить поиск")}><X size={16} /></button>}
        </div>
        {isLibrary && scopeId !== 'online' && <button className="button outline-button demo-toggle" type="button" onClick={props.toggleDemos}
          aria-pressed={props.showDemos} aria-label={t("Демотреки")} title={t("Показать или скрыть встроенные демотреки")} disabled={props.busy}>
          <Headphones size={16} /> <span>{t("Демотреки")}</span>
        </button>}
      </div>
      {isSearch && <div className="search-scope"><span>{t(props.autoCatalogSearch ? 'Медиатека и онлайн-каталоги' : 'Поиск в медиатеке')}</span><button className="text-button" type="button" onClick={props.openHome}><Radio size={14} />{" "}{t("Вернуться на главную")}</button></div>}
      {isSearch ? <>
        <SearchHistory history={props.searchHistory} select={(value) => { setSearch(value); props.rememberSearch(value); }} clear={props.clearSearchHistory} />
        <OnlineSearch key={catalogTerm} query={search} visible={props.visible && !composing} saved={saved} disabled={props.busy} choose={props.chooseOnline} searchVk={props.searchVk}
          library={results} playLibrary={props.play} remember={props.rememberSearch} renderLibrary={libraryResults}
          autoCatalogSearch={props.autoCatalogSearch} changeAutoCatalogSearch={props.changeAutoCatalogSearch} />
      </> : libraryResults(results)}
      {vkResults.length > 0 && <section className="vk-history-section" aria-labelledby="vk-history-title">
        <h2 id="vk-history-title">{t('История VK Музыки')}</h2>
        <VkHistoryRows entries={vkResults} open={props.openVkRecent} actions={props.vkActions} />
      </section>}
      {webResults.length > 0 && <section className="vk-history-section web-history-section" aria-labelledby="web-history-title">
        <h2 id="web-history-title">{t('История веб-сервисов')}</h2>
        <ul className="vk-history-rows" aria-labelledby="web-history-title">
          {webResults.map(({ site, title, artist, cover, link }, index) => {
            const provider = t(WEB_SITE_CONFIG[site].label);
            const url = webTrackLink(site, link);
            const open = props.openWebRecent;
            return <li key={JSON.stringify([site, title, artist, link, index])} className="vk-history-row web-history-row" data-site={site}>
              <div className="vk-history-track">
                <Artwork imageUrl={cover} lazy />
                <span className="vk-history-text"><strong title={title}>{title}</strong>{artist && <small title={artist}>{artist}</small>}</span>
                <span className="vk-history-badge">{provider}</span>
              </div>
              {url && open && <button type="button" className="icon-button vk-history-play web-history-open"
                aria-label={t('Открыть трек: {0} ({1})', title, provider)}
                title={t('Открыть трек: {0} ({1})', title, provider)}
                onClick={() => open(site, url)}><ExternalLink size={15} aria-hidden="true" /></button>}
            </li>;
          })}
        </ul>
      </section>}
    </div>
  );
}
