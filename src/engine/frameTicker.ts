/**
 * Background-resilient frame ticker using a Web Worker timer.
 * Chromium throttles main-thread window.setInterval / requestAnimationFrame in
 * background tabs or when playing fullscreen games, whereas Web Worker timers
 * continue firing at 30/60 FPS. Also detects large time jumps (OS sleep/resume).
 */

export interface FrameTickerHandle {
  stop: () => void;
  isUsingWorker: () => boolean;
}

export function startBackgroundFrameTicker(
  fps: number,
  onTick: (info: { elapsedMs: number; deltaMs: number; wokeFromSleep: boolean }) => void
): FrameTickerHandle {
  const intervalMs = Math.max(10, Math.round(1000 / Math.max(1, fps)));
  const startOrigin = performance.now();
  let lastTickAt = startOrigin;
  let stopped = false;

  const dispatchTick = () => {
    if (stopped) return;
    const now = performance.now();
    const deltaMs = now - lastTickAt;
    lastTickAt = now;
    const wokeFromSleep = deltaMs > 2500;
    onTick({
      elapsedMs: now - startOrigin,
      deltaMs,
      wokeFromSleep,
    });
  };

  let worker: Worker | null = null;
  let workerUrl: string | null = null;
  let fallbackTimer: number | null = null;

  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    try {
      const workerSource = `
        let timerId = null;
        self.onmessage = function(e) {
          if (e.data && e.data.type === 'start') {
            if (timerId !== null) clearInterval(timerId);
            timerId = setInterval(function() { self.postMessage('tick'); }, e.data.intervalMs);
          } else if (e.data && e.data.type === 'stop') {
            if (timerId !== null) clearInterval(timerId);
            timerId = null;
          }
        };
      `;
      const blob = new Blob([workerSource], { type: 'application/javascript' });
      workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      worker.onmessage = () => dispatchTick();
      worker.onerror = () => {
        if (fallbackTimer === null && !stopped) {
          fallbackTimer = window.setInterval(dispatchTick, intervalMs);
        }
      };
      worker.postMessage({ type: 'start', intervalMs });
    } catch {
      worker = null;
    }
  }

  if (!worker) {
    fallbackTimer = window.setInterval(dispatchTick, intervalMs);
  }

  return {
    isUsingWorker: () => worker !== null,
    stop: () => {
      stopped = true;
      if (worker) {
        try {
          worker.postMessage({ type: 'stop' });
          worker.terminate();
        } catch {
          // Ignore worker cleanup errors
        }
        worker = null;
      }
      if (workerUrl) {
        URL.revokeObjectURL(workerUrl);
        workerUrl = null;
      }
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    },
  };
}
