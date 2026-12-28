import { useRef, useSyncExternalStore } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { dismissToast, getToasts, subscribeToasts } from '@/lib/toast';
import { useListMotion } from '@/lib/motion';
import { cn } from '@/lib/cn';

export default function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts);
  const ref = useRef<HTMLDivElement>(null);
  useListMotion(ref, toasts.map((t) => t.id).join());
  return (
    <div ref={ref} aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} data-flip-id={`toast-${t.id}`} className="pointer-events-auto flex items-start gap-3 rounded-lg border border-outline-variant bg-surface-lowest p-3 shadow-pop">
          {t.tone === 'ok' ? <CheckCircle2 size={18} aria-hidden className="mt-0.5 shrink-0 text-success" /> : <AlertTriangle size={18} aria-hidden className="mt-0.5 shrink-0 text-error" />}
          <p className={cn('min-w-0 flex-1 break-words', t.tone === 'error' && 'text-error')}>{t.text}</p>
          <button type="button" className="-m-1 rounded p-1 text-on-surface-variant hover:bg-surface-container" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><X size={14} aria-hidden /></button>
        </div>
      ))}
    </div>
  );
}
