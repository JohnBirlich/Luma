import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, powerMonitor, protocol, safeStorage, session, shell } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME, APP_PROFILE_DIR, APP_USER_MODEL_ID, RELEASES_URL } from '../src/shared/app-info.js';
import { WIDGET_SHORTCUT } from '../src/shared/customization.js';
import type { AppInfo } from '../src/shared/app-info.js';
import { readUiLanguage } from '../src/shared/ui-language.js';
import { textFor } from '../src/i18n/text.js';
import { desktopAppInfo } from './app-info.js';
import { diagnosticsReport, reportFilename } from '../src/shared/diagnostics.js';
import { DesktopDiagnostics } from './diagnostics.js';
import { createCommunitySearch } from '../src/shared/community-catalogs.js';
import { isOnlineExternalUrl } from '../src/shared/online.js';
import { isLyricEditionPage } from '../src/shared/lyric-editions.js';
import { createLyricsService } from '../src/shared/lyrics-service.js';
import { createLyricsOvhLookup } from '../src/shared/lyrics-ovh.js';
import { createLrcRedLookup, isLrcRedPage } from '../src/shared/lyrics-lrcred.js';
import { createNeteaseLookup, isNeteaseSongPage } from '../src/shared/lyrics-netease.js';
import { DesktopLastFm, lastFmConfig } from './lastfm.js';
import { DesktopMusicServices } from './music-services.js';
import { bindProviderIpc } from './provider-ipc.js';
import { isGeniusPage } from '../src/shared/genius.js';
import { isOpenwhydSourceLink } from '../src/shared/openwhyd.js';
import { isRadioBrowserPage } from '../src/shared/radio-browser.js';
import { LISTENBRAINZ_ABOUT, MUSIC_SERVICE_GUIDES } from '../src/shared/music-services.js';
import { probeNetwork, systemName } from './system.js';
import { DesktopLabs } from './labs.js';
import { credentialStorage } from './credential-storage.js';
import { createOnlineExporter } from './online-export.js';
import { MAIN_MINIMUM, widgetController } from './desktop-widget.js';
import { bindWindowMinimum } from './window-size.js';
import { createMetadataService, validAcoustidClient } from '../src/shared/metadata-service.js';
import { createMusicBrainzLookup } from '../src/shared/musicbrainz.js';
import { createAudioDbLookup } from '../src/shared/theaudiodb.js';
import { isMetadataPage } from '../src/shared/recognition.js';
import { AUDIO_EXTENSIONS, emptyImport } from '../src/shared/media.js';
import { RUSSIAN_LOCALE } from '../src/shared/russian.js';
import { isStationPage } from '../src/shared/radio.js';
import { musicLaunchUrl, musicLinkArgument, readMusicLink } from '../src/shared/music-links.js';
import { LATEST_RELEASE_API, readSignerSha256 } from '../src/shared/release-updates.js';
import { readSharedPlaylist } from '../src/shared/playlist-share.js';
import { APP_ORIGIN, DesktopLibrary } from './library.js';
import { DesktopDiscord } from './discord-presence.js';
import { EdgeMedia } from './edge-media.js';
import { DesktopFloatOutput } from './float-output.js';
import { StreamCache } from './stream-cache.js';
import { isAppPage as isAppPageAt } from './app-page.js';
import { createProtocolHandler } from './protocol.js';
import { verifyWindowsSigner, WINDOWS_VERIFIER_EXE, WindowsUpdates } from './windows-update.js';
import { AUDIUS_MEDIA_PARTITION, createAudiusFetch } from './audius-network.js';
import { VkSite } from './vk-site.js';
import { WebSites } from './web-site.js';
import { VkCoverCache } from './vk-cover-cache.js';

