"use client";

import { createTrackingApi, distanceMetres, etaLine, lastUpdatedLine, stopsBeforeLine, type DeliveryEta, type OrderRider, type RiderPosition, type SharedTrack } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { LngLatBounds, Map as MLMap, Marker, NavigationControl } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { mapStyle } from "@/lib/maplibre";
import { supabase } from "@/lib/supabase";
import { word } from "@ration/shared/src/words";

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
  const [rider, setRider] = useState<RiderPosition | null>(null);
  const info = useQuery({
    queryKey: ["order-rider", orderId, status, riderAssigned],
    queryFn: () => tracking.orderRider(orderId),
    enabled: riderAssigned,
    staleTime: 30_000,
  });
  // Live position.
  useEffect(() => {
    if (!riderId) return;
    tracking.getRiderPosition(riderId).then((p) => p && setRider(p)).catch(() => undefined);
    return tracking.subscribeRider(riderId, setRider);
  }, [riderId]);
  const eta = useDeliveryEta({ orderId }, !!riderId);
  return (
    <TrackingMap destination={destination} rider={rider} store={info.data?.store ?? null} pickedUp={info.data?.picked_up ?? !!riderId} heightClass={heightClass}>
      {riderAssigned ? <RiderCard info={info.data ?? null} loading={info.isLoading} /> : null}
      <TrackingStatus
        rider={rider}
        destination={destination}
        eta={eta}
        stopsBefore={info.data?.stops_before}
        waiting={riderId ? "Waiting for the delivery partner location…" : riderAssigned ? "Live location shows once your order is picked up." : "A delivery partner is assigned when your order is packed."}
      />
    </TrackingMap>
  );
}

/**
 * The same map for whoever holds a shared order's link (livemap), logged in or not: the page asks
 * share_track again and passes it in; the rider only from pickup to delivery, no names, phones or
 * prices. Nothing shows once the order is no longer on its way.
 */
export function SharedLiveMap({ token, data, heightClass = "h-80" }: { token: string; data: SharedTrack; heightClass?: string }) {
  const eta = useDeliveryEta({ token }, !!data.rider);
  if (!data.destination) return null;
  return (
    <TrackingMap destination={data.destination} rider={data.rider} store={data.store} pickedUp={data.picked_up} heightClass={heightClass}>
      <TrackingStatus
        rider={data.rider}
        destination={data.destination}
        eta={eta}
        stopsBefore={data.stops_before}
        waiting={data.picked_up ? "Waiting for the delivery partner location…" : data.rider_assigned ? "Live location shows once the order is picked up." : "A delivery partner is assigned when the order is packed."}
      />
    </TrackingMap>
  );
}

/** The time on the map (delivery-eta), refreshed every 20 seconds while the rider is on the way. */
function useDeliveryEta(by: { orderId: string } | { token: string }, onTheWay: boolean): DeliveryEta | null {
  const q = useQuery({
    queryKey: ["delivery-eta", "token" in by ? `t:${by.token}` : `o:${by.orderId}`],
    queryFn: () => tracking.eta(by),
    enabled: onTheWay,
    refetchInterval: onTheWay ? 20_000 : false,
    retry: false,
  });
  return onTheWay ? (q.data ?? null) : null;
}

type Reported = { lat: number; lng: number; updated_at: string };

/**
 * Under the map: the time from the road route ("About 6 min · 1.8 km by road") or the distance only
 * ("1.2 km away"), never a guessed time; "1 stop before yours"; "Last updated location" with its
 * time. The same words as the app (packages/api).
 */
function TrackingStatus({ rider, destination, eta, stopsBefore, waiting }: { rider: Reported | null; destination: { lat: number; lng: number }; eta: DeliveryEta | null; stopsBefore: number | null | undefined; waiting: string }) {
  const line = rider ? etaLine(eta, distanceMetres(rider, destination)) : null;
  const stops = rider ? stopsBeforeLine(eta?.on_the_way ? eta.stops_before : stopsBefore) : null;
  return (
    <div className="border-t border-line bg-card px-3 py-2 text-body" aria-live="polite">
      {rider && line ? (
        <>
          <p className="font-bold">{line}</p>
          {stops ? <p className="text-caption">{stops}</p> : null}
          <p className="text-caption text-muted">{lastUpdatedLine(rider.updated_at)}</p>
        </>
      ) : (
        <p className="text-muted">{waiting}</p>
      )}
    </div>
  );
}

