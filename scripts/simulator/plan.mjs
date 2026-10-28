// Ride simulation planner: turns an admin's simulation settings into a timeline of steps.
//
// Every step has two times:
//   at   - the time recorded in the database (what every screen, report and the timeline show).
//          Always realistic for its section, and never later than the moment the step is played.
//   play - when the worker carries it out (what the admin watches): real time for "realistic",
//          compressed for "adjustable", all at once for "instant".
// Durations are drawn fresh for every run within realistic ranges, so no two simulations look
// alike; "hiccups" add the delays, traffic and shop changes that happen in real life.
//
// Pure: no network or database. The worker supplies the store, address, slot windows, route and
// people, and runs the steps against the database (public.sim_run_step).

const SEC = 1000;
const MIN = 60 * SEC;
const IST_OFFSET = 330 * MIN; // slot windows are Indian times

export const SPEED_MODES = ["instant", "adjustable", "realistic"];

const toRad = (d) => (d * Math.PI) / 180;
export const distanceMetres = (a, b) => {
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const bearing = (a, b) => {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};
/** The point `metres` away from p in direction `deg`. */
export const offsetPoint = (p, metres, deg) => {
  const d = metres / 6371000;
  const b = toRad(deg);
  const lat1 = toRad(p.lat);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = toRad(p.lng) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: (lat2 * 180) / Math.PI, lng: (((lng2 * 180) / Math.PI + 540) % 360) - 180 };
};

/** Small deterministic random generator, so tests can repeat a run. */
export const seededRandom = (seed) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];

/**
 * A road path (from the router, or a gentle curve when the router is unavailable) turned into a
 * driving profile: where the vehicle is after t seconds, including speed changes, traffic and stops.
 */
export const buildDriveProfile = ({ path, rng, baseKmh, hiccups, stops = [] }) => {
  const pts = path.length >= 2 ? path : [path[0], path[0]];
  // Distance along the path at every point.
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + distanceMetres(pts[i - 1], pts[i]));
  const total = along[along.length - 1];
  // Speed varies along the way; with hiccups, one or two stretches of heavy traffic.
  const chunks = Math.max(4, Math.round(total / 350));
  const slowZones = hiccups ? Array.from({ length: rng() < 0.5 ? 1 : 2 }, () => ({ from: rng() * 0.8, len: 0.08 + rng() * 0.2, factor: 0.25 + rng() * 0.25 })) : [];
  const segs = [];
  let t = 0;
  for (let c = 0; c < chunks; c++) {
    const f0 = c / chunks;
    const f1 = (c + 1) / chunks;
    let kmh = baseKmh * (0.65 + rng() * 0.6);
    for (const z of slowZones) if (f0 < z.from + z.len && f1 > z.from) kmh *= z.factor;
    const metres = (f1 - f0) * total;
    const secs = metres / ((Math.max(kmh, 3) * 1000) / 3600);
    segs.push({ d0: f0 * total, d1: f1 * total, t0: t, t1: t + secs });
    t += secs;
  }
  // Stops (signals, other deliveries): the vehicle stands still at a point along the way.
  const pauses = stops.map((s) => ({ at: s.at * total, secs: s.secs })).sort((a, b) => a.at - b.at);
  for (const p of pauses) {
    const seg = segs.find((s) => p.at >= s.d0 && p.at <= s.d1) ?? segs[segs.length - 1];
    const tp = seg.t0 + ((p.at - seg.d0) / Math.max(seg.d1 - seg.d0, 1)) * (seg.t1 - seg.t0);
    const idx = segs.indexOf(seg);
    const before = { d0: seg.d0, d1: p.at, t0: seg.t0, t1: tp };
    const stand = { d0: p.at, d1: p.at, t0: tp, t1: tp + p.secs };
    const after = { d0: p.at, d1: seg.d1, t0: tp + p.secs, t1: seg.t1 + p.secs };
    segs.splice(idx, 1, before, stand, after);
    for (let k = idx + 3; k < segs.length; k++) {
      segs[k].t0 += p.secs;
      segs[k].t1 += p.secs;
    }
  }
  const duration = segs[segs.length - 1].t1;
  const pointAt = (d) => {
    let i = along.findIndex((x) => x >= d);
    if (i <= 0) i = 1;
    if (i === -1) i = along.length - 1;
    const a = pts[i - 1];
    const b = pts[i];
    const span = along[i] - along[i - 1] || 1;
    const f = Math.min(1, Math.max(0, (d - along[i - 1]) / span));
    return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, heading: bearing(a, b) };
  };
  /** Position after `secs` seconds of the drive. */
  const at = (secs) => {
    const s = Math.min(Math.max(secs, 0), duration);
    const seg = segs.find((x) => s >= x.t0 && s <= x.t1) ?? segs[segs.length - 1];
    const f = seg.t1 > seg.t0 ? (s - seg.t0) / (seg.t1 - seg.t0) : 1;
    return pointAt(seg.d0 + (seg.d1 - seg.d0) * f);
  };
  return { duration, metres: total, at };
};

