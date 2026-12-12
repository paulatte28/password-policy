import React, { useState, useEffect, useRef } from 'react';
import { MoreVertical } from 'lucide-react';

export default function RowActionsMenu({ items = [] }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, right: 0, openUp: false });
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function handleClose(e) {
      if (
        btnRef.current?.contains(e.target) ||
        menuRef.current?.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    }
    function handleKey(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    function handleScroll() {
      setOpen(false);
    }
    document.addEventListener('mousedown', handleClose);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleClose);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open]);

  function toggleMenu() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      const estimatedHeight = items.length * 38 + 16;
      const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
      setCoords({
        top: openUp ? rect.top - 6 : rect.bottom + 6,
        right: window.innerWidth - rect.right,
        openUp,
      });
    }
    setOpen(true);
  }

  return (
    <div style={{ display: 'inline-block', position: 'relative' }}>
      <button
        ref={btnRef}
        type="button"
        className="btn-secondary-custom row-actions-trigger"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Row actions"
        title="Actions"
      >
        <MoreVertical size={16} />
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          className="row-actions-menu"
          style={{
            position: 'fixed',
            top: coords.top,
            right: coords.right,
            transform: coords.openUp ? 'translateY(-100%)' : 'none',
            zIndex: 1000,
          }}
        >
          {items.map((item, idx) => (
            <button
              key={idx}
              type="button"
              role="menuitem"
              className={`row-actions-item${item.tone ? ` tone-${item.tone}` : ''}`}
              onClick={() => {
                setOpen(false);
                item.onClick?.();
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
