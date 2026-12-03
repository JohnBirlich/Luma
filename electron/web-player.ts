/**
 * Runs inside the guest page (main world) and reports only what the page already shows:
 * the Media Session metadata the site publishes and its own <audio>/<video> element.
 * Nothing about the account, cookies or media addresses leaves this probe.
 */
export const webPlayerProbe = `(() => {
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  const session = navigator.mediaSession;
  const meta = session && session.metadata;
  const media = [...document.querySelectorAll('audio,video')];
  const playing = media.find((el) => el.currentTime > 0 || !el.paused) || media[0];
  const artwork = meta && Array.isArray(meta.artwork) ? meta.artwork.slice(0, 4).map((item) => text(item && item.src, 2048)) : [];
  const state = session ? session.playbackState : undefined;
  return {
    host: location.host,
    title: text(meta && meta.title, 200),
    artist: text(meta && meta.artist, 200),
    artwork,
    playing: playing ? !playing.paused : state === 'playing',
    position: playing && Number.isFinite(playing.currentTime) ? playing.currentTime : undefined,
    duration: playing && Number.isFinite(playing.duration) ? playing.duration : undefined,
  };
})()`;

/** A bounded fraction: the renderer can never script an arbitrary assignment here. */
export const webSeekScript = (ratio: number) => `(() => {
  const media = [...document.querySelectorAll('audio,video')].filter((el) => Number.isFinite(el.duration) && el.duration > 0);
  const el = media.find((item) => !item.paused) || media[0];
  if (!el) return false;
  el.currentTime = ${Math.min(1, Math.max(0, ratio)).toFixed(4)} * el.duration;
  return true;
})()`;

export interface WebProbeResult {
  host: string;
  title: string;
  artist: string;
  artwork: string[];
  playing: boolean;
  position?: number;
  duration?: number;
}

const bounded = (value: unknown, limit = 300) => typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, limit) : '';

/** Sanitises whatever the guest returned; a failed probe is simply no reading. */
export function readWebProbe(value: unknown): WebProbeResult | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const host = bounded(data.host, 120);
  if (!host || !/^[\w.-]+\.[a-z]{2,}$/iu.test(host)) return undefined;
  const artwork = Array.isArray(data.artwork) ? data.artwork.slice(0, 4).flatMap((item) => bounded(item, 2048) || []) : [];
  const number = (input: unknown) => typeof input === 'number' && Number.isFinite(input) && input >= 0 && input < 86_400 ? input : undefined;
  const position = number(data.position), duration = number(data.duration);
  return {
    host,
    title: bounded(data.title, 200),
    artist: bounded(data.artist, 200),
    artwork,
    playing: data.playing === true,
    ...(position === undefined ? {} : { position }),
    ...(duration === undefined ? {} : { duration }),
  };
}
