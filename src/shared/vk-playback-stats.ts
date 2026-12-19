import { vkHistoryLink } from './vk-site';
import type { VkSiteState } from './vk-site';
import { initialWebPlaybackClock, observeWebPlayback, sameWebTrack } from './web-playback-stats';
import type { WebPlaybackClock } from './web-playback-stats';

export interface VkPlaybackStatistics {
  clock: WebPlaybackClock;
  readAt?: number;
}
export interface VkStatisticsView {
  id: number;
  resetting: boolean;
  state: VkSiteState;
}

export const initialVkPlaybackStatistics: VkPlaybackStatistics = { clock: initialWebPlaybackClock };

export function observeVkPlaybackStatistics(previous: VkPlaybackStatistics, view: VkStatisticsView | undefined, now: number) {
  const { state, id } = view ?? {};
  const readAt = state?.playbackReadAt;
  const item = state?.track;
  if (state?.phase !== 'ready' || state.signIn || view?.resetting || !item || id === undefined || readAt === undefined) {
    // Drop stale timing brackets but keep identity across a transient missing player.
    return { current: { clock: observeWebPlayback(previous.clock).clock, readAt: previous.readAt }, starts: 0, milliseconds: 0 };
  }
  // Cover arrivals and unrelated state updates must not manufacture extra samples.
  if (previous.clock.marker?.guest === id && previous.readAt === readAt) {
    return { current: previous, starts: 0, milliseconds: 0 };
  }
  const track = { title: item.title, artist: item.artist, link: vkHistoryLink(item.link), playing: item.playing,
    position: item.timeline?.position, duration: item.timeline?.duration, repeat: item.repeat };
  const audible = item.playing && item.volume !== 0;
  const old = previous.clock.previous;
  const result = observeWebPlayback(previous.clock, { guest: id, at: now, audible }, track);
  // A paused poll can still contain the last fraction actually played since the
  // previous poll. Only a plausible small playhead advance on the same song counts.
  const gap = old && old.sample.guest === id ? now - old.sample.at : 0;
  const delta = track.position !== undefined && old?.track?.position !== undefined
    ? (track.position - old.track.position) * 1000 : 0;
  const tail = !item.playing && old?.sample.audible && old.track && sameWebTrack(old.track, track)
    && gap > 0 && gap <= 3_600 && delta > 0 && delta <= gap + 180 ? Math.min(delta, gap) : 0;
  return { current: { clock: result.clock, readAt }, starts: result.starts, milliseconds: result.milliseconds + tail };
}
