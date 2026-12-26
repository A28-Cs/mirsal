'use client';

// useMeasuredWidth — width of a container, measured when the element
// appears and on every resize. The charts pass this explicitly to recharts
// instead of relying on <ResponsiveContainer>, whose first measurement can
// land at 0×0 (observed when the chart mounts inside a tab/panel that was
// hidden or while the window was being resized) and then never recovers.
//
// A callback ref (not a ref object + effect) because the measured element
// is conditionally rendered: the card shows an empty state first and the
// chart wrapper only mounts once a period with data is picked. An effect
// keyed on mount would have run while the node was still null.

import { useCallback, useEffect, useState } from 'react';

export function useMeasuredWidth<T extends HTMLElement = HTMLDivElement>() {
  const [node, setNode] = useState<T | null>(null);
  const [width, setWidth] = useState(0);

  // Measure synchronously the moment the node attaches (a ref callback runs
  // during commit, so the chart gets a real width on its very first paint
  // even before ResizeObserver delivers its initial observation).
  const ref = useCallback((el: T | null) => {
    setNode(el);
    if (el) setWidth(Math.floor(el.getBoundingClientRect().width));
  }, []);

  useEffect(() => {
    if (!node) return;
    const measure = () => {
      const w = Math.floor(node.getBoundingClientRect().width);
      setWidth((prev) => (prev === w ? prev : w));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [node]);

  return { ref, width };
}
