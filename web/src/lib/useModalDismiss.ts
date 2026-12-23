import { useEffect, useRef } from 'react';

/** 统一管理弹窗/抽屉的 Escape 键与安卓返回键（shunlu:back）关闭行为 */
export function useModalDismiss(
  open: boolean,
  onClose: () => void,
  opts: { captureBack?: boolean; handleBack?: boolean } = {},
): void {
  const { captureBack = true, handleBack = true } = opts;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      closeRef.current();
    };
    const onBack = (e: Event) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (captureBack) e.stopImmediatePropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    if (handleBack) window.addEventListener('shunlu:back', onBack, { capture: captureBack });
    return () => {
      window.removeEventListener('keydown', onKey);
      if (handleBack) window.removeEventListener('shunlu:back', onBack, { capture: captureBack });
    };
  }, [open, captureBack, handleBack]);
}
