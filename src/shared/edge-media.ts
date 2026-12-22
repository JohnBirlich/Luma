export type EdgeCommand = 'read' | 'bind' | 'unbind' | 'play' | 'pause' | 'next' | 'previous' | 'seek';

export interface EdgeSnapshot {
  available: boolean;
  ambiguous: boolean;
  revision: number;
  title: string;
  artist: string;
  bound: boolean;
  status: 'playing' | 'paused' | 'unknown';
  position: number;
  duration: number;
  play: boolean;
  pause: boolean;
  next: boolean;
  previous: boolean;
  seek: boolean;
  result: 'none' | 'pending' | 'confirmed' | 'unconfirmed' | 'rejected' | 'changed';
  artRevision: number;
  art?: string;
}

export interface EdgeMediaBridge {
  request(command: EdgeCommand, revision?: number, artRevision?: number, target?: number): Promise<EdgeSnapshot | null>;
  close(): Promise<void>;
  openSpotify(): Promise<void>;
}
