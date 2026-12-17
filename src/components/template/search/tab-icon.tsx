"use client";

import { useEffect, useState } from "react";
import type { SearchTab } from "@/hooks/useSearchHeaderStore";

// Rendered by scripts/icons/tab-icons.py: 30 frames side by side, first frame at
// rest, last frame selected. Strips load when the page is idle; stills until then.
const src = (id: SearchTab, kind: "" | "-on" | "-strip") => `/icons/category/${id}${kind}.webp`;

const loaded = new Set<string>();
/** Once the strip is in, every pose comes from it, so no pose change waits for a file. */
function useStrip(id: SearchTab) {
  const url = src(id, "-strip");
  const [ready, setReady] = useState(() => loaded.has(url));
  useEffect(() => {
    if (ready) return;
    let live = true;
    const load = () => {
      const img = new Image();
      img.src = url;
      img
        .decode()
        .then(() => {
          loaded.add(url);
          if (live) setReady(true);
        })
        .catch(() => {}); // the stills stay
    };
    const t = setTimeout(load, 600);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [url, ready]);
  return ready;
}

const TURN_MS = 1000;
/** When each icon last began its turn: the next page's header mounts mid-turn and carries on. */
const turnedAt: Partial<Record<SearchTab, number>> = {};

/** One category icon. `turn` plays rest → selected each time the icon becomes active. */
export function TabIcon({ id, active, size, turn = false }: { id: SearchTab; active: boolean; size: number; turn?: boolean }) {
  const ready = useStrip(id);
  const [wasActive, setWasActive] = useState(active);
  // Milliseconds into the turn, or null at rest.
  const [playing, setPlaying] = useState<number | null>(() => {
    const at = turnedAt[id];
    const gone = at === undefined ? TURN_MS : performance.now() - at;
    return active && turn && gone < TURN_MS ? gone : null;
  });
  if (active !== wasActive) {
    setWasActive(active);
    setPlaying(active && turn && ready ? 0 : null);
  }
  useEffect(() => {
    if (playing === 0) turnedAt[id] = performance.now();
  }, [playing, id]);
  return (
    <span
      aria-hidden
      className={`tab-icon ${ready ? "tab-icon-strip" : ""} ${playing !== null ? "tab-icon-turn" : ""}`}
      onAnimationEnd={() => setPlaying(null)}
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${src(id, ready ? "-strip" : active ? "-on" : "")})`,
        backgroundPosition: ready && active ? "100% 0" : "0 0",
        ...(playing ? { animationDelay: `-${Math.round(playing)}ms` } : {}),
      }}
    />
  );
}
