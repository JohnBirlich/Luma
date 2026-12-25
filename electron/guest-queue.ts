// Runs in the guest. Read only the service's own queue, never recommendations.
export function queueRows(site: string, title: string) {
  const layouts: Record<string,string[]> = {
    youtube: ['ytmusic-player-queue', 'ytmusic-player-queue-item', '.song-title, .title'],
    soundcloud: ['.queue__items,.queue__scrollableInner', '.queueItem', '.queueItem__title'],
    apple: ['.up-next-queue,[data-testid="up-next-queue"]', '.songs-list-row,.queue-item', '.songs-list-row__song-name,.queue-item__title'],
    yandex: ['[data-test-id="PLAY_QUEUE"],[class*="PlayQueue_root"],[class*="QueueList_root"]', '[data-test-id="TRACK"],[class*="Track_root"]', '[data-test-id="TRACK_TITLE"],[class*="Track_title"]'],
    vk: ['.audio_page_player_queue,.audio_layer_queue,[data-testid="audio-player-queue"]', '.audio_row,[data-testid="audio-track"]', '.audio_row__title_inner,[data-testid="audio-track-title"]'],
    spotify: ['[data-testid="queue-page"]','[data-testid="tracklist-row"]','a[href*="/track/"]'],
  };
  if (!title || !layouts[site]) return [];
  const [panel,row,name] = layouts[site];
  const parent = document.querySelector(panel);
  if (!parent) return [];
  const rows = Array.from(parent.querySelectorAll(row)).slice(0,250);
  const names = rows.map(item => (item.querySelector(name)?.textContent || '').replace(/\s+/gu,' ').trim().slice(0,180));
  const index = rows.findIndex(item => item.matches('[selected],[aria-current="true"],[aria-current="playing"],.m-active,.audio_row_current,[play-button-state="playing"]'));
  const current = index >= 0 ? index : names.indexOf(title) === names.lastIndexOf(title) ? names.indexOf(title) : -1;
  return names.slice(current + 1).filter(Boolean).slice(0,10);
}
export function cleanQueue(value: unknown): string[] {
  return Array.isArray(value) ? value.slice(0,50).filter((x): x is string => typeof x === 'string')
    .map(x => x.slice(0,180).replace(/[\p{Cc}\p{Cf}]/gu,'').trim()).filter(Boolean).slice(0,10) : [];
}