/** A gentle curve between two points when no road route is available. */
export const curvedPath = (a, b, rng, n = 40) => {
  const mid = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
  const d = distanceMetres(a, b);
  const ctrl = offsetPoint(mid, d * (0.08 + rng() * 0.17) * (rng() < 0.5 ? -1 : 1), bearing(a, b) + 90);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return {
      lat: (1 - t) ** 2 * a.lat + 2 * (1 - t) * t * ctrl.lat + t ** 2 * b.lat,
      lng: (1 - t) ** 2 * a.lng + 2 * (1 - t) * t * ctrl.lng + t ** 2 * b.lng,
    };
  });
};

const CANCEL_REASONS = {
  dark_store: ["Some items are out of stock", "The store could not pack this order in time", "Item quality check failed: not sent"],
  godown: ["Items are out of stock for this slot", "The delivery van is unavailable for this slot", "Item quality check failed: not sent"],
  retailer: ["The retailer could not take this order", "Not enough stock for this order today", "The shop is closed for stock-taking"],
};
const PROPOSAL_NOTES = ["Only {n} left in stock", "This brand is short today", "Limited stock: reduced the quantity", "Sold out of this one this morning"];

/** Indian calendar day (year, month, day) for a moment. */
const istDay = (ms) => {
  const d = new Date(ms + IST_OFFSET);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
};
/** The moment of an Indian wall-clock time on a given Indian day, shifted by `days`. */
const istTime = (day, hhmm, days = 0) => {
  const [h, mi] = hhmm.split(":").map(Number);
  return Date.UTC(day.y, day.m, day.d + days, h, mi) - IST_OFFSET;
};

/**
 * Builds the steps. Returns { steps, slot, summary } where each step is
 * { index, action, args, at (ISO), play_at (ISO), label }.
 */
