import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MusicControl } from '../music-control/index';
import type { MusicControlPorts } from '../music-control/index';
import type { VkAdapterPort, WebAdapterPort } from '../music-control/index';
import type { PlaybackSource } from '../music-control/playback-coordinator';

type Sources = MusicControlPorts;

/** The guests and the local deck stay independently addressable, even while parked. */
export function useMusicControl(source: Sources) {
  const latest = useRef(source);
  latest.current = source;
  const [control] = useState(() => new MusicControl());
  const [owner, setOwner] = useState<PlaybackSource>('local');

  const [ports] = useState<MusicControlPorts>(() => {
    const web = (site: WebAdapterPort['site']) => ({
      site,
      state: () => latest.current.web?.[site]?.state(),
      command: (...args: Parameters<WebAdapterPort['command']>) =>
        latest.current.web?.[site]?.command(...args) ?? Promise.resolve(false),
      cancel: (requestId: string) => latest.current.web?.[site]?.cancel?.(requestId),
      controllable: () => latest.current.web?.[site]?.controllable() ?? false,
    });
    return {
      vk: {
        state: () => latest.current.vk?.state(),
        command: (...args: Parameters<VkAdapterPort['command']>) => latest.current.vk?.command(...args) ?? Promise.resolve(false),
        cancel: (requestId) => latest.current.vk?.cancel?.(requestId),
        controllable: () => latest.current.vk?.controllable() ?? false,
      },
      web: { spotify: web('spotify'), yandex: web('yandex'), youtube: web('youtube'), soundcloud: web('soundcloud'), apple: web('apple') },
      local: { playing: () => latest.current.local?.playing() ?? false, pause: () => latest.current.local?.pause() ?? true },
    };
  });

  const sync = useCallback(() => {
    control.sync();
    setOwner(control.playbackOwner());
  }, [control]);

  useEffect(() => {
    control.attach(ports);
    sync();
    const timer = window.setInterval(sync, 500);
    return () => { window.clearInterval(timer); control.dispose(); };
  }, [control, ports, sync]);

  return useMemo(() => ({
    owner, sync,
    execute: control.execute.bind(control),
    capabilitiesOf: control.capabilitiesOf.bind(control),
    stateOf: control.stateOf.bind(control),
    select: (source: PlaybackSource) => {
      const selected = control.select(source);
      setOwner(control.playbackOwner());
      return selected;
    },
    prepare: control.prepare.bind(control),
    prepareLocal: control.prepareLocal.bind(control),
    stopAll: control.stopAll.bind(control),
  }), [control, owner, sync]);
}
