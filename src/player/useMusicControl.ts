import { useCallback, useEffect, useRef, useState } from 'react';
import { MusicControl } from '../music-control/index';
import type { MusicCapabilities, MusicCommand, MusicProviderId, MusicResult, MusicState } from '../music-control/types';
import type { MusicFocus } from '../music-control/service-detector';
import type { VkSiteAction, VkSiteState } from '../shared/vk-site';
import type { WebSiteAction, WebSiteId, WebSiteState } from '../shared/web-site';

export interface MusicControlSource {
  vk?: { state(): VkSiteState | undefined; command(action: VkSiteAction, ratio?: number): Promise<boolean>; controllable(): boolean };
  web?: { site: WebSiteId; state(): WebSiteState | undefined; command(action: WebSiteAction, ratio?: number): Promise<boolean>; controllable(): boolean };
}

/**
 * Binds the Music Control core to the panes that already exist.
 *
 * Nothing is duplicated here: the ports call the same preload methods the panels call, and
 * the poll only re-reads the state those panes already publish. The core decides who is
 * addressed, what is offered and whether the service accepted the command; the panes keep
 * their own page scripts, their own seek and their own switches.
 */
export function useMusicControl(source: MusicControlSource) {
  const latest = useRef(source);
  latest.current = source;
  const [control] = useState(() => new MusicControl());

  // Stable ports: `attach` is idempotent, so a render can never rebuild an adapter.
  const [ports] = useState(() => ({
    vk: {
      state: () => latest.current.vk?.state(),
      command: (action: VkSiteAction, ratio?: number) => latest.current.vk?.command(action, ratio) ?? Promise.resolve(false),
      controllable: () => latest.current.vk?.controllable() ?? false,
    },
    web: {
      // The adapter never reads this; the site is chosen by `attach` and belongs to the pane.
      get site() { return (latest.current.web?.site ?? 'spotify') as WebSiteId; },
      state: () => latest.current.web?.state(),
      command: (action: WebSiteAction, ratio?: number) => latest.current.web?.command(action, ratio) ?? Promise.resolve(false),
      controllable: () => latest.current.web?.controllable() ?? false,
    },
  }));

  const vkMounted = !!source.vk;
  const site = source.web?.site;

  // Mounting is a real change (a pane opened, another service chosen), so it syncs at once.
  useEffect(() => {
    const current = latest.current;
    control.attach({
      ...(current.vk ? { vk: ports.vk } : {}),
      ...(current.web ? { web: { site: current.web.site, port: ports.web } } : {}),
    });
    control.sync();
  }, [control, ports, vkMounted, site]);

  // The panes poll themselves; this only publishes their readings to the core on the same
  // cadence, so «кто играет» is settled within a poll instead of instantly flickering.
  useEffect(() => {
    const timer = window.setInterval(() => { control.sync(); }, 500);
    return () => window.clearInterval(timer);
  }, [control]);

  useEffect(() => () => control.dispose(), [control]);

  const execute = useCallback((provider: MusicProviderId, command: MusicCommand): Promise<MusicResult> =>
    control.execute(provider, command), [control]);
  const capabilitiesOf = useCallback((provider: MusicProviderId): MusicCapabilities =>
    control.capabilitiesOf(provider), [control]);
  const stateOf = useCallback((provider: MusicProviderId): MusicState | undefined =>
    control.stateOf(provider), [control]);
  const focus = useCallback((): MusicFocus => control.focus(), [control]);

  return { execute, capabilitiesOf, stateOf, focus };
}

export type MusicControlHandle = ReturnType<typeof useMusicControl>;
