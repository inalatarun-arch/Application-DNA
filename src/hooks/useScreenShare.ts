import { useCallback, useEffect, useRef, useState } from 'react';
import { frameFromVideo } from '@/lib/capture';

/**
 * Keeps a screen or window shared so each question can include what is on it at that moment.
 * Nothing is recorded: a single picture is taken when `grab` is called, and only then.
 */
export function useScreenShare() {
  const [sharing, setSharing] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setSharing(false);
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
    stream.current = s;
    // The browser's own "Stop sharing" button ends the track.
    s.getVideoTracks()[0].addEventListener('ended', stop);
    setSharing(true);
  }, [stop]);

  /** Attach to the preview <video>. */
  const preview = useCallback((el: HTMLVideoElement | null) => {
    video.current = el;
    if (el && stream.current) {
      el.srcObject = stream.current;
      void el.play().catch(() => undefined);
    }
  }, []);

  const grab = useCallback(async (): Promise<string> => {
    const el = video.current;
    if (!el || !stream.current) return '';
    if (!el.videoWidth) await new Promise<void>((r) => { el.addEventListener('loadeddata', () => r(), { once: true }); setTimeout(r, 1500); });
    return el.videoWidth ? frameFromVideo(el) : '';
  }, []);

  return { sharing, start, stop, preview, grab };
}
