import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '../css/Modal.css';

// A non-blocking detail card: keep the board visible and the card in the viewport.
const Modal = ({ isOpen, children, position, id, onClose, onPointerEnter, onPointerLeave, triggerRef }) => {
  const cardRef = useRef(null);
  const [placement, setPlacement] = useState({ left: 12, top: 12 });

  useLayoutEffect(() => {
    if (!isOpen || !position) return;
    const place = () => {
      const card = cardRef.current;
      if (!card) return;
      const margin = 12;
      const gap = 10;
      const { width, height } = card.getBoundingClientRect();
      const rightHalf = position.x + position.width / 2 > window.innerWidth / 2;
      const left = rightHalf ? position.x - width - gap : position.x + position.width + gap;
      const top = position.y + position.height / 2 - height / 2;
      setPlacement({
        left: Math.max(margin, Math.min(left, window.innerWidth - width - margin)),
        top: Math.max(margin, Math.min(top, window.innerHeight - height - margin)),
      });
    };
    const dismiss = (event) => {
      if (event.key === 'Escape') onClose();
    };
    const outside = (event) => {
      if (!cardRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) onClose();
    };
    const onScroll = event => {
      if (!cardRef.current?.contains(event.target)) onClose();
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(cardRef.current);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onScroll, true);
    document.addEventListener('keydown', dismiss);
    document.addEventListener('pointerdown', outside);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('keydown', dismiss);
      document.removeEventListener('pointerdown', outside);
    };
  }, [isOpen, position, onClose, triggerRef]);

  if (!isOpen) return null;

  return createPortal(
    <div ref={cardRef} id={id} role="tooltip" className="tile-preview"
      style={placement} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
      {children}
    </div>,
    document.body
  );
};

export default Modal;