export const buildPlan = (input) => {
  const { config, store, address, now = Date.now(), rng = Math.random } = input;
  const kind = store.kind;
  const r = (min, max) => min + (max - min) * rng();
  const hiccups = config.hiccups !== false;
  const ending = config.ending || "delivered";
  const online = config.payment_method && config.payment_method !== "cod";
  const cod = !online;
  const speed = { mode: config.speed?.mode || "adjustable", factor: Math.max(1, Number(config.speed?.factor) || 10) };
  if (speed.mode === "realistic" && kind !== "dark_store") speed.mode = "adjustable";
  const people = input.people ?? {};
  const staff = people.staff ?? config.created_by;
  const shopPerson = people.shop ?? config.created_by;
  const rider = config.delivery?.rider_id ?? null;
  const shopDelivers = kind === "retailer" && config.delivery?.by === "shop";
  const storePt = { lat: store.lat, lng: store.lng };
  const doorPt = { lat: address.lat, lng: address.lng };

  // Timeline: events with a time t (seconds from the order for relative sections, epoch ms for 2-day)
  // and how the gap before them plays: "wait" (people thinking, overnight), "active" (work), "ride".
  const ev = [];
  const add = (action, t, gap, args = {}, label) => ev.push({ action, t, gap, args, label });

  // The drive from the store to the door, and the rider's way to the store.
  const routePath = input.route?.length >= 2 ? input.route : curvedPath(storePt, doorPt, rng);
  const routeMetres = routePath.reduce((s, p, i) => (i ? s + distanceMetres(routePath[i - 1], p) : 0), 0);
  const kmh = kind === "godown" ? r(16, 24) : kind === "retailer" ? r(14, 24) : r(17, 27);
  const signals = Array.from({ length: Math.floor((routeMetres / 1000) * r(0.4, 1.3)) }, () => ({ at: 0.1 + rng() * 0.8, secs: r(10, 55) }));
  let drive = buildDriveProfile({ path: routePath, rng, baseKmh: kmh, hiccups, stops: signals });
  const riderStart = shopDelivers
    ? storePt
    : input.riderLocation && distanceMetres(input.riderLocation, storePt) < 6000
      ? input.riderLocation
      : offsetPoint(storePt, r(700, 2400), r(0, 360));
  const approachSecs = shopDelivers ? r(0, 60) : (distanceMetres(riderStart, storePt) * 1.3) / ((r(16, 24) * 1000) / 3600);
  const handover = r(25, 120) + (cod ? r(20, 70) : 0);

  let slot = null;
  let absolute = false;

  if (kind === "dark_store") {
    let t = 0;
    add("create", t, "active", {}, "Order placed");
    if (online) add("pay", (t += r(15, 70)), "wait", {}, "Payment received");
    add("advance", (t += r(20, 100)), "wait", { status: "accepted", actor: staff }, "Store accepted");
    if (ending === "cancelled_by_store") {
      add("cancel", (t += r(40, 180)), "active", { reason: pick(rng, CANCEL_REASONS.dark_store), actor: staff }, "Cancelled by the store");
    } else {
      add("advance", (t += r(25, 80)), "active", { status: "packing", actor: staff }, "Packing");
      const tAssign = (t += r(0, 40));
      add("assign", tAssign, "active", { actor: staff }, "Rider assigned");
      t += r(110, 280) + (hiccups && rng() < 0.25 ? r(60, 200) : 0);
      add("advance", t, "active", { status: "ready", actor: staff }, "Packed, ready for pickup");
      t = Math.max(t + r(15, 80), tAssign + approachSecs) + (hiccups && rng() < 0.2 ? r(60, 240) : 0);
      add("advance", t, "active", { status: "picked_up", actor: rider }, "Picked up");
      add("advance", (t += r(8, 40)), "active", { status: "out_for_delivery", actor: rider }, "Out for delivery");
      add("arrive", (t += drive.duration), "ride", {}, "At the door");
      add("deliver", (t += handover), "active", { actor: rider }, "Delivered");
    }
  } else if (kind === "retailer") {
    let t = 0;
    const review = store.order_mode !== "auto";
    add("create", t, "active", {}, review ? "Sent to the shop" : "Order placed");
    const payGap = () => online && add("pay", (t += r(40, 400)), "wait", {}, "Payment received");
    if (review) {
      t += Math.max(120, r(180, Math.min((store.confirm_minutes || 60) * 60 * 0.8, 2400)));
      if (ending === "cancelled_by_store") {
        add("cancel", t, "wait", { reason: pick(rng, CANCEL_REASONS.retailer), actor: shopPerson }, "Shop declined");
      } else {
        const items = config.items ?? [];
        const canChange = items.some((i) => i.quantity > 1) || items.length > 1;
        const propose = canChange && (ending === "rejected_by_customer" || (hiccups && rng() < 0.45));
        if (propose) {
          const multi = items.filter((i) => i.quantity > 1);
          const line = multi.length ? pick(rng, multi) : pick(rng, items);
          const quantity = multi.length ? Math.max(1, Math.floor(r(1, line.quantity))) : 0;
          add("propose", t, "wait", { actor: shopPerson, reductions: [{ product_id: line.product_id, quantity }], note: pick(rng, PROPOSAL_NOTES).replace("{n}", String(quantity)) }, "Shop suggested a change");
          t += r(120, 1500);
          if (ending === "rejected_by_customer") {
            add("respond", t, "wait", { accept: false }, "Customer declined the change");
          } else {
            add("respond", t, "wait", { accept: true }, "Customer accepted the change");
            payGap();
          }
        } else {
          add("confirm", t, "wait", { actor: shopPerson }, "Shop confirmed");
          payGap();
        }
      }
    } else if (online) {
      add("pay", (t += r(20, 90)), "wait", {}, "Payment received");
    }
    const ended = ev.some((e) => e.action === "cancel" || (e.action === "respond" && e.args.accept === false));
    if (!ended) {
      add("advance", (t += r(60, 600)), "wait", { status: "accepted", actor: shopPerson }, "Shop accepted");
      if (!review && ending === "cancelled_by_store") {
        add("cancel", (t += r(120, 900)), "active", { reason: pick(rng, CANCEL_REASONS.retailer), actor: shopPerson }, "Cancelled by the shop");
      } else {
        let tAssign = null;
        if (shopDelivers) add("assign", (tAssign = t += r(30, 300)), "active", { actor: shopPerson }, "Delivery person assigned");
        add("advance", (t += r(120, 900)), "active", { status: "packing", actor: shopPerson }, "Packing");
        t += r(600, 2700) + (hiccups && rng() < 0.25 ? r(300, 1200) : 0);
        if (!shopDelivers) add("assign", (tAssign = t - r(0, 300)), "active", { actor: shopPerson }, "Rider assigned");
        add("advance", t, "active", { status: "ready", actor: shopPerson }, "Ready for pickup");
        t = Math.max(t + r(60, 900), tAssign + approachSecs) + (hiccups && rng() < 0.2 ? r(120, 600) : 0);
        add("advance", t, "active", { status: "picked_up", actor: rider }, "Picked up");
        add("advance", (t += r(20, 180)), "active", { status: "out_for_delivery", actor: rider }, "Out for delivery");
        add("arrive", (t += drive.duration), "ride", {}, "At the door");
        add("deliver", (t += handover + r(60, 300)), "active", { actor: rider }, "Delivered");
      }
    }
    // Events are added in time order except an assignment placed before "ready"; sort them.
    ev.sort((a, b) => a.t - b.t);
  } else if (kind === "godown") {
    absolute = true;
    const windows = (input.windows?.length ? input.windows : [{ start_time: "09:00", end_time: "13:00" }, { start_time: "17:00", end_time: "21:00" }])
      .map((w) => ({ start: w.start_time.slice(0, 5), end: w.end_time.slice(0, 5) }))
      .sort((a, b) => a.start.localeCompare(b.start));
    // The van's route: other deliveries first (stops along the way), then this door.
    const today = istDay(now);
    let chosen = null;
    for (let back = 0; back < 8 && !chosen; back++) {
      for (const w of [...windows].reverse()) {
        const ws = istTime(today, w.start, -back);
        const we = istTime(today, w.end, -back);
        const leave = ws + r(0, 20) * MIN;
        const earliest = leave + drive.duration * SEC + handover * SEC + 3 * MIN;
        const latest = Math.min(we - 5 * MIN, now - 2 * MIN);
        if (earliest <= latest) {
          chosen = { ws, we, leave, delivered: earliest + rng() * (latest - earliest) };
          break;
        }
      }
    }
    if (!chosen) throw new Error("No delivery slot fits this simulation; add slot windows to the godown.");
    slot = { start: new Date(chosen.ws).toISOString(), end: new Date(chosen.we).toISOString() };
    // Time not spent driving to this door went to the van's other stops on the way.
    const arrive = chosen.delivered - handover * SEC;
    const otherStops = (arrive - chosen.leave) / SEC - drive.duration;
    if (otherStops > 60) {
      const n = Math.max(1, Math.round(otherStops / r(240, 480)));
      const parts = Array.from({ length: n }, () => r(0.5, 1.5));
      const sum = parts.reduce((a, b) => a + b, 0);
      drive = buildDriveProfile({ path: routePath, rng, baseKmh: kmh, hiccups, stops: [...signals, ...parts.map((p) => ({ at: 0.05 + rng() * 0.85, secs: (p / sum) * otherStops }))] });
    }
    const lead = Math.max(1, store.slot_lead_days ?? 1) + (rng() < 0.3 ? 1 : 0);
    const slotDay = istDay(chosen.ws);
    const placedAt = istTime(slotDay, "08:00", -lead) + r(0, 13.5 * 60) * MIN;
    const loaded = chosen.leave - r(2, 8) * MIN;
    const ready = loaded - r(10, 60) * MIN;
    const packing = Math.max(placedAt + 40 * MIN, ready - r(30, 90) * MIN);
    let t = placedAt;
    add("create", t, "active", { slot_start: slot.start, slot_end: slot.end }, "Order placed");
    if (online) add("pay", (t += r(20, 80) * SEC), "wait", {}, "Payment received");
    add("advance", (t += r(5, 60) * MIN), "wait", { status: "accepted", actor: staff }, "Godown accepted");
    if (ending === "cancelled_by_store") {
      add("cancel", Math.max(t + 10 * MIN, packing), "wait", { reason: pick(rng, CANCEL_REASONS.godown), actor: staff }, "Cancelled by the godown");
    } else {
      add("advance", packing, "wait", { status: "packing", actor: staff }, "Packing");
      add("advance", ready, "active", { status: "ready", actor: staff }, "Packed");
      add("assign", ready + r(1, 8) * MIN, "active", { actor: staff }, "Van and driver assigned");
      add("advance", loaded, "active", { status: "picked_up", actor: rider }, "Loaded on the van");
      add("advance", chosen.leave, "active", { status: "out_for_delivery", actor: rider }, "Out for delivery");
      add("arrive", arrive, "ride", {}, "At the door");
      add("deliver", chosen.delivered, "active", { actor: rider }, "Delivered");
    }
  } else {
    throw new Error(`Unknown location type ${kind}`);
  }

  // Playback: how long each gap takes on the admin's screen (never longer than in the recording,
  // so recorded times never run ahead of the moment they are written).
  const toMs = (e) => (absolute ? e.t : e.t * SEC);
  const playGap = (gapMs, gap) => {
    if (speed.mode === "instant") return 0;
    if (speed.mode === "realistic") return gapMs;
    const scaled = gapMs / speed.factor;
    if (gap === "ride") return Math.min(gapMs, Math.max(scaled, 20 * SEC));
    if (gap === "wait") return Math.min(gapMs, Math.min(scaled, 8 * SEC));
    return Math.min(gapMs, Math.min(Math.max(scaled, 1.5 * SEC), 45 * SEC));
  };
  let play = 0;
  const timeline = ev.map((e, i) => {
    if (i > 0) play += playGap(toMs(e) - toMs(ev[i - 1]), e.gap);
    return { ...e, playMs: play };
  });
  const totalPlay = play;
  const endReal = now + totalPlay;
  // Relative sections end on the moment the last step plays; 2-day times are already set in the past.
  const lastT = toMs(timeline[timeline.length - 1]);
  const recorded = (e) => (absolute ? toMs(e) : endReal - (lastT - toMs(e)));

  const steps = [];
  const push = (action, at, playAt, args = {}, label) => steps.push({ action, at: new Date(at).toISOString(), play_at: new Date(playAt).toISOString(), args, ...(label ? { label } : {}) });

  const playOf = (action, status) => timeline.find((e) => e.action === action && (!status || e.args.status === status));
  const assignE = playOf("assign");
  const pickupE = playOf("advance", "picked_up");
  const ofdE = playOf("advance", "out_for_delivery");
  const arriveE = playOf("arrive");

  for (const e of timeline) {
    const at = recorded(e);
    const playAt = now + e.playMs;
    if (e.action === "arrive") continue; // positions below cover the drive
    push(e.action, at, playAt, { ...e.args, label: e.label }, e.label);
    // The rider heads to the store from the assignment until pickup (only the store sees this).
    if (e === assignE && pickupE && rider) {
      const span = pickupE.playMs - assignE.playMs;
      const n = speed.mode === "instant" ? 0 : Math.min(60, Math.max(2, Math.round(span / (3 * SEC))));
      const approach = buildDriveProfile({ path: curvedPath(riderStart, storePt, rng, 20), rng, baseKmh: 20, hiccups: false });
      push("position", at, playAt, { ...approach.at(0) });
      for (let k = 1; k <= n; k++) push("position", at, playAt + (span * k) / (n + 1), { ...approach.at((approach.duration * k) / n) });
    }
    if (e === pickupE) push("position", at, playAt, { ...storePt, heading: null });
    // The drive: positions spread over the ride's playback, following the driving profile.
    if (e === ofdE && arriveE) {
      const span = arriveE.playMs - ofdE.playMs;
      const every = speed.mode === "realistic" ? 4 * SEC : 2 * SEC;
      const n = speed.mode === "instant" ? 0 : Math.min(400, Math.max(6, Math.round(span / every)));
      for (let k = 1; k <= n; k++) push("position", at, playAt + (span * k) / n, { ...drive.at((drive.duration * k) / n) });
      push("position", recorded(arriveE), now + arriveE.playMs, { ...doorPt, heading: null });
    }
  }
  const last = timeline[timeline.length - 1];
  push("finish", recorded(last), now + last.playMs, { label: ending === "delivered" ? "Delivered" : last.label }, ending === "delivered" ? "Delivered" : last.label);

  steps.sort((a, b) => a.play_at.localeCompare(b.play_at)); // stable: equal times keep their order
  steps.forEach((s, i) => (s.index = i));
  return {
    steps,
    slot,
    summary: {
      kind,
      speed,
      route_km: Math.round(routeMetres / 100) / 10,
      recorded_minutes: Math.round((lastT - toMs(timeline[0])) / MIN),
      play_seconds: Math.round(totalPlay / SEC),
    },
  };
};
