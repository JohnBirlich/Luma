import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { readWebProbe, webActionScript, webInspectScript } from '../electron/web-player.js';
import { WEB_SITE_CONFIG, WEB_SITES, webGuestUrl, webPlayerUrl } from '../src/shared/web-site.js';
import { MusicControl } from '../src/music-control/index.js';

const panels = {
  youtube: '<ytmusic-player-bar><div class="middle-controls"><b class="title">Song</b></div><div class="byline"><a>Artist</a></div><button id="play-pause-button" aria-label="Pause"></button><ytmusic-like-button-renderer><div id="button-shape-like"><button class="heart" aria-pressed="false"></button></div></ytmusic-like-button-renderer><button class="shuffle" aria-pressed="true"></button><button class="repeat" repeat-mode="ONE"></button></ytmusic-player-bar>',
  soundcloud: '<div class="playControls"><div class="playbackSoundBadge"><a class="playbackSoundBadge__titleLink">Song</a><a class="playbackSoundBadge__lightLink">Artist</a><button class="sc-button-like heart"></button></div><button class="playControl" title="Pause"></button><button class="shuffleControl m-shuffling"></button><button class="repeatControl m-one"></button></div>',
  apple: '<div class="web-chrome"><b class="web-chrome-playback-lcd__song-name">Song</b><div class="web-chrome-playback-lcd__sub-copy"><a>Artist</a></div><button class="playback-play__pause" aria-label="Pause"></button><button class="heart" data-testid="favorite-button" aria-label="Favorite"></button><button class="playback-play__shuffle" aria-pressed="true"></button><button class="playback-play__repeat" data-repeat="one"></button></div>',
};

test('separate origins and persistent profiles', () => {
  assert.equal(new Set(WEB_SITES.map(id => WEB_SITE_CONFIG[id].partition)).size, WEB_SITES.length);
  for (const id of WEB_SITES) {
    const config = WEB_SITE_CONFIG[id];
    assert.ok(webPlayerUrl(id, config.home));
    for (const auth of config.auth) assert.equal(webPlayerUrl(id, 'https://' + auth + '/'), undefined);
    for (const other of WEB_SITES) if (other !== id) assert.equal(webGuestUrl(id, WEB_SITE_CONFIG[other].home), undefined);
  }
});

for (const site of Object.keys(panels) as (keyof typeof panels)[]) {
  test(site + ' reads the player, scopes actions, refuses ambiguous hearts', () => {
    const { window } = new JSDOM(panels[site], { url: WEB_SITE_CONFIG[site].home, runScripts: 'outside-only' });
    try {
      window.HTMLElement.prototype.getBoundingClientRect = () => new window.DOMRect(10, 10, 20, 20);
      window.PointerEvent ??= window.MouseEvent as typeof window.PointerEvent;
      const run = (script: string) => window.eval('const __name = (fn) => fn; ' + script);
      const read = () => readWebProbe(run(webInspectScript(site)))!;
      const current = read();
      assert.equal(current.title, 'Song');
      assert.equal(current.artist, 'Artist');
      assert.equal(current.playing, true);
      assert.equal(current.liked, false);
      assert.equal(current.shuffle, true);
      assert.equal(current.repeat, 'one');
      const heart = window.document.querySelector('.heart')!;
      let clicks = 0;
      heart.addEventListener('click', () => { clicks++; heart.setAttribute('aria-pressed', 'true'); });
      assert.equal(run(webActionScript(site, 'like')), true);
      assert.equal(clicks, 1);
      assert.equal(read().liked, true);
      heart.after(heart.cloneNode(true));
      assert.equal(read().liked, undefined);
      assert.equal(run(webActionScript(site, 'like')), false);
      assert.equal(clicks, 1);
    } finally { window.close(); }
  });

  test(site + ' connects dynamic controls to MusicControl', () => {
    const music = new MusicControl({ web: { [site]: { site, controllable: () => true,
      command: async () => true, state: () => ({ phase: 'ready', host: '', signIn: false, back: false,
        track: { title: 'Song', artist: 'Artist', playing: true, repeat: 'one', shuffle: false, liked: false } }) } } });
    music.sync(Date.now(), false);
    assert.equal(music.stateOf(site)?.title, 'Song');
    for (const feature of ['like', 'repeat', 'shuffle'] as const) assert.equal(music.supports(site, feature), true);
    assert.equal(music.supports(site, 'dislike'), false);
  });
}
