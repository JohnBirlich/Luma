// Use the production renderer, preload and IPC path, replacing only the native session boundary.
import assert from 'node:assert/strict';
import { EdgeMedia } from '../dist-electron/electron/edge-media.js';

export async function assertSpotifySourcePicker({ click, run, waitFor, opened, spotifyGuest, yandexGuest }) {
  const request = EdgeMedia.prototype.request;
  const calls = [];
  let available = false, bound = false, status = 'paused';
  const revision = 7, artRevision = -1;
  EdgeMedia.prototype.request = async function (command, expected, art, target) {
    calls.push({ command, expected, art, target });
    let result = 'none';
    if (command !== 'read') {
      if (!available || expected !== revision) result = 'rejected';
      else if (command === 'bind') { bound = true; }
      else if (command === 'unbind') { bound = false; }
      else if (bound && (command === 'play' || command === 'pause')) {
        status = command === 'play' ? 'playing' : 'paused'; result = 'confirmed';
      } else result = 'rejected';
    }
    return { available, ambiguous: false, bound, revision, artRevision, result,
      title: available ? 'Browser Fixture Track' : '', artist: available ? 'Browser Fixture Artist' : '',
      duration: available ? 180 : 0, position: available ? 12 : 0, status: available ? status : 'unknown',
      play: bound && status === 'paused', pause: bound && status === 'playing', previous: false, next: false, seek: false };
  };
  const picker = '.spotify-source-picker', select = picker + ' .edge-media-actions button';
  const count = (name) => calls.filter(({ command }) => command === name).length;
  try {
    await click('[data-home-tab="spotify"]');
    await waitFor('Windows Spotify picker obtains an empty first media snapshot', () => count('read') > 0
      && run(`!!document.querySelector('${select}:disabled') && !document.querySelector('.home-page .web-site')`));
    assert.deepEqual([calls[0].command, calls[0].expected, calls[0].art], ['read', -1, -1]);
    assert.ok(!spotifyGuest(), 'browsing Spotify must not open an embedded WebContents');
    assert.equal(await yandexGuest('navigator.mediaSession.playbackState'), 'playing', 'browsing alone does not interrupt Yandex');
    const before = opened.length;
    await click(picker + ' > button');
    await waitFor('the explicit Spotify button opens the official site in Edge', () => opened.length > before);
    assert.deepEqual(opened.splice(before), ['microsoft-edge:https://open.spotify.com/']);
    available = true;
    await waitFor('a detected Windows track is shown but not selected', () => run(`
      document.querySelector('${picker} .edge-media-track strong')?.textContent === 'Browser Fixture Track' &&
      !!document.querySelector('${select}:enabled')`));
    assert.equal(count('bind'), 0);
    await click(select);
    await waitFor('explicit selection binds once and pauses the previous service', async () => bound && count('bind') === 1
      && await yandexGuest('navigator.mediaSession.playbackState') === 'paused');
    await click('[data-home-tab="home"]');
    await waitFor('the same browser track reaches Now Playing and the bottom player', () => run(`
      document.querySelector('.home-now .hero h2')?.textContent === 'Browser Fixture Track' &&
      document.querySelector('.player-bar .playing-mini')?.textContent.includes('Browser Fixture Track')`));
    await click('.player-bar .play-button');
    await waitFor('the bottom transport plays the bound browser track', () => status === 'playing' && count('play') === 1
      && run(`document.querySelector('.home-now .play-button:enabled')?.getAttribute('aria-label') === 'Пауза'`));
    await click('.home-now .play-button');
    await waitFor('Now Playing pauses the same browser track', () => status === 'paused' && count('pause') === 1);
    await click('[data-home-tab="spotify"]');
    await click(select);
    await waitFor('the picker disconnects the Windows session', () => !bound && count('unbind') === 1);
    assert.ok(!spotifyGuest());
    await click('[data-home-tab="yandex"]');
    await waitFor('returns to the existing Yandex tab', () => run(`!!document.querySelector('.web-site')`));
    assert.equal(calls.filter(({ command }) => !['read','bind','unbind','play','pause'].includes(command)).length, 0);
  } finally { EdgeMedia.prototype.request = request; }
}
