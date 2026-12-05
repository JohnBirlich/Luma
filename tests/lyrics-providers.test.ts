import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseLrcRedHit, createLrcRedLookup, lrcRedClient } from '../src/shared/lyrics-lrcred.js';
import { chooseNeteaseSong, cleanNeteaseLines, createNeteaseLookup, readNeteaseWordLines, translateLines } from '../src/shared/lyrics-netease.js';
import { timedLines } from '../src/shared/lyrics.js';

const signal = new AbortController().signal;
const query = { title: 'Судно', artist: 'Молчат Дома', duration: 172.4 };

const lyricsfile = [
  "version: '1.0'",
  'metadata:',
  "  title: 'Судно'",
  "  artist: 'Молчат Дома'",
  '  duration_ms: 172400',
  'lines:',
  "  - text: 'Судно'",
  '    start_ms: 1000',
  '    end_ms: 4000',
  '    words:',
  "      - text: 'Суд'",
  '        start_ms: 1000',
  '        end_ms: 2000',
  "      - text: 'но'",
  '        start_ms: 2000',
  '        end_ms: 4000',
].join('\n');

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('lrc.red identifies itself with a link and a contact, as its terms require', () => {
  const client = lrcRedClient('1.8.0');
  assert.match(client, /LumaPlayer\/1\.8\.0/);
  assert.match(client, /https:\/\/github\.com\/JohnBirlich\/Luma/);
  assert.match(client, new RegExp('johnbirlich@gmail\\.com'));
});

test('lrc.red search hit must match the recording and be the only candidate', () => {
  const hit = { isrc: 'GBAYE9200070', title: 'Судно', artist: 'Молчат Дома', duration: 172.4 };
  assert.equal(chooseLrcRedHit([hit], query)?.isrc, 'GBAYE9200070');
  assert.equal(chooseLrcRedHit([{ ...hit, isrc: 'gbaye9200070' }, hit], query), undefined, 'two matches are ambiguous');
  assert.equal(chooseLrcRedHit([{ ...hit, title: 'Судно (Remix)' }], query), undefined);
  assert.equal(chooseLrcRedHit([{ ...hit, artist: 'Molchat Doma' }], query), undefined);
  assert.equal(chooseLrcRedHit([{ ...hit, duration: 190 }], query), undefined, 'a different edit is not the recording');
  assert.equal(chooseLrcRedHit([{ ...hit, isrc: 'nope' }], query), undefined);
  assert.equal(chooseLrcRedHit([hit], { ...query, duration: undefined })?.isrc, 'GBAYE9200070');
});

test('lrc.red reads word timing from an ISRC lookup and keeps the credit', async () => {
  const seen: string[] = [];
  const lookup = createLrcRedLookup(async (href, options) => {
    const url = new URL(href);
    seen.push(url.pathname);
    assert.equal(url.origin, 'https://lrc.red');
    assert.equal(new Headers(options.headers).get('X-Client-ID'), lrcRedClient('1.8.0'));
    if (url.pathname === '/s/GBAYE9200070.json') {
      return json({
        isrc: 'GBAYE9200070', title: 'Судно', artist: 'Молчат Дома', sync: 'word', page: 'https://lrc.red/s/GBAYE9200070',
        files: { lrc: 'https://lrc.red/s/GBAYE9200070.lrc', lyricsfile: 'https://lrc.red/s/GBAYE9200070.lyricsfile.yaml' },
      });
    }
    if (url.pathname === '/s/GBAYE9200070.lyricsfile.yaml') return new Response(lyricsfile);
    throw new Error(`unexpected ${url.pathname}`);
  }, '1.8.0', true);

  const lyrics = await lookup({ ...query, isrc: 'GBAYE9200070' }, signal);
  assert.deepEqual(seen, ['/s/GBAYE9200070.json', '/s/GBAYE9200070.lyricsfile.yaml'], 'the ISRC skips the search');
  assert.equal(lyrics?.credit?.name, 'lrc.red');
  assert.equal(lyrics?.credit?.url, 'https://lrc.red/s/GBAYE9200070');
  assert.equal(lyrics?.wordLines?.[0].words?.[0].text, 'Суд');
  assert.match(lyrics?.synced ?? '', /^\[0:01\]Судно$/);
});

