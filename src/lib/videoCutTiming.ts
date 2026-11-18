export function lastTwentySeconds(currentTime: number): { start: number; end: number } {
  if (!Number.isFinite(currentTime) || currentTime < 0) {
    throw new Error('No se pudo obtener la posición actual del vídeo.');
  }
  const end = Math.round(currentTime * 1000) / 1000;
  return { start: Math.max(0, Math.round((end - 20) * 1000) / 1000), end };
}

export function formatCutTime(seconds: number): string {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const wholeSeconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const secs = wholeSeconds % 60;
  const fraction = milliseconds % 1000;
  const time = hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return fraction ? `${time}.${String(fraction).padStart(3, '0')}` : time;
}

export function createCutEndMonitor(end: number): (currentTime: unknown) => boolean {
  let reachedSegment = false;
  return (currentTime) => {
    if (typeof currentTime !== 'number' || !Number.isFinite(currentTime)) return false;
    if (currentTime < end) {
      reachedSegment = true;
      return false;
    }
    return reachedSegment;
  };
}