protocol.registerSchemesAsPrivileged([{
  scheme: 'luma',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

app.commandLine.appendSwitch('lang', 'ru');
app.setName(APP_NAME);
app.setAppUserModelId(APP_USER_MODEL_ID);
const devUrl = getDevUrl();
// A Portable launcher can opt into a separate profile. Installed and source defaults stay unchanged.
const portableProfile = app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE
  ? app.commandLine.getSwitchValue('luma-portable-profile') : '';
app.setPath('userData', isAbsolute(portableProfile) ? resolve(portableProfile)
  : join(app.getPath('appData'), app.isPackaged ? APP_PROFILE_DIR : `${APP_PROFILE_DIR} Dev`));
let window: BrowserWindow | null = null;
let journal: DesktopDiagnostics | undefined;
let updates: WindowsUpdates | undefined;
let pendingMusicLink = musicLinkArgument(process.argv.slice(1));
let desktopWidget: ReturnType<typeof widgetController> | undefined;
let changeFullscreen: ((fullscreen: boolean) => void) | undefined;
const floatOutput = new DesktopFloatOutput(process.platform === 'win32' ? (app.isPackaged
  ? join(process.resourcesPath, 'audio', 'LumaFloat.exe') : join(app.getAppPath(), 'dist-native', 'LumaFloat.exe')) : undefined);
const edgeMedia = process.platform === 'win32' && process.arch === 'x64' ? new EdgeMedia(app.isPackaged
  ? join(process.resourcesPath, 'audio', 'LumaEdgeMedia.exe')
  : join(app.getAppPath(), 'dist-native', 'LumaEdgeMedia.exe')) : undefined;
const discord = new DesktopDiscord(process.platform === 'win32');
const vkCovers = new VkCoverCache(() => join(app.getPath('userData'), 'vk-listen-covers'));
const labs = new DesktopLabs(() => join(app.getPath('userData'), 'labs.json'));
const vkSite = new VkSite(vkCovers, labs);
const webSites = new WebSites(() => app.getPath('userData'));
// Covers saved by earlier launches are published without another request.
void vkSite.warmCovers().catch(() => {});
const started = performance.now();

function getDevUrl(): URL | undefined {
  const value = !app.isPackaged && process.env.LUMA_DEV_SERVER_URL;
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.username || url.password || url.pathname !== '/') {
    throw new Error('The development URL must be a loopback Vite server.');
  }
  return url;
}

// The predicate itself lives in its own module so it can be tested without Electron.
const isAppPage = (value: string) => isAppPageAt(value, devUrl?.origin);

function appWindow(event: IpcMainInvokeEvent): BrowserWindow {
  if (!window || window.isDestroyed() || event.sender !== window.webContents
    || !event.senderFrame || event.senderFrame !== event.sender.mainFrame || !isAppPage(event.senderFrame.url)) {
    throw new Error('Untrusted IPC sender');
  }
  return window;
}

function bindIpc(library: DesktopLibrary, logs: DesktopDiagnostics, info: AppInfo, lastfm: DesktopLastFm, cache: StreamCache, music: DesktopMusicServices) {
  bindProviderIpc(appWindow, library, music, info.version);
  ipcMain.handle('edge-media:request', (event, command, revision, artRevision, target) => {
    appWindow(event);
    return edgeMedia?.request(command, revision, artRevision, target) ?? null;
  });
  ipcMain.handle('edge-media:open-spotify', (event) => {
    appWindow(event);
    return shell.openExternal('microsoft-edge:https://open.spotify.com/');
  });
  ipcMain.handle('edge-media:close', (event) => {
    appWindow(event);
    edgeMedia?.close();
  });
  floatOutput.onLost = () => {
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('float:lost');
  };
  ipcMain.handle('float:available', (event) => { appWindow(event); return floatOutput.available(); });
  ipcMain.handle('float:start', (event, rate: unknown) => { appWindow(event); return floatOutput.start(rate); });
  ipcMain.handle('float:stop', (event) => { appWindow(event); return floatOutput.stop(); });
  ipcMain.on('float:pcm', (event, stereo: unknown) => { try { appWindow(event); } catch { return; } floatOutput.drain(stereo); });
  let t = textFor('ru');
  ipcMain.handle('ui:language', (event, language: unknown) => { appWindow(event); t = textFor(readUiLanguage(language)); });
  ipcMain.handle('app:info', (event) => { appWindow(event); return info; });
  ipcMain.handle('system:network', async (event) => { appWindow(event); return probeNetwork(); });
  ipcMain.handle('labs:read', (event) => { appWindow(event); return labs.value; });
  ipcMain.handle('labs:update', (event, patch: unknown) => { appWindow(event); return labs.update(patch); });
  lastfm.onChange = (status) => {
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('lastfm:changed', status);
  };
  music.onChange = (service, status) => {
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('music-service:changed', service, status);
  };
  discord.onChange = (status) => {
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('discord:changed', status);
  };
  ipcMain.handle('discord:status', (event) => { appWindow(event); return discord.status(); });
  ipcMain.on('discord:update', (event, client: unknown, track: unknown) => {
    try { appWindow(event); } catch { return; }
    discord.update(client, track);
  });
  ipcMain.handle('lastfm:status', (event) => { appWindow(event); return lastfm.status(); });
  ipcMain.handle('lastfm:configure', (event, key: unknown, secret: unknown) => { appWindow(event); return lastfm.configure(key, secret); });
  ipcMain.handle('lastfm:forget', (event) => { appWindow(event); return lastfm.forgetCredentials(); });
  ipcMain.handle('lastfm:begin', (event) => { appWindow(event); return lastfm.begin((url) => shell.openExternal(url)); });
  ipcMain.handle('lastfm:finish', (event) => { appWindow(event); return lastfm.finish(); });
  ipcMain.handle('lastfm:enable', (event, enabled: unknown) => {
    appWindow(event);
    if (typeof enabled !== 'boolean') throw new TypeError('Expected an opt-in state');
    return lastfm.enable(enabled);
  });
  ipcMain.handle('lastfm:disconnect', (event) => { appWindow(event); return lastfm.disconnect(); });
  ipcMain.on('lastfm:record', (event, data: unknown) => {
    try { appWindow(event); } catch { return; }
    void lastfm.record(data);
  });
  ipcMain.handle('music-link:take', (event) => {
    appWindow(event);
    const url = pendingMusicLink;
    pendingMusicLink = undefined;
    if (url) logs.main('desktop.musicLinkDelivered');
    return url;
  });
  ipcMain.handle('music-link:browser', (event, value: unknown) => {
    appWindow(event);
    const link = readMusicLink(value);
    if (!link || link.provider === 'vk' || link.url !== value) throw new Error('Unsupported music link');
    return shell.openExternal(link.url);
  });
  ipcMain.handle('music-link:copy', (event, value: unknown) => {
    appWindow(event);
    const link = readMusicLink(value);
    if (!link || link.provider !== 'openverse' || link.url !== value) throw new Error('Unsupported share link');
    clipboard.writeText(musicLaunchUrl(link));
  });
  ipcMain.handle('playlist:share', async (event, data: unknown) => {
    const owner = appWindow(event);
    const playlist = readSharedPlaylist(data);
    if (!playlist) throw new Error('Invalid playlist share');
    const { canceled, filePath } = await dialog.showSaveDialog(owner, {
      title: t('Сохранить файл обмена Luma'), defaultPath: 'luma-playlist.luma.json', filters: [{ name: 'Luma JSON', extensions: ['json'] }],
    });
    if (!filePath || canceled) return false;
    await writeFile(filePath, JSON.stringify(playlist, null, 2), 'utf8');
    return true;
  });
  ipcMain.handle('web-site:open', (event, id, site, url, bounds) => webSites.open(appWindow(event), id, site, url, bounds));
  ipcMain.handle('web-site:layout', (event, id, bounds, foreground) => webSites.layout(appWindow(event), id, bounds, foreground));
  ipcMain.handle('web-site:close', (event, id) => webSites.close(appWindow(event), id));
  ipcMain.handle('web-site:command', (event, id, action, fraction) => webSites.command(appWindow(event), id, action, fraction));
  ipcMain.handle('web-site:command-tracked', (event, id, action, fraction, request) => webSites.commandTracked(appWindow(event), id, action, fraction, request));
  ipcMain.handle('web-site:command-cancel', (event, id, requestId) => webSites.cancelCommand(appWindow(event), id, requestId));
  ipcMain.handle('web-site:repost', (event, id, link, ru) => webSites.repost(appWindow(event), id, link, ru));
  ipcMain.handle('web-site:track-link', (event, id) => webSites.shareLink(appWindow(event), id));
  ipcMain.handle('web-site:reset', (event, id) => webSites.reset(appWindow(event), id));
  // Luma's own playback (a local file or VK Music) took over: every web guest goes quiet.
  ipcMain.handle('web-site:pause', (event) => webSites.pause(appWindow(event)));
  ipcMain.handle('vk-site:open', (event, id, url, bounds) => vkSite.open(appWindow(event), id, url, bounds));
  ipcMain.handle('vk-site:layout', (event, id, bounds, foreground, serial) => vkSite.layout(appWindow(event), id, bounds, foreground, serial));
  ipcMain.handle('vk-site:close', (event, id) => vkSite.close(appWindow(event), id));
  ipcMain.handle('vk-site:command', (event, id, action, fraction) => vkSite.command(appWindow(event), id, action, fraction));
  ipcMain.handle('vk-site:command-tracked', (event, id, action, fraction, request) => vkSite.commandTracked(appWindow(event), id, action, fraction, request));
  ipcMain.handle('vk-site:command-cancel', (event, id, requestId) => vkSite.cancelCommand(appWindow(event), id, requestId));
  ipcMain.handle('vk-site:collection', (event, id, kind, name) => vkSite.collection(appWindow(event), id, kind, name));
  ipcMain.handle('vk-site:play-track', (event, id, url) => vkSite.playTrack(appWindow(event), id, url));
  ipcMain.handle('vk-site:history-feedback', (event, id, trackId, action) => vkSite.setHistoryFeedback(appWindow(event), id, trackId, action));
  ipcMain.handle('vk-site:album', (event, id) => vkSite.album(appWindow(event), id));
  ipcMain.handle('vk-site:cover', (event, link) => vkSite.coverFor(appWindow(event), link));
  ipcMain.handle('vk-site:reset', (event, id) => vkSite.clear(appWindow(event), id, {
    type: 'warning', title: t('Сессия VK'), message: t('Сбросить данные входа VK в Luma?'),
    detail: t('Вход в обычном браузере и сохранённые плейлисты Luma останутся.'),
    buttons: [t('Отмена'), t('Сбросить')], defaultId: 0, cancelId: 0,
  }));
  const lookupLyrics = createLyricsService(net.fetch, true, info.version);
  const exportMp3 = createOnlineExporter(lookupLyrics, (...args) => t(...args));
  ipcMain.handle('lyrics:local', (event, id: unknown) => { appWindow(event); return library.lyrics(id); });
  ipcMain.handle('lyrics:edition', (event, url: unknown) => {
    appWindow(event);
    if (!isLyricEditionPage(url)) throw new Error('Unsupported lyrics link');
    return shell.openExternal(url);
  });
  ipcMain.handle('lyrics:lookup', (event, query: unknown, refresh: unknown) => {
    appWindow(event);
    return lookupLyrics(query, AbortSignal.timeout(9000), refresh === true);
  });
  const lookupPlainLyrics = createLyricsOvhLookup(net.fetch);
  ipcMain.handle('lyrics:lookup-plain', (event, query: unknown) => {
    appWindow(event);
    return lookupPlainLyrics(query, AbortSignal.timeout(9000));
  });
  // Both providers need request headers a renderer may not set, and lrc.red asks every client to name itself.
  const lookupLrcRed = createLrcRedLookup(net.fetch, info.version, true);
  ipcMain.handle('lyrics:lookup-lrcred', (event, query: unknown) => {
    appWindow(event);
    return lookupLrcRed(query, AbortSignal.timeout(12_000));
  });
  const lookupNetease = createNeteaseLookup(net.fetch, info.version, true);
  ipcMain.handle('lyrics:lookup-netease', (event, query: unknown) => {
    appWindow(event);
    return lookupNetease(query, AbortSignal.timeout(12_000));
  });
  ipcMain.handle('cache:url', (event, track: unknown) => { appWindow(event); return cache.url(track); });
  ipcMain.handle('cache:save', (event, track: unknown) => { appWindow(event); return cache.save(track); });
  ipcMain.handle('cache:info', (event) => { appWindow(event); return cache.info(); });
  ipcMain.handle('cache:clear', (event) => { appWindow(event); return cache.clear(); });
  ipcMain.handle('online:export-mp3', (event, track: unknown, withLyrics: unknown) => exportMp3(appWindow(event), track, withLyrics));
  const metadata = createMetadataService(net.fetch);
  const acoustidClient = process.env.LUMA_ACOUSTID_CLIENT;
  ipcMain.handle('metadata:search', (event, query: unknown, locale: unknown) => {
    appWindow(event);
    return metadata.search(query, locale, AbortSignal.timeout(21_000));
  });
  const searchMusicBrainz = createMusicBrainzLookup(net.fetch, info.version);
  ipcMain.handle('metadata:musicbrainz', (event, query: unknown) => {
    appWindow(event);
    return searchMusicBrainz(query, AbortSignal.timeout(9000));
  });
  const searchAudioDb = createAudioDbLookup(net.fetch);
  ipcMain.handle('metadata:theaudiodb', (event, query: unknown) => {
    appWindow(event);
    return searchAudioDb(query, AbortSignal.timeout(9000));
  });
  ipcMain.handle('metadata:has-acoustid', (event) => { appWindow(event); return validAcoustidClient(acoustidClient); });
  ipcMain.handle('metadata:identify', (event, fingerprint: unknown) => {
    appWindow(event);
    if (!validAcoustidClient(acoustidClient)) throw new Error('AcoustID is not configured');
    return metadata.identify(fingerprint, acoustidClient, AbortSignal.timeout(9000));
  });
  ipcMain.handle('metadata:open-link', (event, url: unknown) => {
    appWindow(event);
    if (!isMetadataPage(url)) throw new Error('Unsupported recording link');
    return shell.openExternal(url);
  });
  const community = createCommunitySearch(net.fetch);
  ipcMain.handle('online:search-community', (event, id: unknown, query: unknown, filter: unknown) => {
    appWindow(event);
    return community.search(id, query, filter);
  });
  ipcMain.handle('online:cancel-search', (event, id: unknown) => {
    appWindow(event);
    community.cancel(id);
    music.cancelJamendo(id);
  });
  ipcMain.handle('online:open-link', (event, url: unknown) => {
    appWindow(event);
    const allowed = (value: string) => isOnlineExternalUrl(value) || isStationPage(value) || isRadioBrowserPage(value) || isGeniusPage(value)
      || isOpenwhydSourceLink(value) || isLrcRedPage(value) || isNeteaseSongPage(value) || value === LISTENBRAINZ_ABOUT
      || Object.values(MUSIC_SERVICE_GUIDES).some((guide) => guide === value);
    if (typeof url !== 'string' || !allowed(url)) throw new Error('Unsupported catalog link');
    return shell.openExternal(url);
  });
  const canUpdate = (owner: BrowserWindow) => window === owner && !owner.isDestroyed() && !owner.webContents.isDestroyed() && isAppPage(owner.webContents.getURL());
  ipcMain.handle('updates:check', (event) => { appWindow(event); return updates?.check() ?? { state: 'unavailable', mode: 'development' }; });
  ipcMain.handle('updates:download-state', (event) => { appWindow(event); return updates?.getDownloadState() ?? { state: 'idle' }; });
  ipcMain.handle('updates:download', (event, version: unknown) => {
    const owner = appWindow(event);
    return updates?.download(version, app.getPath('downloads'), () => canUpdate(owner)) ?? 'unavailable';
  });
  ipcMain.handle('updates:cancel-download', (event) => { appWindow(event); return updates?.cancelDownload() ?? false; });
  ipcMain.handle('updates:history', (event) => { appWindow(event); return updates?.history() ?? []; });
  ipcMain.handle('updates:reveal-download', (event) => {
    const owner = appWindow(event);
    return updates?.revealDownload((path) => { if (canUpdate(owner)) shell.showItemInFolder(path); }) ?? false;
  });
  if (updates) updates.onDownloadState = (state) => {
    if (window && canUpdate(window)) window.webContents.send('updates:download-changed', state);
  };
  ipcMain.handle('updates:install', async (event, version: unknown) => {
    const owner = appWindow(event);
    const result = await updates?.install(version, async (release) => {
      const choice = await dialog.showMessageBox(owner, {
        type: 'question', title: t('Обновление Luma'), message: t('Установить Luma {0}?', release.version),
        detail: t('Luma скачает и проверит подписанный установщик, запустит его и закроет плеер.'),
        buttons: [t('Отмена'), t('Скачать и установить')], cancelId: 0, defaultId: 0, noLink: true,
      });
      return choice.response === 1;
    }, () => canUpdate(owner));
    if (result === 'started') setImmediate(() => app.quit());
    return result ?? 'unavailable';
  });
  ipcMain.handle('app:releases', (event) => { appWindow(event); return shell.openExternal(RELEASES_URL); });
  logs.onChange = () => {
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('diagnostics:changed');
  };
  ipcMain.on('diagnostics:record', (event, name: unknown, values: unknown) => {
    // Fire-and-forget from the isolated preload; ignore any non-app frame.
    try { appWindow(event); } catch { return; }
    logs.renderer(name, values);
  });
  ipcMain.handle('diagnostics:snapshot', (event) => { appWindow(event); return logs.snapshot(); });
  ipcMain.handle('diagnostics:clear', (event) => { appWindow(event); return logs.clear(); });
  ipcMain.handle('diagnostics:save', async (event) => {
    const owner = appWindow(event);
    const result = await dialog.showSaveDialog(owner, {
      title: t("Сохранить журнал Luma"), defaultPath: reportFilename(), filters: [{ name: t("Журнал"), extensions: ['log'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, diagnosticsReport(logs.snapshot(), t), 'utf8');
    return true;
  });
  ipcMain.handle('library:audio-format', (event, id: unknown) => { appWindow(event); return library.audioFormat(id); });
  ipcMain.handle('library:save-copy', async (event, id: unknown) => {
    const owner = appWindow(event);
    const source = typeof id === 'string' ? library.mediaPath(id, 'audio') : undefined;
    if (!source) return false;
    const { canceled, filePath } = await dialog.showSaveDialog(owner, {
      title: t('Сохранить трек как файл'), defaultPath: basename(source), filters: [{ name: t('Аудиофайл'), extensions: [extname(source).slice(1).toLowerCase() || 'mp3'] }],
    });
    if (canceled || !filePath) return false;
    if (resolve(filePath) === resolve(source)) return true;
    await copyFile(source, filePath);
    return true;
  });
  ipcMain.handle('library:list', (event) => { appWindow(event); return library.list(); });
  ipcMain.handle('library:choose', async (event) => {
    const owner = appWindow(event);
    const { filePaths, canceled } = await dialog.showOpenDialog(owner, {
      title: t("Добавить музыку"),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: t("Аудиофайлы"), extensions: AUDIO_EXTENSIONS }],
    });
    return canceled ? { ...emptyImport(library.list()), cancelled: true } : library.importPaths(filePaths);
  });
  ipcMain.handle('library:drop', (event, paths: unknown) => {
    appWindow(event);
    if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string')) throw new TypeError('Expected file paths');
    return library.importPaths(paths);
  });
  ipcMain.handle('library:remove', (event, id: unknown) => {
    appWindow(event);
    if (typeof id !== 'string') throw new TypeError('Expected track ID');
    return library.remove(id);
  });
  ipcMain.handle('window:minimize', (event) => appWindow(event).minimize());
  ipcMain.handle('window:toggle-maximize', (event) => {
    const owner = appWindow(event);
    if (owner.isMaximized()) owner.unmaximize();
    else owner.maximize();
  });
  ipcMain.handle('window:is-maximized', (event) => appWindow(event).isMaximized());
  ipcMain.handle('window:set-fullscreen', (event, fullscreen: unknown) => {
    appWindow(event);
    if (typeof fullscreen !== 'boolean') throw new TypeError('Expected a fullscreen state');
    changeFullscreen?.(fullscreen);
  });
  ipcMain.handle('window:widget', (event, enabled: unknown, acrylic: unknown = false) => {
    appWindow(event);
    if (typeof enabled !== 'boolean' || typeof acrylic !== 'boolean') throw new TypeError('Expected widget state');
    const shown = desktopWidget?.toggle(enabled, acrylic) ?? false;
    return shown;
  });
  ipcMain.handle('window:close', (event) => appWindow(event).close());
}

async function createWindow() {
  const owner = new BrowserWindow({
    title: APP_NAME, width: 1440, height: 900, minWidth: MAIN_MINIMUM[0], minHeight: MAIN_MINIMUM[1],
    frame: false, roundedCorners: false, hasShadow: true, show: false, backgroundColor: '#101116',
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true,
      autoplayPolicy: 'no-user-gesture-required', // App-controlled local autoplay, off by default.
    },
  });
  if (process.platform === 'win32') {
    bindWindowMinimum(owner, MAIN_MINIMUM);
  }
  owner.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) { edgeMedia?.close(); discord.stop(); void floatOutput.stop(); }
  });
  owner.webContents.on('render-process-gone', () => { vkSite.close(); webSites.close(); edgeMedia?.close(); discord.stop(); void floatOutput.stop(); });
  owner.once('closed', () => { edgeMedia?.close(); discord.stop(); void floatOutput.stop(); });
  window = owner;
  desktopWidget = widgetController(owner);
  // Reserve the chord inside Luma only, before Chromium can handle Ctrl+Shift+R as reload.
  owner.webContents.on('before-input-event', (event, input) => {
    const shortcutKey = input.code === WIDGET_SHORTCUT.code || input.key.toLowerCase() === WIDGET_SHORTCUT.key;
    if (!shortcutKey || !input.control || !input.shift || input.alt || input.meta) return;
    if (!isAppPage(owner.webContents.getURL())) return;
    event.preventDefault();
    if (input.type === 'keyDown' && !input.isAutoRepeat) owner.webContents.send('window:widgetShortcut');
  });
  if (process.platform === 'win32' && app.isPackaged) {
    // Windows taskbar and native media clients can resolve the AppUserModelID to this name.
    // Keep the app origin unchanged so existing IndexedDB and localStorage survive updates.
    const launcher = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    owner.setAppDetails({ appId: APP_USER_MODEL_ID, relaunchDisplayName: APP_NAME, appIconPath: launcher,
      relaunchCommand: `"${launcher}"` });
  }
  owner.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const guardNavigation = (event: Electron.Event<Electron.WebContentsWillFrameNavigateEventParams | Electron.WebContentsWillRedirectEventParams>) => {
    if (!event.isMainFrame || !isAppPage(event.url)) event.preventDefault();
  };
  owner.webContents.on('will-frame-navigate', guardNavigation);
  owner.webContents.on('will-redirect', guardNavigation);
  owner.webContents.on('will-attach-webview', (event) => event.preventDefault());
  owner.webContents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
    if (code === -3) return; // An intentional navigation, not a load failure.
    if (mainFrame) journal?.main('desktop.pageFailed', { code });
  });
  owner.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    if (reason !== 'clean-exit') journal?.main('desktop.rendererExited', { code: exitCode });
  });
  // Use native window fullscreen, not Chromium's HTML fullscreen inside a frameless window.
  // On macOS a second request can arrive before the first Space transition completes.
  let goal = false;
  let transitioning = false;
  let settle: ReturnType<typeof setTimeout> | undefined;
  function applyFullscreen() {
    if (owner.isDestroyed() || transitioning || owner.isFullScreen() === goal) return;
    if (process.platform === 'darwin') {
      transitioning = true;
      settle = setTimeout(() => { transitioning = false; }, 3000);
    }
    owner.setFullScreen(goal);
  }
  changeFullscreen = (fullscreen) => { goal = fullscreen; applyFullscreen(); };
  const syncFullscreen = (fullscreen: boolean) => {
    if (!transitioning) goal = fullscreen; // Includes exits initiated by the operating system.
    clearTimeout(settle);
    transitioning = false;
    owner.webContents.send('window:fullscreen', fullscreen);
    if (goal !== fullscreen) setImmediate(applyFullscreen);
  };
  owner.on('enter-full-screen', () => syncFullscreen(true));
  owner.on('leave-full-screen', () => syncFullscreen(false));
  owner.on('closed', () => {
    clearTimeout(settle);
    webSites.close();
    if (window === owner) { window = null; changeFullscreen = undefined; desktopWidget = undefined; }
  });
  // Publish a bounded relative movement, never screen coordinates or pointer data.
  let previousMotion = owner.getBounds();
  let lastMotion = 0;
  owner.on('move', () => {
    const now = performance.now();
    if (now - lastMotion < 32 || owner.isDestroyed() || owner.webContents.isDestroyed() || !isAppPage(owner.webContents.getURL())) return;
    const next = owner.getBounds();
    const dx = Math.max(-40, Math.min(40, next.x - previousMotion.x));
    const dy = Math.max(-40, Math.min(40, next.y - previousMotion.y));
    lastMotion = now;
    previousMotion = next;
    if (dx || dy) owner.webContents.send('window:glass-motion', dx, dy);
  });
  const sendMaximized = () => owner.webContents.send('window:maximized', owner.isMaximized());
  owner.on('maximize', sendMaximized);
  owner.on('unmaximize', sendMaximized);
  owner.once('ready-to-show', () => owner.show());
  await owner.loadURL(devUrl?.href ?? `${APP_ORIGIN}/`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, args) => {
    const url = musicLinkArgument(args.slice(1));
    if (url) {
      pendingMusicLink = url;
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('music-link:available');
    }
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app.whenReady().then(async () => {
    const info = desktopAppInfo();
    const portable = !!process.env.PORTABLE_EXECUTABLE_FILE;
    const supported = process.platform === 'win32' && process.arch === 'x64' && app.isPackaged;
    const signer = supported && !portable ? readSignerSha256(JSON.parse(await readFile(join(app.getAppPath(), 'package.json'), 'utf8')).lumaWindowsSignerSha256) : undefined;
    const helper = join(dirname(process.execPath), WINDOWS_VERIFIER_EXE);
    updates = new WindowsUpdates(info.version, !supported ? 'development' : portable ? 'portable' : signer ? 'signed' : 'manual',
      signer, app.getPath('temp'), (input, init) => input === LATEST_RELEASE_API ? net.fetch(input, init) : globalThis.fetch(input, init),
      (path, pin) => verifyWindowsSigner(helper, path, pin));
    journal = await DesktopDiagnostics.open(app.getPath('userData'), info, await systemName(), () => net.isOnline());
    journal.main('desktop.start');
    Menu.setApplicationMenu(null);
    session.defaultSession.setUserAgent(session.defaultSession.getUserAgent(), `${RUSSIAN_LOCALE},ru`);
    // Chromium needs speaker selection to switch our audio graph to/from its silent sink.
    // This does not grant capture and never applies to subframes or other windows.
    const canRouteAudio = (contents: Electron.WebContents | null, permission: string, url: string | undefined, mainFrame: boolean) =>
      process.platform === 'win32' && permission === 'speaker-selection' && mainFrame && !!url
      && !!window && !window.isDestroyed() && contents === window.webContents && isAppPage(url);
    session.defaultSession.setPermissionRequestHandler((contents, permission, reply, details) => {
      reply(canRouteAudio(contents, permission, details.requestingUrl, details.isMainFrame));
    });
    session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
      canRouteAudio(contents, permission, details.requestingUrl, details.isMainFrame));
    const library = await DesktopLibrary.open(app.getPath('userData'));
    const cache = await StreamCache.open(join(app.getPath('userData'), 'stream-cache'), net.fetch);
    const audiusFetch = createAudiusFetch(session.fromPartition(AUDIUS_MEDIA_PARTITION, { cache: false }));
    protocol.handle('luma', createProtocolHandler(join(app.getAppPath(), 'dist'), library, devUrl?.origin, cache, audiusFetch,
      (id) => vkSite.artwork(id), (key) => vkCovers.get(key), (id) => webSites.artwork(id)));
    journal.main('desktop.protocol');
    await labs.load();
    const lastFmFile = join(app.getPath('userData'), 'lastfm-session.bin');
    const musicServicesFile = join(app.getPath('userData'), 'music-services.bin');
    const [lastFmStorage, musicStorage] = await Promise.all([
      credentialStorage(lastFmFile, safeStorage),
      credentialStorage(musicServicesFile, safeStorage),
    ]);
    const lastfm = await DesktopLastFm.open(lastFmConfig(process.env.LUMA_LASTFM_API_KEY, process.env.LUMA_LASTFM_SECRET), net.fetch, lastFmFile, lastFmStorage);
    const music = await DesktopMusicServices.open(musicServicesFile, musicStorage, net.fetch, info.version);
    bindIpc(library, journal, info, lastfm, cache, music);
    powerMonitor.on('resume', () => {
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('player:resume');
    });
    await createWindow();
    journal.main('desktop.ready', { ms: performance.now() - started });
    app.on('activate', () => { if (!window) void createWindow(); });
  }).catch((error: unknown) => {
    journal?.main('desktop.failed');
    console.error(error);
    dialog.showErrorBox(APP_NAME, 'Не удалось открыть плеер. При запуске из исходников сначала выполните npm run build или используйте npm run dev.');
    app.quit();
  });
  let flushing = false;
  app.on('before-quit', (event) => {
    if (!journal || flushing) return;
    event.preventDefault();
    flushing = true;
    const updateCleanup = updates?.stop();
    journal.main('desktop.stopped');
    void Promise.allSettled([journal.flush(), floatOutput.stop(), updateCleanup]).finally(() => app.quit());
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