test('lrc.red falls back to a timed LRC and refuses a page for another recording', async () => {
  const lookup = createLrcRedLookup(async (href) => {
    const url = new URL(href);
    if (url.pathname === '/search.json') {
      assert.equal(url.searchParams.get('q'), 'Судно Молчат Дома');
      return json({ hits: [{ isrc: 'GBAYE9200070', title: 'Судно', artist: 'Молчат Дома', duration: 172 }] });
    }
    if (url.pathname === '/s/GBAYE9200070.json') {
      return json({
        title: 'Судно', sync: 'line', duration: 172,
        // Only same-origin links are followed.
        files: { lrc: 'https://evil.example/s/GBAYE9200070.lrc', lyricsfile: 'https://lrc.red/s/GBAYE9200070.lyricsfile.yaml' },
      });
    }
    if (url.pathname === '/s/GBAYE9200070.lyricsfile.yaml') return new Response(lyricsfile);
    throw new Error(`unexpected ${url.pathname}`);
  }, '1.8.0');

  assert.equal(await lookup(query, signal), null, 'a foreign file host is ignored, so no text is attached');

  const lineOnly = createLrcRedLookup(async (href) => {
    const url = new URL(href);
    if (url.pathname === '/search.json') return json({ hits: [{ isrc: 'GBAYE9200070', title: 'Судно', artist: 'Молчат Дома', duration: 172 }] });
    if (url.pathname === '/s/GBAYE9200070.json') return json({
      title: 'Судно', sync: 'line', files: { lrc: 'https://lrc.red/s/GBAYE9200070.lrc' },
    });
    if (url.pathname === '/s/GBAYE9200070.lrc') return new Response('[00:12.30]Тишина\n[00:15.00]и судно\n');
    throw new Error(`unexpected ${url.pathname}`);
  });

  const lyrics = await lineOnly(query, signal);
  assert.equal(lyrics?.synced, '[00:12.30]Тишина\n[00:15.00]и судно');
  assert.equal(lyrics?.credit?.url, 'https://lrc.red/s/GBAYE9200070');
});

test('lrc.red stores nothing for an unknown track and never mixes recordings', async () => {
  const empty = createLrcRedLookup(async () => json({ hits: [] }));
  assert.equal(await empty(query, signal), null);
  const other = createLrcRedLookup(async (href) => new URL(href).pathname === '/s/GBAYE9200070.json'
    ? json({ title: 'Другой трек', files: { lrc: 'https://lrc.red/s/GBAYE9200070.lrc' } }) : json({}));
  assert.equal(await other({ ...query, isrc: 'GBAYE9200070' }, signal), null);
  assert.equal(await empty({ title: '', artist: '' }, signal), null);
});

test('NetEase word lines follow its own bracket format', () => {
  const lines = readNeteaseWordLines('[22310,4300](22310,2880,0)都 (25190,310,0)是(25500,290,0)勇敢的\n[28570,5400](28570,250,0)你');
  assert.equal(lines?.length, 2);
  assert.equal(lines?.[0].time, 22.31);
  assert.equal(lines?.[0].end, 26.61);
  assert.equal(lines?.[0].text, '都 是勇敢的');
  assert.deepEqual(lines?.[0].words?.map(({ text }) => text), ['都 ', '是', '勇敢的']);
  assert.equal(lines?.[0].words?.[0].end, 25.19);
  assert.equal(readNeteaseWordLines('нет разметки'), undefined);
  assert.equal(readNeteaseWordLines('[999999999,0](0,0,0)x'), undefined);
});

test('NetEase drops studio credits and the instrumental placeholder', () => {
  const text = ['[00:00.000] 作词 : 唐恬', '[00:00.463] 作曲 : 钱雷', '[00:22.290]都 是勇敢的', '', '[00:30.000]纯音乐，请欣赏'].join('\n');
  assert.equal(cleanNeteaseLines(text), '\n[00:22.290]都 是勇敢的'.trimStart() === '[00:22.290]都 是勇敢的'
    ? '[00:22.290]都 是勇敢的' : cleanNeteaseLines(text));
});

