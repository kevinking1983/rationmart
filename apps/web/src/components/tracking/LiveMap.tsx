"use client";

import { createTrackingApi, distanceMetres, estimateMinutes, type OrderRider, type RiderPosition } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { LngLatBounds, Map as MLMap, Marker, NavigationControl } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";

import { mapStyle } from "@/lib/maplibre";
import { supabase } from "@/lib/supabase";

interface Props {
  orderId: string;
  /** The rider whose live position may be shown (only once the order is picked up). */
  riderId: string | null;
  /** A rider is assigned (their details show from then on, before the position does). */
  riderAssigned: boolean;
  /** Order status, so the rider details refresh when it changes. */
  status: string;
  destination: { lat: number; lng: number };
  heightClass?: string;
}

const tracking = createTrackingApi(supabase);

const pin = (color: string, label: string) => {
  const el = document.createElement("div");
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", label);
  el.title = label;
  el.style.cssText = `width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};border:2px solid #fff;box-shadow:0 2px 6px rgba(18,60,45,.35)`;
  return el;
};

const riderEl = () => {
  const el = document.createElement("div");
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", "Delivery partner");
  el.style.cssText = "width:38px;height:38px;border-radius:50%;background:#D9A441;border:3px solid #fff;box-shadow:0 2px 8px rgba(18,60,45,.4);display:grid;place-items:center;font-size:19px";
  el.textContent = "🛵";
  return el;
};

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * Live delivery map: the store, the delivery address and the rider's position streamed over
 * realtime. It follows the rider until the customer moves or zooms the map; "Re-centre" follows
 * again. The rider glides between positions instead of jumping. In the page, scrolling passes
 * over the map (two fingers / Ctrl + scroll move it); the full-screen view takes every gesture.
 */
