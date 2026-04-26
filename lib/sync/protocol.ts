export type PlayerState = {
  v: number;
  clientId: string;
  videoId: string;
  playing: boolean;
  positionSec: number;
  /** Wall clock ms when this state was produced (for drift handling). */
  atMs: number;
};

const EPSILON = 0.35;

export function nextVersion(prev: number): number {
  return prev + 1;
}

export function shouldApplyRemote(
  current: PlayerState | null,
  incoming: PlayerState,
  selfId: string
): boolean {
  if (incoming.clientId === selfId) {
    return false;
  }
  if (!current) {
    return true;
  }
  if (incoming.v > current.v) {
    return true;
  }
  if (incoming.v < current.v) {
    return false;
  }
  return incoming.clientId < current.clientId;
}

export function positionNeedsSeek(localSec: number, targetSec: number): boolean {
  return Math.abs(localSec - targetSec) > EPSILON;
}
