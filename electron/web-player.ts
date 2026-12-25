/**
 * Each site is driven through its own markup. Luma keeps one adapter per service: the
 * selectors of that service's player bar, the switches it renders and the way it reports
 * time. Controls are pressed inside the page (a real click on the site's own button), so
 * a command works whether or not the pane happens to be on screen; coordinates are only
 * used for the one gesture a page refuses to accept from script — a seek on its bar.
 */
import type { WebSiteId } from '../src/shared/web-site.js';
import { cleanQueue, queueRows } from './guest-queue.js';
import { LOGIC } from './site-selectors.js';
import type { WebBar, WebControls, WebPoint } from './site-selectors.js';

// Types stay exported from here: the rest of the Electron half already imports them from this module.
export type { WebBar, WebControls, WebPoint, SiteLogic } from './site-selectors.js';

/**
 * The page half of an adapter. Serialized into the guest, so it may only use its own
 * arguments: the action to press (or `seek` with a fraction), and the selector table.
 * Reading returns a plain snapshot; pressing returns a boolean.
 */
function guestPage(action: string | null, ratio: number | null, logic: any) {
  const doc: any = document;
  const all = (selectors: string[]) => selectors.flatMap((selector) => {
    try { return [...doc.querySelectorAll(selector)] as any[]; } catch { return []; }
  });
  const laidOut = (el: any) => {
    if (!el) return false;
    const box = el.getBoundingClientRect();
    return box.width > 3 && box.height > 3;
  };
  const onScreen = (el: any) => {
    if (!laidOut(el)) return false;
    const box = el.getBoundingClientRect();
    return box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
  };
  const usable = (el: any) => !!el && !(logic.site === 'soundcloud' && el.classList.contains('disabled')) && !el.matches(':disabled')
    && !el.closest('[inert], [hidden], [aria-hidden="true"], [aria-disabled="true"]')
    && !['hidden', 'collapse'].includes(getComputedStyle(el).visibility)
    && getComputedStyle(el).display !== 'none';
  const strictBar = ['youtube', 'soundcloud', 'apple'].includes(logic.site);
  const matchesInPlayer = (selectors: string[], allowUniqueUnscoped = true, transport = false) => {
    const matches = [...new Set(all(selectors))].filter(laidOut);
    const exact = transport ? all(logic.transportRoots ?? []).filter((root) => laidOut(root) && usable(root)) : [];
    const roots = exact.length ? exact : all(logic.roots).filter((root) => laidOut(root) && usable(root));
    const visibleRoots = roots.filter(onScreen);
    const scoped = matches.filter((el) => (visibleRoots.length ? visibleRoots : roots).some((root) => root.contains(el)));
    if (roots.length) return scoped;
    return !strictBar && allowUniqueUnscoped && matches.length === 1 ? matches : [];
  };
  const find = (selectors: string[]) => {
    const allHits = matchesInPlayer(selectors).filter(usable);
    const hits = strictBar ? allHits.filter(el => !allHits.some(other => other !== el && el.contains(other))) : allHits;
    return strictBar && hits.length !== 1 ? null : hits[0] || null;
  };
  const labelOf = (el: any) => `${(el && (el.getAttribute('aria-label') || el.getAttribute('title'))) || ''}`.toLowerCase();
  const plays = (el: any): boolean | undefined => {
    if (!el) return undefined;
    const id = el.getAttribute('data-test-id');
    const referenced = (el.getAttribute('aria-labelledby') ?? '').trim().split(/\s+/u)
      .map((id: string) => doc.getElementById(id)?.textContent ?? '').join(' ');
    const labels = [referenced, ...['aria-label', 'title', 'data-tooltip', 'data-tooltip-content'].map((name) => el.getAttribute(name) ?? '')]
      .map((value) => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim());
    const pause = /^(?:пауза|поставить на паузу|приостановить(?: воспроизведение)?|остановить воспроизведение|pause(?: playback| track)?)$/u;
    const play = /^(?:воспроизведение|воспроизвести(?: трек| музыку)?|начать воспроизведение|возобновить воспроизведение|продолжить(?: воспроизведение| слушать)?|играть|слушать(?: трек)?|play(?: track| music)?|resume(?: playback)?|continue (?:playback|listening))$/u;
    if (logic.site === 'soundcloud' && el.classList.contains('playControl')) {
      if (labels.includes('play current')) return false;
      if (labels.includes('pause current')) return true;
    }
    if (logic.site === 'apple' && el.closest('.chrome-player')) {
      if (el.classList.contains('playback-play__play')) return false;
      if (el.classList.contains('playback-play__pause')) return true;
    }
    const canPause = labels.some((label) => pause.test(label));
    const canPlay = labels.some((label) => play.test(label));
    if (canPause && canPlay) return undefined;
    if (id === 'PAUSE_BUTTON' || id === 'PLAYER_PAUSE_BUTTON') return canPlay ? undefined : true;
    if (id === 'PLAY_BUTTON' || id === 'PLAYER_PLAY_BUTTON') return canPause ? undefined : false;
    return canPause === canPlay ? undefined : canPause;
  };
  const nativeTransport = (el: any) => /^(?:PLAYER_)?(?:PLAY|PAUSE)_BUTTON$/.test(el.getAttribute('data-test-id') ?? '')
    || /^(?:player-play|player-pause|control-button-playpause|control-button-play|control-button-pause)$/.test(el.getAttribute('data-testid') ?? '');
  const hitControl = (el: any) => {
    const box = el.getBoundingClientRect();
    const hit = doc.elementFromPoint?.(box.left + box.width / 2, box.top + box.height / 2);
    return !!hit && el.contains(hit);
  };
  const scopedToggles = () => [...new Set([
    ...matchesInPlayer(logic.toggle, false, true),
    ...matchesInPlayer(logic.scopedToggle ?? [], false, true),
  ])];
  const findToggle = () => {
    const recognised = (el: any) => usable(el) && plays(el) !== undefined;
    // Catalogue, promo and subscription buttons never qualify by label alone.
    const scoped = scopedToggles();
    const native = scoped.filter(nativeTransport);
    const candidates = native.length ? native : scoped.filter(recognised).filter(el => {
      if (logic.site !== 'apple') return true;
      const style = getComputedStyle(el);
      return style.opacity !== '0' && style.pointerEvents !== 'none';
    });
    const visible = candidates.filter(onScreen);
    const eligible = visible.length ? visible : candidates;
    if (eligible.length === 1) return recognised(eligible[0]) ? eligible[0] : null;
    if (eligible.length > 1) {
      // A fullscreen player can cover the still laid-out desktop transport.
      // Only a unique, actually hit-testable button wins over the duplicate.
      const hits = eligible.filter(hitControl);
      return hits.length === 1 && recognised(hits[0]) ? hits[0] : null;
    }
    // No recognized player root: non-rooted legacy layouts may still expose a
    // service-specific transport marker, never a generic "Play" label.
    const legacy = matchesInPlayer(logic.unscopedToggle ?? [], true, true).filter(recognised);
    return legacy.length === 1 ? legacy[0] : null;
  };
  const pressedOf = (el: any): boolean | undefined => {
    if (!el) return undefined;
    const aria = el.getAttribute('aria-pressed') ?? el.getAttribute('aria-checked');
    if (aria === 'true') return true;
    if (aria === 'false') return false;
    if (logic.site === 'yandex') {
      const id = el.getAttribute('data-test-id') || '';
      if (/^(TRACK_)?(DIS)?LIKE_BUTTON_ACTIVE$/.test(id) || /^(снять|убрать|отменить) /.test(labelOf(el))) return true;
      if (/^(поставить |мне нравится|не нравится|не рекомендовать|dislike$)/.test(labelOf(el))) return false;
    }
    if (logic.site === 'soundcloud' && el.classList.contains('playbackSoundBadge__like')) return el.matches('.sc-button-selected,.m-liked,.m-active') || /^(unlike|убрать|снять)/i.test(labelOf(el));
    if (logic.site === 'soundcloud' && el.classList.contains('sc-button-like')) return el.classList.contains('sc-button-selected');
    if (logic.site === 'youtube') {
      const renderer = el.closest('ytmusic-like-button-renderer');
      const status = renderer?.getAttribute('like-status') || renderer?.likeStatus;
      if (el.hasAttribute('aria-pressed')) return el.getAttribute('aria-pressed') === 'true';
      if (status === 'LIKE') return true;
      if (status === 'INDIFFERENT' || status === 'DISLIKE') return false;
    }
    if (logic.site === 'apple') {
      if (/^(undo favorite|remove from favorites|убрать из избранного|удалить из избранного|отменить добавление в избранное)/i.test(labelOf(el))) return true;
      if (/^(add to favorites|добавить в избранное)/i.test(labelOf(el))) return false;
      if (/^(remove from favorites|удалить из избранного|убрать из избранного)$/.test(labelOf(el))) return true;
      if (/^(add to favorites|добавить в избранное)$/.test(labelOf(el))) return false;
      if (labelOf(el) === 'undo favorite') return true;
      if (labelOf(el) === 'favorite') return false;
    }
    const classes = [...el.classList].join(' ');
    const svg = [...el.querySelectorAll('svg')].map((node: any) => node.getAttribute('class') || '').join(' ');
    const text = labelOf(el);
    if (/^(?:убрать|удалить|выключить|отключить|disable|remove|unlike|unsave)/i.test(text)) return true;
    if (/(?:^|[-_ ])(?:active|pressed|enabled|on)(?:$|[-_ ])/i.test(classes) || /(?:filled|active)/i.test(svg)) return true;
    if (/^(?:добавить|включить|enable|like|save|нравится)/i.test(text)) return false;
    if (/(?:^|[-_ ])(?:outline|off|inactive)(?:$|[-_ ])/i.test(classes)) return false;
    return undefined;
  };
  const modeLabels = (el: any): string[] => ['aria-label', 'title', 'data-tooltip']
    .map((name) => String(el.getAttribute(name) ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim())
    .filter(Boolean);
  const controlPressed = (el: any): boolean | undefined => {
    const aria = el.getAttribute('aria-pressed') ?? el.getAttribute('aria-checked');
    if (aria === 'true' || aria === 'false') return aria === 'true';
    const state = el.getAttribute('data-state');
    if (state === 'checked' || state === 'on') return true;
    if (state === 'unchecked' || state === 'off') return false;
    return undefined;
  };
  const repeatOf = (el: any): string | undefined => {
    const id = el.getAttribute('data-test-id');
    if (id === 'REPEAT_BUTTON_NO_REPEAT') return 'off';
    if (id === 'REPEAT_BUTTON_REPEAT_CONTEXT') return 'all';
    if (id === 'REPEAT_BUTTON_REPEAT_ONE') return 'one';
    if (logic.site === 'apple') {
      if (/^(repeat one|повторять один трек)$/.test(labelOf(el))) return 'one';
      if (/^(repeat all|повторять все)$/.test(labelOf(el))) return 'all';
      if (/^(repeat off|повтор отключен)$/.test(labelOf(el))) return 'off';
    }
    if (logic.site === 'soundcloud') {
      if (el.classList.contains('m-one') || el.classList.contains('m-repeat-one')) return 'one';
      if (el.classList.contains('m-all') || el.classList.contains('m-repeat-all')) return 'all';
      if (el.matches('.repeatControl:not(.m-active)') && !el.hasAttribute('data-repeat') && !el.hasAttribute('aria-pressed')) return 'off';
      if (el.classList.contains('m-none') || labelOf(el) === 'repeat') return 'off';
    }
    if (logic.site === 'youtube') {
      const player = el.closest('ytmusic-player-bar');
      const mode = el.getAttribute('repeat-mode') ?? player?.getAttribute('repeat-mode') ?? player?.repeatMode;
      if (mode === 'REPEAT_MODE_ONE' || mode === 'REPEAT_MODE_ONE_TRACK') return 'one';
      if (mode === 'REPEAT_MODE_ALL') return 'all';
      if (mode === 'REPEAT_MODE_OFF' || mode === 'REPEAT_MODE_NONE') return 'off';
      if (el.matches('.repeat-one, [repeat-one]')) return 'one';
      if (el.hasAttribute('aria-pressed') && mode == null) return controlPressed(el) ? 'all' : 'off';
      if (mode === 'ONE') return 'one';
      if (mode === 'ALL') return 'all';
      if (mode === 'NONE') return 'off';
      for (const label of modeLabels(el)) {
        if (['repeat one', 'repeat song', 'повторять трек', 'повтор одного трека', 'повторять один трек', 'повтор трека', 'repeat one song'].includes(label)) return 'one';
        if (['repeat all', 'повторять все', 'повтор всех треков', 'повторять все треки', 'repeat all songs'].includes(label)) return 'all';
        if (['repeat off', 'repeat is off', 'повтор выключен', 'повтор отключен', 'повтор отключён'].includes(label)) return 'off';
      }
    }
    const explicit = el.getAttribute('data-repeat');
    if (explicit === 'off' || explicit === 'all' || explicit === 'one') return explicit;

    const modes = new Set<string>();
    const labels = modeLabels(el);
    for (const label of labels) {
      if (logic.site === 'yandex') {
        // Yandex's desktop button names the current mode, rather than the next action.
        if (/^(?:повтор трека|повтор одного трека|repeat one track|repeat track)$/u.test(label)) modes.add('one');
        if (/^(?:повтор списка воспроизведения|повтор контекста|повтор очереди|repeat playlist|repeat queue)$/u.test(label)) modes.add('all');
        if (/^(?:повтор выключен|без повтора|repeat off)$/u.test(label)) modes.add('off');
      } else {
        // Spotify names the next action: "Enable repeat one" means repeat-all is active.
        if (/^(?:disable repeat one|turn off repeat one|выключить повтор одного трека)$/u.test(label)) modes.add('one');
        if (/^(?:enable repeat one|turn on repeat one|disable repeat|turn off repeat|включить повтор одного трека|выключить повтор)$/u.test(label)) modes.add('all');
        if (/^(?:enable repeat|turn on repeat|включить повтор)$/u.test(label)) modes.add('off');
      }
    }
    if (modes.size) return modes.size === 1 ? modes.values().next().value : undefined;
    const pressed = controlPressed(el);
    if (pressed === false) return 'off';
    if (logic.site === 'yandex' && pressed === undefined && labels.includes('повтор')) return 'off';
    // A generic pressed state alone cannot distinguish repeating the playlist and the track.
    return undefined;
  };
  const shuffleOf = (el: any): boolean | undefined => {
    const id = el.getAttribute('data-test-id');
    if (logic.site === 'soundcloud' && el.classList.contains('shuffleControl')) return controlPressed(el) ?? el.classList.contains('m-shuffling');
    if (logic.site === 'youtube') {
      const player = el.closest('ytmusic-player-bar');
      if (typeof player?.shuffleOn === 'boolean') return player.shuffleOn;
      if (player?.hasAttribute('shuffle-on')) return player.getAttribute('shuffle-on') !== 'false';
      if (el.hasAttribute('shuffle-on')) return el.getAttribute('shuffle-on') !== 'false';
      const inner = el.querySelector('button[aria-pressed]');
      if (inner) return controlPressed(inner);
      if (el.classList.contains('iron-selected') || el.hasAttribute('active')) return true;
      if (['shuffle', 'перемешать'].includes(labelOf(el)) && controlPressed(el) === undefined) return false;
    }
    if (id === 'SHUFFLE_BUTTON_ON') return true;
    if (id === 'SHUFFLE_BUTTON_OFF') return false;
    const pressed = controlPressed(el);
    if (pressed !== undefined) return pressed;
    const modes = new Set<boolean>();
    for (const label of modeLabels(el)) {
      if (/^(?:disable shuffle|turn off shuffle|выключить перемешивание|отключить перемешивание|играть по порядку|воспроизводить по порядку)$/u.test(label)) modes.add(true);
      if (/^(?:enable shuffle|turn on shuffle|включить перемешивание|играть в случайном порядке|воспроизводить в случайном порядке)$/u.test(label)) modes.add(false);
    }
    if (modes.size) return modes.size === 1 ? modes.values().next().value : undefined;
    return id === 'SHUFFLE_BUTTON' && logic.site === 'yandex' ? false : undefined;
  };
  const seconds = (value: any): number | undefined => {
    const text = `${value ?? ''}`.trim();
    const match = text.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (!match) return undefined;
    const hours = match[1] ? Number(match[1]) : 0;
    return hours * 3600 + Number(match[2]) * 60 + Number(match[3]);
  };
  const emit = (el: any, fraction: number) => {
    const box = el.getBoundingClientRect();
    const x = Math.min(Math.ceil(box.right) - 1, Math.max(Math.floor(box.left) + 1, Math.round(box.left + fraction * box.width)));
    const y = Math.round(box.top + box.height / 2);
    const hit = doc.elementFromPoint?.(x, y);
    const target = hit && el.contains(hit) ? hit : el;
    const send = (type: string, target: any, init: any) => {
      const Ctor = type.startsWith('pointer') ? (window as any).PointerEvent : (window as any).MouseEvent;
      target.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: 1, view: window, pointerId: 1, isPrimary: true, ...init }));
    };
    for (const type of ['pointerover', 'pointerenter', 'pointermove', 'pointerdown', 'mousedown']) send(type, target, {});
    for (const type of ['pointerup', 'mouseup', 'click']) send(type, target, { buttons: 0 });
    return true;
  };
  const click = (el: any) => {
    if (logic.site === 'youtube' && el.matches('yt-icon-button')) {
      const button = el.querySelector('button');
      if (button && usable(button)) el = button;
    }
    const send = (type: string) => {
      const Ctor = type.startsWith('pointer') ? (window as any).PointerEvent : (window as any).MouseEvent;
      const box = el.getBoundingClientRect();
      el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, button: 0, buttons: type === 'pointerdown' || type === 'mousedown' ? 1 : 0,
        clientX: Math.round(box.left + box.width / 2), clientY: Math.round(box.top + box.height / 2), view: window, pointerId: 1, isPrimary: true }));
    };
    send('pointerdown'); send('mousedown'); send('pointerup'); send('mouseup');
    el.click();
    return true;
  };
  const session = (navigator as any).mediaSession;
  const meta = session && session.metadata;
  const media = [...doc.querySelectorAll('audio,video')] as any[];
  // A music app may create Audio() without ever inserting it in the document.
  const detached = typeof (window as any).__lumaWebAudio === 'function' ? (window as any).__lumaWebAudio() : undefined;
  if (typeof HTMLAudioElement === 'function' && detached instanceof HTMLAudioElement && !media.includes(detached)) media.push(detached);
  // The element that is really sounding wins: a page can keep a paused element from an
  // earlier track next to the current one, and reading that one made Luma deaf.
  // Muted looping previews appear in Spotify's catalogue even when the real
  // player cannot start. They must not acquire playback or clear a failed retry.
  const active = media.filter((el) => !el.paused && !el.ended
    && !(logic.site === 'spotify' && el.matches('video') && (el.muted || el.volume === 0)));
  const playingMedia = active[0] || detached || media.find((el) => el.currentTime > 0 && !el.ended) || media[0];
  const scopedMedia = active.length === 1 ? active[0] : !active.length
    ? detached && !detached.ended ? detached : media.length === 1 && !media[0].ended ? media[0] : undefined
    : undefined;
  const transportHook = (window as any).__lumaWebTransport;
  const mediaHandlers = (logic.site === 'yandex' || strictBar) && typeof transportHook === 'function' ? transportHook() : undefined;
  const canResumeWithHandler = () => mediaHandlers?.play === true && !scopedToggles().some(el => nativeTransport(el) && !usable(el));
  const seekableMedia = (seconds?: number) => {
    const ranges = scopedMedia?.seekable;
    if (!(ranges?.length > 0) || !(Number.isFinite(scopedMedia.duration) && scopedMedia.duration > 0)) return false;
    if (seconds === undefined) return true;
    for (let i = 0; i < ranges.length; i++) {
      if (seconds >= ranges.start(i) && seconds <= ranges.end(i)) return true;
    }
    return false;
  };
  const progressCandidates = logic.site === 'yandex' ? matchesInPlayer(logic.progress, false, true) : [];
  const nativeTimecode = progressCandidates.find((el) => el.matches('input[type="range"]:is([data-test-id="TIMECODE_SLIDER"], [data-test-id="VIBE_PLAYERBAR_TIMECODE_SLIDER"])'));
  const progress = logic.site === 'yandex'
    ? nativeTimecode ? (usable(nativeTimecode) ? nativeTimecode : null) : progressCandidates.find(usable)
    : find(logic.progress);
  const blockedTimecode = nativeTimecode && !usable(nativeTimecode);
  // A role=slider can be a small thumb. The timecode track, not the thumb's box,
  // maps the complete position range to a pointer gesture.
  const wrapper = logic.site === 'soundcloud' ? progress?.closest('.playbackTimeline__progressWrapper') : logic.site === 'yandex' && progress?.closest('[data-test-id="TIMECODE_SLIDER"], [data-test-id="VIBE_PLAYERBAR_TIMECODE_SLIDER"]');
  const bar = wrapper && laidOut(wrapper) && usable(wrapper) && wrapper.getBoundingClientRect().width > progress.getBoundingClientRect().width
    ? wrapper : progress;
  const validBar = bar && bar.getBoundingClientRect().width >= 24 ? bar : null;
  const textTime = (selectors: string[]) => {
    for (const el of matchesInPlayer(selectors, false, true)) {
      const value = seconds(el.textContent);
      if (value !== undefined) return value;
    }
    return undefined;
  };
  const elapsed = textTime(logic.elapsed);
  const total = textTime(logic.remaining);
  const fromText = elapsed !== undefined && total !== undefined && total >= elapsed ? { position: elapsed, duration: total } : undefined;
  const max = progress?.getAttribute('aria-valuemax'), now = progress?.getAttribute('aria-valuenow');
  const fromAria = max != null && now != null && Number.isFinite(Number(max)) && Number(max) > 0 && Number.isFinite(Number(now))
    ? { position: Number(now), duration: Number(max) } : undefined;
  const fromMedia = scopedMedia && Number.isFinite(scopedMedia.duration) && scopedMedia.duration > 0
    ? { position: scopedMedia.currentTime, duration: scopedMedia.duration } : undefined;
  const fromRange = nativeTimecode && Number.isFinite(Number(nativeTimecode.max)) && Number(nativeTimecode.max) > 0
    && Number.isFinite(nativeTimecode.valueAsNumber) && Number(nativeTimecode.min) === 0
    ? { position: nativeTimecode.valueAsNumber, duration: Number(nativeTimecode.max) } : undefined;
  const observedTime = fromMedia || fromText || fromAria;
  const range = strictBar && progress?.matches('input[type="range"]') && Number(progress.max) > 0 && Number(progress.min) === 0
    ? { duration: Number(progress.max), position: progress.valueAsNumber } : undefined;
  const time = observedTime || fromRange || range;
  const bars = ['like', 'dislike', 'favorite', 'shuffle', 'repeat'].reduce((map: any, name: string) => {
    const el = logic[name] && logic[name].length ? find(logic[name]) : null;
    if (logic.site === 'yandex' && (name === 'like' || name === 'dislike')) {
      const hits = matchesInPlayer(logic[name], false).filter(usable).filter(node => node.matches('button,[role="button"]'));
      const exact = hits.find(node => name === 'dislike'
        ? /dislike|не нравится|дизлайк|не рекомендовать/i.test(labelOf(node) + node.getAttribute('data-test-id'))
        : !/dislike|не нравится|дизлайк|не рекомендовать/i.test(labelOf(node) + node.getAttribute('data-test-id')));
      if (exact) { map[name] = exact; return map; }
    }
    if (el) map[name] = el;
    return map;
  }, {});

  // Some releases use substring class selectors for thumbs. Never guess which of
  // two overlapping selectors describes a control that changes the user's library.
  if (strictBar && bars.like && pressedOf(bars.like) === undefined) delete bars.like;
  if (bars.like && bars.dislike && (bars.like.contains(bars.dislike) || bars.dislike.contains(bars.like))) delete bars.like;

  if (action === 'repost' && logic.site === 'soundcloud') {
    const button = find(['.playbackSoundBadge button.sc-button-repost', 'button.playbackSoundBadge__repost']);
    if (!button || button.matches('.sc-button-selected,.m-reposted,[aria-pressed="true"],[aria-checked="true"]')
      || /^(undo|remove|отменить|удалить)/i.test(labelOf(button))) return false;
    return click(button);
  }
  if (action === 'volume' || action === 'mute') {
    // Change only an unambiguous player. A later probe must measure the element,
    // never replay our last request or overwrite a change made on the site.
    if (!scopedMedia) return false;
    try {
      if (action === 'mute') scopedMedia.muted = !scopedMedia.muted;
      else {
        if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return false;
        scopedMedia.volume = Math.max(0, Math.min(1, ratio));
        scopedMedia.muted = false;
      }
    } catch { return false; }
    return true;
  }
  if (action === 'seek') {
    if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return false;
    const fraction = Math.max(0, Math.min(1, ratio));
    if (blockedTimecode) return false;
    if (strictBar && seekableMedia(fraction * (scopedMedia?.duration ?? 0))) {
      try { scopedMedia.currentTime = fraction * scopedMedia.duration; return true; } catch { /* use native control */ }
    }
    if (progress?.matches('input[type="range"]')) {
      const min = progress.min ? Number(progress.min) : 0;
      const max = progress.max ? Number(progress.max) : 100;
      if (!(Number.isFinite(min) && Number.isFinite(max) && max > min)) return false;
      // Use the prototype setter so React's own value tracker sees the change.
      // Yandex's modern timecode uses deferred scrubbing and commits on release.
      const mouse = (type: string, buttons: number) => progress.dispatchEvent(new MouseEvent(type, {
        bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons,
      }));
      mouse('mousedown', 1);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(progress, String(min + fraction * (max - min)));
      progress.dispatchEvent(new Event('input', { bubbles: true }));
      progress.dispatchEvent(new Event('change', { bubbles: true }));
      mouse('mouseup', 0);
      return true;
    }
    if (time && time.duration > 0 && mediaHandlers?.seekto === true && transportHook('seekto', fraction * time.duration)) return true;
    if (strictBar && seekableMedia(fraction * (scopedMedia?.duration ?? 0))) {
      try { scopedMedia.currentTime = fraction * scopedMedia.duration; return true; } catch { /* use the site control */ }
    }
    if (validBar) return emit(validBar, fraction);
    if (seekableMedia(fraction * (scopedMedia?.duration ?? 0))) {
      try { scopedMedia.currentTime = fraction * scopedMedia.duration; return true; } catch { /* no valid seek */ }
    }
    return false;
  }
  if (action === 'play' || (action === 'toggle' && !active.length && !findToggle())) {
    const button = findToggle();
    if (button) return plays(button) === false ? click(button) : false;
    return canResumeWithHandler() && transportHook('play') === true;
  }
  if (action === 'pause') {
    const button = findToggle();
    if (button && plays(button) === true) return click(button);
    const active = media.filter((el) => !el.paused && !el.ended);
    for (const el of active) el.pause();
    return active.length > 0;
  }
  if (action === 'toggle' && !findToggle() && playingMedia && !playingMedia.paused && !playingMedia.ended) {
    playingMedia.pause();
    return true;
  }
  if (action) {
    const el = action === 'progress' ? progress : action === 'toggle' ? findToggle()
      : (['like', 'dislike', 'favorite', 'shuffle', 'repeat'].includes(action) ? bars[action] : find(logic[action] || []));
    if (el && (action === 'repeat' ? repeatOf(el) === undefined : action === 'shuffle' && shuffleOf(el) === undefined)) return false;
    if (!el) return false;
    return click(el);
  }

  const textFrom = (el: any) => `${el?.textContent ?? ''}`.replace(/\s+/gu, ' ').trim().slice(0, 200);
  const titleNodes = matchesInPlayer(logic.title, false).filter((node) => textFrom(node));
  const playerTitleNode = titleNodes[0];
  const playerTitle = textFrom(playerTitleNode);
  const playerArtist = textFrom(matchesInPlayer(logic.artist, false).find((node) => textFrom(node)));
  // The host can only receive numbers, so every control becomes a pressable point.
  const spot = (el: any) => {
    if (!el) return undefined;
    const box = el.getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
  };
  const strip = (el: any) => {
    if (!el) return undefined;
    const box = el.getBoundingClientRect();
    return { left: Math.round(box.left), width: Math.round(box.width), y: Math.round(box.top + box.height / 2) };
  };
  // Three sources, strongest first: an element that is actually playing, the site's own
  // button (its label names the action, so «Пауза» means playing), then the Media Session.
  const toggle = findToggle();
  const labelPlaying = plays(toggle);
  const sessionState = session ? session.playbackState : undefined;
  const activeMedia = active.length > 0;
  const knownMedia = !!scopedMedia && (scopedMedia.currentTime > 0 || scopedMedia === detached);
  const sounding = activeMedia || (labelPlaying ?? (!knownMedia && sessionState === 'playing'));
  const key = (value: string) => value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
  const normalizedArtist = (value: string) => key(value).replace(/\s*[,;&·]\s*/gu, ',');
  const currentTrackCard = () => {
    const selectors = logic.trackCard;
    if (!selectors) return undefined;
    const cards: { root: any; coverSelector: string }[] = selectors.layouts.flatMap(
      ({ root, cover }: { root: string; cover: string }) => all([root]).map((element) => ({ root: element, coverSelector: cover })));
    const roots = cards.filter(({ root }) => laidOut(root) && usable(root));
    const visible = roots.filter(({ root }) => onScreen(root));
    const candidates = visible.length ? visible : roots;
    if (candidates.length !== 1) return undefined;
    const { root, coverSelector } = candidates[0];
    // Yandex temporarily marks the text behind a floating menu aria-hidden.
    // It still describes the visible card. Keep normal usability checks for clicks.
    const cardText = (el: any) => laidOut(el) && !el.closest('[hidden]') && getComputedStyle(el).visibility === 'visible' && textFrom(el);
    const titles = [...root.querySelectorAll(selectors.title)].filter(cardText)
      .filter(el => !el.parentElement?.closest(selectors.title));
    if (titles.length !== 1) return undefined;
    const covers = [...root.querySelectorAll(coverSelector)].filter((el: any) => laidOut(el) && !el.closest('[hidden]'));
    const node: any = titles[0];
    const anchor = node.closest('a[href]');
    const path = anchor ? URL.parse(anchor.href, location.href) : null;
    const link = path?.origin === location.origin && /^\/album\/[1-9]\d{0,14}\/track\/[1-9]\d{0,14}\/?$/u.test(path.pathname)
      ? path.origin + path.pathname.replace(/\/$/u, '') : undefined;
    const baseTitle = textFrom(node);
    // The provider renders the version in a sibling slot. The tooltip can contain only the base title.
    const versions = [...root.querySelectorAll(selectors.version)].filter(cardText).map(textFrom).filter(Boolean);
    const version = versions.length === 1 ? versions[0] : '';
    const tooltip = String(node.getAttribute('title') ?? '').replace(/\s+/gu, ' ').trim().slice(0, 200);
    const title = version && !key(baseTitle).endsWith(' ' + key(version)) ? (baseTitle + ' ' + version).slice(0, 200)
      : key(tooltip).startsWith(key(baseTitle) + ' ') ? tooltip : baseTitle;
    const artistLinks = [...root.querySelectorAll(selectors.artist)].filter(cardText).map(textFrom).filter(Boolean);
    const artist = [...new Set(artistLinks)].join(', ').slice(0, 200)
      || textFrom(matchesInPlayer(logic.artist, false).find((el) => root.contains(el) && textFrom(el)));
    return { root, cover: covers.length === 1 ? covers[0] : undefined, title, baseTitle, artist, link };
  };
  const rendered = currentTrackCard();
  const title = rendered?.title || meta?.title || playerTitle;
  const metaTitleMatches = Boolean(meta?.title) && (key(meta.title) === key(title)
    || Boolean(rendered && key(meta.title) === key(rendered.baseTitle)));
  const artist = rendered ? rendered.artist || (metaTitleMatches ? meta?.artist || '' : '') : meta?.artist || playerArtist;
  // Share uses only a link belonging to the now-playing title, never the open catalogue.
  const links = titleNodes.flatMap((node) => [node.closest('a[href]'), ...node.querySelectorAll('a[href]')])
    .filter((anchor) => anchor && laidOut(anchor) && key(anchor.textContent ?? '') === key(title))
    .map((anchor) => anchor.href as string);
  if (strictBar && playerTitle && key(title) === key(playerTitle)) {
    if (logic.site === 'youtube') {
      const current = doc.querySelector('ytmusic-player-queue-item[play-button-state="playing"] a[href*="watch?v="], ytmusic-player-queue-item[selected] a[href*="watch?v="]');
      if (current && key(textFrom(current)) === key(title)) links.push(current.href);
      const selected = doc.querySelector('ytmusic-player-queue-item[selected], ytmusic-player-queue-item[play-button-state="playing"]');
      const videoId = selected?.getAttribute('video-id');
      if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId) && key(textFrom(selected.querySelector('.song-title,.title'))) === key(title))
        links.push('https://music.youtube.com/watch?v=' + videoId);
      if (!links.length && location.pathname === '/watch' && activeMedia && metaTitleMatches) links.push(location.href);
    }
    if (logic.site === 'apple') {
      const song = playerTitleNode.closest('.web-chrome-playback-lcd,.player-lcd');
      const anchors = song?.querySelectorAll('a[href*="/song/"],a[href*="/album/"][href*="i="]');
      if (anchors?.length === 1 && !links.length) links.push(anchors[0].href);
    }
    if (logic.site === 'soundcloud') {
      const badge = playerTitleNode.closest('.playbackSoundBadge__titleLink');
      if (badge?.href) links.push(badge.href);
    }
  }
  const titleLink = rendered ? rendered.link : [...new Set(links)].length === 1 ? links[0] : undefined;
  // Do not associate a stale Media Session with a different song's heart.
  if (strictBar && (!playerTitle || key(title) !== key(playerTitle))) delete bars.like;
  const artwork: string[] = [];
  const artworkUrl = (src: string): string | undefined => {
    if (!src || src.length > 2048) return undefined;
    try {
      const url = new URL(src, doc.baseURI);
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url.href;
    } catch { /* invalid image attribute */ }
    return undefined;
  };
  const addArtwork = (src: string) => {
    if (artwork.length >= 6) return;
    const url = artworkUrl(src);
    if (url && !artwork.includes(url)) artwork.push(url);
  };
  const artistsAgree = !meta?.artist || !artist || normalizedArtist(meta.artist) === normalizedArtist(artist);
  const playerArtistAgrees = !meta?.artist || !playerArtist || normalizedArtist(meta.artist) === normalizedArtist(playerArtist);
  if (title && (rendered || ((!playerTitle || key(title) === key(playerTitle)) && playerArtistAgrees))) {
    // When the exact card is available, all its slots derive from the same track.
    // In generic layouts keep the metadata agreement guard and scope to the player title.
    const roots = all(logic.roots).filter((root) => laidOut(root) && usable(root) && root.contains(playerTitleNode));
    const covers = rendered ? rendered.cover ? [rendered.cover] : [] : [...new Set(all(logic.cover))];
    const root = rendered?.root ?? roots.find((candidate) => covers.some((node) => candidate.contains(node) && laidOut(node))
      && !roots.some((inner) => inner !== candidate && candidate.contains(inner)
        && covers.some((node) => inner.contains(node) && laidOut(node))));
    if (root) for (const cover of covers) {
      if (!root.contains(cover) || !laidOut(cover) || cover.closest('[hidden]')) continue;
      for (const node of [cover, ...cover.querySelectorAll('img, [style*="background"]')]) {
        if (!laidOut(node) || node.closest('[hidden]')) continue;
        const style = getComputedStyle(node);
        if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
        if (node.matches('img')) {
          const declared = node.getAttribute('src') || '';
          const selected = artworkUrl(node.currentSrc);
          // The official desktop uses 1x/2x variants. Use a decoded responsive URL
          // only when it is still declared by the current IMG; reject stale currentSrc.
          const sources = [node, ...(node.closest('picture')?.querySelectorAll('source[srcset]') ?? [])];
          const srcset = sources.map((source) => String(source.getAttribute('srcset') ?? '')).join(',').slice(0, 4096);
          const candidates = srcset.split(',').slice(0, 12).map((item: string) => item.trim().split(/\s+/u)[0]);
          if (selected && (selected === artworkUrl(declared) || candidates.some((src: string) => artworkUrl(src) === selected))) addArtwork(selected);
          // A parked guest or a just-mutated IMG may not yet expose its new currentSrc.
          // Only the exact current card may contribute still-declared responsive sources.
          if (rendered || strictBar) for (const src of candidates) addArtwork(src);
          addArtwork(declared);
        }
        const match = /url\((['"]?)([^'")]+)\1\)/u.exec(style.backgroundImage);
        if (match) addArtwork(match[2]);
        if (artwork.length >= 6) break;
      }
      if (artwork.length >= 6) break;
    }
    // The previous Media Session can have the exact same title and credits.
    // An identified first-party card without its own art must remain a placeholder.
    if (!rendered && metaTitleMatches && artistsAgree && Array.isArray(meta?.artwork)) {
      for (const item of [...meta.artwork].sort((a,b) => (parseInt(b.sizes) || 0) - (parseInt(a.sizes) || 0)).slice(0, 4)) addArtwork(item?.src || '');
    }
  }
  const snapshot: any = {
    video: logic.site === 'youtube' && media.some(el => el.matches('ytmusic-player video, #movie_player video') && el.videoWidth > 0 && el.videoHeight > 0 && !el.ended),
    host: location.host,
    title,
    titleLink,
    artist,
    artwork,
    playing: sounding,
    mediaSeekable: !blockedTimecode && !!time?.duration && (mediaHandlers?.seekto === true || seekableMedia() || !!progress?.matches('input[type="range"]')),
    timingSource: fromMedia ? 'media' : fromText ? 'text' : fromAria ? 'aria' : fromRange ? 'range' : undefined,
    positionFromInputOnly: !!fromRange && !observedTime,
    mediaTransport: activeMedia,
    mediaResume: canResumeWithHandler(),
    playbackKnown: activeMedia || knownMedia || labelPlaying !== undefined || sessionState === 'playing' || sessionState === 'paused',
    position: time ? time.position : undefined,
    duration: time ? time.duration : undefined,
    // The page's own loudness, so Luma's slider starts where the service already is.
    volume: scopedMedia && Number.isFinite(scopedMedia.volume) ? scopedMedia.volume : undefined,
    muted: scopedMedia ? scopedMedia.muted === true : undefined,
    controls: {
      toggle: spot(toggle),
      previous: spot(find(logic.previous)),
      next: spot(find(logic.next)),
      progress: strip(validBar),
      like: spot(bars.like),
      dislike: spot(bars.dislike),
      favorite: spot(bars.favorite),
      shuffle: spot(bars.shuffle),
      repeat: spot(bars.repeat),
    },
  };
  // The switches exist only when the site renders them; their marks are read from the page.
  for (const name of ['like', 'dislike', 'favorite', 'shuffle']) {
    if (!bars[name]) continue;
    const state = name === 'shuffle' ? shuffleOf(bars[name]) : pressedOf(bars[name]);
    if (state !== undefined) snapshot[name === 'shuffle' ? 'shuffle' : name === 'favorite' ? 'favorite' : name === 'like' ? 'liked' : 'disliked'] = state;
  }
  if (bars.repeat) {
    const mode = repeatOf(bars.repeat);
    if (mode) snapshot.repeat = mode;
  }
  return snapshot;
}

/** The selector table as data, so the page half stays a plain function. */
const logicData = (site: WebSiteId) => JSON.stringify({ ...LOGIC[site], site });

export function webInspectScript(site: WebSiteId) {
  return `(() => { const result = (${guestPage.toString()})(null, null, ${logicData(site)}); if (result?.title) result.queue = (${queueRows.toString()})(${JSON.stringify(site)}, result.title); return result; })()`;
}

/** Presses the site's own control for an action, without needing the pane on screen. */
export function webActionScript(site: WebSiteId, action: string) {
  return `(${guestPage.toString()})(${JSON.stringify(action)}, null, ${logicData(site)})`;
}

/** Sets the page's own loudness or its mute flag, without touching a media stream. */
export function webLevelScript(site: WebSiteId, action: 'volume' | 'mute', ratio?: number) {
  const value = action === 'volume' && typeof ratio === 'number' && Number.isFinite(ratio)
    ? Math.min(1, Math.max(0, ratio)).toFixed(4) : 'null';
  return `(${guestPage.toString()})(${JSON.stringify(action)}, ${value}, ${logicData(site)})`;
}

/** Moves the site's own progress bar to a fraction of the track. */
export function webSeekScript(site: WebSiteId, ratio: number) {
  return `(${guestPage.toString()})('seek', ${Math.min(1, Math.max(0, ratio)).toFixed(4)}, ${logicData(site)})`;
}

export interface WebProbeResult {
  queue?: string[];
  video?: boolean;
  host: string;
  titleLink?: string;
  title: string;
  artist: string;
  artwork: string[];
  playing: boolean;
  playbackKnown?: boolean;
  mediaSeekable?: boolean;
  timingSource?: 'media' | 'text' | 'aria' | 'range';
  positionFromInputOnly?: boolean;
  mediaTransport?: boolean;
  mediaResume?: boolean;
  position?: number;
  duration?: number;
  liked?: boolean;
  disliked?: boolean;
  favorite?: boolean;
  shuffle?: boolean;
  repeat?: 'off' | 'one' | 'all';
  volume?: number;
  muted?: boolean;
  controls: WebControls;
}

const bounded = (value: unknown, limit = 300) => typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, limit) : '';

const point = (value: unknown): WebPoint | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const x = Math.round(Number(data.x)), y = Math.round(Number(data.y));
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x < 8192 && y < 8192 ? { x, y } : undefined;
};