export function LiveMap({ orderId, riderId, riderAssigned, status, destination, heightClass = "h-72" }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const riderMarker = useRef<Marker | null>(null);
  const storeMarker = useRef<Marker | null>(null);
  const shown = useRef<[number, number] | null>(null);
  const anim = useRef<number | null>(null);
  const followRef = useRef(true);
  const [rider, setRider] = useState<RiderPosition | null>(null);
  const [follow, setFollow] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const info = useQuery({
    queryKey: ["order-rider", orderId, status, riderAssigned],
    queryFn: () => tracking.orderRider(orderId),
    enabled: riderAssigned,
    staleTime: 30_000,
  });
  const store = info.data?.store ?? null;
  const pickedUp = info.data?.picked_up ?? !!riderId;

  const setFollowing = (on: boolean) => {
    followRef.current = on;
    setFollow(on);
  };

  /** Frames the rider (when known), the address and, before pickup, the store. */
  const frame = useCallback(
    (duration: number) => {
      const m = map.current;
      if (!m) return;
      const pts: [number, number][] = [[destination.lng, destination.lat]];
      if (shown.current) pts.push(shown.current);
      if (store && !pickedUp) pts.push([store.lng, store.lat]);
      if (pts.length === 1) return void m.easeTo({ center: pts[0], zoom: 15, duration });
      const b = pts.reduce((acc, p) => acc.extend(p), new LngLatBounds(pts[0], pts[0]));
      m.fitBounds(b, { padding: { top: 70, bottom: 70, left: 60, right: 60 }, maxZoom: 16.5, duration });
    },
    [destination.lat, destination.lng, store, pickedUp],
  );

  const frameRef = useRef(frame);
  useEffect(() => {
    frameRef.current = frame;
  }, [frame]);

  // The map, created once per order.
  useEffect(() => {
    if (!container.current || map.current) return;
    const m = new MLMap({
      container: container.current,
      style: mapStyle(),
      center: [destination.lng, destination.lat],
      zoom: 14,
      attributionControl: { compact: true },
      cooperativeGestures: true,
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    new Marker({ element: pin("#20543B", "Delivery address") }).setLngLat([destination.lng, destination.lat]).addTo(m);
    // Only a person's gesture (it carries the browser event) stops following, not our own camera moves.
    const stop = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent && followRef.current) setFollowing(false);
    };
    m.on("dragstart", stop);
    m.on("zoomstart", stop);
    m.on("rotatestart", stop);
    m.on("pitchstart", stop);
    map.current = m;
    return () => {
      if (anim.current) cancelAnimationFrame(anim.current);
      m.remove();
      map.current = null;
      riderMarker.current = null;
      storeMarker.current = null;
      shown.current = null;
    };
    // The map is created once; the destination is fixed for an order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The store pin, once the rider details say which store.
  useEffect(() => {
    const m = map.current;
    if (!m || !store || storeMarker.current) return;
    storeMarker.current = new Marker({ element: pin("#3D805A", store.name) }).setLngLat([store.lng, store.lat]).addTo(m);
    if (followRef.current) frame(600);
  }, [store, frame]);

  // Live position.
  useEffect(() => {
    if (!riderId) return;
    tracking.getRiderPosition(riderId).then((p) => p && setRider(p)).catch(() => undefined);
    return tracking.subscribeRider(riderId, setRider);
  }, [riderId]);

  // Glide the rider to each new position; move the camera only when following and the rider is
  // leaving the view, so the map stays still while it is being used.
  useEffect(() => {
    const m = map.current;
    if (!m || !rider) return;
    const to: [number, number] = [rider.lng, rider.lat];
    if (!riderMarker.current || !shown.current) {
      shown.current = to;
      riderMarker.current = new Marker({ element: riderEl() }).setLngLat(to).addTo(m);
      if (followRef.current) frame(800);
      return;
    }
    const from = shown.current;
    if (anim.current) cancelAnimationFrame(anim.current);
    const start = performance.now();
    const ms = 1200;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const k = ease(t);
      const p: [number, number] = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
      shown.current = p;
      riderMarker.current?.setLngLat(p);
      if (t < 1) anim.current = requestAnimationFrame(step);
      else anim.current = null;
    };
    anim.current = requestAnimationFrame(step);
    if (followRef.current && !m.isMoving()) {
      const b = m.getBounds();
      const lngPad = (b.getEast() - b.getWest()) * 0.12;
      const latPad = (b.getNorth() - b.getSouth()) * 0.12;
      const inner = new LngLatBounds([b.getWest() + lngPad, b.getSouth() + latPad], [b.getEast() - lngPad, b.getNorth() - latPad]);
      if (!inner.contains(to) || !b.contains([destination.lng, destination.lat])) {
        shown.current = to;
        frame(900);
        shown.current = from;
      }
    }
  }, [rider, frame, destination.lat, destination.lng]);

  // Full screen: every gesture goes to the map; Escape closes; the page does not scroll behind it.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (expanded) m.cooperativeGestures.disable();
    else m.cooperativeGestures.enable();
    requestAnimationFrame(() => {
      m.resize();
      if (followRef.current) frameRef.current(0);
    });
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExpanded(false);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  const metres = rider ? distanceMetres(rider, destination) : null;
  const button = "rounded-full border border-border bg-surface/95 px-3 py-1.5 text-xs font-semibold shadow-sm hover:bg-primary-tint";

  return (
    <div className={expanded ? "fixed inset-0 z-50 flex flex-col bg-surface" : "overflow-hidden rounded-card border border-border"} role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined} aria-label={expanded ? "Live delivery map" : undefined}>
      <div className={`relative w-full ${expanded ? "flex-1" : heightClass}`}>
        <div ref={container} className="absolute inset-0 bg-primary-tint" />
        <div className="absolute left-2 top-2 flex gap-2">
          <button type="button" className={button} onClick={() => setExpanded(!expanded)} aria-label={expanded ? "Close the full-screen map" : "Open the map full screen"}>
            {expanded ? "✕ Close" : "⤢ Full screen"}
          </button>
          {!follow ? (
            <button type="button" className={button} onClick={() => { setFollowing(true); frame(700); }}>
              ◎ Re-centre
            </button>
          ) : null}
        </div>
      </div>
      {riderAssigned ? <RiderCard info={info.data ?? null} loading={info.isLoading} /> : null}
      <div className="flex items-center justify-between bg-surface px-3 py-2 text-sm">
        {rider && metres !== null ? (
          <>
            <span><b>{(metres / 1000).toFixed(1)} km</b> away · about {estimateMinutes(metres)} min</span>
            <span className="text-xs text-muted">updated {new Date(rider.updated_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}</span>
          </>
        ) : riderId ? (
          <span className="text-muted">Waiting for the delivery partner location…</span>
        ) : riderAssigned ? (
          <span className="text-muted">Live location shows once your order is picked up.</span>
        ) : (
          <span className="text-muted">A delivery partner is assigned when your order is packed.</span>
        )}
      </div>
    </div>
  );
}

/** Who is bringing the order: name, photo, deliveries done and a call button while it is on its way. */
function RiderCard({ info, loading }: { info: OrderRider | null; loading: boolean }) {
  if (loading || !info) return <div className="border-t border-border bg-surface px-3 py-3 text-sm text-muted">Delivery partner assigned…</div>;
  return (
    <div className="flex items-center gap-3 border-t border-border bg-surface px-3 py-3">
      {info.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={info.avatar_url} alt="" className="h-11 w-11 rounded-full object-cover" />
      ) : (
        <span aria-hidden className="grid h-11 w-11 place-items-center rounded-full bg-accent text-lg font-bold text-ink">{info.first_name.charAt(0).toUpperCase()}</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{info.first_name} is your delivery partner</p>
        <p className="truncate text-xs text-muted">
          {info.picked_up ? "Has your order and is on the way" : info.store ? `Heading to ${info.store.name} to pick up your order` : "Heading to the store to pick up your order"}
          {info.deliveries ? ` · ${info.deliveries} ${info.deliveries === 1 ? "delivery" : "deliveries"} with RationMart` : ""}
        </p>
      </div>
      {info.phone ? (
        <a href={`tel:+${info.phone.replace(/^\+/, "")}`} className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-dark" aria-label={`Call ${info.first_name}`}>
          📞 Call
        </a>
      ) : null}
    </div>
  );
}
