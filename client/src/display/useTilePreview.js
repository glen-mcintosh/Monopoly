import { useCallback, useEffect, useId, useRef, useState } from 'react';

export default function useTilePreview() {
  const [isOpen, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const triggerRef = useRef(null);
  const timer = useRef(null);
  const id = useId();
  const cancel = useCallback(() => clearTimeout(timer.current), []);
  const close = useCallback(() => { cancel(); setOpen(false); }, [cancel]);
  const open = useCallback(() => {
    cancel();
    const rect = triggerRef.current.getBoundingClientRect();
    setPosition({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
    document.dispatchEvent(new CustomEvent('tile-preview-open', { detail: id }));
    setOpen(true);
  }, [cancel, id]);
  const leave = useCallback(() => {
    cancel();
    timer.current = setTimeout(() => {
      if (document.activeElement !== triggerRef.current) setOpen(false);
    }, 140);
  }, [cancel]);
  useEffect(() => {
    const dismissOther = event => { if (event.detail !== id) close(); };
    document.addEventListener('tile-preview-open', dismissOther);
    return () => { cancel(); document.removeEventListener('tile-preview-open', dismissOther); };
  }, [cancel, close, id]);
  return {
    triggerProps: {
      ref: triggerRef, tabIndex: 0, role: 'button',
      'aria-describedby': isOpen ? id : undefined,
      onPointerEnter: event => { if (event.pointerType !== 'touch') open(); },
      onPointerLeave: leave,
      onFocus: open, onBlur: close,
      onClick: open,
      onKeyDown: event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
      },
    },
    modalProps: { id, isOpen, position, triggerRef, onClose: close, onPointerEnter: cancel, onPointerLeave: leave },
  };
}
