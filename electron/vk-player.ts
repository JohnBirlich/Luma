import type { Repeat } from '../src/shared/queue.js';
import { VK_ARTWORK_HOST } from '../src/shared/vk-site.js';
import type { VkPlaybackAction } from '../src/shared/vk-site.js';

// Serialized into the guest's isolated world. Observe only rendered music controls
// and the standard Media Session. Never inspect VK internals, media URLs or login data.
function visibleMusicPlayer(action: VkPlaybackAction | 'seek' | null, ratio: number | null, artworkHost: string, gesture: 'click' | 'pointer' | 'trusted' = 'click', expectedLink?: string) {
  if (window.top !== window || location.protocol !== 'https:' || location.port
    || !['vk.ru', 'vk.com', 'm.vk.ru', 'm.vk.com', 'music.vk.ru', 'music.vk.com'].includes(location.hostname)
    || !/^\/(?:audio(?:-?\d+_\d+)?\/?|audios-?\d+\/?|music(?:\/.*)?)$/.test(location.pathname)) return;
  const header = '#page_header_cont, #page_header, #top_nav';
  const top = '#top_audio_player, #top_audio_layer_place, [class*="TopNavigation__player"]';
  const inline = '.audio_page_player2, .audio_page_player, #audio_page_player, [data-testid="audio-player"], [data-testid="music-player"], [data-testid="MusicPlayer"], [class*="AudioPagePlayer__root"], [class*="AudioPlayer__root"], [class*="MusicPlayer__root"]';
  const titleSelector = '.top_audio_player_title:not(.top_audio_player_title_out), .audio_page_player_title_song, .audio_page_player2_title, .audio_page_player_title, .audio_player__title, [class*="AudioInfo__title"], [class*="Player__title"], [data-testid="audio-player-title"], [data-testid="MusicPlayer_Title"]';
  const artistSelector = '.top_audio_player_performer, .audio_page_player_title_performer, .audio_page_player2_performer, .audio_page_player_performer, .audio_player__performer, [class*="AudioInfo__artist"], [class*="Player__artist"], [class*="Player__subtitle"], [data-testid="audio-player-artist"], [data-testid="MusicPlayer_Artist"]';
  const coverSelector = '.top_audio_player_cover, .audio_page_player_cover, .audio_page_player2_cover, .audio_page_player2_thumb, .audio_player__cover, .audio_row__cover, [class*="AudioInfo__cover"], [class*="Player__cover"], [class*="Player__artwork"], [data-testid="audio-player-cover"], [data-testid="MusicPlayer_Cover"]';
  const inlineMarker = 'data-luma-vk-inline-player', compactMarker = 'data-luma-vk-compact-player';
  const modernRow = '#page_body [class*="AudioCellCompositeRowsLayout__root"]';
  const trackRow = `._audio_row, .audio_row, [data-testid="audio-track"], ${modernRow}`;
  const laidOut = (el: Element) => {
    const { width, height } = el.getBoundingClientRect();
    return width > 0 && height > 0 && !el.closest('[hidden], [inert], [aria-hidden="true"]')
      && el.checkVisibility({ visibilityProperty: true });
  };
  const visible = (el: Element) => laidOut(el) && el.checkVisibility({ opacityProperty: true });
  // The compact header is hidden by Luma: it is either made inert or made transparent,
  // and both keep its controls readable for delegated presses.
  const hiddenChrome = (el: Element) => {
    const shell = el.closest(header);
    if (!shell) return false;
    const style = getComputedStyle(shell);
    return style.getPropertyValue('interactivity') === 'inert' || style.opacity === '0';
  };
  const readable = (el: Element) => visible(el) || (laidOut(el) && hiddenChrome(el));
  const actionable = (el: Element): el is HTMLElement => el instanceof HTMLElement
    && !el.matches('a:not([role="button"]), input, button[type="submit"], :disabled, .disabled') && !el.closest(`form, [aria-disabled="true"], ${trackRow}`) && readable(el);
  const signedOut = [...document.querySelectorAll(
    ':is(header,#page_header,#top_nav) a:is([href="/join"],[href^="/join?"],[href="https://vk.ru/join"],[href="https://vk.com/join"])',
  )].some(laidOut);
  if (signedOut) {
    document.documentElement.removeAttribute(inlineMarker);
    document.documentElement.removeAttribute(compactMarker);
    return action ? false : { signedOut };
  }

  const label = (node?: Element) => (node?.getAttribute('aria-label') || node?.getAttribute('title') || node?.getAttribute('data-tooltip') || '').trim();
  const pauseLabel = /^(?:пауза|приостановить(?: воспроизведение)?|pause(?: playback)?)$/i;
  const playLabel = /^(?:воспроизвести(?: трек| аудиозапись)?|продолжить|слушать|начать прослушивание|play(?: track)?|resume)$/i;
  const pauseIcon = 'svg:is([class*="vkuiIcon--pause_"],[class*="vkuiIcon--pause_outline_"])';
  const playIcon = 'svg:is([class*="vkuiIcon--play_20"],[class*="vkuiIcon--play_24"],[class*="vkuiIcon--play_28"],[class*="vkuiIcon--play_outline_"])';
  const toggle = ['.top_audio_player_play, .audio_page_player_play, .audio_page_player2_play, .audio_player_btn_play',
    new RegExp(`${playLabel.source}|${pauseLabel.source}`, 'i'), `${playIcon},${pauseIcon}`] as const;
  const previous = ['.top_audio_player_prev, .audio_page_player_prev, .audio_page_player2_prev, .audio_player_btn_prev',
    /^(?:предыдущ(?:ая аудиозапись|ий трек)|previous(?: track)?)$/i, 'svg:is([class*="vkuiIcon--skip_previous_"],[class*="vkuiIcon--skip_back_"])'] as const;
  const next = ['.top_audio_player_next, .audio_page_player_next, .audio_page_player2_next, .audio_player_btn_next',
    /^(?:следующ(?:ая аудиозапись|ий трек)|next(?: track)?)$/i, 'svg:is([class*="vkuiIcon--skip_next_"],[class*="vkuiIcon--skip_forward_"])'] as const;
  const buttons = 'button, [role="button"]';
  const pick = (scope: readonly Element[], selector: string, pattern: RegExp, icon?: string, onScreen = false) => {
    const usable = (el: Element): el is HTMLElement => actionable(el) && (!onScreen || visible(el));
    for (const root of scope) {
      const known = selector && [...root.querySelectorAll(selector)].find(usable);
      if (known) return known;
      for (const el of root.querySelectorAll(buttons)) {
        if (usable(el) && (pattern.test(label(el)) || !!(icon && el.querySelector(icon)))) return el;
      }
    }
  };
  // VK rebuilds its player and renames the switches between builds, so a control is
  // recognized by whatever that build exposes: an accessible label, a test id, a
  // style class or the icon it draws. Recognition is ranked, never guessed — the
  // rendered player wins over a look-alike elsewhere on the page.
  const shape = (node: Element) => {
    const parts = [label(node), node.getAttribute('data-testid') ?? '', [...node.classList].join(' ')];
    for (const child of [...node.children].slice(0, 6)) {
      parts.push(label(child), child.getAttribute('data-testid') ?? '', [...child.classList].join(' '));
      const nested = child.firstElementChild;
      if (nested && nested !== child) parts.push(label(nested), [...nested.classList].join(' '));
    }
    return { text: parts.join(' '), icons: [...node.querySelectorAll('svg')].slice(0, 4).map(svg => svg.getAttribute('class') ?? '').join(' ') };
  };
  const target = (node: Element) => {
    const control = node.closest<HTMLElement>(buttons);
    return control && actionable(control) && !control.closest(trackRow) ? control : undefined;
  };
  // Every labelled or icon-bearing control, probed once per call: the switches sit
  // beside the transport on one VK build and in a toolbar on another, and the same
  // control answers for several actions, so the page is walked a single time.
  const anything = `${buttons}, [aria-label], [title], [data-tooltip], [data-testid], [class*="huffle"], [class*="epeat"], [class*="ike"], [class*="Repeat"]`;
  let probes: { control: HTMLElement; text: string; icons: string }[] | undefined;
  const controlsOnPage = () => {
    if (probes) return probes;
    const list: { control: HTMLElement; text: string; icons: string }[] = [];
    const seen = new Set<HTMLElement>();
    // Cheapest signals first: a node without switch vocabulary, a marker or a switch
    // icon cannot answer for one, and skipping it avoids a layout read.
    const vocabulary = /huffle|epeat|ike|нрав|повтор|перемеш|favorit|library|избранн|коллекци|мою музыку/i;
    const switchIcon = /vkuiIcon--(?:shuffle|repeat|like|heart|thumbs_up|dislike|thumbs_down|thumb_down)(?:_(?:outline|filled|active))?_/i;
    const relevant = (node: Element) => vocabulary.test(`${label(node)} ${node.getAttribute('data-testid') ?? ''} ${[...node.classList].join(' ')}`)
      || [...node.querySelectorAll('svg')].slice(0, 6).some(svg => switchIcon.test(svg.getAttribute('class') ?? ''));
    const add = (node: Element) => {
      if (list.length >= 1_500 || !relevant(node)) return;
      const control = target(node);
      if (!control || seen.has(control)) return;
      seen.add(control);
      const { text, icons } = shape(control);
      list.push({ control, text, icons });
    };
    for (const root of roots) for (const node of root.querySelectorAll(anything)) add(node);
    for (const node of document.querySelectorAll(anything)) add(node);
    return probes = list;
  };
  const findControl = (pattern: RegExp, icons: RegExp, exclude?: RegExp) => {
    let best: { control: HTMLElement; rank: number; gap: number } | undefined;
    const anchor = transport.toggle?.getBoundingClientRect();
    for (const { control, text, icons: drawn } of controlsOnPage()) {
      if (exclude?.test(text) || !(pattern.test(text) || icons.test(drawn))) continue;
      const rect = control.getBoundingClientRect();
      const score = (visible(control) ? 0 : 2) + (roots.some(root => root.contains(control)) ? 0 : 1);
      const gap = anchor ? Math.hypot(rect.left - anchor.left, rect.top - anchor.top) : 0;
      if (!best || score < best.rank || (score === best.rank && gap < best.gap)) best = { control, rank: score, gap };
    }
    return best?.control;
  };

  const inPage = [...document.querySelectorAll(inline)]
    .filter(el => !el.closest(`${header}, ${top}`) && visible(el) && pick([el], ...toggle))
    .slice(0, 12);
  // VK's current shell can render a full-width player under an unlabelled wrapper.
  // Recognize it by adjacent transport controls *and* a distinct now-playing area,
  // not by finding play buttons on ordinary catalogue rows.
  if (!inPage.some(root => pick([root], ...toggle) && pick([root], ...next))) {
    const previousNodes = new Set<Element>(document.querySelectorAll(previous[0]));
    for (const icon of document.querySelectorAll(previous[2])) {
      const button = icon.closest(buttons);
      if (button) previousNodes.add(button);
    }
    for (const button of document.querySelectorAll('button[aria-label], [role="button"][aria-label], button[title]')) {
      if (previous[1].test(label(button))) previousNodes.add(button);
    }
    for (const button of [...previousNodes].slice(0, 16)) {
      if (!actionable(button) || button.closest(`${header}, ${top}`)) continue;
      for (let root = button.parentElement, depth = 0; root && depth < 8; root = root.parentElement, depth++) {
        if (root.matches('html, body, main, #page_layout, #page_body, #spa_layout_content')) break;
        const rect = root.getBoundingClientRect();
        if (rect.height > 300) break;
        if (rect.width < 140 || !visible(root) || !pick([root], ...toggle) || !pick([root], ...next)) continue;
        const identity = root.querySelector(`${titleSelector}, ${artistSelector}, ${coverSelector}`);
        const timeline = root.querySelector('input[type="range"], [role="slider"], [role="progressbar"]');
        if ((!identity || identity.closest(trackRow)) && (!timeline || timeline.closest(trackRow)
          || !root.querySelector('img, [style*="background-image"]'))) continue;
        if (!inPage.includes(root)) inPage.unshift(root);
        break;
      }
    }
  }
  const compact = [...document.querySelectorAll(top)].filter(readable).slice(0, 8);
  const roots = [...inPage, ...compact];
  const primary = inPage[0];
  if (!action) {
    // Test the actual play control, not merely a wrapper of positive size. Count
    // the compact bar's flow height when shown, so hiding it cannot move the
    // full player out of view and make the two headers alternate while scrolling.
    const button = primary && pick([primary], ...toggle);
    const compactButton = pick(compact, ...toggle);
    const outerHeader = compactButton?.closest('#page_header_cont, #top_nav') ?? compactButton?.closest('#page_header');
    const compactStyle = outerHeader && getComputedStyle(outerHeader);
    const rect = button?.getBoundingClientRect();
    let fixed = false;
    for (let node: Element | null | undefined = button; node && node !== document.body; node = node.parentElement) {
      if (getComputedStyle(node).position === 'fixed') { fixed = true; break; }
    }
    const stickyShift = outerHeader && compactStyle?.position === 'sticky' && !fixed
      && primary && (outerHeader.compareDocumentPosition(primary) & Node.DOCUMENT_POSITION_FOLLOWING)
      ? outerHeader.getBoundingClientRect().height + (Number.parseFloat(compactStyle.marginBottom) || 0) + (Number.parseFloat(compactStyle.marginTop) || 0) : 0;
    const x = rect && rect.left + rect.width / 2, y = rect && rect.top + rect.height / 2 - stickyShift;
    document.documentElement.toggleAttribute(compactMarker, !!compactButton);
    document.documentElement.toggleAttribute(inlineMarker, !!(rect && x !== undefined && y !== undefined
      && x > 0 && x < innerWidth && y > 0 && y < innerHeight));
  }
  const transport = { previous: pick(roots, ...previous), toggle: pick(roots, ...toggle), next: pick(roots, ...next) };
  // VK can render the mode switches in a toolbar beside the transport row. Grow
  // the scanned region around the play button, never past the page or a tall
  // catalogue block, so those siblings are reachable without guessing at markup.
  for (let node = transport.toggle?.parentElement, depth = 0; node && depth < 5; node = node.parentElement, depth++) {
    if (node.matches('html, body, main, #page_layout, #page_body, #spa_layout_content')) break;
    if (node.getBoundingClientRect().height > 260) break;
    if (!roots.includes(node)) roots.push(node);
  }
  // The switches sit beside the transport on one build and in a toolbar on another,
  // so each is matched by any of its marker, label or icon, and the closest one to
  // the play button wins. “Не нравится” is never allowed to answer for “Нравится”.
  const dislikedLabel = /(?:не нрав|не понрав|не рекоменд|дизлайк|dislike|\bhate\b)/i;
  // VK draws some switches as plain divs, so a class or test id is a better handle than
  // a button wrapper: the site's own marker answers first, the label and icon after it.
  const likeSelectors = '.top_audio_player_like, .audio_page_player_like, .audio_page_player2_like, .audio_player_btn_like,'
    + ' [data-testid="audio-player-like"], [data-testid="MusicPlayer_Like"], [data-testid="music-player-like"],'
    + ' [class*="Player__like"], [class*="AudioInfo__like"], [class*="player__like"], [class*="_like_button"]';
  const dislikeSelectors = '[data-testid="music-player-dislike"], [class*="AudioInfo__dislike"], .top_audio_player_dislike, .audio_page_player_dislike, .audio_page_player2_dislike,'
    + ' [data-testid="audio-player-dislike"], [data-testid="MusicPlayer_Dislike"], [class*="Player__dislike"], [class*="player__dislike"]';
  const likeIcon = /vkuiIcon--(?:like|heart|thumbs_up)(?:_(?:outline|filled|active))?_/i;
  const likeWord = /(?:нравится|понрав|\blike\b|favorite|love)/i;
  // `pick` accepts a selector for the icon, so the same glyphs are addressed by class.
  const likeIconSelector = 'svg[class*="vkuiIcon--like"], svg[class*="vkuiIcon--heart"], svg[class*="vkuiIcon--thumbs_up"]';
  const dislikeIconSelector = 'svg[class*="vkuiIcon--dislike"], svg[class*="vkuiIcon--thumbs_down"], svg[class*="vkuiIcon--thumb_down"]';
  const queueControl = (selector: string, label: RegExp, icon: string) => {
    const visibleRoots = roots.filter(root => visible(root) && !root.closest(header));
    const local = pick(visibleRoots, selector, label, icon, true);
    // The site may put the stable class on a span inside a stateful button.
    const buttonFor = (el?: HTMLElement) => el && (target(el) ?? el);
    if (local) return buttonFor(local);
    // A compact duplicate is useful when it is the only control, but do not
    // prefer it to a visible toolbar alongside the full transport.
    return buttonFor(pick(roots, selector, label, icon));
  };
  const controls = {
    ...transport,
    shuffle: queueControl('.top_audio_player_shuffle, .audio_page_player_shuffle, .audio_page_player2_shuffle, [data-testid="audio-player-shuffle"], [class*="Player__shuffle"], [class*="player__shuffle"]',
      /(?:перемеш|вперемешк|в случайном порядке|случайный порядок|слушать по порядку|shuffle)/i, 'svg[class*="vkuiIcon--shuffle"]'),
    repeat: queueControl('.top_audio_player_repeat, .audio_page_player_repeat, .audio_page_player2_repeat, [data-testid="audio-player-repeat"], [class*="Player__repeat"], [class*="player__repeat"]',
      /(?:повтор|зацикл|repeat)/i, 'svg[class*="vkuiIcon--repeat"]'),
    like: queueControl(likeSelectors, likeWord, likeIconSelector)
      || findControl(likeWord, likeIcon, dislikedLabel),
    dislike: queueControl(dislikeSelectors, dislikedLabel, dislikeIconSelector)
      || findControl(dislikedLabel, /vkuiIcon--(?:dislike|thumbs_down|thumb_down)(?:_(?:outline|filled|active))?_/i),
    favorite: pick(roots, '.audio_page_player2_add, .top_audio_player_add, .audio_page_player_add, [data-testid="audio-player-library"], [data-testid*="library" i], [class*="Player__add"], [class*="player__add"]',
      /^(?:(?:добавить|удалить) аудиозапись|добавить в (?:мою (?:музыку|коллекцию)|аудиозаписи)|удалить из (?:моей музыки|моей коллекции|аудиозаписей)|add to (?:my music|library)|remove from (?:my music|library))$/i),
    mute: pick(roots, '', /^(?:(?:выключить|включить) звук|mute|unmute)$/i),
  };
  const media = navigator.mediaSession;
  const playing = media?.playbackState === 'playing' || (media?.playbackState !== 'paused' && (
    pauseLabel.test(label(controls.toggle)) || !!controls.toggle?.querySelector(pauseIcon)
    || controls.toggle?.matches('.playing, .audio_player_btn_playing, .audio_page_player_playing') === true
    || roots.some(root => root.matches('.top_audio_player_playing, .audio_page_player_playing, ._audio_page_player_playing'))));
  const range = (pattern: RegExp, known: string) => {
    for (const root of roots) {
      for (const input of root.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
        if (!input.matches(':disabled') && !input.closest('form, [aria-disabled="true"]') && readable(input) && (input.matches(known) || pattern.test(label(input)))) {
          const min = input.min ? Number(input.min) : 0, max = input.max ? Number(input.max) : 100;
          if (Number.isFinite(min) && Number.isFinite(max) && max > min && Number.isFinite(input.valueAsNumber)) return { input, min, max };
        }
      }
    }
  };
  const volume = range(/^(?:громкость|volume)$/i, '[data-testid="audio-player-volume"], [data-testid="MusicPlayer_Volume"]');
  const seek = range(/^(?:позиция воспроизведения \(сек\.?\)|playback position \(seconds\))$/i, 'input[data-unit="seconds"][data-testid="audio-player-progress"]');
  const timeline = seek && seek.min === 0 && seek.max <= 86_400 ? { position: seek.input.valueAsNumber, duration: seek.max, seek: true } : undefined;
  const active = (node: HTMLElement) => ['aria-pressed', 'aria-checked'].some(name => node.getAttribute(name) === 'true')
    || /^(?:on|active|true)$/i.test(node.getAttribute('data-state') ?? '')
    || [...node.classList].some(name => /^(?:active|on|enabled|(?:top_audio|audio_page)_player(?:2)?_(?:repeat|shuffle|add)_(?:on|active))$|__[a-z]+--(?:on|active)(?:--|$)/i.test(name));
  // VK switches a mode by swapping a filled icon for an outlined one and by
  // relabelling the button to describe what it will do next, so a pressed state is
  // read from any of those signals instead of from the legacy classes alone.
  const filled = (node: HTMLElement, icon: string) => {
    for (const name of ['aria-pressed', 'aria-checked']) {
      const value = node.getAttribute(name);
      if (value === 'true') return true;
      if (value === 'false') return false;
    }
    const drawn = [...node.querySelectorAll('svg')].map(svg => svg.getAttribute('class') ?? '').join(' ');
    // The same feedback mark ships as a heart, a thumb or a like glyph depending on
    // the VK build; all of them are read the same way.
    const kind = icon === 'dislike' ? '(?:dislike|thumbs_down|thumb_down)' : icon === 'like' ? '(?:like|heart|thumbs_up)' : icon;
    if (new RegExp(`vkuiIcon--${kind}(?:_(?:outline|filled|active))?_`, 'i').test(drawn)) return !/outline/i.test(drawn);
    if (node.getAttribute('data-state') === 'on' || node.getAttribute('data-active') === 'true') return true;
    if (active(node)) return true;
    return /(?:выключить|отключить|убрать|disable|remove)/i.test(label(node));
  };
  // Read actual state from the active player control, including VKUI renders
  // where the state, tooltip and glyph live on different descendants.
  const modeNodes = (node: HTMLElement) => [node, ...[...node.querySelectorAll(
    '[aria-pressed], [aria-checked], [data-state], [data-active], [data-repeat], [data-mode], [aria-label], [title], [data-tooltip], [data-tooltip-content], svg, use, span',
  )].slice(0, 20)];
  const modeLabels = (nodes: Element[]) => [...new Set(nodes.flatMap(el => {
    const referenced = (el.getAttribute('aria-labelledby') ?? '').trim().split(/\s+/u)
      .map(id => document.getElementById(id)?.textContent ?? '').join(' ');
    return [referenced, ...['aria-label', 'title', 'data-tooltip', 'data-tooltip-content'].map(name => el.getAttribute(name) ?? '')]
      .map(value => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()).filter(Boolean);
  }))];
  const agree = <T>(states: readonly (T | undefined)[]): T | undefined => {
    const known = [...new Set(states.filter((state): state is T => state !== undefined))];
    return known.length === 1 ? known[0] : undefined;
  };
  const rgbColor = (value: string) => {
    const text = value.trim().toLowerCase();
    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/u.exec(text)?.[1];
    if (hex) {
      const expanded = hex.length <= 4 ? [...hex].map(n => n + n).join('') : hex;
      const alpha = expanded.length === 8 ? parseInt(expanded.slice(6), 16) : 255;
      return alpha ? expanded.slice(0, 6) + alpha.toString(16).padStart(2, '0') : undefined;
    }
    const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*(\d+(?:\.\d+)?|\.\d+)(%)?)?\s*\)$/u.exec(text);
    if (!rgb) return;
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1);
    const channels = rgb.slice(1, 4).map(Number);
    if (alpha > 0 && alpha <= 1 && channels.every(n => n <= 255))
      return [...channels, Math.round(alpha * 255)].map(n => n.toString(16).padStart(2, '0')).join('');
  };
  const themedQueueGlyph = (node: HTMLElement, icon: 'shuffle' | 'repeat') => {
    // A decorative SVG typically has aria-hidden="true" inside an accessible
    // button. It still paints. Check the button for accessibility, the glyph
    // only for actual rendering (including hidden duplicates in the same button).
    const glyphs = [...node.querySelectorAll('svg')].slice(0, 4).filter(svg => {
      const box = svg.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && !svg.closest('[hidden]')
        && svg.checkVisibility({ visibilityProperty: true, opacityProperty: !hiddenChrome(node) });
    });
    const named = glyphs.filter(svg => new RegExp(`(?:^|[#_-])${icon}(?:[_-]|$)`, 'i')
      .test([svg.getAttribute('class'), ...[...svg.querySelectorAll('use')].slice(0, 4).map(child => child.getAttribute('href') ?? child.getAttribute('xlink:href'))].join(' ')));
    const glyph = named.length === 1 ? named[0] : !named.length && glyphs.length === 1 ? glyphs[0] : undefined;
    if (!glyph) return;
    const styles = getComputedStyle(glyph);
    const vars = [styles, getComputedStyle(node), getComputedStyle(document.documentElement)];
    const colors = (names: readonly string[]) => new Set(names.flatMap(name => {
      // The public VKUI desktop palette gives the same icon a different paint
      // when hovered or pressed; a play command must read back under the mouse too.
      return ['', '--hover', '--active'].flatMap(suffix => {
        for (const style of vars) {
          const selected = style.getPropertyValue(name + suffix).trim();
          if (!selected) continue;
          const color = rgbColor(selected);
          return color ? [color] : [];
        }
        return [];
      });
    }));
    // Legacy desktop values are defined in VKCOM/Appearance scheme_web.json.
    const accented = colors(['--vkui--color_icon_accent', '--vkui--color_icon_accent_themed', '--vkui--color_icon_accent_on_dark',
      '--icon_accent', '--accent', '--dynamic_blue']);
    const neutral = colors(['--vkui--color_icon_secondary', '--vkui--color_icon_tertiary', '--vkui--color_icon_medium',
      '--vkui--color_icon_secondary_alpha', '--vkui--color_icon_tertiary_alpha', '--vkui--color_icon_medium_alpha',
      '--icon_secondary', '--icon_tertiary', '--icon_medium', '--icon_outline_medium', '--icon_outline_secondary',
      '--icon_secondary_alpha', '--icon_tertiary_alpha', '--icon_medium_alpha', '--dynamic_gray']);
    // Match the site's own accent palette, never assume that anything blue is on.
    // An unrecognized inactive color must not hide a matching known accent.
    if (!accented.size && !neutral.size) return;
    const shapeColors = [...glyph.querySelectorAll('path, use, circle, line, polygon, polyline, rect')].slice(0, 12).flatMap(shape => {
      const paint = getComputedStyle(shape);
      if (paint.display === 'none' || paint.visibility === 'hidden' || paint.opacity === '0') return [];
      // SVG sprite icons may have the actual currentColor fill on a local symbol
      // while computed fill on <use> is merely the default black. Prove that the
      // referenced glyph consumes currentColor before treating it as visible paint.
      const href = shape.matches('use') && (shape.getAttribute('href') || shape.getAttribute('xlink:href'));
      const symbol = href && /^#[a-zA-Z0-9_-]+$/.test(href) ? document.getElementById(href.slice(1)) : null;
      const spriteColor = symbol?.matches('symbol') && (
        symbol.matches('[fill="currentColor" i], [stroke="currentColor" i]') ||
        symbol.querySelector('[fill="currentColor" i], [stroke="currentColor" i]')
      ) ? rgbColor(paint.color || styles.color) : undefined;
      return [...(spriteColor ? [spriteColor] : []), ...['fill', 'stroke'].flatMap(prop => {
        if (paint.getPropertyValue(prop + '-opacity') === '0') return [];
        const token = paint.getPropertyValue(prop) || shape.getAttribute(prop) || styles.getPropertyValue(prop) || glyph.getAttribute(prop) || '';
        if (!token || token === 'none') return [];
        const color = rgbColor(token.toLowerCase() === 'currentcolor' ? paint.color || styles.color : token);
        return color ? [color] : [];
      })];
    });
    const paints = shapeColors.length ? shapeColors : [rgbColor(styles.color)];
    if (paints.some(color => color && accented.has(color) && neutral.has(color))) return null;
    const readings = paints.flatMap(color => color && accented.has(color) ? [true] : color && neutral.has(color) ? [false] : []);
    return agree(readings) ?? null;
  };
  const queueSwitch = (node: HTMLElement, icon: 'shuffle' | 'repeat') => {
    const nodes = modeNodes(node);
    const explicit = nodes.flatMap(el => ['aria-pressed', 'aria-checked', 'data-state', 'data-active'].map(name => {
      const value = el.getAttribute(name)?.toLowerCase();
      return /^(?:true|on|active|checked)$/.test(value ?? '') ? true
        : /^(?:false|off|inactive|unchecked)$/.test(value ?? '') ? false : undefined;
    })).filter(value => value !== undefined);
    if (explicit.length) return agree(explicit);
    const classic = icon === 'shuffle'
      ? '.audio_page_player_shuffle, .audio_page_player2_shuffle, .top_audio_player_shuffle'
      : '.audio_page_player_repeat, .audio_page_player2_repeat, .top_audio_player_repeat';
    if (node.matches(classic) && node.matches('.audio_page_player_btn_enabled, .top_audio_player_btn_enabled')) return true;
    const stateClasses = nodes.flatMap(el => [...el.classList]);
    const isModeClass = new RegExp(`^${icon}$|(?:^|[_-])${icon}(?:[_-]|$)`, 'i');
    const on = (name: string) => /^(?:active|on|enabled|selected)$/i.test(name)
      || /^(?:Audio|Music)?Player(?:Control|Button|Action)*__(?:active|selected)(?:__|$)/i.test(name)
      || (isModeClass.test(name) && /(?:[_-])(?:on|active|enabled|selected)(?:[_-]|$)/i.test(name) && !/(?:[_-])(?:off|inactive|disabled)(?:[_-]|$)/i.test(name));
    const off = (name: string) => /^(?:inactive|off)$/i.test(name)
      || (isModeClass.test(name) && /(?:[_-])(?:off|inactive)(?:[_-]|$)/i.test(name));
    const classes = stateClasses.flatMap(name => on(name) ? [true] : off(name) ? [false] : []);
    if (classes.length) return agree(classes);
    const painted = themedQueueGlyph(node, icon);
    if (painted !== undefined) return painted ?? undefined;
    const drawn = nodes.filter(el => el.matches('svg, use'))
      .map(el => [el.getAttribute('class'), el.getAttribute('href'), el.getAttribute('xlink:href')].filter(Boolean).join(' ')).join(' ');
    if (new RegExp(`vkuiIcon--${icon}_(?:filled|active)_`, 'i').test(drawn)) return true;
    // VK reuses the outline glyph while the switch is on. Its shape alone
    // cannot establish "off".
    return agree(modeLabels(nodes).map(value => {
      if (icon === 'shuffle' && /(?:по порядку|disable shuffle|turn off shuffle|выключить перемеш|отключить перемеш)/i.test(value)) return true;
      if (icon === 'repeat' && /(?:без повтора|не повторять|disable repeat|turn off repeat|выключить повтор|отключить повтор)/i.test(value)) return true;
      if (icon === 'shuffle' && /^(?:(?:слушать|играть|воспроизводить) (?:вперемешку|в случайном порядке)|enable shuffle|turn on shuffle|включить перемешивание)$/i.test(value)) return false;
      if (icon === 'repeat' && /^(?:повторять|повторять все треки|enable repeat|turn on repeat|включить повтор)$/i.test(value)) return false;
      return undefined;
    }));
  };
  const repeatMode = (): Repeat | undefined => {
    const node = controls.repeat;
    if (!node) return;
    const nodes = modeNodes(node);
    const explicit = nodes.flatMap(el => [el.getAttribute('data-repeat'), el.getAttribute('data-mode')])
      .filter((mode): mode is Repeat => mode === 'all' || mode === 'one' || mode === 'off');
    if (explicit.length) return agree(explicit);
    // Exact glyph/entity for one track is stronger than the generic button
    // tooltip or pressed state reused for both queue/track repeat.
    if (nodes.some(el => [...el.classList, el.getAttribute('href'), el.getAttribute('xlink:href')]
      .some(value => /(?:^|[#_-])repeat[_-](?:one|1)(?:[_-]|$)/i.test(value ?? '')))) return 'one';
    const named = modeLabels(nodes).flatMap((value): Repeat[] => {
      if (/^(?:enable|turn on|включить)\s+(?:repeat one|повтор одного)/i.test(value)) return ['all'];
      if (/^(?:повтор\s*:\s*(?:один|одного|трек)|repeat one(?: track)?|выключить повтор (?:одного трека|трека))$/i.test(value)) return ['one'];
      if (/^(?:повтор\s*:?\s*(?:всех(?: треков)?|очереди|списка воспроизведения)|repeat all)$/i.test(value)) return ['all'];
      if (/^(?:повтор выключен|repeat off)$/i.test(value)) return ['off'];
      return [];
    });
    if (named.length) return agree(named);
    const on = queueSwitch(node, 'repeat');
    return on === undefined ? undefined : on ? 'all' : 'off';
  };
  const text = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)].find(readable)?.innerText.trim().slice(0, 256) || '';
  const key = (s = '') => s.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
  const recording = (a: HTMLAnchorElement) => {
    if (!['https://vk.ru', 'https://vk.com'].includes(a.origin) || a.username || a.password) return;
    const id = /^\/(?:audio|music\/track\/)(-?[1-9]\d{0,14}_[1-9]\d{0,14})\/?$/.exec(a.pathname)?.[1];
    return id && `https://vk.ru/audio${id}`;
  };
  const trackAnchors = (root: Element) => [...root.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(a => recording(a));
  const directLinks = (root: Element) => {
    const found = trackAnchors(root).filter(link => readable(link) &&
      (root.matches(trackRow) ? link.closest(trackRow) === root : !link.closest(trackRow) && !!link.closest(titleSelector))).map(recording);
    for (const attr of ['data-full-id', 'data-track-id', 'data-audio-id']) {
      const id = root.getAttribute(attr);
      if (id && /^-?[1-9]\d{0,14}_[1-9]\d{0,14}$/.test(id)) found.push('https://vk.ru/audio' + id);
    }
    return found.filter(Boolean);
  };
  const names = (root: Element) => {
    let title = text(root, titleSelector), artist = text(root, artistSelector);
    // Only accept the text of a direct track link as an unlabelled player title.
    if (!title) title = trackAnchors(root).find(readable)?.innerText.trim().slice(0, 256) ?? '';
    if (!artist) {
      const combined = /^(.+?)\s+[–—]\s+(.+)$/.exec(title);
      if (combined) [, artist, title] = combined;
    }
    return { root, title, artist };
  };
  const metadata = media?.metadata;
  const picked = roots.map(names).filter(source => !!source.title);
  const primaryNames = picked.find(source => source.root === primary && source.artist);
  const title = primaryNames?.title || metadata?.title?.trim().slice(0, 256) || picked[0]?.title || '';
  const artist = primaryNames?.artist || metadata?.artist?.trim().slice(0, 256) || picked.find(source => key(source.title) === key(title))?.artist || '';
  const matches = (source: { title: string; artist: string }) => title && key(source.title) === key(title)
    && (!artist || !source.artist || key(source.artist) === key(artist));
  const rows = [...document.querySelectorAll('._audio_row_playing, .audio_row_playing, [data-testid="audio-track"][data-playing="true"]')].filter(visible).slice(0, 6);
  const relevant = [...picked.filter(matches).map(({ root }) => root), ...rows.filter(row => matches({
    title: text(row, '.audio_row__title_inner, .audio_row__title, [data-testid="audio-track-title"]'),
    artist: text(row, '.audio_row__performers, [data-testid="audio-track-artist"]'),
  }))];
  const exactLinks = new Set(relevant.filter(root => inPage.includes(root) || compact.includes(root) || rows.includes(root)).flatMap(directLinks));
  const playerLink = exactLinks.size === 1 ? [...exactLinks][0] : undefined;
  // A newer VK catalogue can have the only rendered copy of the active cover.
  // Look at bounded, identifiable music rows, and require either a matching
  // track link or one unambiguous match for the current title and artist.
  const rendered = [];
  if (title && (artist || playerLink)) {
    const wantedTitle = key(title), wantedArtist = key(artist);
    for (const row of [...document.querySelectorAll(modernRow)].slice(0, 180)) {
      const anchors = trackAnchors(row);
      if (anchors.length !== 1 || key(anchors[0].textContent ?? '') !== wantedTitle) continue;
      const href = recording(anchors[0]);
      if (playerLink ? href !== playerLink : key([...row.querySelectorAll('a[href^="/artist/"]')].map(a => a.textContent?.trim()).filter(Boolean).join(', ')) !== wantedArtist) continue;
      if (!visible(row) || !visible(anchors[0])) continue;
      const image = [...row.querySelectorAll('img')].find(visible);
      if (image) rendered.push({ href, image, active: !!row.querySelector(`${pauseIcon}, [aria-label="Пауза"], [aria-label="Pause"]`) });
    }
  }
  const playingRows = rendered.filter(row => row.active);
  const matching = playingRows.length ? playingRows : rendered;
  const row = matching[0] && matching.every(other => other.href === matching[0].href) ? matching[0] : undefined;
  // An ordinary catalogue row matched only by labels is useful for artwork, never as a recording ID.
  const exact = new Set([...exactLinks, ...playingRows.map(row => row.href).filter(Boolean)]);
  const link = exact.size === 1 ? [...exact][0] : undefined;
  if (action) {
    if (action === 'volume' || action === 'seek') {
      const slider = action === 'volume' ? volume : timeline && seek;
      if (!slider || typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio < 0 || ratio > 1) return false;
      if (action === 'seek' && gesture === 'trusted') {
        const box = slider.input.getBoundingClientRect();
        if (box.width < 8 || box.height <= 0) return false;
        const x = box.left + 4 + ratio * (box.width - 8), y = box.top + box.height / 2;
        return document.elementFromPoint(x, y) === slider.input ? { point: { x, y } } : false;
      }
      const value = slider.min + ratio * (slider.max - slider.min);
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'valueAsNumber')?.set;
      if (!set) return false;
      set.call(slider.input, value);
      slider.input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      slider.input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    // Some VK builds attach React handlers to pointer events only, so a plain
    // click() can be swallowed. The caller retries with a full gesture.
    const press = (control: HTMLElement) => {
      if (gesture === 'pointer') {
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
          const Event = type.startsWith('pointer') ? PointerEvent : MouseEvent;
          control.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons: 1 }));
        }
      }
      control.click();
    };
    if (action === 'pause') {
      if (playing && controls.toggle) { press(controls.toggle); return true; }
      return media?.playbackState === 'paused' || playLabel.test(label(controls.toggle));
    }
    if (action === 'repeat' && repeatMode() === undefined) return false;
    if (action === 'shuffle' && (!controls.shuffle || queueSwitch(controls.shuffle, 'shuffle') === undefined)) return false;
    let control = controls[action];
    if (expectedLink) {
      if (action !== 'toggle' || (link === expectedLink && playing)) return false;
      if (link !== expectedLink || !control) {
        // Direct recording pages can render a catalogue row while the global
        // transport still refers to another song. Only use a unique exact row.
        const candidates = [...document.querySelectorAll(trackRow)].slice(0, 300).flatMap(root => {
          if (!visible(root)) return [];
          const ids = new Set(directLinks(root));
          if (ids.size !== 1 || !ids.has(expectedLink)) return [];
          return [...root.querySelectorAll<HTMLElement>(buttons)].filter(button =>
            button.closest(trackRow) === root && !button.matches(':disabled, .disabled, button[type="submit"]')
            && !button.closest('form, [aria-disabled="true"]') && visible(button)
            && playLabel.test(label(button)));
        });
        control = candidates.length === 1 ? candidates[0] : undefined;
      }
    }
    if (!control) return false;
    // A real input event is the only gesture the page cannot tell from a person's
    // click, so the host replays one at this point instead of synthesizing it here.
    if (gesture === 'trusted') {
      control.scrollIntoView({ block: 'center', inline: 'center' });
      const { left, top, width, height } = control.getBoundingClientRect();
      const x = Math.round(left + width / 2), y = Math.round(top + height / 2);
      const underPointer = document.elementFromPoint(x, y);
      return x > 0 && y > 0 && x < innerWidth && y < innerHeight &&
        ((action !== 'shuffle' && action !== 'repeat' && !expectedLink) ||
          (!!underPointer && control.contains(underPointer))) ? { point: { x, y } } : false;
    }
    press(control);
    return true;
  }

  const artwork: string[] = [];
  const artworkSizes: number[] = [];
  const host = new RegExp(artworkHost);
  const isCdn = (src: string) => {
    const url = src.length <= 2_048 && URL.parse(src);
    return !!url && url.protocol === 'https:' && !url.username && !url.password && !url.port && host.test(url.hostname);
  };
  const push = (src: string, pixels = 0) => {
    if (!isCdn(src)) return;
    const index = artwork.indexOf(src);
    if (index >= 0) artworkSizes[index] = Math.max(artworkSizes[index], pixels);
    else if (artwork.length < 12) { artwork.push(src); artworkSizes.push(pixels); }
  };
  if (metadata && matches(metadata)) {
    const size = (sizes = '') => Math.max(0, ...[...sizes.slice(0, 120).matchAll(/\b(\d{1,4})x(\d{1,4})\b/g)]
      .map((match) => Math.min(Number(match[1]), Number(match[2]))));
    const images = metadata.artwork.slice(0, 12).map((image) => ({ src: image.src, pixels: size(image.sizes) }));
    for (const image of images.sort((a, b) => b.pixels - a.pixels)) {
      if (artwork.length < 4) push(image.src, image.pixels);
    }
  }
  const sources = (cover: Element) => {
    const img = cover instanceof HTMLImageElement ? cover : cover.querySelector('img');
    const background = getComputedStyle(cover).backgroundImage;
    const renditions = img && readable(img) ? (img.getAttribute('srcset') ?? '').split(',')
      .map(entry => entry.trim().split(/\s+/))
      .sort((a, b) => (Number.parseFloat(b[1]) || 0) - (Number.parseFloat(a[1]) || 0))
      .map(([src, descriptor = '']) => ({ src, pixels: /^\d{1,4}w$/u.test(descriptor) ? Number.parseInt(descriptor, 10) : 0 })) : [];
    if (img && readable(img)) renditions.push({ src: img.currentSrc || img.src, pixels: 0 });
    for (const match of background.matchAll(/url\(["']?(https:\/\/[^"'()\s]+)["']?\)/g)) {
      renditions.push({ src: match[1], pixels: 0 });
    }
    return renditions.filter(({ src }) => isCdn(src));
  };
  for (const root of relevant) {
    for (const cover of [...root.querySelectorAll(coverSelector)].filter(readable).slice(0, 8)) sources(cover).forEach(({ src, pixels }) => push(src, pixels));
  }
  // An unmarked thumbnail is usable only in the recognized full transport, and
  // only if it is unambiguous. Never scan the catalogue for arbitrary covers.
  if (primary && (!picked.some(({ root }) => root === primary) || relevant.includes(primary)) && title) {
    const images = [...primary.querySelectorAll('img, [style*="background-image"]')].filter(el => visible(el) && !el.closest('[class*="Avatar"], [class*="avatar"]')).slice(0, 12);
    const sourcesSeen = images.flatMap(sources);
    const covers = new Set(sourcesSeen.map(({ src }) => src));
    if (covers.size === 1) sourcesSeen.forEach(({ src, pixels }) => push(src, pixels));
  }
  if (row) sources(row.image).forEach(({ src, pixels }) => push(src, pixels));
  return { title, artist, link, playing, previous: !!controls.previous, toggle: !!controls.toggle, next: !!controls.next, timeline,
    hasShuffle: !!controls.shuffle, hasRepeat: !!controls.repeat,
    shuffle: controls.shuffle && queueSwitch(controls.shuffle, 'shuffle'), repeat: repeatMode(),
    favorite: controls.favorite && (active(controls.favorite) || /^(?:удалить|remove) /i.test(label(controls.favorite)) || !!controls.favorite.querySelector('svg[class*="vkuiIcon--done_"]')),
    liked: controls.like && filled(controls.like, 'like'), disliked: controls.dislike && filled(controls.dislike, 'dislike'),
    volume: volume && (volume.input.valueAsNumber - volume.min) / (volume.max - volume.min), canMute: !!controls.mute, artwork, artworkSizes };
}

