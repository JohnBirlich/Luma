import type { VkHistoryFeedback } from '../src/shared/vk-site.js';

export type VkHistoryProbe = 'missing' | 'unknown' | 'off' | 'on' | 'sent';

function historyFeedback(id: string, action: VkHistoryFeedback, set: boolean, href: string, deadline: number, token: string): VkHistoryProbe {
  if (window.top !== window || location.href !== href || Date.now() >= deadline || location.protocol !== 'https:' ||
    location.port || !/^(?:(?:m|music)\.)?vk\.(?:ru|com)$/.test(location.hostname) ||
    !/^\/(?:audio(?:-?\d+_\d+)?\/?|audios-?\d+\/?|music(?:\/.*)?)$/.test(location.pathname)) return 'missing';
  const idPattern = /^-?[1-9]\d{0,14}_[1-9]\d{0,14}$/;
  if (!idPattern.test(id)) return 'missing';
  const guest = globalThis as typeof globalThis & { __lumaHistoryFeedback?: string };
  // A new document has a new isolated global object, even on an exact URL reload.
  const key = token + ':' + id + ':' + action;
  if (set && guest.__lumaHistoryFeedback !== key) return 'unknown';
  if (!set) guest.__lumaHistoryFeedback = undefined;

  const row = '._audio_row, .audio_row, [data-testid="audio-track"], [class*="AudioCellCompositeRowsLayout__root"]';
  const player = '#top_audio_player, .audio_page_player2, .audio_page_player, #audio_page_player, [data-testid="audio-player"], [data-testid="music-player"], [data-testid="MusicPlayer"], [class*="AudioPagePlayer__root"], [class*="MusicPlayer__root"]';
  const title = '.top_audio_player_title, .audio_page_player_title_song, .audio_page_player2_title, .audio_page_player_title, .audio_player__title, [class*="AudioInfo__title"], [class*="Player__title"], [data-testid="audio-player-title"], [data-testid="MusicPlayer_Title"]';
  const visible = (el: Element) => {
    const { width, height } = el.getBoundingClientRect();
    return width > 0 && height > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      && !el.closest('[hidden], [inert], [aria-hidden="true"]');
  };
  const idFromLink = (link: HTMLAnchorElement) => {
    if (!/^https:\/\/(?:(?:m|music)\.)?vk\.(?:ru|com)$/.test(link.origin) || link.username || link.password) return;
    return /^\/(?:audio|music\/track\/)(-?[1-9]\d{0,14}_[1-9]\d{0,14})\/?$/.exec(link.pathname)?.[1];
  };
  const roots = [...document.querySelectorAll(row + ', ' + player)].filter(visible).slice(0, 300);
  const marker = action === 'favorite'
    ? '.audio_page_player2_add, .top_audio_player_add, .audio_page_player_add, .audio_row__action_add, [data-testid="audio-player-library"], [data-testid="MusicPlayer_Library"], [data-testid="audio-track-add"]'
    : '.top_audio_player_dislike, .audio_page_player_dislike, .audio_page_player2_dislike, [data-testid="audio-player-dislike"], [data-testid="MusicPlayer_Dislike"], [data-testid="audio-track-dislike"]';
  const add = /^(?:добавить (?:аудиозапись|в (?:мою (?:музыку|коллекцию)|аудиозаписи))|add to (?:my music|library))$/i;
  const remove = /^(?:удалить (?:аудиозапись|из (?:моей (?:музыки|коллекции)|аудиозаписей))|remove from (?:my music|library))$/i;
  const dislike = /^(?:не нравится|дизлайк|dislike)$/i;
  const undoDislike = /^(?:убрать (?:дизлайк|отметку «?не нравится»?)|(?:undo|remove) dislike)$/i;
  const feedbackLabel = (el: Element) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('data-tooltip') || '').trim();
  const stateOf = (el: HTMLElement, label: string) => {
    const readings = new Set<boolean>();
    for (const attr of ['aria-pressed', 'aria-checked']) {
      const value = el.getAttribute(attr);
      if (value === 'true' || value === 'false') readings.add(value === 'true');
    }
    const state = el.getAttribute('data-state');
    if (state === 'active' || state === 'on' || state === 'inactive' || state === 'off') readings.add(state === 'active' || state === 'on');
    if (action === 'favorite') {
      if (add.test(label)) readings.add(false);
      if (remove.test(label) || el.querySelector('svg[class*="vkuiIcon--done_"]') ||
        el.matches('.top_audio_player_add_on, .audio_page_player_add_on, .audio_page_player2_add_on')) readings.add(true);
    } else {
      if (undoDislike.test(label)) readings.add(true);
      // A generic “Dislike” label alone does not distinguish an active toggle from an inactive one.
    }
    return readings.size === 1 ? [...readings][0] : undefined;
  };

  let identified = false;
  const found: { control: HTMLElement; state: boolean | undefined }[] = [];
  for (const root of roots) {
    const ids = new Set<string>();
    for (const attr of ['data-full-id', 'data-track-id', 'data-audio-id']) {
      const value = root.getAttribute(attr);
      if (value && idPattern.test(value)) ids.add(value);
    }
    for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if (!visible(link) || link.closest(row + ', ' + player) !== root || (!root.matches(row) && !link.closest(title))) continue;
      const linkId = idFromLink(link);
      if (linkId) ids.add(linkId);
    }
    if (ids.size !== 1 || !ids.has(id)) continue;
    identified = true;
    for (const node of root.querySelectorAll(marker + ', button, [role="button"]')) {
      if (!(node instanceof HTMLElement) || node.closest(row + ', ' + player) !== root
        || node.matches('a:not([role="button"]), input, button[type="submit"], :disabled, .disabled')
        || node.closest('form, [aria-disabled="true"]') || !visible(node)) continue;
      const label = feedbackLabel(node);
      const recognized = action === 'favorite' ? add.test(label) || remove.test(label) : dislike.test(label) || undoDislike.test(label);
      if (!recognized && !node.matches(marker)) continue;
      found.push({ control: node, state: stateOf(node, label) });
    }
  }
  if (!identified) return 'missing';
  const first = found[0];
  if (!first || first.state === undefined || found.some((other) => other.state !== first.state)) return 'unknown';
  if (first.state) return 'on';
  if (!set) {
    guest.__lumaHistoryFeedback = key;
    return 'off';
  }
  guest.__lumaHistoryFeedback = undefined;
  // This is the only click. Reading the exact owner ID, reading the state and
  // acting all take place within this single JS turn. Never replay coordinates.
  first.control.click();
  return 'sent';
}

export const inspectVkHistoryFeedback = (id: string, action: VkHistoryFeedback, set: boolean, href: string, deadline: number, token: string) =>
  '(' + historyFeedback.toString() + ')(...' + JSON.stringify([id, action, set, href, deadline, token]) + ')';