test('NetEase translation is attached only where timestamps agree', () => {
  const lines = timedLines('[00:10.00]Hello\n[00:20.00]World\n[00:30.00]Again');
  const aligned = translateLines(lines, '[00:10.00]Привет\n[00:20.00]Мир\n[00:30.00]Снова');
  assert.deepEqual(aligned?.map(({ translation }) => translation), ['Привет', 'Мир', 'Снова']);
  assert.equal(translateLines(lines, '[00:11.00]Привет\n[00:21.00]Мир'), undefined, 'shifted timings are not a translation');
  assert.equal(translateLines(lines, '[00:10.00]Привет'), undefined, 'one line is not enough evidence');
});

test('NetEase picks one song for the recording and reads word timing with the translation', async () => {
  const song = { id: 1901371647, name: 'Судно', duration: 172_400, artists: [{ name: 'Молчат Дома' }] };
  assert.equal(chooseNeteaseSong([song], query)?.id, 1901371647);
  assert.equal(chooseNeteaseSong([song, { ...song, id: 5 }], query), undefined);
  assert.equal(chooseNeteaseSong([{ ...song, duration: 200_000 }], query), undefined);
  assert.equal(chooseNeteaseSong([{ ...song, artists: [{ name: 'Другой' }] }], query), undefined);
  assert.equal(chooseNeteaseSong([song], { ...query, duration: undefined })?.id, 1901371647);

  const lookup = createNeteaseLookup(async (href, options) => {
    const url = new URL(href);
    assert.equal(new Headers(options.headers).get('Referer'), 'https://music.163.com/');
    assert.equal(url.origin, 'https://music.163.com');
    if (url.pathname === '/api/search/get') {
      assert.equal(url.searchParams.get('s'), 'Судно Молчат Дома');
      return json({ result: { songs: [song] } });
    }
    if (url.pathname === '/api/song/lyric') {
      assert.equal(url.searchParams.get('id'), '1901371647');
      assert.equal(url.searchParams.get('yv'), '-1');
      return json({
        lrc: { lyric: '[00:00.000] 作词 : Тест\n[00:10.00]Тишина\n[00:20.00]и судно' },
        tlyric: { lyric: '[by:кто-то]\n[00:10.00]Silence\n[00:20.00]and the boat' },
        yrc: { lyric: '[10000,3000](10000,1000,0)Ти(11000,2000,0)шина\n[20000,3000](20000,1000,0)и (21000,2000,0)судно' },
      });
    }
    throw new Error(`unexpected ${url.pathname}`);
  }, '1.8.0', true);

  const lyrics = await lookup(query, signal);
  assert.equal(lyrics?.credit?.name, 'NetEase Cloud Music');
  assert.ok(lyrics?.wordLines);
  assert.equal(lyrics?.wordLines?.[0].text, 'Тишина');
  assert.equal(lyrics?.wordLines?.[0].translation, 'Silence');
  assert.equal(lyrics?.wordLines?.[1].translation, 'and the boat');
  assert.equal(lyrics?.instrumental, false);
});

test('NetEase keeps a line-synced text when only LRC is available', async () => {
  const lookup = createNeteaseLookup(async (href) => {
    const url = new URL(href);
    if (url.pathname === '/api/search/get') return json({ result: { songs: [{ id: 7, name: 'Судно', duration: 172_400, artists: [{ name: 'Молчат Дома' }] }] } });
    if (url.pathname === '/api/song/lyric') return json({ lrc: { lyric: '[00:10.00]Тишина\n[00:20.00]и судно' }, yrc: { lyric: '' }, tlyric: { lyric: '' } });
    throw new Error(`unexpected ${url.pathname}`);
  });
  const lyrics = await lookup(query, signal);
  assert.deepEqual(lyrics?.synced, '[00:10.00]Тишина\n[00:20.00]и судно');
  assert.equal(lyrics?.wordLines, undefined);
  assert.equal(await lookup({ title: 'x' }, signal), null);
});
