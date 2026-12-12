import { SCREENSHOT_MODE } from '../env/env';

const STEADY_ELAPSED_MS = 2 * 60 * 60 * 1000;

const STEADY_ACTIVE_MEMBERS = 1234;

const steadyDate = (date: Date): Date => {
  if (!SCREENSHOT_MODE) {
    return date;
  }

  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  return noon;
};

const steadyElapsedMs = (elapsedMs: number): number =>
  SCREENSHOT_MODE ? STEADY_ELAPSED_MS : elapsedMs;

const steadyActiveMembers = (numActiveMembers: number): number =>
  SCREENSHOT_MODE ? STEADY_ACTIVE_MEMBERS : numActiveMembers;

export {
  steadyActiveMembers,
  steadyDate,
  steadyElapsedMs,
};
