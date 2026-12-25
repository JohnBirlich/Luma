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

import { webTrackLink } from '../src/shared/web-site.js';
import { webCoverCandidates } from '../electron/web-cover-cache.js';
import { webSeekScript } from '../electron/web-player.js';

test('share accepts only the service track and removes account and playlist parameters',()=>{
  assert.equal(webTrackLink('youtube','https://music.youtube.com/watch?v=abcdefghijk&list=private'),'https://music.youtube.com/watch?v=abcdefghijk');
  assert.equal(webTrackLink('apple','https://music.apple.com/us/album/demo/100?i=123&at=xyz'),'https://music.apple.com/us/album/demo/100?i=123');
  assert.equal(webTrackLink('soundcloud','https://soundcloud.com/artist/song?in=secret'),'https://soundcloud.com/artist/song');
  for (const bad of ['https://soundcloud.com/you/likes','https://soundcloud.com/artist/song/s-secret','https://soundcloud.com.evil.example/a/b']) assert.equal(webTrackLink('soundcloud',bad),undefined);
  assert.equal(webTrackLink('youtube','https://music.apple.com/us/song/demo/100'),undefined);
});

test('same-image upgrade keeps the original CDN URL as a fallback',()=>{
  const url='https://i1.sndcdn.com/artworks-123-large.jpg';
  assert.deepEqual(webCoverCandidates([url],'soundcloud'),[url.replace('large','t500x500'),url]);
  assert.deepEqual(webCoverCandidates([url+'?s=123'],'soundcloud'),[url+'?s=123']);
});

test('YouTube video, queue, modes and link follow the player',()=>{
  const {window}=new JSDOM(panels.youtube + '<ytmusic-player><video></video></ytmusic-player><ytmusic-player-queue><ytmusic-player-queue-item selected><a class="song-title" href="/watch?v=abcdefghijk">Song</a></ytmusic-player-queue-item><ytmusic-player-queue-item><span class="song-title">Next</span></ytmusic-player-queue-item></ytmusic-player-queue>',{url:'https://music.youtube.com/',runScripts:'outside-only'});
  try {
    window.HTMLElement.prototype.getBoundingClientRect=()=>new window.DOMRect(5,5,50,50);
    Object.defineProperties(window.document.querySelector('video'),{videoWidth:{value:640},videoHeight:{value:360}});
    const probe=readWebProbe(window.eval('const __name = (fn) => fn; '+webInspectScript('youtube')))!;
    assert.equal(probe.video,true);
    assert.deepEqual([...probe.queue!],['Next']);
    assert.equal(probe.titleLink,'https://music.youtube.com/watch?v=abcdefghijk');
    assert.equal(probe.repeat,'one');
  } finally {window.close()}
});

for(const site of ['apple','soundcloud'] as const) test(site+' seek updates only the seekable element',()=>{
  const {window}=new JSDOM(panels[site]+'<audio></audio>',{url:WEB_SITE_CONFIG[site].home,runScripts:'outside-only'});
  try {
    const audio=window.document.querySelector('audio')!;
    Object.defineProperties(audio,{duration:{value:120},seekable:{value:{length:1,start:()=>0,end:()=>120}}});
    assert.equal(window.eval('const __name = (fn) => fn; '+webSeekScript(site,0.5)),true);
    assert.equal(audio.currentTime,60);
  } finally {window.close()}
});

test('Yandex distinguishes a dislike before a like in the same bar',()=>{
  const {window}=new JSDOM('<div data-test-id="PLAYERBAR_DESKTOP"><button data-test-id="DISLIKE_BUTTON" aria-label="Не нравится"></button><button data-test-id="LIKE_BUTTON" aria-label="Снять лайк"></button></div>',{url:WEB_SITE_CONFIG.yandex.home,runScripts:'outside-only'});
  try{
    window.HTMLElement.prototype.getBoundingClientRect=()=>new window.DOMRect(5,5,50,50);
    const probe=readWebProbe(window.eval('const __name = (fn) => fn; '+webInspectScript('yandex')))!;
    assert.equal(probe.liked,true);
    assert.equal(probe.disliked,false);
  } finally {window.close()}
});

test('SoundCloud repost is limited to the active player and never undoes a repost', () => {
  const {window}=new JSDOM(panels.soundcloud+'<button class="sc-button-repost"></button>', {runScripts:'outside-only'});
  try {
    window.HTMLElement.prototype.getBoundingClientRect=()=>new window.DOMRect(1,1,44,32);
    window.PointerEvent ??= window.MouseEvent as typeof window.PointerEvent;
    const run=()=>window.eval('const __name = fn => fn; '+webActionScript('soundcloud','repost'));
    assert.equal(run(), false);
    const button=window.document.createElement('button');
    button.className='sc-button-repost';
    window.document.querySelector('.playbackSoundBadge')!.append(button);
    let count=0;
    button.onclick=()=>{ count++; button.classList.add('sc-button-selected') };
    assert.equal(run(), true);
    assert.equal(run(), false);
    assert.equal(count,1);
  } finally { window.close() }
});

test('YouTube queue follows the active item, stops at ten and exposes its video link', () => {
  const rows=Array.from({length:18},(_,i)=>'<ytmusic-player-queue-item '+(i===4?'selected video-id="abcdefghijk"':'')+'><span class="song-title">'+(i===4?'Song':'Track '+i)+'</span></ytmusic-player-queue-item>').join('');
  const {window}=new JSDOM(panels.youtube+'<ytmusic-player-queue>'+rows+'</ytmusic-player-queue>', {url:WEB_SITE_CONFIG.youtube.home,runScripts:'outside-only'});
  try {
    window.HTMLElement.prototype.getBoundingClientRect=()=>new window.DOMRect(1,1,44,32);
    const state=readWebProbe(window.eval('const __name = fn => fn; '+webInspectScript('youtube')))!;
    assert.equal(state.titleLink,'https://music.youtube.com/watch?v=abcdefghijk');
    assert.deepEqual(Array.from(state.queue!),Array.from({length:10},(_,i)=>'Track '+(5+i)));
  } finally {window.close()}
});