export const inspectVkPlayer = (action: VkPlaybackAction | 'seek' | null = null, ratio?: number, gesture: 'click' | 'pointer' | 'trusted' = 'click', expectedLink?: string) =>
  `(${visibleMusicPlayer.toString()})(...${JSON.stringify([action, ratio ?? null, VK_ARTWORK_HOST.source, gesture, expectedLink ?? null])})`;

// Serialized into the guest's isolated world. Only the visible name of the signed-in
// profile is read, from the blocks VK itself renders, so the statistics screen can show
// who is connected. Nothing else about the account is touched.
function profileName() {
  if (window.top !== window || location.protocol !== 'https:' || location.port) return '';
  if (!/(?:^|\.)vk\.(?:ru|com)$/.test(location.hostname)) return '';
  const generic = /^(?:профиль|моя страница|profile|my page|меню|menu|настройки|settings|фото|photos?|назад|back|выйти|log ?out|войти|log ?in)$/i;
  const clean = (value: string) => value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  const selectors = [
    '#l_pr .l_pr_row_name', '#l_pr .l_pr_row > span', '#l_pr a[href^="/"] span',
    '#top_profile_link .top_profile_name', '#l_pr a[href^="/"]', '#top_profile_link',
    '[class*="ProfileCard"] :is(h1, h2, [class*="Name"])',
    '[class*="LeftMenu"] [class*="Profile"] [class*="Name"]',
    '[class*="ProfileMenu"] [class*="Name"]', '[class*="AccountMenu"] :is([class*="Name"], [class*="Title"])',
  ];
  for (const selector of selectors) {
    for (const node of [...document.querySelectorAll(selector)].slice(0, 4)) {
      const text = clean(node.getAttribute('aria-label') || node.textContent || '');
      // A display name is short prose, not a menu label and not an identifier.
      if (!text || text.length > 60 || generic.test(text) || /\d{4,}/.test(text)) continue;
      if (text.split(' ').length > 4) continue;
      return text;
    }
  }
  return '';
}

export const inspectVkProfile = () => `(${profileName.toString()})()`;