const barOf = (value: unknown): WebBar | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const left = Math.round(Number(data.left)), width = Math.round(Number(data.width)), y = Math.round(Number(data.y));
  return Number.isFinite(left) && Number.isFinite(width) && Number.isFinite(y) && width >= 24 && left >= 0 && y >= 0 && left + width < 8192
    ? { left, width, y } : undefined;
};

const flag = (value: unknown): boolean | undefined => typeof value === 'boolean' ? value : undefined;
const repeatMode = (value: unknown): 'off' | 'one' | 'all' | undefined =>
  value === 'off' || value === 'one' || value === 'all' ? value : undefined;

/** Sanitises whatever the guest returned; a failed probe is simply no reading. */
export function readWebProbe(value: unknown): WebProbeResult | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const host = bounded(data.host, 120);
  if (!host || !/^[\w.-]+\.[a-z]{2,}$/iu.test(host)) return undefined;
  const artwork = Array.isArray(data.artwork)
    ? data.artwork.slice(0, 6).flatMap((item) => bounded(item, 2048) || []).filter((item, index, list) => list.indexOf(item) === index)
    : [];
  const number = (input: unknown) => typeof input === 'number' && Number.isFinite(input) && input >= 0 && input < 86_400 ? input : undefined;
  const position = number(data.position), duration = number(data.duration);
  const controls = (data.controls && typeof data.controls === 'object' ? data.controls : {}) as Record<string, unknown>;
  const pointControl = (name: string) => point(controls[name]);
  return {
    host,
    ...(Array.isArray(data.queue) ? { queue: cleanQueue(data.queue) } : {}),
    ...(data.video === true ? { video: true } : {}),
    ...(typeof data.titleLink === 'string' && data.titleLink.length <= 512 ? { titleLink: data.titleLink } : {}),
    title: bounded(data.title, 200),
    artist: bounded(data.artist, 200),
    artwork,
    playing: data.playing === true,
    ...(data.playbackKnown === true ? { playbackKnown: true } : {}),
    ...(data.mediaSeekable === true ? { mediaSeekable: true } : {}),
    ...(data.timingSource === 'media' || data.timingSource === 'text' || data.timingSource === 'aria' || data.timingSource === 'range'
      ? { timingSource: data.timingSource } : {}),
    ...(data.positionFromInputOnly === true ? { positionFromInputOnly: true } : {}),
    ...(data.mediaTransport === true ? { mediaTransport: true } : {}),
    ...(data.mediaResume === true ? { mediaResume: true } : {}),
    ...(position === undefined ? {} : { position }),
    ...(duration === undefined ? {} : { duration }),
    ...(flag(data.liked) === undefined ? {} : { liked: flag(data.liked) }),
    ...(flag(data.disliked) === undefined ? {} : { disliked: flag(data.disliked) }),
    ...(flag(data.favorite) === undefined ? {} : { favorite: flag(data.favorite) }),
    ...(flag(data.shuffle) === undefined ? {} : { shuffle: flag(data.shuffle) }),
    ...(repeatMode(data.repeat) === undefined ? {} : { repeat: repeatMode(data.repeat) }),
    ...(typeof data.volume === 'number' && Number.isFinite(data.volume) && data.volume >= 0 && data.volume <= 1 ? { volume: data.volume } : {}),
    ...(typeof data.muted === 'boolean' ? { muted: data.muted } : {}),
    controls: {
      ...(pointControl('toggle') ? { toggle: pointControl('toggle') } : {}),
      ...(pointControl('previous') ? { previous: pointControl('previous') } : {}),
      ...(pointControl('next') ? { next: pointControl('next') } : {}),
      ...(barOf(controls.progress) ? { progress: barOf(controls.progress) } : {}),
      ...(pointControl('like') ? { like: pointControl('like') } : {}),
      ...(pointControl('dislike') ? { dislike: pointControl('dislike') } : {}),
      ...(pointControl('favorite') ? { favorite: pointControl('favorite') } : {}),
      ...(pointControl('shuffle') ? { shuffle: pointControl('shuffle') } : {}),
      ...(pointControl('repeat') ? { repeat: pointControl('repeat') } : {}),
    },
  };
}
