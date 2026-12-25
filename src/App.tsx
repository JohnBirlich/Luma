import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, DragEvent } from 'react';
import { flushSync } from 'react-dom';
import { UiText } from './i18n/context';
import { DEFAULT_ARTWORK_URL, VK_ARTWORK_URL } from './data/artwork';
import type { Text } from './i18n/text';
import { textFor } from './i18n/text';
import { CircleAlert, CircleCheck, FileAudio, X } from 'lucide-react';
import { Sidebar, TitleBar } from './components/Chrome';
import type { Page } from './components/Chrome';
import { LibraryPage, NowPlayingCard } from './components/Collection';
import { CoverEditor } from './components/CoverEditor';
import { Artwork } from './components/Artwork';
import { DesktopWidget } from './components/DesktopWidget';
import { DiagnosticsPage } from './components/Diagnostics';
import { Equalizer } from './components/Equalizer';
import { FullscreenPlayer } from './components/FullscreenPlayer';
import type { PlaybackProps } from './components/PlaybackControls';
import { LyricsPanel } from './components/LyricsPanel';
import { MixesPage } from './components/Mixes';
import { OnlineCredit } from './components/OnlineMusic';
import type { HomeTab } from './components/HomePage';
import type { OnlineAction } from './components/OnlineMusic';
import { MusicLinkDialog } from './components/MusicLinkDialog';
import { MenuPage } from './components/Menu';
import { SpotifySourcePicker, useEdgeMedia } from './components/EdgeMediaPanel';
import type { EdgeCommand } from './shared/edge-media';
import type { WebSiteState } from './shared/web-site';
import type { WebAdapterPort } from './music-control/adapters/web';
import { NowPlayingDialog } from './components/NowPlayingOptions';
import { PlayerBar } from './components/PlayerBar';
import { ServiceQueue } from './components/ServiceUI';
import { QueuePanel } from './components/QueuePanel';
import { containQueueFocus } from './player/queueFocus';
import { SettingsPage } from './components/Settings';
import type { SettingsSectionId } from './components/Settings';
import { TrackDetailsEditor } from './components/TrackDetailsEditor';
import { useCoverArt } from './data/cover-art';
import { demoTracks } from './data/demos';
import { connectionState, recordDiagnostic, subscribeConnection } from './data/diagnostics';
import { saveSharedPlaylist } from './data/playlist-share';
import { musicLaunchUrl, readMusicLink } from './shared/music-links';
import { vkHistoryLink, vkMusicSearchUrl, vkSiteEntry } from './shared/vk-site';
import { rememberVkListen, vkHistoryDestination, vkHistoryKey } from './shared/vk-history';
import type { VkHistoryActions } from './components/VkHistory';
import type { VkHistoryEntry } from './shared/vk-history';
import { vkHistoryTrackId } from './shared/vk-site';
import type { VkCollection, VkHistoryFeedback, VkSiteAction } from './shared/vk-site';
import type { WebSiteAction } from './shared/web-site';
import { VK_MUSIC_URL } from './shared/vk';
import { localLibrary } from './data/library';
import { useTrackDetails } from './data/track-details';
import type { TrackDetails } from './data/track-details';
import { useMediaSession } from './player/mediaSession';
import { activeOnlineRefs, catalogQueueRefs, commitPlaylistChanges, clearListeningHistory, listeningHistorySize, readPreferences, readFavorites, rememberTrack, savePreferences } from './player/preferences';
import { useLiquidGlassMotion } from './player/useLiquidGlassMotion';
import { usePointerGlassNavigation } from './player/usePointerGlassNavigation';
import { useSleepTimer } from './player/useSleepTimer';
import { useUpdateAvailable } from './player/useUpdateAvailable';
import { verifiedLocalReplacement } from './shared/recording-match';
import { nextAfterLocalFailure } from './shared/local-queue-failure';
import { useAudio } from './player/useAudio';
import { usePresentation } from './player/usePresentation';
import { useVkSite } from './player/useVkSite';
import { createVkMixStart } from './player/vk-mix-start';
import { useWebSite } from './player/useWebSite';
import { useMusicControl } from './player/useMusicControl';
import { musicErrorText } from './music-control/types';
import type { ProviderCommandRequest } from './shared/provider-command';
import { musicCommandFor, servicePlaybackProps } from './player/musicControls';
import { rememberWebListen, readWebSite, WEB_SITE_CONFIG, WEB_SITES, webTrackLink } from './shared/web-site';
import type { WebSiteId } from './shared/web-site';
import { initialWebPlaybackClock, observeWebSiteSession } from './shared/web-playback-stats';
import type { WebPlaybackClock } from './shared/web-playback-stats';
import { initialVkPlaybackStatistics, observeVkPlaybackStatistics } from './shared/vk-playback-stats';
import { useTrackLyrics } from './player/useTrackLyrics';
import { usePalette } from './player/usePalette';
import { trackCoverKey, withCover } from './shared/artwork';
import type { CoverTarget } from './shared/artwork';
import { defaultAppearance, defaultPlayback, liquidGlassEnabled, scheduledTheme, widgetScene, shouldAdvanceAfterEnd, themeVariables } from './shared/customization';
import type { Appearance, LibraryLayout } from './shared/customization';
import { clamp } from './shared/equalizer';
import { defaultAudioQuality, isMetered } from './shared/audio-quality';
import { dataLocale } from './shared/app-info';
import { AUDIO_ACCEPT, trackCount } from './shared/media';
import { adjacentStationId, stationTracks, STATION_IDS, tuneStation } from './shared/radio';
import { radioBrowserTrack } from './shared/radio-browser';
import type { RadioBrowserStation } from './shared/radio-browser';
import { MAX_PLAYLISTS, playlistTitle, playlistTrackIds } from './shared/luma-playlists';
import { rememberSearch } from './shared/search-history';
import { removeLibrarySelection } from './shared/selection';
import { MAX_ONLINE_TRACKS, readOnlineTrack, sessionCatalogId } from './shared/online';
import type { OnlineTrack } from './shared/online';
import type { ImportResult, PlayingTrack, Track } from './shared/media';
import { adjacentId, appendToQueue, moveUpcoming, reconcileQueue, removeFromQueue, replaceCurrent, startQueue, toggleShuffle, upcomingIds } from './shared/queue';
import type { Repeat } from './shared/queue';
import type { QueueState } from './shared/queue';

