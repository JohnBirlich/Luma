import type { DiscordStatus } from '../src/shared/discord-presence.js';
import electron = require('electron');
const { contextBridge, ipcRenderer, webUtils } = electron;
import type { IpcRendererEvent } from 'electron';
import type { DesktopBridge } from '../src/shared/media.js';
import type { LastFmStatus } from '../src/shared/lastfm.js';
import type { CredentialService, MusicServiceStatus } from '../src/shared/music-services.js';

import type { UpdateDownloadState } from '../src/shared/release-updates.js';
import type { VkSiteState } from '../src/shared/vk-site.js';
import type { WebSiteState } from '../src/shared/web-site.js';

const bridge: DesktopBridge = {
  ...(process.platform === 'win32' && process.arch === 'x64' ? { edgeMedia: {
    request: (command, revision, artRevision, target) => ipcRenderer.invoke('edge-media:request', command, revision, artRevision, target),
    close: () => ipcRenderer.invoke('edge-media:close'),
    openSpotify: () => ipcRenderer.invoke('edge-media:open-spotify'),
  } } satisfies Pick<DesktopBridge, 'edgeMedia'> : {}),
  setUiLanguage: (language) => ipcRenderer.invoke('ui:language', language),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  probeNetwork: () => ipcRenderer.invoke('system:network'),
  labs: {
    read: () => ipcRenderer.invoke('labs:read'),
    update: (patch) => ipcRenderer.invoke('labs:update', patch),
  },
  searchCommunity: (id, query, source) => ipcRenderer.invoke('online:search-community', id, query, source),
  cancelCatalogSearch: (id) => ipcRenderer.invoke('online:cancel-search', id),
  openOnlineLink: (url: string) => ipcRenderer.invoke('online:open-link', url),
  openReleases: () => ipcRenderer.invoke('app:releases'),
  updates: {
    check: () => ipcRenderer.invoke('updates:check'),
    install: (version) => ipcRenderer.invoke('updates:install', version),
    download: (version) => ipcRenderer.invoke('updates:download', version),
    downloadState: () => ipcRenderer.invoke('updates:download-state'),
    cancelDownload: () => ipcRenderer.invoke('updates:cancel-download'),
    history: () => ipcRenderer.invoke('updates:history'),
    revealDownload: () => ipcRenderer.invoke('updates:reveal-download'),
    onDownloadState: (callback) => {
      const listener = (_event: IpcRendererEvent, state: UpdateDownloadState) => callback(state);
      ipcRenderer.on('updates:download-changed', listener);
      return () => ipcRenderer.removeListener('updates:download-changed', listener);
    },
  },
  getAudioFormat: (id) => ipcRenderer.invoke('library:audio-format', id),
  getTracks: () => ipcRenderer.invoke('library:list'),
  chooseTracks: () => ipcRenderer.invoke('library:choose'),
  importDroppedFiles: (files) => ipcRenderer.invoke('library:drop', files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)),
  removeTrack: (id) => ipcRenderer.invoke('library:remove', id),
  saveSharedPlaylist: (share) => ipcRenderer.invoke('playlist:share', share),
  saveTrackCopy: (id) => ipcRenderer.invoke('library:save-copy', id),
  discord: {
    status: () => ipcRenderer.invoke('discord:status'),
    update: (client, track) => ipcRenderer.send('discord:update', client, track),
    onChange: (callback) => {
      const listener = (_event: IpcRendererEvent, status: DiscordStatus) => callback(status);
      ipcRenderer.on('discord:changed', listener);
      return () => ipcRenderer.removeListener('discord:changed', listener);
    },
  },
  musicLinks: {
    take: () => ipcRenderer.invoke('music-link:take'),
    onAvailable: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('music-link:available', listener);
      return () => ipcRenderer.removeListener('music-link:available', listener);
    },
    openBrowser: (url) => ipcRenderer.invoke('music-link:browser', url),
    copy: (url) => ipcRenderer.invoke('music-link:copy', url),
  },
  vkSite: {
    open: (id, url, bounds) => ipcRenderer.invoke('vk-site:open', id, url, bounds),
    layout: (id, bounds, foreground, serial) => ipcRenderer.invoke('vk-site:layout', id, bounds, foreground, serial),
    close: (id) => ipcRenderer.invoke('vk-site:close', id),
    command: (id, action, fraction) => ipcRenderer.invoke('vk-site:command', id, action, fraction),
    commandTracked: (id, action, fraction, request) => ipcRenderer.invoke('vk-site:command-tracked', id, action, fraction, request),
    cancelCommand: (id, requestId) => ipcRenderer.invoke('vk-site:command-cancel', id, requestId),
    collection: (id, kind, name) => ipcRenderer.invoke('vk-site:collection', id, kind, name),
    playTrack: (id, url) => ipcRenderer.invoke('vk-site:play-track', id, url),
    setHistoryFeedback: (id, trackId, action) => ipcRenderer.invoke('vk-site:history-feedback', id, trackId, action),
    album: (id) => ipcRenderer.invoke('vk-site:album', id),
    cover: (link) => ipcRenderer.invoke('vk-site:cover', link),
    reset: (id) => ipcRenderer.invoke('vk-site:reset', id),
    onState: (callback) => {
      const listener = (_event: IpcRendererEvent, id: number, state: VkSiteState) => callback(id, state);
      ipcRenderer.on('vk-site:state', listener);
      return () => ipcRenderer.removeListener('vk-site:state', listener);
    },
  },
  webSite: {
    open: (id, site, url, bounds) => ipcRenderer.invoke('web-site:open', id, site, url, bounds),
    layout: (id, bounds, foreground) => ipcRenderer.invoke('web-site:layout', id, bounds, foreground),
    close: (id) => ipcRenderer.invoke('web-site:close', id),
    command: (id, action, fraction) => ipcRenderer.invoke('web-site:command', id, action, fraction),
    commandTracked: (id, action, fraction, request) => ipcRenderer.invoke('web-site:command-tracked', id, action, fraction, request),
    cancelCommand: (id, requestId) => ipcRenderer.invoke('web-site:command-cancel', id, requestId),
    pause: () => ipcRenderer.invoke('web-site:pause'),
    repost: (id, link, ru) => ipcRenderer.invoke('web-site:repost', id, link, ru),
    shareLink: (id) => ipcRenderer.invoke('web-site:track-link', id),
    reset: (id) => ipcRenderer.invoke('web-site:reset', id),
    onState: (callback) => {
      const listener = (_event: IpcRendererEvent, id: number, state: WebSiteState) => callback(id, state);
      ipcRenderer.on('web-site:state', listener);
      return () => ipcRenderer.removeListener('web-site:state', listener);
    },
  },
  lyrics: {
    lookup: (query, refresh) => ipcRenderer.invoke('lyrics:lookup', query, refresh),
    lookupPlain: (query) => ipcRenderer.invoke('lyrics:lookup-plain', query),
    lookupLrcRed: (query) => ipcRenderer.invoke('lyrics:lookup-lrcred', query),
    lookupNetease: (query) => ipcRenderer.invoke('lyrics:lookup-netease', query),
    local: (id) => ipcRenderer.invoke('lyrics:local', id),
    openEdition: (url) => ipcRenderer.invoke('lyrics:edition', url),
  },
  exportMp3: (track, withLyrics) => ipcRenderer.invoke('online:export-mp3', track, withLyrics),
  recognition: {
    search: (query, locale) => ipcRenderer.invoke('metadata:search', query, locale),
    searchAudioDb: (query) => ipcRenderer.invoke('metadata:theaudiodb', query),
    searchMusicBrainz: (query) => ipcRenderer.invoke('metadata:musicbrainz', query),
    hasAcoustid: () => ipcRenderer.invoke('metadata:has-acoustid'),
    identify: (fingerprint) => ipcRenderer.invoke('metadata:identify', fingerprint),
    openSource: (url) => ipcRenderer.invoke('metadata:open-link', url),
  },
  floatOutput: {
    available: () => ipcRenderer.invoke('float:available'),
    start: (rate) => ipcRenderer.invoke('float:start', rate),
    stop: () => ipcRenderer.invoke('float:stop'),
    write: (stereo) => ipcRenderer.send('float:pcm', stereo),
    onLost: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('float:lost', listener);
      return () => ipcRenderer.removeListener('float:lost', listener);
    },
  },
  streamCache: {
    url: (track) => ipcRenderer.invoke('cache:url', track),
    save: (track) => ipcRenderer.invoke('cache:save', track),
    info: () => ipcRenderer.invoke('cache:info'),
    clear: () => ipcRenderer.invoke('cache:clear'),
  },
  lastfm: {
    status: () => ipcRenderer.invoke('lastfm:status'),
    configure: (key, secret) => ipcRenderer.invoke('lastfm:configure', key, secret),
    forgetCredentials: () => ipcRenderer.invoke('lastfm:forget'),
    begin: () => ipcRenderer.invoke('lastfm:begin'),
    finish: () => ipcRenderer.invoke('lastfm:finish'),
    enable: (enabled) => ipcRenderer.invoke('lastfm:enable', enabled),
    disconnect: () => ipcRenderer.invoke('lastfm:disconnect'),
    record: (event) => ipcRenderer.send('lastfm:record', event),
    onChange: (callback) => {
      const listener = (_event: IpcRendererEvent, status: LastFmStatus) => callback(status);
      ipcRenderer.on('lastfm:changed', listener);
      return () => ipcRenderer.removeListener('lastfm:changed', listener);
    },
  },
  musicServices: {
    status: (service) => ipcRenderer.invoke('music-service:status', service),
    configure: (service, value) => ipcRenderer.invoke('music-service:configure', service, value),
    remove: (service) => ipcRenderer.invoke('music-service:remove', service),
    enableListens: (enabled) => ipcRenderer.invoke('listenbrainz:enable', enabled),
    recordLocalListen: (id, data) => ipcRenderer.send('listenbrainz:record-local', id, data),
    searchJamendo: (id, query) => ipcRenderer.invoke('jamendo:search', id, query),
    searchGenius: (query) => ipcRenderer.invoke('genius:search', query),
    geniusAnnotations: (id) => ipcRenderer.invoke('genius:annotations', id),
    onChange: (callback) => {
      const listener = (_event: IpcRendererEvent, service: CredentialService, status: MusicServiceStatus) => callback(service, status);
      ipcRenderer.on('music-service:changed', listener);
      return () => ipcRenderer.removeListener('music-service:changed', listener);
    },
  },
  radioBrowser: {
    search: (query) => ipcRenderer.invoke('radio-browser:search', query),
    click: (id) => ipcRenderer.invoke('radio-browser:click', id),
  },
  importOpenwhyd: (url) => ipcRenderer.invoke('openwhyd:playlist', url),
  diagnostics: {
    record: (event, values) => ipcRenderer.send('diagnostics:record', event, values),
    snapshot: () => ipcRenderer.invoke('diagnostics:snapshot'),
    clear: () => ipcRenderer.invoke('diagnostics:clear'),
    saveReport: () => ipcRenderer.invoke('diagnostics:save'),
    onChange: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('diagnostics:changed', listener);
      return () => ipcRenderer.removeListener('diagnostics:changed', listener);
    },
  },
  window: {
    minimize: () => { void ipcRenderer.invoke('window:minimize'); },
    toggleMaximize: () => { void ipcRenderer.invoke('window:toggle-maximize'); },
    close: () => { void ipcRenderer.invoke('window:close'); },
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    setWidget: (enabled, acrylic = false) => ipcRenderer.invoke('window:widget', enabled, acrylic),
    setFullscreen: (fullscreen) => ipcRenderer.invoke('window:set-fullscreen', fullscreen),
    onResume: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('player:resume', listener);
      return () => ipcRenderer.removeListener('player:resume', listener);
    },
    onGlassMotion: (callback) => {
      const listener = (_event: IpcRendererEvent, dx: number, dy: number) => callback(dx, dy);
      ipcRenderer.on('window:glass-motion', listener);
      return () => ipcRenderer.removeListener('window:glass-motion', listener);
    },
    onWidgetShortcut: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('window:widgetShortcut', listener);
      return () => ipcRenderer.removeListener('window:widgetShortcut', listener);
    },
    onFullscreen: (callback) => {
      const listener = (_event: IpcRendererEvent, fullscreen: boolean) => callback(fullscreen);
      ipcRenderer.on('window:fullscreen', listener);
      return () => ipcRenderer.removeListener('window:fullscreen', listener);
    },
    onMaximized: (callback) => {
      const listener = (_event: IpcRendererEvent, maximized: boolean) => callback(maximized);
      ipcRenderer.on('window:maximized', listener);
      return () => ipcRenderer.removeListener('window:maximized', listener);
    },
  },
};
contextBridge.exposeInMainWorld('luma', bridge);
