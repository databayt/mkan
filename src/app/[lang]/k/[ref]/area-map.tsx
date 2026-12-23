"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

// mapbox-gl touches `window` at import time, so it loads in the browser only.
const ListingMap = dynamic(() => import("@/components/listings/listing-map"), { ssr: false });

/** The area's map, loaded as it comes near. The point it is given is already rounded (k-pure.ts). */
export function AreaMap({ latitude, longitude, label }: { latitude: number; longitude: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es[0]?.isIntersecting) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={box} className="k-map">
      {/* A finger on a phone scrolls the page over the map; a mouse drags it. */}
      {near && <ListingMap latitude={latitude} longitude={longitude} pinLabel={label} className="h-full w-full" disablePan={window.matchMedia("(pointer: coarse)").matches} />}
    </div>
  );
}