/**
 * The map itself: the store, the delivery address and the gliding rider. It follows the rider until
 * the person moves or zooms the map; "Re-centre" follows again.
 */
function TrackingMap({ destination, rider, store, pickedUp, heightClass, children }: { destination: { lat: number; lng: number }; rider: { lat: number; lng: number } | null; store: { name: string; lat: number; lng: number } | null; pickedUp: boolean; heightClass: string; children: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const riderMarker = useRef<Marker | null>(null);
  const storeMarker = useRef<Marker | null>(null);
  const shown = useRef<[number, number] | null>(null);
  const anim = useRef<number | null>(null);
  const followRef = useRef(true);
  const [follow, setFollow] = useState(true);
  const [expanded, setExpanded] = useState(false);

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

  // Glide the rider to each new position; move the camera only when following and the rider is
  // leaving the view, so the map stays still while it is being used.
  const riderLat = rider?.lat ?? null;
  const riderLng = rider?.lng ?? null;
  useEffect(() => {
    const m = map.current;
    if (!m || riderLat === null || riderLng === null) return;
    const to: [number, number] = [riderLng, riderLat];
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
  }, [riderLat, riderLng, frame, destination.lat, destination.lng]);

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

  const button = "rounded-full border border-line bg-card/95 px-3 py-1.5 text-caption font-semibold shadow-sm hover:bg-mint";

  return (
    <div className={expanded ? "fixed inset-0 z-50 flex flex-col bg-card" : "overflow-hidden rounded-card border border-line"} role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined} aria-label={expanded ? word("common.liveDeliveryMap") : undefined}>
      <div className={`relative w-full ${expanded ? "flex-1" : heightClass}`}>
        <div ref={container} className="absolute inset-0 bg-mint" />
        <div className="absolute left-2 top-2 flex gap-2">
          <button type="button" className={button} onClick={() => setExpanded(!expanded)} aria-label={expanded ? word("tracking.closeTheFullScreen") : word("tracking.openTheMapFull")}>
            {expanded ? word("common.close2") : word("tracking.fullScreen")}
          </button>
          {!follow ? (
            <button type="button" className={button} onClick={() => { setFollowing(true); frame(700); }}>
              {word("common.reCentre")}
            </button>
          ) : null}
        </div>
      </div>
      {children}
    </div>
  );
}

/** Who is bringing the order: name, photo, deliveries done and a call button while it is on its way. */
function RiderCard({ info, loading }: { info: OrderRider | null; loading: boolean }) {
  if (loading || !info) return <div className="border-t border-line bg-card px-3 py-3 text-body text-muted">{word("common.deliveryPartnerAssigned")}</div>;
  return (
    <div className="flex items-center gap-3 border-t border-line bg-card px-3 py-3">
      {info.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={info.avatar_url} alt="" className="h-11 w-11 rounded-full object-cover" />
      ) : (
        <span aria-hidden className="grid h-11 w-11 place-items-center rounded-full bg-gold text-heading font-bold text-ink">{info.first_name.charAt(0).toUpperCase()}</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-semibold">{info.first_name}{word("common.isYourDeliveryPartner")}</p>
        <p className="truncate text-caption text-muted">
          {info.picked_up ? word("common.hasYourOrderAnd") : info.store ? word("common.headingToToPick", { name: info.store.name }) : word("common.headingToTheStore")}
          {info.deliveries ? word("common.withRationmart", { deliveries: info.deliveries, value: info.deliveries === 1 ? word("common.delivery2") : word("common.deliveries") }) : ""}
        </p>
      </div>
      {info.phone ? (
        <a href={`tel:+${info.phone.replace(/^\+/, "")}`} className="shrink-0 rounded-full bg-primary px-4 py-2 text-body font-semibold text-on-primary hover:bg-primary-dark" aria-label={word("common.call", { first_name: info.first_name })}>
          {word("tracking.call")}
        </a>
      ) : null}
    </div>
  );
}