type NoticeText = string | ((t: Text) => string);
interface Notice { message: NoticeText; detail?: NoticeText; error?: boolean }
const noticeText = (t: Text, message: NoticeText) => typeof message === 'function' ? message(t) : t(message);
const freshPlayerState = <T extends { phase: string; playbackReadAt?: number; track?: { playing: boolean } }>(
  view?: { resetting: boolean; state: T },
): T | undefined => {
  const state = view?.state;
  if (!state || state.phase !== 'ready' || view?.resetting) return;
  if ('signIn' in state && state.signIn === true) return;
  if (!state.track && !('playbackPlaying' in state)) return;
  if ((state.track?.playing || ('playbackPlaying' in state && state.playbackPlaying === true))
    && (!state.playbackReadAt || Date.now() - state.playbackReadAt > 8_000)) return;
  return state;
};
const queueOverlayQuery = '(max-width: 1079px)';
const queueOverlayViewport = () => window.matchMedia(queueOverlayQuery).matches;
function subscribeQueueViewport(listener: () => void) {
  const query = window.matchMedia(queueOverlayQuery);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
const demoIds = demoTracks.map((track) => track.id);
const noop = () => undefined;
const noMediaActions = {};
const PlaylistImport = lazy(() => import('./components/PlaylistImport').then(({ PlaylistImport }) => ({ default: PlaylistImport })));
const HomePage = lazy(() => import('./components/HomePage').then(({ HomePage }) => ({ default: HomePage })));
const noTransition = { seconds: 0, next: (): Track | undefined => undefined, advance: (_id: string) => undefined as void };
const connection = (navigator as Navigator & { connection?: EventTarget & { type?: string; saveData?: boolean } }).connection;
function dataSaving() { return isMetered('auto', connection); }
function subscribeNetwork(listener: () => void) {
  connection?.addEventListener('change', listener);
  return () => connection?.removeEventListener('change', listener);
}
export default function App() {
  const [boot] = useState(readPreferences);
  const [preferences, setPreferences] = useState(boot);
  const t = useMemo(() => textFor(preferences.uiLanguage), [preferences.uiLanguage]);
  useEffect(() => {
    document.documentElement.lang = preferences.uiLanguage;
    void window.luma?.setUiLanguage?.(preferences.uiLanguage).catch(() => {});
  }, [preferences.uiLanguage]);
  const [queue, setQueue] = useState(() => boot.queue ?? startQueue(boot.showDemos ? demoIds : [], undefined, boot.resumeRepeat));
  const queueRef = useRef(queue);
  const commit = useCallback((next: QueueState) => {
    queueRef.current = next;
    setQueue(next);
  }, []);

  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [ready, setReady] = useState(false);
  const [working, setWorking] = useState(false);
  const [page, setPage] = useState<Page>(boot.playback.startPage === 'local' ? 'library' : boot.playback.startPage);
  const [homeTab, setHomeTab] = useState<HomeTab>('home');
  const [homeQuery, setHomeQuery] = useState('');
  const [spotifyEmbedded, setSpotifyEmbedded] = useState(false);
  const spotifyBridge = spotifyEmbedded ? undefined : window.luma?.edgeMedia;
  const [spotifyBound, setSpotifyBound] = useState(false);
  const [spotifyChoosing, setSpotifyChoosing] = useState(false);
  const bindClaim = useRef(false);
  const spotify = useEdgeMedia(page === 'player' && homeTab === 'spotify' || spotifyBound ? spotifyBridge : undefined, t.language);
  const webTab = homeTab === 'spotify' && spotifyBridge ? undefined : readWebSite(homeTab);
  const leaveVkTab = useCallback(() => setHomeTab((tab) => tab === 'vk' ? 'home' : tab), []);
  const leaveWebTab = useCallback((site: NonNullable<typeof webTab>) => setHomeTab((tab) => tab === site ? 'home' : tab), []);
  const vkSite = useVkSite(leaveVkTab);
  const [mixStart] = useState(createVkMixStart);
  useEffect(() => {
    const hidden = () => { if (document.hidden) mixStart.cancel(); };
    document.addEventListener('visibilitychange', hidden);
    return () => { document.removeEventListener('visibilitychange', hidden); mixStart.cancel(); };
  }, [mixStart]);
  const webSite = useWebSite(leaveWebTab, webTab);
  const localTransport = useRef<{ playing(): boolean; pause(): boolean }>(undefined);
  const webPort = (site: NonNullable<typeof webTab>) => ({
    site,
    state: () => freshPlayerState(webSite.sessions[site]),
    command: (action: WebSiteAction, ratio?: number, request?: ProviderCommandRequest) => request
      ? webSite.commandTrackedFor(site, action, ratio, request) : webSite.commandFor(site, action, ratio),
    cancel: (requestId: string) => webSite.cancelCommandFor(site, requestId),
    controllable: () => !!freshPlayerState(webSite.sessions[site]),
  });
  const browserSpotifyState = (): WebSiteState | undefined => {
    const s = spotify.current();
    if (!spotifyBound) return undefined;
    if (!s?.available || !s.bound) return {
      phase: 'ready', host: '', back: false, signIn: false, playbackPlaying: false, playbackCanPause: false,
      track: { title: 'Spotify', artist: t.language === 'ru' ? 'Подтверди трек во вкладке Spotify' : 'Confirm the track in the Spotify tab',
        playing: false, transport: { toggle: false, previous: false, next: false, seek: false } },
    };
    return { phase: 'ready', host: '', back: false, signIn: false, playbackPlaying: s.status === 'playing',
      playbackCanPause: s.pause, track: {
        title: s.title, artist: s.artist, playing: s.status === 'playing', duration: s.duration, position: s.position,
        transport: { toggle: s.play || s.pause, previous: s.previous, next: s.next, seek: s.seek },
      } };
  };
  const cancelledSpotify = useRef(new Set<string>());
  const browserSpotifyPort: WebAdapterPort = {
    site: 'spotify', state: browserSpotifyState, controllable: () => !!browserSpotifyState(),
    cancel(id) { cancelledSpotify.current.add(id); },
    async command(action, ratio, request) {
      const current = spotify.current();
      if (!current?.bound || !spotifyBound) return 'rejected';
      const valid = () => !request || Date.now() < request.expiresAt && !cancelledSpotify.current.has(request.id);
      if (!valid()) return 'cancelled';
      const name: EdgeCommand | undefined = action === 'toggle' ? (current.status === 'playing' ? 'pause' : 'play')
        : action === 'pause' || action === 'play' || action === 'previous' || action === 'next' || action === 'seek' ? action : undefined;
      if (!name) return 'rejected';
      if (name === 'pause' && current.status === 'paused') return 'applied';
      if (name === 'play' && current.status === 'playing') return 'applied';
      try {
        const sent = await spotify.run(name, name === 'seek' ? (ratio ?? 0) * current.duration : 0, valid);
        if (!sent) return valid() ? 'unconfirmed' : 'cancelled';
        const deadline = Math.min(request?.expiresAt ?? Infinity, Date.now() + 4500);
        let refreshed = sent;
        while (valid() && refreshed.result === 'pending' && Date.now() < deadline) {
          await new Promise(resolve => window.setTimeout(resolve, 120));
          const reading = spotify.current();
          if (!reading) return 'unconfirmed';
          refreshed = reading;
        }
        if (!valid()) return 'cancelled';
        return refreshed.result === 'confirmed' ? 'applied' : refreshed.result === 'rejected' ? 'rejected' : 'unconfirmed';
      } finally {
        if (request) cancelledSpotify.current.delete(request.id);
      }
    },
  };
  const music = useMusicControl({
    vk: { state: () => freshPlayerState(vkSite.view),
      command: (action, ratio, request) => request ? vkSite.commandTracked(action, ratio, request) : vkSite.command(action, ratio),
      cancel: vkSite.cancelCommand,
      controllable: () => !!freshPlayerState(vkSite.view) },
    web: { yandex: webPort('yandex'), youtube: webPort('youtube'), soundcloud: webPort('soundcloud'), apple: webPort('apple'),  spotify: spotifyBridge ? browserSpotifyPort : webPort('spotify') },
    local: { playing: () => localTransport.current?.playing() ?? false, pause: () => localTransport.current?.pause() ?? true },
  });
  const { owner, sync: syncPlayback, prepare: prepareSource, prepareLocal, stopAll: stopPlayback } = music;
  useEffect(() => {
    if (!spotifyBound || !spotify.state?.bound || !bindClaim.current) return;
    if (music.select('spotify')) bindClaim.current = false;
  }, [spotifyBound, spotify.state, music]);
  const { close: stopVk, open: openVkSite, hasSession: hasVkSession, command: commandVk } = vkSite;
  const [menuVisit, setMenuVisit] = useState(0);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>();
  const settingsFrom = useRef<{ page: Exclude<Page, 'settings'>; top: number }>({ page: 'player', top: 0 });
  const returningTop = useRef(0);
  const basePage = page === 'settings' ? settingsFrom.current.page : page;
  const [libraryScope, setLibraryScope] = useState<'all' | 'offline'>(boot.playback.startPage === 'local' ? 'offline' : 'all');
  const [widget, setWidget] = useState(false);
  const [widgetPending, setWidgetPending] = useState(false);
  const switchingWidget = useRef(false);
  const [showEqualizer, setShowEqualizer] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [importPlaylist, setImportPlaylist] = useState(false);
  const [musicDialog, setMusicDialog] = useState<{ url?: string }>();
  const lastHandoff = useRef<typeof musicDialog>(undefined);
  const [coverTarget, setCoverTarget] = useState<CoverTarget>();
  const { urls: covers, update: updateCover } = useCoverArt();
  const [detailsId, setDetailsId] = useState<string>();
  const { details, update: updateDetails } = useTrackDetails();
  const shellRef = useRef<HTMLDivElement>(null);
  const queueNarrow = useSyncExternalStore(subscribeQueueViewport, queueOverlayViewport);
  const [queueOpen, setQueueOpen] = useState(() => window.matchMedia('(min-width: 1080px)').matches);
  const [dropActive, setDropActive] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const busy = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const ended = useRef<() => void>(noop);
  const recover = useRef<(track: Track) => boolean>(() => false);
  const localFailure = useRef<(track: Track, failedIds: Set<string>) => boolean>(() => false);
  const transition = useRef<{ seconds: number; next(track: Track): Track | undefined; advance(id: string): void }>(noTransition);
  const bootPlayback = useRef(false);
  const dropDepth = useRef(0);
  const scrollArea = useRef<HTMLElement>(null);

  const { appearance, playback, onlineTracks, onlineRefs, audioQuality } = preferences;
  const rememberQuery = useCallback((query: string) => setPreferences((data) => {
    const searchHistory = rememberSearch(data.searchHistory, query);
    return searchHistory === data.searchHistory ? data : { ...data, searchHistory };
  }), []);
  const clearSearchHistory = useCallback(() => setPreferences((data) => ({ ...data, searchHistory: [] })), []);

  const [systemLocale, setSystemLocale] = useState(() => dataLocale(navigator.language));
  useEffect(() => {
    void window.luma?.getAppInfo().then(({ systemLocale }) => setSystemLocale(dataLocale(systemLocale, navigator.language)), () => {});
    const change = () => setSystemLocale(dataLocale(navigator.language));
    window.addEventListener('languagechange', change);
    return () => window.removeEventListener('languagechange', change);
  }, []);
  const locale = appearance.dataLanguage === 'system' ? systemLocale : appearance.dataLanguage;
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    if (!appearance.autoTheme) return;
    const refresh = () => setHour(new Date().getHours());
    refresh();
    const timer = window.setInterval(refresh, 20_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [appearance.autoTheme]);
  const effectiveAppearance = useMemo(() => {
    const theme = scheduledTheme(appearance, hour);
    return { ...appearance, theme, widgetEffect: widgetScene(appearance, theme) };
  }, [appearance, hour]);
  const glass = effectiveAppearance.theme === 'macos';
  const liquid = liquidGlassEnabled(effectiveAppearance);
  useLiquidGlassMotion(shellRef, liquid && appearance.motion, queueOpen, widget);
  usePointerGlassNavigation(shellRef, liquid && appearance.motion && appearance.tabMotion && !widget);
  const metered = useSyncExternalStore(subscribeNetwork, dataSaving);
  const connected = useSyncExternalStore(subscribeConnection, connectionState);
  const theme = useMemo(() => themeVariables(effectiveAppearance), [effectiveAppearance]);
  const savedOnline = useMemo(() => new Set(onlineTracks.map(({ id }) => id)), [onlineTracks]);
  const originals = useMemo(() => [...localTracks, ...(preferences.showDemos ? demoTracks : []), ...onlineTracks,
    ...onlineRefs.filter(({ id }) => !savedOnline.has(id))], [localTracks, onlineTracks, onlineRefs, savedOnline, preferences.showDemos]);
  const tracks = useMemo(() => originals.map((track) => {
    const override = details.get(track.id);
    return withCover(override ? { ...track, ...override } : track, covers.get(trackCoverKey(track.id)));
  }), [originals, covers, details]);
  const stationIds = useMemo(() => new Set(preferences.stationIds), [preferences.stationIds]);
  const collection = useMemo(() => tracks.filter(({ online, id }) => !online || savedOnline.has(id)), [tracks, savedOnline]);
  const [discoveredStation, setDiscoveredStation] = useState<Track>();
  const byId = useMemo(() => new Map([...tracks, ...stationTracks, ...(discoveredStation ? [discoveredStation] : [])].map((track) => [track.id, track])), [tracks, discoveredStation]);
  const favoriteIds = useMemo(() => new Set(preferences.favorites), [preferences.favorites]);
  const dislikedIds = useMemo(() => new Set(preferences.disliked), [preferences.disliked]);
  const favorites = useMemo(() => tracks.filter(({ id }) => favoriteIds.has(id)), [tracks, favoriteIds]);
  const recent = useMemo(() => preferences.recent.flatMap((id) => byId.get(id) ?? []), [byId, preferences.recent]);
  const current = byId.get(queue.currentId ?? '') ?? null;
  const live = current?.online?.source === 'broadcast';
  const detailsTrack = detailsId ? byId.get(detailsId) : undefined;
  const modalOpen = Boolean(coverTarget || detailsTrack || showEqualizer || showAppearance || importPlaylist || (!widget && musicDialog));
  const { kind: presentationKind, show: showStage, close: closePresentation, stage: presentationStage } = usePresentation(appearance.nativeFullscreen);
  const presentationOpen = presentationKind !== null;
  const queueModal = queueOpen && queueNarrow && !widget && !modalOpen && !presentationOpen;
  useLayoutEffect(() => {
    const shell = shellRef.current;
    const panel = shell?.querySelector<HTMLElement>('#play-queue');
    if (!queueModal || !shell || !panel) return;
    const background = [...shell.querySelectorAll<HTMLElement>(':scope > :is(.title-bar, .sidebar, .main-pane, .player-bar)')];
    return containQueueFocus(panel, background, () => setQueueOpen(false), shell.querySelector('.player-bar .queue-toggle'));
  }, [queueModal]);
  const homeVisible = page === 'player' && !widget && !modalOpen && !presentationOpen;
  const closeWebSite = webSite.close;
  const vkVisible = !!vkSite.view && homeTab === 'vk' && homeVisible && !widgetPending && !homeQuery.trim() && !dropActive
    && !(queueOpen && queueNarrow);
  const webVisible = !!webSite.view && homeVisible && !widgetPending && !homeQuery.trim() && !dropActive
    && !(queueOpen && queueNarrow);
  // The native VK surface and React present on separate compositors. Take
  // the queue out of the grid immediately, but retain its last pixels under
  // the expanding surface during the resize and the next two paints.
  const [retainQueue, setRetainQueue] = useState(false);
  const queueExiting = retainQueue && !queueOpen && vkVisible && !queueNarrow;
  useLayoutEffect(() => {
    if (!queueExiting) {
      setRetainQueue(queueOpen && vkVisible && !queueNarrow);
      return;
    }
    let frames = 0;
    const finish = () => {
      if (++frames < 3) frame = requestAnimationFrame(finish);
      else setRetainQueue(false);
    };
    let frame = requestAnimationFrame(finish);
    return () => cancelAnimationFrame(frame);
  }, [queueExiting, queueOpen, queueNarrow, vkVisible]);
  const openWebGuest = webSite.open;
  const webView = webSite.view;
  useEffect(() => {
    if (webTab && !webView && window.luma?.webSite && connected) openWebGuest(webTab);
  }, [webTab, webView, connected, openWebGuest]);
  const webGuestSite = readWebSite(owner);
  const webPlaybackView = webGuestSite ? webSite.sessions[webGuestSite] : undefined;
  const browserSpotifyActive = webGuestSite === 'spotify' && !!spotifyBridge;
  const webPlaybackState = browserSpotifyActive ? browserSpotifyState() : freshPlayerState(webPlaybackView);
  const webTrackRaw = webPlaybackState?.track;
  const webListening = !browserSpotifyActive && webTrackRaw?.playing === true;
  const webTrackTitle = webTrackRaw?.title, webTrackArtist = webTrackRaw?.artist, webListenCover = webPlaybackView?.state.cover;
  const webListenLink = webGuestSite && webPlaybackView?.state.sample ? webTrackLink(webGuestSite, webTrackRaw?.link) : undefined;
  useEffect(() => {
    if (!webListening || !webTrackTitle || !webGuestSite || !playback.rememberRecent) return;
    setPreferences((data) => {
      const webRecent = rememberWebListen(data.webRecent, { site: webGuestSite, title: webTrackTitle, artist: webTrackArtist ?? '',
        ...(webListenCover ? { cover: webListenCover } : {}), ...(webListenLink ? { link: webListenLink } : {}), at: Date.now() });
      return webRecent === data.webRecent ? data : { ...data, webRecent };
    });
  }, [webListening, webTrackTitle, webTrackArtist, webGuestSite, webListenCover, webListenLink, playback.rememberRecent]);
  const webStats = useRef<Record<typeof WEB_SITES[number], WebPlaybackClock>>({
    yandex: initialWebPlaybackClock, spotify: initialWebPlaybackClock,
    youtube: initialWebPlaybackClock, soundcloud: initialWebPlaybackClock, apple: initialWebPlaybackClock,
  });
  useEffect(() => {
    for (const site of WEB_SITES) {
      const { clock, starts, milliseconds } = observeWebSiteSession(webStats.current[site], webSite.sessions[site]);
      webStats.current[site] = clock;
      if (!starts && !milliseconds) continue;
      const listens = `${site}Listens` as const;
      const time = `${site}Seconds` as const;
      const seconds = milliseconds / 1_000;
      setPreferences((data) => ({ ...data, stats: { ...data.stats,
        [listens]: data.stats[listens] + starts, [time]: data.stats[time] + seconds,
        seconds: data.stats.seconds + seconds, since: data.stats.since || new Date().toISOString(),
      } }));
    }
  }, [webSite.sessions]);
  const vkFresh = freshPlayerState(vkSite.view);
  const vkTrackRaw = vkFresh?.track;
  const vkPresent = !!vkTrackRaw;
  // The core works in seconds; both players work in ratios of the track they show. The
  // duration each pane reports is the only honest translation, so it is kept aside.
  const durations = useRef<{ vk?: number; web?: number }>({});
  durations.current = { vk: vkTrackRaw?.timeline?.duration, web: webTrackRaw?.duration };
  const listenedTitle = vkTrackRaw?.title, listenedArtist = vkTrackRaw?.artist, listenedLink = vkTrackRaw?.link, listenedArtwork = vkTrackRaw?.artwork;
  const listeningToVk = vkTrackRaw?.playing === true;
  useEffect(() => {
    if (!listeningToVk || !listenedTitle || !playback.rememberRecent) return;
    setPreferences((data) => {
      const vkRecent = rememberVkListen(data.vkRecent, { title: listenedTitle, artist: listenedArtist, link: listenedLink, artwork: listenedArtwork });
      return vkRecent === data.vkRecent ? data : { ...data, vkRecent };
    });
  }, [listeningToVk, listenedTitle, listenedArtist, listenedLink, listenedArtwork, playback.rememberRecent]);
  // Only the owner's guest is shown: a parked service contributes nothing to the stage.
  const vkEngaged = owner === 'vk' && vkPresent;
  const vkTrack = vkEngaged ? vkTrackRaw : undefined;
  const webEngaged = !!webGuestSite && (!!webTrackRaw?.title || webPlaybackState?.playbackPlaying === true);
  const webTrack = webEngaged ? webTrackRaw : undefined;
  const vkTitle = vkTrack?.title || t('VK Музыка'), vkArtist = vkTrack?.artist ?? '';
  const vkCover = vkEngaged ? vkSite.view?.state.cover : undefined;
  const vkLink = vkHistoryLink(vkTrack?.link);
  const vkDisplay = useMemo<PlayingTrack>(() => ({ source: 'vk', sourceName: 'VK Музыка', id: 'vk-now-playing', title: vkTitle, artist: vkArtist,
    album: '', artworkUrl: vkCover ?? VK_ARTWORK_URL, fallbackArtworkUrl: VK_ARTWORK_URL,
    ...(vkCover ? {} : { color: '#8cbfff' }), ...(vkLink ? { link: vkLink } : {}) }), [vkTitle, vkArtist, vkCover, vkLink]);
  // Яндекс Музыка and Spotify report what their own page is playing; Luma mirrors that
  // like the VK guest, so the home player drives every service the same way.
  const webSiteName = webGuestSite ? t(WEB_SITE_CONFIG[webGuestSite].label) : t('Сервис');
  const webCover = webEngaged ? browserSpotifyActive ? (spotify.state?.bound ? spotify.artUrl : undefined) : webPlaybackView?.state.cover : undefined;
  const webLink = !browserSpotifyActive && webGuestSite && webPlaybackView?.state.sample ? webTrackLink(webGuestSite, webTrack?.link) : undefined;
  const webDisplay = useMemo<PlayingTrack>(() => ({ source: 'web', sourceName: webSiteName, id: 'web-now-playing',
    title: webTrack?.title || webSiteName, artist: webTrack?.artist ?? '', album: '',
    artworkUrl: webCover ?? DEFAULT_ARTWORK_URL, fallbackArtworkUrl: DEFAULT_ARTWORK_URL,
    ...(webCover ? {} : { color: webGuestSite === 'yandex' ? '#f5cb3d' : '#1ed760' }), ...(webLink ? { link: webLink } : {}) }),
    [webTrack?.title, webTrack?.artist, webCover, webLink, webSiteName, webGuestSite]);
  const remoteEngaged = vkEngaged || webEngaged;
  const remoteBusy = vkEngaged ? !!vkSite.view?.resetting : !!webPlaybackView?.resetting;
  const remoteControllable = remoteEngaged && !remoteBusy;
  const remotePlaying = vkEngaged ? vkTrack?.playing === true : webEngaged ? (webPlaybackState?.playbackPlaying ?? webTrack?.playing) === true : undefined;
  const remotePosition = vkEngaged ? vkTrack?.timeline?.position : webTrack?.position;
  const remoteDuration = vkEngaged ? vkTrack?.timeline?.duration : webTrack?.duration;
  const displayTrack = remoteEngaged ? (vkEngaged ? vkDisplay : webDisplay) : current;
  const canUseLyrics = !!current && !live && !remoteEngaged && !sessionCatalogId(current.id);
  const karaokeOpen = presentationKind === 'karaoke' && canUseLyrics;
  const showPresentation = useCallback(() => showStage('player'), [showStage]);
  const showKaraoke = useCallback(() => { if (canUseLyrics) showStage('karaoke'); }, [showStage, canUseLyrics]);
  const trackStarted = useCallback((id: string) => setPreferences((data) => {
    const recent = data.playback.rememberRecent ? rememberTrack(data.recent, id) : data.recent;
    const stats = { ...data.stats, localListens: data.stats.localListens + 1, since: data.stats.since || new Date().toISOString() };
    return { ...data, recent: recent === data.recent ? data.recent : recent, stats };
  }), []);
  const trackTime = useCallback((seconds: number) => setPreferences((data) => ({ ...data,
    stats: { ...data.stats, seconds: data.stats.seconds + seconds, since: data.stats.since || new Date().toISOString() },
  })), []);
  const handoffPlayback = useCallback(async () => {
    if (!await prepareLocal()) throw new Error('Remote playback did not pause');
  }, [prepareLocal]);
  const player = useAudio(preferences.volume, preferences.equalizer, audioQuality, preferences.nativeFloat, ended, trackStarted, trackTime, transition, recover, handoffPlayback, localFailure);
  const { load, isPlaying, position, play, pause, toggle, seek, takeClosingSeconds } = player;
  useEffect(() => {
    if (!ready) return;
    const saveClosingPlayback = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      const seconds = takeClosingSeconds();
      if (seconds > 0) savePreferences({ ...preferences, stats: { ...preferences.stats,
        seconds: preferences.stats.seconds + seconds, since: preferences.stats.since || new Date().toISOString(),
      } }, queueRef.current);
    };
    window.addEventListener('pagehide', saveClosingPlayback);
    return () => window.removeEventListener('pagehide', saveClosingPlayback);
  }, [preferences, ready, takeClosingSeconds]);
  localTransport.current = { playing: isPlaying, pause: () => { pause(); return !isPlaying(); } };
  const vkSnapshot = vkSite.view?.state;
  const spotifySnapshot = webSite.sessions.spotify?.state;
  const yandexSnapshot = webSite.sessions.yandex?.state;
  useEffect(syncPlayback, [syncPlayback, player.playing, vkSnapshot, spotifySnapshot, yandexSnapshot, webSite.sessions.youtube?.state, webSite.sessions.soundcloud?.state, webSite.sessions.apple?.state]);
  const vkStats = useRef(initialVkPlaybackStatistics);
  useEffect(() => {
    const { current, starts, milliseconds } = observeVkPlaybackStatistics(vkStats.current,
      vkFresh && vkSite.view ? vkSite.view : undefined, performance.now());
    vkStats.current = current;
    if (!starts && !milliseconds) return;
    setPreferences((data) => ({ ...data, stats: { ...data.stats,
      vkListens: data.stats.vkListens + starts, seconds: data.stats.seconds + milliseconds / 1000,
      since: data.stats.since || new Date().toISOString(),
    } }));
  }, [vkFresh, vkSite.view]);
  const pausePlayback = useCallback(() => {
    void stopPlayback().then((ok) => {
      setNotice(ok ? { message: 'Таймер сна поставил музыку на паузу' }
        : { message: 'Не удалось отключить воспроизведение сервиса.', error: true });
    });
  }, [stopPlayback]);
  const { deadline: sleepDeadline, change: changeSleepTimer, expire: expireSleep } = useSleepTimer(pausePlayback, noop);
  useLayoutEffect(() => {
    recover.current = (failed) => {
      const state = queueRef.current;
      if (!preferences.localFallback || state.currentId !== failed.id || expireSleep()) return false;
      const replacement = verifiedLocalReplacement(failed, collection.filter(({ id }) => !dislikedIds.has(id)));
      if (!replacement) return false;
      const next = replaceCurrent(state, failed.id, replacement.id);
      if (next === state) return false;
      commit(next);
      load(replacement, true);
      setNotice({ message: 'Включён резервный локальный файл', detail: (t) => t('Онлайн-источник недоступен. Играет «{0}» с этого устройства.', replacement.title) });
      return true;
    };
  }, [collection, commit, dislikedIds, expireSleep, load, preferences.localFallback]);
  useLayoutEffect(() => {
    localFailure.current = (failed, failedIds) => {
      const state = queueRef.current;
      if (failed.online || remotePlaying || !playback.autoNext || state.currentId !== failed.id || state.repeat === 'one' || expireSleep()) return false;
      const id = nextAfterLocalFailure(state, failed.id, failedIds);
      const target = id && byId.get(id);
      if (!target || (!connected && target.online?.source === 'broadcast')) return false;
      commit({ ...state, currentId: target.id });
      load(target, true, failedIds);
      return true;
    };
    return () => { localFailure.current = () => false; };
  }, [byId, commit, connected, expireSleep, load, playback.autoNext, remotePlaying]);
  const { discord } = preferences;
  const discordTitle = player.playing && !live && !sessionCatalogId(current?.id) ? current?.title : undefined;
  const discordArtist = discordTitle ? current?.artist : undefined;
  useEffect(() => {
    window.luma?.discord?.update(discord.enabled ? discord.clientId : '', discord.enabled && discordTitle && discordArtist
      ? { title: discordTitle, artist: discordArtist } : null);
  }, [discord, discordTitle, discordArtist]);
  const lyrics = useTrackLyrics(canUseLyrics ? current : null, { enabled: !widget && (karaokeOpen || (!presentationOpen && page === 'player' && homeTab === 'home' && !homeQuery.trim())),
    auto: preferences.autoLyrics, connected, playing: player.playing, duration: player.duration });
  const changeWidget = useCallback(async (enabled: boolean) => {
    const desktop = window.luma?.window;
    if (!desktop || switchingWidget.current || presentationOpen) return;
    switchingWidget.current = true;
    const afterPaint = () => new Promise<void>((resolve) => {
      let first = 0, second = 0;
      const finish = () => {
        window.clearTimeout(timeout);
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
        resolve();
      };
      const timeout = window.setTimeout(finish, 100);
      first = requestAnimationFrame(() => { second = requestAnimationFrame(finish); });
    });
    try {
      // Paint inside the still-opaque window before moving it. Lowering its
      // native opacity reveals the desktop, especially on the way out of widget mode.
      flushSync(() => setWidgetPending(true));
      await afterPaint();
      const shown = await desktop.setWidget(enabled, enabled && effectiveAppearance.widgetEffect === 'liquid'
        && !window.matchMedia('(forced-colors: active), (prefers-reduced-transparency: reduce)').matches);
      // Commit the new layout and release the cover together. Keeping it for
      // two more frames exposed a disabled restore button on the first paint.
      setWidget(shown);
    } catch {
      setWidget(widget);
      setNotice({ message: "Не удалось переключить режим виджета.", error: true });
    } finally {
      switchingWidget.current = false;
      setWidgetPending(false);
    }
  }, [presentationOpen, widget, effectiveAppearance.widgetEffect]);
  useEffect(() => {
    const links = window.luma?.musicLinks;
    if (!links) return;
    let subscribed = true;
    const receive = () => void links.take().then((url) => {
      if (subscribed && url) setMusicDialog({ url });
    }).catch(() => {});
    const unsubscribe = links.onAvailable(receive);
    receive();
    return () => { subscribed = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    if (!musicDialog?.url || widgetPending || musicDialog === lastHandoff.current) return;
    lastHandoff.current = musicDialog;
    if (presentationOpen) closePresentation();
    if (widget) void changeWidget(false);
  }, [changeWidget, closePresentation, musicDialog, presentationOpen, widget, widgetPending]);
  useEffect(() => window.luma?.window.onWidgetShortcut(() => {
    if (!modalOpen) void changeWidget(!widget);
  }), [changeWidget, modalOpen, widget]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1080px)');
    const resized = () => {
      if (!desktop.matches && !widget && !switchingWidget.current && !presentationOpen) setQueueOpen(false);
    };
    desktop.addEventListener('change', resized);
    return () => desktop.removeEventListener('change', resized);
  }, [widget, presentationOpen]);
  const localTone = usePalette(current);
  const remoteTone = usePalette(remoteEngaged ? displayTrack : null);
  const sampledTone = remoteEngaged ? remoteTone : localTone;
  const tint = appearance.coverColors ? sampledTone : theme['--accent'];
  const transportPlaying = player.playing || !!player.loading;
  const displayPlaying = remoteEngaged ? remotePlaying === true : transportPlaying;
  const playbackError = remoteEngaged ? '' : player.error;
  const queued = useMemo(() => queue.order.flatMap((id) => byId.get(id) ?? []), [queue.order, byId]);
  const queuedDuration = useMemo(() => queued.reduce((sum, track) => sum + track.duration, 0), [queued]);
  const upcoming = useMemo(() => upcomingIds(queue).flatMap((id) => byId.get(id) ?? []).slice(0, 10), [queue, byId]);
  const visibleNotice = notice && (notice.error || playback.successNotices) ? notice : undefined;
  const noticeDetail = visibleNotice?.detail && noticeText(t, visibleNotice.detail);

  useEffect(() => {
    let ignored = false;
    const start = performance.now();
    recordDiagnostic('library.opening');
    void localLibrary.list().then((allLocal) => {
      if (ignored) return;
      recordDiagnostic('library.opened', { tracks: allLocal.length, ms: performance.now() - start });
      setLocalTracks(allLocal);
      const ids = [...allLocal.map(({ id }) => id), ...(boot.showDemos ? demoIds : []), ...boot.onlineTracks.map(({ id }) => id)];
      const available = new Set([...ids, ...stationTracks.map(({ id }) => id), ...boot.onlineRefs.map(({ id }) => id)]);
      const state = queueRef.current;
      const restored = reconcileQueue(state, available);
      const initial = (!boot.queue && ids.length && !isPlaying()) || (!restored.order.length && state.order.length)
        ? startQueue(ids, ids[0], state.repeat) : restored;
      commit(boot.resumeShuffle && !initial.beforeShuffle && initial.order.length ? toggleShuffle(initial) : initial);
    }).catch(() => {
      if (!ignored) {
        recordDiagnostic('library.failed', { ms: performance.now() - start });
        setNotice({ message: "Не удалось открыть локальную медиатеку.", error: true });
      }
    }).finally(() => { if (!ignored) setReady(true); });
    return () => { ignored = true; };
  }, [boot, commit, isPlaying]);

  useEffect(() => { if (ready) savePreferences(preferences, queue); }, [ready, preferences, queue]);
  useEffect(() => { load(current); }, [load, current]);
  useEffect(() => {
    if (!ready || bootPlayback.current) return;
    bootPlayback.current = true;
    if (boot.playback.autoPlay && current && !current.online && !isPlaying()) play();
  }, [ready, boot, current, isPlaying, play]);
  useEffect(() => { if (presentationOpen && !displayTrack) closePresentation(); }, [presentationOpen, displayTrack, closePresentation]);
  useLayoutEffect(() => {
    scrollArea.current?.scrollTo({ top: returningTop.current });
    returningTop.current = 0;
  }, [page, libraryScope]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), notice.error ? 8500 : 4800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const playTrack = useCallback((id: string, toggleCurrent = false) => {
    const track = byId.get(id);
    if (!track) return;
    const state = queueRef.current;
    if (toggleCurrent && id === state.currentId) { toggle(); return; }
    if (track.online?.source === 'broadcast') {
      if (!connected) return;
      commit(tuneStation(state, id));
    } else commit({ ...appendToQueue(state, [id]), currentId: id });
    load(track, true);
  }, [byId, commit, connected, load, toggle]);

  const tuneDiscoveredStation = useCallback((station: RadioBrowserStation) => {
    if (!ready || busy.current) return;
    const track = radioBrowserTrack(station);
    if (!track) return;
    const state = queueRef.current;
    if (state.currentId === track.id) { toggle(); return; }
    if (!connected) return;
    const previous = discoveredStation?.id;
    // Keep only one dynamic radio reference in the session, even after a new search.
    const queue = previous && previous !== state.currentId && previous !== track.id ? removeFromQueue(state, previous) : state;
    setDiscoveredStation(track);
    commit(tuneStation(queue, track.id));
    load(track, true);
    void window.luma?.radioBrowser?.click(track.id).catch(() => {});
  }, [ready, connected, discoveredStation, commit, load, toggle]);

  const tuneAdjacent = useCallback((id: string | null, step: -1 | 1) =>
    connected ? adjacentStationId(id, step) : null, [connected]);
  const next = useCallback((finished = false) => {
    const state = queueRef.current;
    if (byId.get(state.currentId ?? '')?.online?.source === 'broadcast') {
      const station = tuneAdjacent(state.currentId, 1);
      if (station && !finished) playTrack(station);
      return;
    }
    const id = adjacentId(state, 1, finished);
    if (!id) return;
    if (id === state.currentId) seek(0);
    playTrack(id);
  }, [byId, playTrack, seek, tuneAdjacent]);
  const previous = useCallback(() => {
    const state = queueRef.current;
    if (byId.get(state.currentId ?? '')?.online?.source === 'broadcast') {
      const station = tuneAdjacent(state.currentId, -1);
      if (station) playTrack(station);
      return;
    }
    const id = adjacentId(state, -1);
    if (!id || position() > 3) seek(0);
    else playTrack(id);
  }, [byId, playTrack, position, seek, tuneAdjacent]);
  useEffect(() => {
    ended.current = () => {
      if (!expireSleep() && shouldAdvanceAfterEnd(playback, queueRef.current.repeat)) next(true);
    };
  }, [expireSleep, next, playback]);
  const cancelTransitions = player.cancelTransitions;
  useEffect(() => {
    if (!playback.crossfade) {
      transition.current = noTransition;
      cancelTransitions();
      return;
    }
    transition.current = {
      seconds: playback.crossfade,
      next(track) {
        const state = queueRef.current;
        if (!playback.autoNext || state.currentId !== track.id || expireSleep()) return;
        return byId.get(adjacentId(state, 1, true) ?? '');
      },
      advance(id) { commit({ ...queueRef.current, currentId: id }); },
    };
  }, [byId, cancelTransitions, commit, expireSleep, playback.autoNext, playback.crossfade]);
  const mediaActions = useMemo(() => ({
    play, pause, ...(!live || connected ? { nexttrack: () => next(), previoustrack: previous } : {}),
    stop: () => { pause(); seek(0); },
    ...(!live && {
      seekto: ({ seekTime }: MediaSessionActionDetails) => { if (seekTime !== undefined) seek(seekTime); },
      seekforward: ({ seekOffset }: MediaSessionActionDetails) => seek(seekOffset ?? playback.seekStep, true),
      seekbackward: ({ seekOffset }: MediaSessionActionDetails) => seek(-(seekOffset ?? playback.seekStep), true),
    }),
  }), [next, previous, play, pause, seek, live, connected, playback.seekStep]);
  // The audible guest already owns Chromium's system media session. Do not publish a second controller.
  const delegateMediaSession = remoteEngaged;
  useMediaSession(delegateMediaSession ? null : current, player.playing, player.elapsed, player.duration,
    delegateMediaSession ? noMediaActions : mediaActions, playback.publishTrack, remoteEngaged ? displayTrack?.title : undefined, player.progress);

  // Music actions go through the core (capabilities, single-flight, timeout, error code);
  // navigation stays with the pane, because «назад» and «обновить» are not music control.
  const vkAction = useCallback((action: VkSiteAction, ratio?: number) => {
    const command = musicCommandFor(action, ratio, durations.current.vk);
    if (!command) return Promise.resolve(false);
    return music.execute('vk', command).then((result) => {
      if (!result.ok && result.error !== 'cancelled' && hasVkSession()) {
        setNotice({ message: musicErrorText(result) ?? 'VK не принял действие.', error: true });
      }
      return result.ok;
    });
  }, [hasVkSession, music, setNotice]);
  const webAction = useCallback((action: WebSiteAction, ratio?: number) => {
    const provider = webGuestSite;
    const command = musicCommandFor(action, ratio, durations.current.web);
    if (!provider || !command) return Promise.resolve(false);
    return music.execute(provider, command).then((result) => {
      if (!result.ok && result.error !== 'cancelled') {
        setNotice({ message: musicErrorText(result) ?? 'Сервис не принял действие.', error: true });
      }
      return result.ok;
    });
  }, [music, setNotice, webGuestSite]);
  // Each service seeks through its own progress bar: VK's player reads a ratio too, and
  // the guest presses the bar itself, so no address or media stream is ever touched.
  const seekRemote = useCallback((seconds: number, relative = false) => {
    if (!remoteControllable) return;
    if (vkEngaged) {
      const timeline = vkTrack?.timeline;
      if (timeline?.seek) vkAction('seek', clamp((seconds + (relative ? timeline.position : 0)) / timeline.duration, 0, 1));
      return;
    }
    const duration = webTrack?.duration ?? 0;
    if (duration > 0) void webAction('seek', clamp((seconds + (relative ? webTrack?.position ?? 0 : 0)) / duration, 0, 1));
  }, [remoteControllable, vkEngaged, vkTrack?.timeline, vkAction, webTrack?.duration, webTrack?.position, webAction]);
  const togglePlayback = useCallback(() => {
    if (!vkEngaged && !webEngaged) toggle();
    else if (remoteControllable) void (vkEngaged ? vkAction('toggle') : webAction(remotePlaying ? 'pause' : 'play'));
  }, [toggle, vkEngaged, webEngaged, remoteControllable, remotePlaying, vkAction, webAction]);

  const setVolume = useCallback((value: number) => {
    const volume = clamp(value, 0, 1);
    setPreferences((data) => ({ ...data, volume, lastVolume: volume > 0 ? volume : data.lastVolume }));
  }, []);
  const mute = useCallback(() => setPreferences((data) => ({ ...data, volume: data.volume > 0 ? 0 : data.lastVolume })), []);

  const importMusic = useCallback(async (operation: () => Promise<ImportResult>) => {
    if (!ready || busy.current) return;
    busy.current = true;
    setWorking(true);
    const start = performance.now();
    recordDiagnostic('library.import');
    try {
      const result = await operation();
      if (result.cancelled) { recordDiagnostic('library.cancelled'); return; }
      const snapshot = { ms: performance.now() - start, added: result.added.length, duplicates: result.duplicates, failed: result.failures.length };
      recordDiagnostic(result.failures.length && !result.added.length ? 'library.importFailed' : result.temporary || result.failures.length ? 'library.partial' : 'library.imported', snapshot);
      setLocalTracks(result.tracks);
      const state = queueRef.current;
      if (result.added.length) {
        const firstImport = localTracks.length === 0 && state.currentId?.startsWith('demo-') && !isPlaying() && !position() && state.order.every((id) => demoIds.includes(id));
        const initial = firstImport ? startQueue(result.added, result.added[0], state.repeat) : undefined;
        commit(initial ? state.beforeShuffle ? toggleShuffle(initial) : initial : appendToQueue(state, result.added));
      }
      const explainImport = (t: Text) => {
        const notes: string[] = [];
        if (result.duplicates) notes.push(t("Уже в медиатеке: {0}.", result.duplicates));
        if (result.failures.length) notes.push(`${result.failures[0].name}: ${t(result.failures[0].message)}${result.failures.length > 1 ? t(" Ещё ошибок: {0}.", result.failures.length - 1) : ''}`);
        if (result.temporary) notes.push(t("Браузер не сохранил часть файлов: они доступны до закрытия вкладки."));
        return notes.join(' ');
      };
      setNotice({
        message: (t) => result.added.length ? t("Добавлено: {0}", trackCount(result.added.length, appearance.fullNumbers, t.language)) : result.failures.length ? t("Не удалось добавить файлы") : t("Новых треков нет"),
        detail: explainImport, error: result.failures.length > 0 || result.temporary,
      });
    } catch {
      recordDiagnostic('library.importFailed', { ms: performance.now() - start });
      setNotice({ message: "Не удалось добавить музыку.", detail: "Проверьте доступ к файлам и повторите попытку.", error: true });
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }, [ready, localTracks.length, isPlaying, position, commit, appearance.fullNumbers]);

  const choose = useCallback(() => {
    if (!ready || busy.current) return;
    if (localLibrary.choose) void importMusic(localLibrary.choose);
    else fileInput.current?.click();
  }, [ready, importMusic]);
  function handleFiles(files: File[]) {
    if (files.length) void importMusic(() => localLibrary.add(files));
  }
  function filesDragged(event: DragEvent): boolean { return event.dataTransfer.types.includes('Files'); }

  const exitSettings = useCallback(() => {
    returningTop.current = settingsFrom.current.top;
    setPage(settingsFrom.current.page);
  }, []);
  // Opening the page always starts at the section list: a section visited during an
  // earlier visit must not decide where the next visit lands.
  const openSettings = useCallback((section?: unknown) => {
    if (page === 'settings') { exitSettings(); return; }
    settingsFrom.current = { page, top: scrollArea.current?.scrollTop ?? 0 };
    if (window.matchMedia('(max-width: 1079px)').matches) setQueueOpen(false);
    setSettingsSection(typeof section === 'string' ? section as SettingsSectionId : undefined);
    setPage('settings');
  }, [page, exitSettings]);

  // While a guest pane is on screen and not playing through Luma, the page keeps its own
  // keys: a space typed there belongs to the site, not to the hidden local deck.
  const guestOwnsKeys = (vkVisible || webVisible) && !remoteEngaged;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || modalOpen || queueModal) return;
      if (widget && event.key === 'Escape') { event.preventDefault(); if (!event.repeat) void changeWidget(false); return; }
      if (widget && !event.ctrlKey && !event.metaKey && !event.altKey && event.code === 'KeyF') return;
      if (widget && (event.ctrlKey || event.metaKey)) return;
      if (!presentationOpen && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.code === 'KeyL') {
        event.preventDefault();
        if (!event.repeat) { setPage('diagnostics'); if (window.matchMedia('(max-width: 1079px)').matches) setQueueOpen(false); }
        return;
      }
      if (!presentationOpen && (event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'Comma') {
        event.preventDefault();
        if (!event.repeat) openSettings();
        return;
      }
      if (!presentationOpen && (event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyO') {
        event.preventDefault();
        if (!event.repeat) choose();
        return;
      }
      if (!event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'KeyF' && displayTrack
        && !(event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))) {
        event.preventDefault();
        if (!event.repeat) (presentationOpen ? closePresentation : showPresentation)();
        return;
      }
      if (event.altKey || event.metaKey || event.ctrlKey || (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))) return;
      if (['Space', 'ArrowRight', 'ArrowLeft'].includes(event.code)
        && event.target instanceof HTMLElement && event.target.closest('button, a, summary')) return;
      if (event.code === 'KeyL' && canUseLyrics && !widget) {
        event.preventDefault();
        if (!event.repeat) (presentationKind === 'karaoke' ? closePresentation : showKaraoke)();
      } else if (event.code === 'Space' || event.code === 'KeyK') {
        if (guestOwnsKeys) return;
        event.preventDefault(); if (!event.repeat) togglePlayback();
      }
      else if (event.code === 'ArrowRight' || event.code === 'ArrowLeft') {
        if (guestOwnsKeys) return;
        event.preventDefault();
        const forward = event.code === 'ArrowRight';
        if (remoteEngaged) seekRemote(forward ? playback.seekStep : -playback.seekStep, true);
        else if (live) {
          if (!event.repeat) (forward ? next : previous)();
        } else seek(forward ? playback.seekStep : -playback.seekStep, true);
      } else if (event.code === 'KeyM' && !event.repeat) {
        if (guestOwnsKeys) return;
        event.preventDefault();
        if (webEngaged && webGuestSite) {
          void webAction('mute');
        } else if (vkEngaged) {
          void vkAction('mute');
        } else mute();
      }
      else if (!presentationOpen && event.code === 'KeyQ' && !event.repeat) setQueueOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [choose, mute, seek, seekRemote, togglePlayback, next, previous, live, modalOpen, presentationOpen, presentationKind, showPresentation, showKaraoke,
    closePresentation, canUseLyrics, displayTrack, queueModal, widget, changeWidget, openSettings, playback.seekStep, guestOwnsKeys, remoteEngaged,
    vkEngaged, webEngaged, webGuestSite, vkAction, webAction]);

  function addToQueue(id: string) {
    const state = queueRef.current;
    if (!byId.has(id)) return;
    if (state.order.includes(id)) { setNotice({ message: "Трек уже в очереди" }); return; }
    commit(appendToQueue(state, [id]));
    setNotice({ message: "Трек добавлен в очередь" });
  }
  function removeQueued(id: string) {
    const state = queueRef.current;
    const updated = removeFromQueue(state, id);
    commit(updated);
    if (state.currentId !== updated.currentId) load(byId.get(updated.currentId ?? '') ?? null, isPlaying());
  }
  const chooseOnline = useCallback((track: OnlineTrack, action: OnlineAction) => {
    if (!ready || (sessionCatalogId(track.id) && action !== 'play' && action !== 'queue')) return;
    const state = queueRef.current;
    if (action === 'cache') {
      if (!window.luma?.streamCache || busy.current) return;
      if (!savedOnline.has(track.id) && onlineTracks.length >= MAX_ONLINE_TRACKS) {
        setNotice({ message: "Коллекция онлайн-ссылок заполнена", error: true });
        return;
      }
      busy.current = true; setWorking(true); setNotice(undefined);
      void window.luma.streamCache.save(track).catch(() => false).then((saved) => {
        if (!saved) { setNotice({ message: "Не удалось сохранить в кэш", detail: "Проверьте сеть. Кэш принимает только подходящие MP3 до 32 МБ.", error: true }); return; }
        setPreferences((data) => data.onlineTracks.some(({ id }) => id === track.id) ? data : {
          ...data, onlineTracks: [...data.onlineTracks, track], onlineRefs: data.onlineRefs.filter(({ id }) => id !== track.id),
        });
        setNotice({ message: "Копия в кэше", detail: "Запись доступна в «Медиатека → Из интернета»." });
      }).finally(() => { busy.current = false; setWorking(false); });
      return;
    }
    if (action === 'export') {
      if (!window.luma || busy.current) return;
      busy.current = true;
      setWorking(true);
      setNotice(undefined);
      void window.luma.exportMp3(track, preferences.exportLyrics).then((result) => {
        if (result.saved) {
          const notes: string[] = [];
          if (result.lyrics) {
            const { synced, plain } = result.lyrics;
            if (synced === 'saved') notes.push("Синхронный текст сохранён в .lrc.");
            if (plain === 'saved') notes.push("Обычный текст добавлен в тег MP3.");
            if (synced === 'existing') notes.push("Существующий .lrc не изменён.");
            if (plain === 'existing') notes.push("Исходный текст в теге MP3 сохранён.");
            if (synced === 'failed' || plain === 'failed') notes.push("Не удалось записать часть текстов.");
            if (!synced && !plain) notes.push("Подходящий текст не найден.");
          }
          if (!result.credit) notes.push("Не удалось сохранить файл с источником и лицензией.");
          setNotice({ message: "Копия MP3 сохранена", detail: notes.length ? (t) => notes.map((key) => t(key)).join(' ') : undefined, error: !result.credit });
        }
      }, (error: unknown) => {
        const detail = error instanceof Error && /Файл уже существует/.test(error.message) ? "Файл уже существует. Выберите новое имя." : "Запись может быть недоступна для скачивания. Проверьте сеть и путь сохранения.";
        setNotice({ message: "Не удалось сохранить MP3", detail, error: true });
      }).finally(() => { busy.current = false; setWorking(false); });
      return;
    }
    if (action === 'save') {
      if (savedOnline.has(track.id)) { setNotice({ message: "Запись уже сохранена" }); return; }
      if (onlineTracks.length >= MAX_ONLINE_TRACKS) {
        setNotice({ message: "Коллекция онлайн-ссылок заполнена", detail: "Уберите одну из сохранённых записей и попробуйте снова.", error: true });
        return;
      }
      setPreferences((data) => ({ ...data, onlineTracks: [...data.onlineTracks, track], onlineRefs: data.onlineRefs.filter(({ id }) => id !== track.id) }));
      setNotice({ message: "Ссылка сохранена в «Из интернета»" });
      return;
    }
    const existing = byId.get(track.id);
    if (!existing) {
      const refs = activeOnlineRefs({ ...preferences, queue: state });
      if (refs.length >= MAX_ONLINE_TRACKS) {
        setNotice({ message: "Слишком много онлайн-треков в очереди и истории", detail: "Удалите часть ссылок или очистите историю.", error: true });
        return;
      }
      setPreferences((data) => ({ ...data, onlineRefs: [...refs, track] }));
    }
    if (action === 'play') {
      commit({ ...appendToQueue(state, [track.id]), currentId: track.id });
      load(existing ?? track, true);
    } else if (state.order.includes(track.id)) setNotice({ message: "Трек уже в очереди" });
    else { commit(appendToQueue(state, [track.id])); setNotice({ message: "Онлайн-трек добавлен в очередь" }); }
  }, [ready, preferences, onlineTracks.length, savedOnline, byId, commit, load]);
  async function removeTracks(ids: readonly string[]) {
    if (!ids.length) return;
    if (!ready || busy.current) {
      setNotice({ message: "Медиатека занята. Повторите удаление.", error: true });
      return;
    }
    busy.current = true;
    setWorking(true);
    try {
      const { removed, failed } = await removeLibrarySelection(ids, async (id) => {
        const track = byId.get(id);
        if (!track || track.demo) return false;
        if (track.online) {
          if (!savedOnline.has(id)) return false;
          setPreferences((data) => ({ ...data, onlineTracks: data.onlineTracks.filter((item) => item.id !== id),
            onlineRefs: data.onlineRefs.filter((item) => item.id !== id) }));
        } else {
          const tracks = await localLibrary.remove(id);
          if (tracks.some((item) => item.id === id)) return false;
          setLocalTracks(tracks);
          updateDetails(id);
        }
        removeQueued(id);
        void updateCover(trackCoverKey(id));
        setPreferences((data) => ({ ...data, favorites: data.favorites.filter((item) => item !== id),
          disliked: data.disliked.filter((item) => item !== id), recent: data.recent.filter((item) => item !== id) }));
        return true;
      });
      if (ids.length === 1 && !removed) {
        setNotice({ message: "Не удалось убрать трек из медиатеки.", error: true });
      } else if (ids.length === 1) {
        const online = byId.get(ids[0])?.online;
        setNotice({ message: online ? "Онлайн-ссылка убрана из медиатеки" : "Трек убран из медиатеки",
          detail: online ? undefined : "Исходный файл не удалён." });
      } else {
        setNotice({ message: (t) => t("Убрано из медиатеки: {0}. Не удалось убрать: {1}.", removed, failed), error: failed > 0 });
      }
    } finally { busy.current = false; setWorking(false); }
  }
  function addTracksToQueue(ids: readonly string[]) {
    let state = queueRef.current;
    const added = ids.filter((id) => !state.order.includes(id));
    if (!added.length) { setNotice({ message: "Эти треки уже в очереди" }); return; }
    for (const id of added) state = appendToQueue(state, [id]);
    commit(state);
    setNotice({ message: added.length === 1 ? "Трек добавлен в очередь" : `${added.length} треков добавлено в очередь` });
  }
  function removeTrack(id: string) { void removeTracks([id]); }
  function toggleDemos() {
    const state = queueRef.current;
    const showing = !preferences.showDemos;
    const updated = showing ? appendToQueue(state, demoIds) : demoIds.reduce(removeFromQueue, state);
    setPreferences((data) => ({ ...data, showDemos: showing }));
    commit(updated);
    if (state.currentId !== updated.currentId) load((byId.get(updated.currentId ?? '') ?? demoTracks.find(({ id }) => id === updated.currentId)) ?? null);
  }
  function resetCustomization() {
    if (!preferences.showDemos) toggleDemos();
    changeSleepTimer();
    setPreferences((data) => ({ ...data, appearance: defaultAppearance, playback: defaultPlayback, audioQuality: defaultAudioQuality, nativeFloat: false, autoLyrics: false, exportLyrics: false, localFallback: false, discord: { ...data.discord, enabled: false } }));
    setNotice({ message: "Оформление и параметры воспроизведения сброшены" });
  }
  function editTrackDetails(id: string) {
    dropDepth.current = 0;
    setDropActive(false);
    setDetailsId(id);
  }
  function saveDetails(value?: TrackDetails) {
    if (!detailsTrack) return;
    const saved = updateDetails(detailsTrack.id, value);
    setNotice(saved ? { message: value ? "Данные трека сохранены" : "Исходные данные возвращены" } : {
      message: "Данные изменены только для этой сессии",
      detail: "Не удалось сохранить их в профиле Luma.", error: true,
    });
  }
  function editTrackCover(id: string) {
    if (sessionCatalogId(id)) return;
    const track = originals.find((item) => item.id === id);
    if (track) setCoverTarget({ key: trackCoverKey(id), title: byId.get(id)?.title ?? track.title, kind: 'track', originalUrl: track.artworkUrl });
  }
  async function saveCover(image?: Blob) {
    if (!coverTarget) return;
    const saved = await updateCover(coverTarget.key, image);
    setNotice(saved ? { message: image ? "Обложка сохранена" : "Исходная обложка возвращена" } : {
      message: "Обложка изменена только для этой сессии",
      detail: "Не удалось сохранить её в профиле Luma.",
      error: true,
    });
  }
  const playAll = useCallback((items: Track[], start?: string) => {
    const first = items.find(({ id }) => id === start) ?? items[0];
    if (!first) return;
    const { repeat, beforeShuffle } = queueRef.current;
    const initial = startQueue(items.map(({ id }) => id), first.id, repeat);
    commit(beforeShuffle ? toggleShuffle(initial) : initial);
    load(first, true);
  }, [commit, load]);
  const playCatalog = useCallback((items: Track[], start?: string) => {
    if (!ready || busy.current) return false;
    const playable = items.filter((item) => connected || !item.online);
    const first = playable.find(({ id }) => id === start) ?? playable[0];
    if (!first) return false;
    const { repeat, beforeShuffle } = queueRef.current;
    const initial = startQueue(playable.map(({ id }) => id), first.id, repeat);
    const next = beforeShuffle ? toggleShuffle(initial) : initial;
    const onlineRefs = catalogQueueRefs(preferences, next, playable.flatMap((item) => {
      const online = !byId.has(item.id) && item.online && readOnlineTrack(item);
      return online ? [online] : [];
    }));
    if (onlineRefs.length > MAX_ONLINE_TRACKS) {
      setNotice({ message: 'Слишком много онлайн-треков в очереди и истории', detail: 'Удалите часть ссылок или очистите историю.', error: true });
      return false;
    }
    setPreferences((data) => ({ ...data, onlineRefs }));
    commit(next);
    load(byId.get(first.id) ?? first, true);
    return true;
  }, [ready, connected, preferences, byId, commit, load]);
  const sharePlaylist = (title: string, tracks: readonly Track[]) => {
    void saveSharedPlaylist(title, tracks).then((saved) => {
      if (saved) setNotice({ message: 'Файл обмена готов', detail: 'В нём только данные о записях, без аудио. Откройте его через «Импорт плейлиста → Luma».' });
    }).catch(() => setNotice({ message: 'Не удалось сохранить файл обмена.', error: true }));
  };
  const shareTrack = (track: Track) => {
    if (track.demo || sessionCatalogId(track.id) || track.online?.source === 'broadcast') return;
    const link = track.id.startsWith('ov-') && readOnlineTrack(track)
      ? readMusicLink(`https://openverse.org/audio/${track.id.slice(3)}/`) : undefined;
    if (link) {
      const copy = window.luma?.musicLinks ? window.luma.musicLinks.copy(link.url) : navigator.clipboard?.writeText(musicLaunchUrl(link));
      if (!copy) { sharePlaylist(track.title, [track]); return; }
      void copy.then(() => setNotice({ message: 'Ссылка для Luma скопирована', detail: 'Её можно открыть в установленной Luma или вставить в окно «Открыть музыкальную ссылку».' }),
        () => sharePlaylist(track.title, [track]));
      return;
    }
    // A file from this device is shared as itself: a copy is saved where the user asks.
    const saveCopy = window.luma?.saveTrackCopy;
    if (!saveCopy) { sharePlaylist(track.title, [track]); return; }
    void saveCopy(track.id).then((saved) => {
      if (saved) setNotice({ message: 'Файл сохранён', detail: (t) => t('Копия «{0}» записана туда, куда вы указали.', track.title) });
    }, () => setNotice({ message: 'Не удалось сохранить файл.', error: true }));
  };
  // The pane can change tracks before the next poll. Only copy the displayed track if
  // a fresh guest reading confirms that the very same deep link is still current.
  const shareWebId = webEngaged ? webPlaybackView?.id : undefined;
  const shareSite = useCallback(async () => {
    let link = vkLink;
    if (shareWebId !== undefined && webGuestSite && webLink) {
      const currentLink = await window.luma?.webSite?.shareLink?.(shareWebId).catch(() => undefined);
      link = webTrackLink(webGuestSite, currentLink) === webLink ? webLink : undefined;
    }
    if (!link) { setNotice({ message: 'У этого трека нет подтверждённой ссылки на страницу сервиса.' }); return; }
    if (!navigator.clipboard) { setNotice({ message: 'Не удалось скопировать ссылку.', error: true }); return; }
    try {
      await navigator.clipboard.writeText(link);
      setNotice({ message: 'Ссылка на трек скопирована', detail: link });
    } catch { setNotice({ message: 'Не удалось скопировать ссылку.', error: true }); }
  }, [vkLink, shareWebId, webGuestSite, webLink, setNotice]);
  const seedFavorites = (tracks: readonly Track[]) => {
    const ids = new Set(readFavorites(tracks.map(({ id }) => id)));
    if (!ids.size) return;
    setPreferences((data) => ({ ...data, favorites: readFavorites([...data.favorites, ...ids]), disliked: data.disliked.filter((id) => !ids.has(id)) }));
    setNotice({ message: 'Треки добавлены в «Любимое Luma»', detail: 'Лайки на внешних сервисах не изменены.' });
  };
  function savePlaylist(title: string, items: readonly Track[], existingId?: string) {
    return persistPlaylist(title, items, existingId) === 'saved';
  }
  function persistPlaylist(title: string, items: readonly Track[], existingId?: string) {
    const name = playlistTitle(title);
    if (!ready || !name || !items.length) return 'invalid';
    if (!existingId && preferences.playlists.length >= MAX_PLAYLISTS) return 'playlist-limit';
    if (existingId && !preferences.playlists.some(({ id }) => id === existingId)) return 'invalid';
    const trackIds = playlistTrackIds(items.map(({ id }) => id));
    if (!trackIds.length) return 'invalid';
    const playlist = { id: existingId ?? `list-${crypto.randomUUID()}`, title: name, trackIds };
    const playlists = existingId ? preferences.playlists.map((item) => item.id === existingId ? playlist : item) : [playlist, ...preferences.playlists];
    const keep = new Set(trackIds);
    const onlineRefs = catalogQueueRefs({ ...preferences, playlists }, queueRef.current, items.flatMap((item) => {
      const record = keep.has(item.id) && item.online && readOnlineTrack(item);
      return record ? [record] : [];
    }));
    if (onlineRefs.length > MAX_ONLINE_TRACKS) return 'online-limit';
    return commitPlaylistChanges(preferences, queueRef.current, { playlists, onlineRefs }, (patch) =>
      setPreferences((data) => ({ ...data, ...patch })));
  }
  function removePlaylist(id: string) {
    setPreferences((data) => {
      const next = { ...data, playlists: data.playlists.filter((item) => item.id !== id) };
      return { ...next, onlineRefs: activeOnlineRefs({ ...next, queue: queueRef.current }) };
    });
  }
  function queueMix(items: Track[]) {
    const state = queueRef.current;
    const updated = appendToQueue(state, items.map(({ id }) => id));
    commit(updated);
    setNotice({ message: updated === state ? "Все треки микса уже в очереди" : (t) => t("Добавлено: {0}", trackCount(updated.order.length - state.order.length, appearance.fullNumbers, t.language)) });
  }
  const navigate = useCallback((target: Page, scope: 'all' | 'offline' = 'all') => {
    if (window.matchMedia('(max-width: 1079px)').matches) setQueueOpen(false);
    mixStart.cancel();
    if (target === 'library') setLibraryScope(scope);
    if (target === 'menu') {
      setMenuVisit((visit) => visit + 1);
      scrollArea.current?.scrollTo({ top: 0 });
    }
    if (target === 'player') { setHomeTab('home'); setHomeQuery(''); }
    setPage(target);
  }, [mixStart]);
  const goToLibrary = useCallback(() => navigate('library'), [navigate]);
  const openMixes = useCallback(() => navigate('mixes'), [navigate]);
  const showVkTab = useCallback(() => {
    if (window.matchMedia('(max-width: 1079px)').matches) setQueueOpen(false);
    setPage('player');
    setHomeTab('vk');
    setHomeQuery('');
  }, []);
  const openVk = useCallback((url: string) => {
    if (!window.luma?.vkSite || !connected || document.hidden || !vkSiteEntry(url)) return;
    openVkSite(url);
    showVkTab();
  }, [connected, openVkSite, showVkTab]);
  const returnToVk = useCallback(() => {
    if (hasVkSession()) { closePresentation(); showVkTab(); }
    else openVk(VK_MUSIC_URL);
  }, [hasVkSession, closePresentation, openVk, showVkTab]);
  const closeVk = useCallback(() => {
    void stopVk()?.catch(() => setNotice({ message: 'Не удалось отключить воспроизведение VK.', error: true }));
  }, [stopVk]);
  const selectHomeTab = useCallback((tab: HomeTab) => {
    mixStart.cancel();
    if (tab === 'vk' && vkVisible) return;
    setHomeTab(tab); setHomeQuery('');
    scrollArea.current?.scrollTo({ top: 0 });
    if (tab !== 'vk') return;
    // A guest that failed earlier is reloaded instead of showing the same dead screen.
    if (vkSite.view?.state.phase === 'failed') vkSite.retry();
    returnToVk();
  }, [returnToVk, vkSite, vkVisible, mixStart]);
  const openWebItem = useCallback((site: WebSiteId, url: string) => {
    navigate('player');
    selectHomeTab(site);
    if (site === 'spotify' && spotifyBridge) {
      void window.luma?.musicLinks?.openBrowser(url).catch(() => setNotice({ message: 'Не удалось открыть Spotify.', error: true }));
      return;
    }
    openWebGuest(site, url);
  }, [navigate, selectHomeTab, openWebGuest, spotifyBridge]);
  const showWebTab = useCallback(() => {
    if (!webGuestSite) return;
    closePresentation();
    if (window.matchMedia('(max-width: 1079px)').matches) setQueueOpen(false);
    setPage('player');
    setHomeTab(webGuestSite);
    setHomeQuery('');
  }, [webGuestSite, closePresentation]);
  async function disconnectSpotify() {
    await spotify.run('unbind');
    bindClaim.current = false;
    setSpotifyBound(false);
  }
  async function chooseSpotifyTrack() {
    if (spotifyChoosing || !spotify.current()?.available) return;
    const revision = spotify.current()?.revision;
    setSpotifyChoosing(true);
    try {
      if (!await prepareSource('spotify')) {
        setNotice({ message: 'Не удалось остановить предыдущий источник.', error: true });
        return;
      }
      const result = await spotify.run('bind', 0, () => spotify.current()?.revision === revision);
      if (result?.bound) {
        bindClaim.current = true;
        setSpotifyBound(true);
      }
    } finally { setSpotifyChoosing(false); }
  }
  const closeWebPlayback = () => {
    if (browserSpotifyActive) void disconnectSpotify();
    else if (webGuestSite) webSite.closeFor(webGuestSite);
  };
  const serviceId = remoteEngaged ? owner : undefined;
  const returnToSite = vkEngaged ? returnToVk : webEngaged ? showWebTab : returnToVk;
  const openRadio = useCallback(() => {
    navigate('player');
    selectHomeTab('radio');
  }, [navigate, selectHomeTab]);
  // «Обновления» belongs to the settings hub: the release screen is a settings
  // section, so the shortcut opens it there instead of a section of its own.
  const openUpdates = useCallback(() => {
    if (window.matchMedia('(max-width: 1079px)').matches) setQueueOpen(false);
    if (page !== 'settings') settingsFrom.current = { page, top: scrollArea.current?.scrollTop ?? 0 };
    setSettingsSection('updates');
    setPage('settings');
  }, [page]);
  const updatesActive = page === 'settings' && settingsSection === 'updates';
  const updateAvailable = useUpdateAvailable(ready);
  const radioActive = page === 'player' && homeTab === 'radio' && !homeQuery.trim();
  // The guest's state lives in a ref so the background start can watch it without
  // re-rendering the whole shell on every poll.
  const vkViewRef = useRef(vkSite.view);
  useLayoutEffect(() => { vkViewRef.current = vkSite.view; }, [vkSite.view]);
  const vkSignedIn = vkSite.view ? !vkSite.view.state.signIn : preferences.vkRecent.length > 0;
  useEffect(() => { if (!connected || page !== 'player' || widget || presentationOpen) mixStart.cancel(); },
    [connected, page, widget, presentationOpen, mixStart]);
  const startExplicitVkMix = useCallback(async () => {
    if (!window.luma?.vkSite || !connected) return;
    const existing = vkSite.currentSession();
    const cold = !existing || existing.state.phase === 'failed' || existing.state.phase === 'closed';
    const outcome = await mixStart.start({
      current: vkSite.currentSession,
      open: () => {
        // A signed-out background guest is disposed by the native host. Show the official
        // tab during a cold start so it can present its own login, without starting it here.
        showVkTab();
        return openVkSite(VK_MUSIC_URL);
      },
      prepare: () => prepareSource('vk'),
      play: () => vkSite.collection('mix'),
    });
    if (outcome === 'started' && cold) setHomeTab('home');
    else if (outcome === 'source-busy') setNotice({ message: 'Другой источник не подтвердил паузу.', error: true });
    else if (outcome === 'sign-in') {
      showVkTab();
      setNotice({ message: 'Войдите в VK Музыку, затем снова нажмите «Слушать микс VK».' });
    } else if (outcome === 'timeout' || outcome === 'failed') {
      setNotice({ message: outcome === 'timeout' ? 'VK Музыка не успела загрузиться. Попробуйте снова.'
        : 'Не удалось запустить микс VK. Откройте VK Музыку и проверьте доступ.', error: true });
    }
  }, [connected, mixStart, vkSite.currentSession, vkSite.collection, showVkTab, openVkSite, prepareSource, setNotice]);
  const startVkCollection = useCallback(async (kind: VkCollection, name?: string) => {
    if (!window.luma?.vkSite || !connected) return false;
    // Loading the guest without laying it out keeps the user on Luma's own screen.
    if (!hasVkSession()) openVkSite(VK_MUSIC_URL);
    const deadline = Date.now() + 12_000;
    for (;;) {
      const session = vkViewRef.current;
      if (!session) return false;
      // Not signed in yet: bring the guest forward so the user can log in instead of
      // leaving a silent background attempt behind.
      if (session.state.signIn) { showVkTab(); return false; }
      if (session.state.phase === 'ready' && !session.resetting) break;
      if (session.state.phase === 'failed' || Date.now() > deadline) return false;
      await new Promise((resolve) => { setTimeout(resolve, 200); });
    }
    return vkSite.collection(kind, name);
  }, [connected, hasVkSession, openVkSite, showVkTab, vkSite]);
  /** Waits for the guest to show a usable music page; resolves false on sign-in or failure. */
  const waitVkMusic = useCallback(async (deadline: number) => {
    for (;;) {
      const session = vkViewRef.current;
      if (!session) return false;
      if (session.state.signIn) return false;
      if (session.state.phase === 'ready' && !session.resetting) return true;
      if (session.state.phase === 'failed' || Date.now() > deadline) return false;
      await new Promise((resolve) => { setTimeout(resolve, 200); });
    }
  }, []);
  /**
   * Plays a saved VK listen inside the guest. Luma's own screen keeps its place: the
   * page loads behind it and only VK's transport is pressed.
   */
  const playVkRecent = useCallback((entry: VkHistoryEntry) => {
    const url = vkHistoryDestination(entry);
    if (!window.luma?.vkSite || !connected || !url) return;
    if (!vkHistoryTrackId(entry.link)) { openVk(url); return; }
    const deadline = Date.now() + 25_000;
    void (async () => {
      if (!hasVkSession()) openVkSite(url);
      if (!await waitVkMusic(deadline)) {
        if (vkViewRef.current?.state.signIn) showVkTab();
        else setNotice({ message: 'VK Музыка не успела открыть трек. Попробуйте открыть его на вкладке VK.', error: true });
        return;
      }
      if (!await prepareSource('vk')) {
        setNotice({ message: 'Другой источник не подтвердил паузу.', error: true });
        return;
      }
      const ok = await vkSite.playTrack(url);
      if (!ok) setNotice({ message: 'Не удалось подтвердить запуск трека в VK Музыке.', error: true });
    })();
  }, [connected, hasVkSession, openVk, openVkSite, prepareSource, setNotice, showVkTab, vkSite, waitVkMusic]);
  const vkHistoryRequest = useRef(0);
  const vkRecentAction = useCallback((entry: VkHistoryEntry, action: VkHistoryFeedback) => {
    const id = vkHistoryTrackId(entry.link);
    if (!id || !window.luma?.vkSite || !connected) return;
    const request = ++vkHistoryRequest.current;
    if (!hasVkSession()) openVkSite('https://vk.ru/audio' + id);
    void vkSite.setHistoryFeedback(id, action).then((result) => {
      if (vkHistoryRequest.current !== request || result === 'cancelled') return;
      if (vkViewRef.current?.state.signIn) { showVkTab(); return; }
      setNotice(result === 'confirmed'
        ? { message: action === 'favorite' ? 'Трек в моей музыке VK.' : 'Трек отмечен «Не нравится» в VK.' }
        : { message: result === 'not-confirmed' ? 'VK не подтвердил действие. Проверьте отметку на странице трека.' : 'Действие недоступно для этого трека VK.', error: true });
    });
  }, [connected, hasVkSession, openVkSite, setNotice, showVkTab, vkSite]);
  const openVkAlbum = useCallback((entry: VkHistoryEntry) => {
    const url = vkHistoryDestination(entry);
    if (!window.luma?.vkSite || !connected || !url) return;
    openVk(url);
    const deadline = Date.now() + 25_000;
    void (async () => {
      if (!await waitVkMusic(deadline)) return;
      await new Promise((resolve) => { setTimeout(resolve, 1200); });
      if (!await vkSite.album()) setNotice({ message: 'Альбом не найден на странице VK. Открыта запись трека.', error: true });
    })();
  }, [connected, openVk, setNotice, vkSite, waitVkMusic]);
  const copyVkLink = useCallback((entry: VkHistoryEntry) => {
    const url = vkHistoryDestination(entry);
    if (!url) { setNotice({ message: 'У этой записи нет ссылки VK.', error: true }); return; }
    const done = () => setNotice({ message: 'Ссылка скопирована.' });
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(url).then(done, () => setNotice({ message: 'Не удалось скопировать ссылку.', error: true }));
    else setNotice({ message: 'Буфер обмена недоступен.', error: true });
  }, [setNotice]);
  const keepVkArtwork = useCallback((entry: VkHistoryEntry, artwork: string) => {
    setPreferences((data) => {
      const found = data.vkRecent.some((other) => vkHistoryKey(other) === vkHistoryKey(entry) && other.artwork !== artwork);
      if (!found) return data;
      return { ...data, vkRecent: data.vkRecent.map((other) => vkHistoryKey(other) === vkHistoryKey(entry) ? { ...other, artwork } : other) };
    });
  }, []);
  // The name VK renders for the profile is remembered locally, so Statistics can show it
  // after a restart without opening the site again.
  const vkAccount = vkSite.view?.state.user;
  useEffect(() => {
    if (!vkAccount || preferences.vkAccount === vkAccount) return;
    setPreferences((data) => data.vkAccount === vkAccount ? data : { ...data, vkAccount });
  }, [vkAccount, preferences.vkAccount]);
  const vkActions = useMemo<VkHistoryActions>(() => ({
    play: playVkRecent,
    addToLibrary: (entry) => vkRecentAction(entry, 'favorite'),
    dislike: (entry) => vkRecentAction(entry, 'dislike'),
    openAlbum: openVkAlbum,
    copyLink: copyVkLink,
    artwork: keepVkArtwork,
  }), [copyVkLink, keepVkArtwork, openVkAlbum, playVkRecent, vkRecentAction]);
  const searchVk = useCallback((query: string) => {
    const url = vkMusicSearchUrl(query);
    if (url) openVk(url);
  }, [openVk]);
  const openEqualizer = () => setShowEqualizer(true);
  const remoteRows = vkEngaged ? vkSnapshot?.queue : webPlaybackView?.state.queue;
  const serviceQueue = remoteEngaged ? <ServiceQueue rows={remoteRows ?? []} open={returnToSite}/> : undefined;
  const repost = webEngaged && webGuestSite === 'soundcloud' && webLink && shareWebId !== undefined ? async () => {
    const result = await window.luma?.webSite?.repost?.(shareWebId, webLink, t.language === 'ru').catch(() => false);
    if (!result) setNotice({ message: t.language === 'ru' ? 'Кнопка репоста недоступна. Откройте трек в SoundCloud.' : 'Repost unavailable. Open the track in SoundCloud.' });
  } : undefined;
  const serviceShare = remoteEngaged && (vkLink || webLink) ? shareSite : undefined;
  const toggleQueue = () => setQueueOpen((open) => !open);
  const changeAppearance = (appearance: Appearance) => setPreferences((data) => ({
    ...data, appearance: appearance.theme === 'macos' && appearance.macosWidgetEffect === undefined
      ? { ...appearance, macosWidgetEffect: widgetScene(appearance, 'macos') } : appearance,
  }));
  const toggleCompact = () => setPreferences((data) => ({ ...data, appearance: { ...data.appearance, compactSidebar: !data.appearance.compactSidebar } }));
  const saveStation = useCallback((id: string) => {
    if (STATION_IDS.has(id)) setPreferences((data) => ({ ...data,
      stationIds: data.stationIds.includes(id) ? data.stationIds.filter((key) => key !== id) : [id, ...data.stationIds],
    }));
  }, []);
  const toggleFavorite = useCallback((id: string) => {
    if (sessionCatalogId(id)) return;
    if (STATION_IDS.has(id)) { saveStation(id); return; }
    setPreferences((data) => ({
      ...data, favorites: data.favorites.includes(id) ? data.favorites.filter((favorite) => favorite !== id) : [...data.favorites, id],
      disliked: data.disliked.filter((item) => item !== id),
    }));
  }, [saveStation]);
  const toggleDislike = useCallback((id: string) => setPreferences((data) => sessionCatalogId(id) ? data : ({
    ...data, disliked: data.disliked.includes(id) ? data.disliked.filter((item) => item !== id) : [...data.disliked, id],
    favorites: data.favorites.filter((item) => item !== id),
  })), []);
  const backToMenu = useCallback(() => navigate('menu'), [navigate]);
  const changeAutoCatalogSearch = useCallback((autoCatalogSearch: boolean) => setPreferences((data) => ({ ...data, autoCatalogSearch })), []);
  const changeLibraryLayout = (libraryLayout: LibraryLayout) => setPreferences((data) => ({ ...data, appearance: { ...data.appearance, libraryLayout } }));
  const closeQueue = () => setQueueOpen(false);
  const localControls: PlaybackProps = {
    hasTrack: Boolean(current), live, playing: transportPlaying, elapsed: player.elapsed, progress: player.progress, duration: player.duration,
    shuffle: queue.beforeShuffle !== null, repeat: queue.repeat, volume: preferences.volume,
    hasPrevious: live ? !!tuneAdjacent(queue.currentId, -1) : !!current,
    hasNext: live ? !!tuneAdjacent(queue.currentId, 1) : !!adjacentId(queue, 1),
    togglePlay: toggle, toggleShuffle: () => commit(toggleShuffle(queueRef.current)), toggleRepeat: () => {
      const state = queueRef.current;
      commit({ ...state, repeat: state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off' });
    }, previous, next: () => next(), toggleMute: mute, setVolume, seek,
  };
  // Render the observed provider modes; an unconfirmed click must not set the UI state.
  const vkShuffle = vkTrack?.shuffle === true;
  const vkRepeat = vkTrack?.repeat ?? 'off';
  const toggleVkShuffle = useCallback(() => void vkAction('shuffle'), [vkAction]);
  const cycleVkRepeat = useCallback(() => void vkAction('repeat'), [vkAction]);
  // Each service reports the switches it really renders: the dock and the stage show only
  // those, so «Мне нравится» in Luma is the same button as on the site.
  const webControls: PlaybackProps = servicePlaybackProps({
    source: 'web',
    providerName: webSiteName,
    capabilities: music.capabilitiesOf(webGuestSite ?? 'spotify'),
    state: music.stateOf(webGuestSite ?? 'spotify'),
    playing: displayPlaying,
    elapsed: webTrack?.position ?? 0,
    duration: webTrack?.duration ?? 0,
    volume: webTrack?.volume ?? preferences.volume,
    shuffle: webTrack?.shuffle === true,
    repeat: webTrack?.repeat ?? 'off' as Repeat,
    repeatKnown: webTrack?.repeat !== undefined, shuffleKnown: webTrack?.shuffle !== undefined,
    togglePlay: togglePlayback, previous: () => void webAction('previous'), next: () => void webAction('next'), seek: seekRemote,
    toggleRepeat: () => void webAction('repeat'), toggleShuffle: () => void webAction('shuffle'),
    toggleMute: () => void webAction('mute'), setVolume: (value) => void webAction('volume', value),
    toggleLike: () => void webAction('like'), toggleDislike: () => void webAction('dislike'), toggleFavorite: () => void webAction('favorite'),
  });
  const displayControls: PlaybackProps = vkEngaged ? servicePlaybackProps({
    source: 'vk',
    capabilities: music.capabilitiesOf('vk'),
    state: music.stateOf('vk'),
    playing: displayPlaying,
    elapsed: vkTrack?.timeline?.position ?? 0,
    duration: vkTrack?.timeline?.duration ?? 0,
    volume: vkTrack?.volume ?? 0,
    shuffle: vkShuffle,
    repeat: vkRepeat,
    repeatKnown: vkTrack?.hasRepeat ? vkTrack.repeat !== undefined && !vkTrack.repeatUnconfirmed : undefined,
    shuffleKnown: vkTrack?.hasShuffle ? vkTrack.shuffle !== undefined && !vkTrack.shuffleUnconfirmed : undefined,
    togglePlay: togglePlayback, previous: () => void vkAction('previous'), next: () => void vkAction('next'), seek: seekRemote,
    toggleRepeat: cycleVkRepeat, toggleShuffle: toggleVkShuffle, toggleMute: () => void vkAction('mute'), setVolume: (value) => void vkAction('volume', value),
    toggleLike: () => void vkAction('like'), toggleDislike: () => void vkAction('dislike'), toggleFavorite: () => void vkAction('favorite'),
  }) : webEngaged ? { ...webControls, deferredSeek: browserSpotifyActive } : localControls;

  return (
    <UiText.Provider value={t}><div ref={shellRef} data-theme={effectiveAppearance.theme} data-layout={glass ? 'glass' : undefined} data-liquid-glass={liquid ? '' : undefined} data-presentation={presentationOpen ? 'open' : undefined} data-sidebar={!glass ? appearance.compactSidebar ? 'compact' : 'expanded' : undefined} data-cover-round={appearance.coverRound ? undefined : 'off'} data-cover-outline={appearance.coverOutline ? undefined : 'off'} className={`app-shell${widget ? ' widget-mode' : queueOpen ? ' queue-visible' : ''}${!glass && appearance.classicDock ? ' classic-dock' : ''}${appearance.tabMotion ? ' tab-motion' : ''}${appearance.motion ? '' : ' motion-off'}${appearance.coverColors ? '' : ' cover-colors-off'}`} style={theme as CSSProperties}
      onDragEnter={(event) => {
        if (modalOpen || presentationOpen || widget || !filesDragged(event)) return;
        event.preventDefault();
        dropDepth.current++;
        setDropActive(true);
      }}
      onDragOver={(event) => { if (!modalOpen && !presentationOpen && !widget && filesDragged(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } }}
      onDragLeave={(event) => {
        if (modalOpen || presentationOpen || widget || !filesDragged(event)) return;
        dropDepth.current = Math.max(0, dropDepth.current - 1);
        if (!dropDepth.current) setDropActive(false);
      }}
      onDrop={(event) => {
        if (modalOpen || presentationOpen || widget || !filesDragged(event)) return;
        event.preventDefault();
        dropDepth.current = 0;
        setDropActive(false);
        handleFiles(Array.from(event.dataTransfer.files));
      }}>
      {widgetPending && <div className="widget-transition-cover" aria-hidden="true">
        <Artwork track={displayTrack} />
        <div><strong>{displayTrack?.title || 'Luma'}</strong><span>{displayTrack?.artist}</span></div>
      </div>}
      {!widget && <TitleBar glass={glass} openSettings={openSettings} settingsActive={page === 'settings'} addMusic={choose} busy={working || !ready}
        openRadio={openRadio} radioActive={radioActive} />}
      {!widget && (<Sidebar page={page} navigate={navigate} openRadio={openRadio} radioActive={radioActive} openUpdates={openUpdates} updatesActive={updatesActive} updateAvailable={updateAvailable} addMusic={choose} busy={working || !ready} count={collection.length} favoriteCount={favorites.length}
        fullNumbers={appearance.fullNumbers} queued={remoteEngaged ? remoteRows?.length ?? 0 : queued.length} queueOpen={queueOpen} toggleQueue={toggleQueue} openEqualizer={openEqualizer} eqEnabled={preferences.equalizer.enabled}
        compact={appearance.compactSidebar} toggleCompact={toggleCompact} />)}
      <main className={`main-pane${vkVisible ? ' vk-pane' : ''}${webVisible ? ' web-pane' : ''}`} ref={scrollArea}
        data-dock-underlay={!widget && !vkVisible && !webVisible ? '' : undefined}
        data-collection-surface={radioActive || updatesActive || page === 'search' || page === 'library' || page === 'favorites' || page === 'recent' ? '' : undefined}>
        <div key={basePage} className="page-body" hidden={widget || page === 'settings'}>
        {basePage === 'player' ? <Suspense fallback={<p className="page" role="status">{t('Загружаем…')}</p>}>
          <HomePage glassOptics={liquid} tracks={collection} recent={recent} vkRecent={preferences.vkRecent} openRecent={() => navigate('recent')}
            openVkRecent={window.luma?.vkSite && connected ? openVk : undefined} vkActions={window.luma?.vkSite && connected ? vkActions : undefined} favorites={favoriteIds}
            playVkMix={window.luma?.vkSite ? startExplicitVkMix : undefined}
            playVkCollection={vkSignedIn ? startVkCollection : undefined} openVkTopic={window.luma?.vkSite && connected && !vkVisible ? startVkCollection : undefined} disliked={dislikedIds} saved={savedOnline}
            tab={homeTab} query={homeQuery} setQuery={setHomeQuery} selectTab={selectHomeTab}
            autoCatalogSearch={preferences.autoCatalogSearch} changeAutoCatalogSearch={changeAutoCatalogSearch}
            searchHistory={preferences.searchHistory} rememberSearch={rememberQuery} clearSearchHistory={clearSearchHistory}
            currentId={queue.currentId} playing={transportPlaying} connected={connected} motion={appearance.motion} visible={homeVisible}
            vkSite={vkVisible ? vkSite : undefined} closeVk={closeVk} searchVk={window.luma?.vkSite ? searchVk : undefined}
            webSite={webVisible ? webSite : undefined} closeWebSite={() => { if (homeTab === 'spotify') setSpotifyEmbedded(false); closeWebSite(); }}
            busy={working || !ready} play={playTrack} playMix={playAll} playCatalog={playCatalog} chooseOnline={chooseOnline}
            stationIds={stationIds} saveStation={saveStation} tuneDiscoveredStation={tuneDiscoveredStation} loading={!!player.loading}
            playlists={preferences.playlists} playlistTracks={byId} savePlaylist={savePlaylist} removePlaylist={removePlaylist} openPlaylistImport={() => setImportPlaylist(true)}
            openLibrary={goToLibrary} addMusic={choose} openMusicLink={() => setMusicDialog({})}
            sharePlaylist={sharePlaylist} seedFavorites={seedFavorites} openFavorites={() => navigate('favorites')}
            spotifySource={spotifyBridge && <SpotifySourcePicker embedded={()=>setSpotifyEmbedded(true)} model={spotify} choosing={spotifyChoosing}
              open={() => void spotifyBridge.openSpotify().catch(() => setNotice({ message: 'Не удалось открыть Spotify.', error: true }))}
              select={() => void chooseSpotifyTrack()} disconnect={() => void disconnectSpotify()} />}
            nowPlaying={<NowPlayingCard serviceId={serviceId} siteControls={remoteEngaged ? displayControls : undefined} track={displayTrack} tint={tint} appearance={effectiveAppearance} disliked={dislikedIds} toggleDislike={toggleDislike}
              playing={remoteEngaged ? displayPlaying : player.playing} loading={!remoteEngaged && !!player.loading} position={queue.order.indexOf(current?.id ?? '') + 1}
              count={queue.order.length} toggle={togglePlayback} canToggle={displayControls.canToggle} shareTrack={shareTrack} repost={repost} shareSite={vkLink || webLink ? shareSite : undefined}
              closeSourceLabel={browserSpotifyActive ? (t.language === 'ru' ? 'Отключить управление Spotify' : 'Disconnect Spotify controls') : undefined} openVk={returnToSite} closeVk={vkEngaged ? closeVk : webEngaged ? closeWebPlayback : closeVk}
              favorite={!!current && (live ? stationIds : favoriteIds).has(current.id)} toggleFavorite={toggleFavorite} openAppearance={() => setShowAppearance(true)}
              openPresentation={showPresentation} openKaraoke={showKaraoke} sleepActive={sleepDeadline !== undefined} openSleepTimer={() => openSettings('playback')} sceneVisible={page === 'player' && !widget && !presentationOpen && !modalOpen}
              readSpectrum={player.readSpectrum} editCover={editTrackCover} editDetails={editTrackDetails} addMusic={choose} />}
            lyrics={appearance.showLyrics && current && canUseLyrics && !presentationOpen && page === 'player' && (!current.demo || lyrics.attached)
              ? <LyricsPanel key={current.id} state={lyrics} elapsed={player.elapsed} seek={seek} clock={player.playing ? position : undefined} demo={current.demo} /> : undefined} />
          </Suspense> :
          basePage === 'diagnostics' ? <DiagnosticsPage back={backToMenu} locale={locale} /> :
          basePage === 'menu' ? <MenuPage key={menuVisit} localCount={localTracks.length} demoCount={preferences.showDemos ? demoTracks.length : 0} openRadio={openRadio} fullNumbers={appearance.fullNumbers}
            openSettings={openSettings} openLibrary={goToLibrary} openFavorites={() => navigate('favorites')} openRecent={() => navigate('recent')} openMixes={openMixes} openDiagnostics={() => navigate('diagnostics')} openEqualizer={openEqualizer}
            statistics={{ stats: preferences.stats, localCount: localTracks.length, onlineCount: onlineTracks.length, playlistCount: preferences.playlists.length,
              favoriteCount: preferences.favorites.length, recentCount: preferences.recent.length, vkRecentCount: preferences.vkRecent.length,
              webRecentCount: preferences.webRecent.length, fullNumbers: appearance.fullNumbers,
              accounts: { vk: vkSignedIn, vkName: vkSite.view?.state.user || preferences.vkAccount,
                web: webSite.sessions } }} /> :
          basePage === 'mixes' ? <MixesPage tracks={collection} currentId={queue.currentId} playing={player.playing} favorites={favoriteIds} favoriteTracks={favorites} disliked={dislikedIds} recent={recent} fullNumbers={appearance.fullNumbers}
            playAll={playAll} addMix={queueMix} goToLibrary={goToLibrary} /> :
          <LibraryPage key={`${basePage}:${libraryScope}`} initialScope={basePage === 'library' ? libraryScope : 'all'} fullNumbers={appearance.fullNumbers} tracks={basePage === 'favorites' ? favorites : basePage === 'recent' ? recent : collection} currentId={queue.currentId} playing={player.playing} showDemos={preferences.showDemos} busy={working || !ready}
            visible={page === basePage && !widget && !modalOpen && !presentationOpen}
            autoCatalogSearch={preferences.autoCatalogSearch} changeAutoCatalogSearch={changeAutoCatalogSearch}
            searchHistory={preferences.searchHistory} rememberSearch={rememberQuery} clearSearchHistory={clearSearchHistory}
            vkRecent={preferences.vkRecent} openVkRecent={window.luma?.vkSite && connected ? openVk : undefined} vkActions={window.luma?.vkSite && connected ? vkActions : undefined}
            webRecent={preferences.webRecent} openWebRecent={window.luma?.webSite && connected ? openWebItem : undefined}
            mode={basePage === 'favorites' || basePage === 'search' || basePage === 'recent' ? basePage : 'library'} favorites={favoriteIds} disliked={dislikedIds} toggleDislike={toggleDislike} toggleFavorite={toggleFavorite} goToLibrary={goToLibrary} openMixes={() => navigate('mixes')} openRecent={() => navigate('recent')} openFavorites={() => navigate('favorites')}
            chooseOnline={chooseOnline} searchVk={window.luma?.vkSite ? searchVk : undefined} openSearch={() => navigate('search')} layout={appearance.libraryLayout} changeLayout={changeLibraryLayout} openHome={() => navigate('player')} addMusic={choose} toggleDemos={toggleDemos} play={(id) => playTrack(id, true)} playAll={playAll} add={addToQueue} editCover={editTrackCover} editDetails={editTrackDetails} remove={removeTrack} removeMany={removeTracks} addMany={addTracksToQueue} />}
        </div>
        {page === 'settings' && !widget && <div className="page-body" key="settings">
          <SettingsPage uiLanguage={preferences.uiLanguage} changeLanguage={(uiLanguage) => setPreferences((data) => ({ ...data, uiLanguage }))} appearance={appearance} effectiveAppearance={effectiveAppearance} locale={locale} playback={playback} audioQuality={audioQuality}
            playingStream={player.stream?.id === current?.id ? player.stream : undefined} connected={connected}
            nativeFloat={preferences.nativeFloat} floatStatus={player.floatStatus} changeFloat={(nativeFloat) => setPreferences((data) => ({ ...data, nativeFloat }))}
            metered={audioQuality.network === 'auto' ? metered : audioQuality.network === 'metered'}
            autoLyrics={preferences.autoLyrics} exportLyrics={preferences.exportLyrics} showDemos={preferences.showDemos} libraryReady={ready && !working}
            sleepDeadline={sleepDeadline} changeSleepTimer={changeSleepTimer} localFallback={preferences.localFallback}
            toggleLocalFallback={() => setPreferences((data) => ({ ...data, localFallback: !data.localFallback }))}
            previewTrack={current} tint={appearance.coverColors ? localTone : theme['--accent']} localCount={localTracks.length} recentCount={listeningHistorySize(preferences)}
            volumeControls={localControls} eqEnabled={preferences.equalizer.enabled} openEqualizer={openEqualizer} openRecent={() => navigate('recent')}
            clearRecent={() => {
              if (!savePreferences(clearListeningHistory(preferences), queueRef.current)) {
                setNotice({ message: "Не удалось сохранить очищенную историю. Записи не удалены.", error: true });
                return false;
              }
              setPreferences(clearListeningHistory);
              return true;
            }} openDiagnostics={() => navigate('diagnostics')} changeAppearance={changeAppearance}
            changePlayback={(playback) => setPreferences((data) => ({ ...data, playback }))} toggleDemos={toggleDemos}
            changeQuality={(audioQuality) => setPreferences((data) => ({ ...data, audioQuality }))}
            toggleLyrics={(option) => setPreferences((data) => ({ ...data, [option]: !data[option] }))}
            toggleEffects={() => setPreferences((data) => ({ ...data, equalizer: { ...data.equalizer, enabled: !data.equalizer.enabled } }))}
            openLocalLibrary={() => navigate('library', 'offline')} widgetTint={sampledTone} widgetTrack={displayTrack} widgetControls={displayControls} openWidget={() => { void changeWidget(true); }}
            openTrackInfo={current && !current.demo && !current.online ? () => editTrackDetails(current.id) : undefined}
            reset={resetCustomization} sectionId={settingsSection} selectSection={setSettingsSection} returnToTab={exitSettings}
            updateAvailable={updateAvailable} />
        </div>}
      </main>
      {!widget && (queueOpen || queueExiting) && <>
        <button type="button" className="queue-scrim" onClick={closeQueue} tabIndex={-1} aria-hidden="true" />
        <QueuePanel serviceQueue={serviceQueue} exiting={queueExiting} modal={queueModal} active={current} upcoming={upcoming} count={queued.length} fullNumbers={appearance.fullNumbers} duration={queuedDuration} playing={player.playing} foreignPlayback={remoteEngaged}
          close={closeQueue} play={(id) => playTrack(id, true)} remove={removeQueued} move={(from, to) => commit(moveUpcoming(queueRef.current, from, to))} goToLibrary={goToLibrary} />
      </>}
      {widget ? <DesktopWidget macos={glass} track={displayTrack} tint={sampledTone} appearance={effectiveAppearance} playing={displayPlaying} sample={remoteEngaged ? undefined : player.readSpectrum} controls={displayControls} pending={widgetPending} restore={() => { void changeWidget(false); }} />
      : <PlayerBar repost={repost} serviceId={serviceId} shareSite={serviceShare} {...displayControls} track={displayTrack} classic={!glass && appearance.classicDock} glassOptics={liquid}
        goToPlayer={() => { navigate('player'); scrollArea.current?.scrollTo({ top: 0 }); }} openPresentation={showPresentation} openKaraoke={showKaraoke} queueOpen={queueOpen} toggleQueue={toggleQueue} />}
      {presentationKind && displayTrack && !widget && <FullscreenPlayer repost={repost} serviceId={serviceId} shareSite={serviceShare} serviceQueue={serviceQueue}
        videoView={webGuestSite === 'youtube' && webPlaybackView?.state.video ? {id:webPlaybackView.id,layout:webSite.layout} : undefined} {...displayControls} karaoke={karaokeOpen} lyrics={lyrics} clock={player.playing ? position : undefined}
        karaokeStyle={preferences.karaokeStyle} changeKaraokeStyle={(karaokeStyle) => setPreferences((data) => ({ ...data, karaokeStyle }))}
        toggleKaraoke={karaokeOpen ? showPresentation : showKaraoke} upcoming={upcoming} playUpcoming={playTrack} autoNext={playback.autoNext} stage={presentationStage} track={displayTrack} tint={tint} appearance={effectiveAppearance}
        sourceName={displayTrack && 'sourceName' in displayTrack ? displayTrack.sourceName : undefined}
        favorite={(live ? stationIds : favoriteIds).has(displayTrack.id)} disliked={dislikedIds.has(displayTrack.id)} toggleDislike={toggleDislike} toggleFavorite={toggleFavorite} readSpectrum={player.readSpectrum} sceneVisible={!modalOpen} close={closePresentation}
        toggleQueue={() => setPreferences((data) => ({ ...data, appearance: { ...data.appearance, fullscreenQueue: !data.appearance.fullscreenQueue } }))}
        openAppearance={() => setShowAppearance(true)} openEqualizer={openEqualizer} openVk={returnToSite} />}
      <audio ref={player.ref} crossOrigin="anonymous" preload="metadata" />
      <audio ref={player.blendRef} data-blend-audio crossOrigin="anonymous" preload="none" />
      <audio ref={player.streamRef} data-online-audio preload="none" />
      <audio ref={player.streamBlendRef} data-online-blend-audio preload="none" />
      <input type="file" ref={fileInput} hidden accept={AUDIO_ACCEPT} multiple onChange={(event) => {
        handleFiles(Array.from(event.currentTarget.files ?? []));
        event.currentTarget.value = '';
      }} />
      {dropActive && <div className="drop-overlay" aria-hidden="true"><div><FileAudio size={30} /><strong>{t("Отпустите файлы")}</strong><span>{t("Добавим аудио в вашу медиатеку")}</span></div></div>}
      <div className="notifications" aria-live="polite">
        {(visibleNotice || playbackError) && <div className={`toast${visibleNotice?.error || (!visibleNotice && playbackError) ? ' toast-error' : ''}`}>
          {visibleNotice?.error || (!visibleNotice && playbackError) ? <CircleAlert size={20} /> : <CircleCheck size={20} />}
          <div><strong>{visibleNotice ? noticeText(t, visibleNotice.message) : t(playbackError)}</strong>{noticeDetail && <small>{noticeDetail}</small>}{!visibleNotice && playbackError && current?.online && <OnlineCredit track={{ online: current.online }} compact />}</div>
          {visibleNotice && <button type="button" className="icon-button" onClick={() => setNotice(undefined)} aria-label={t("Скрыть уведомление")}><X size={17} /></button>}
        </div>}
      </div>
      {musicDialog && !widget && !presentationOpen && <MusicLinkDialog key={musicDialog.url ?? 'paste'} initial={musicDialog.url} close={() => setMusicDialog(undefined)}
        connected={connected} disabled={working || !ready} choose={chooseOnline} openVk={window.luma?.vkSite ? openVk : undefined}
        openWeb={window.luma?.webSite ? openWebItem : undefined} />}
      {importPlaylist && <Suspense fallback={null}><PlaylistImport collection={collection} close={() => setImportPlaylist(false)} save={(title, items) => {
        const result = persistPlaylist(title, items);
        if (result === 'saved') {
          setImportPlaylist(false);
          setNotice({ message: (t) => t('Плейлист «{0}» импортирован', playlistTitle(title)) });
        }
        return result;
      }} /></Suspense>}
      {coverTarget && <CoverEditor key={coverTarget.key} target={coverTarget} currentUrl={covers.get(coverTarget.key)} update={saveCover} close={() => setCoverTarget(undefined)} />}
      {detailsTrack && <TrackDetailsEditor key={detailsTrack.id} locale={locale} track={detailsTrack} edited={details.has(detailsTrack.id)} save={saveDetails} close={() => setDetailsId(undefined)} />}
      {showAppearance && <NowPlayingDialog appearance={appearance} tint={tint} track={displayTrack} playing={displayPlaying} sample={player.playing && !vkEngaged && !current?.online ? player.readSpectrum : undefined} change={changeAppearance} close={() => setShowAppearance(false)} />}
      {showEqualizer && <Equalizer settings={preferences.equalizer} sampleRate={player.sampleRate} spectrum={player.readSpectrum} live={appearance.motion && player.playing && !current?.online} online={!!current?.online} vk={vkEngaged} change={(equalizer) => setPreferences((data) => ({ ...data, equalizer }))} close={() => setShowEqualizer(false)} />}
    </div></UiText.Provider>
  );
}
