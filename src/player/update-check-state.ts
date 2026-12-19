import type { UpdateReport } from '../shared/release-updates';

export interface UpdateCheckState {
  available?: boolean;
  lastSuccessfulAt?: number;
}

export function applyUpdateCheck(previous: UpdateCheckState, report: UpdateReport, time: number): UpdateCheckState {
  if (report.state === 'unavailable') return previous;
  return { available: report.state === 'available', lastSuccessfulAt: time };
}
