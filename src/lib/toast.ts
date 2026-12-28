/** Short messages that confirm something happened. Anything the person must act on belongs in the page instead. */
export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

let toasts: Toast[] = [];
let next = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(text: string, tone: Toast['tone'] = 'ok'): void {
  if (toasts.some((t) => t.text === text)) return;
  const t = { id: next++, text, tone };
  toasts = [...toasts.slice(-2), t];
  emit();
  setTimeout(() => dismissToast(t.id), tone === 'error' ? 8000 : 4000);
}
export function dismissToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}
export const getToasts = () => toasts;
export const subscribeToasts = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
