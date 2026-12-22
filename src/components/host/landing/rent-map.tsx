"use client";

import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";

mapboxgl.accessToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? "";

export interface RentPin {
  zone: string;
  name: string;
  label: string;
  lat: number;
  lng: number;
}

const KIGALI: [number, number] = [30.09, -1.953];

/** One price pill per area; picking one picks the area. */
export default function RentMap({ pins, picked, onPick }: { pins: RentPin[]; picked: string; onPick: (zone: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<mapboxgl.Map | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    if (!box.current || !mapboxgl.accessToken) return;
    const m = new mapboxgl.Map({
      container: box.current,
      style: "mapbox://styles/mapbox/streets-v12",
      center: KIGALI,
      zoom: 11.3,
      attributionControl: false,
      // The page scrolls past the map; only the buttons and a two-finger move change it.
      cooperativeGestures: true,
    });
    m.addControl(new mapboxgl.AttributionControl({ compact: true }));
    m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "bottom-right");
    setMap(m);
    return () => {
      setMap(null);
      m.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const markers = pins.map((p) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "hl-pin";
      el.textContent = p.label;
      el.setAttribute("aria-label", `${p.name}, ${p.label}`);
      el.setAttribute("aria-pressed", String(p.zone === picked));
      el.addEventListener("click", () => pick.current(p.zone));
      return new mapboxgl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map);
    });
    return () => markers.forEach((m) => m.remove());
  }, [map, pins, picked]);

  return <div ref={box} className="h-full w-full" />;
}
