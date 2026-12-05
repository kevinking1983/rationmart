"use client";

import { EMPTY_NOTE, fillNote, noteToSave, saveNoteDefault, savedNoteOf, type DeliveryNote } from "@ration/api";
import { OrderError, cartIssuesBlock, newOrderTry, closedNotice, codBlockedText, deliveryPromise, floorLiftLine, honestPromise, openingSoonLine, describeForOthersError, describeOrderError, firstName, formatSlot, forWhomOfKind, gstinValid, PAYMENT_FAILED_MESSAGE, PaymentFailedError, priceChangedTotal, ridersPaused, settlePayment, shopOrderPromise, slotLabel, storeIdOf, walletSplit, type Address, type ForWhom, type PlaceOrderResult } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { ListAddedNote } from "@/components/checkout/ListAddedNote";
import { Icon } from "@/components/account/icons";
import { StoreClosedNotice } from "@/components/catalog/StoreGate";
import { BillRows } from "@/components/checkout/BillRows";
import { BusinessProfileCard } from "@/components/checkout/BusinessProfileCard";
import { CartLines, CloseDish, Coupons, DeliveryInstructions, DontForget, FreeDeliveryBar, orderNote, RefundsNote, TipCard, type Instruction } from "@/components/checkout/CartPieces";
import { receiverProblem } from "@/components/checkout/checkoutRules";
import { EMPTY_RECEIVER, NewAddressQuestion, receiverAddress, WhoForRow, WhoForSheet, type Receiver } from "@/components/checkout/WhoFor";
import { useLocationModal } from "@/components/location/LocationModal";
import { OpeningSoonNotice, useOpeningSoonOn } from "@/components/location/OpeningSoon";
import { InviteOnlyNotice, useSectionStatus } from "@/components/sections/sections";
import { Button, Card } from "@/components/ui";
import { analytics } from "@/lib/analytics";
import { addressesApi, b2bOrdersApi, catalogApi, couponsApi, forOthersApi, ordersApi, pricingApi, queryKeys, sectionsApi, storesApi } from "@/lib/api";
import { useBusinessProfile } from "@/lib/b2b";
import { useMyDues } from "@/lib/door";
import { openCheckout, usePaymentOptions } from "@/lib/payments";
// checkout build (point 26): the busy rule re-checked every minute; the gateway's page made ready early.
import { useCartBusy, useWarmGateway } from "@/lib/checkoutReady";
import { shareMessage, shareNote, type ShareResult } from "@/lib/share";
import { webTimer } from "@/lib/speed";
import { useWalletOn } from "@/lib/wallet";
import { useAppearance } from "@/stores/appearance";
import { useAuth } from "@/stores/auth";
import { selectCount, useCart, useCartLines } from "@/stores/cart";
import { useCatalogSource, useLocation, type DeliveryLocation } from "@/stores/location";
import { computeB2bBill, computeBill, couponDiscount, formatInr, isVanSlot, legacyFeeRules, MAX_TIP, smallCartFeeFor, type Bill, type CouponRule, type PaymentMethod } from "@ration/shared";
// b2border build (0151): the B2B checkout (delivery time, coupons, wallet, pay online now, cancelling note, Buy again).
import { B2B_CANCEL_NOTE, businessDetailsComplete, deliveryTimeWords, receivingWords } from "@ration/api";
import { BuyAgainRow } from "@/components/home/rows";
import { word } from "@ration/shared/src/words";

/** UPI first; cards and netbanking under "More ways to pay". The RATION wallet is a switch on top (0089). */
type PayChoice = "upi" | "card" | "netbanking" | "cod";
const ONLINE: PayChoice[] = ["upi", "card", "netbanking"];
const PAY_LABEL: Record<PayChoice | "ration_wallet", string> = { upi: "UPI", card: "Card", netbanking: "Netbanking", cod: "Cash on delivery", ration_wallet: "RationMart wallet" };
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Cart and checkout (mockup screens 5 and 6; w-account build): who it is for, free delivery, the
 * lines with replacements for what ran out, "Don't forget", offers, delivery instructions, the tip,
 * how to pay, the bill with "You save", and a sticky footer with the address, the way to pay and Place
 * order. B2B carts keep their own rules (no tip or fees; the business details). b2border build (0151):
 * B2B also has coupons (B2B as an audience), the wallet, a delivery time inside the receiving hours,
 * Buy again from Business orders, "Pay online now" at a shop that accepts at once, and the
 * Cancelling and refunds note.
 */
export default function CheckoutPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const lines = useCartLines();
  const count = useCart(selectCount);
  const { couponCode, tip, setCoupon, setTip, clear, priceAt } = useCart();
  const atStore = useCart((s) => !!storeIdOf(s.storeId));
  const { location, store, status, section, selectSavedAddress, setLocation } = useLocation();
  // Opening soon (0116): no store serves yet; checking out says so, with the waitlist.
  const openingSoon = useOpeningSoonOn();
  // Honest while Opening soon (waitlist build): no delivery time before a store opens.
  const soonInfo = useLocation((s) => s.openingSoon);
  const sectionStatus = useSectionStatus(section);
  // Opening the cart with items goes to the demand report (checkouts that never became an order).
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current || !lines.length) return;
    viewed.current = true;
    analytics.track({
      event: "checkout_view", section, store_id: store?.id ?? null, quantity: lines.length,
      payload: { lines: lines.slice(0, 40).map((l) => ({ product_id: l.productId, quantity: l.quantity, available: l.available })) },
    });
  }, [lines, section, store?.id]);
  const { open: openLocation, openFor } = useLocationModal();
  const authStatus = useAuth((s) => s.status);
  const profile = useAuth((s) => s.profile);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  // Online payment only when the server has a gateway's keys (payment-options), never from the build.
  const paymentOptions = usePaymentOptions();
  const onlineOk = paymentOptions.online;
  // The assistant may have opened checkout with the method the customer said; they still choose and pay.
  const [chosenPay, setPay] = useState<PayChoice | null>(() => {
    const asked = useCart.getState().prefillPay;
    return asked === "online" ? "upi" : asked === "ration_wallet" ? null : asked;
  });
  // The RATION wallet pays what it can (on unless the customer turns it off); the rest by the method chosen below.
  const [walletOff, setWalletOff] = useState(false);
  const [moreWays, setMoreWays] = useState(false);
  useEffect(() => {
    if (useCart.getState().prefillPay) useCart.getState().setPrefillPay(null);
  }, []);
  const [ticked, setTicked] = useState<Instruction[]>([]);
  const [typedNote, setTypedNote] = useState("");
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState<ShareResult | null>(null);
  const key = useRef(newKey());
  // Easy mode: fewer buttons; the discovery rows (the dish card, Don't forget) and Share cart go.
  const { easyMode } = useAppearance();

  useEffect(() => {
    if (authStatus === "signed_out") router.replace("/login?next=/checkout");
  }, [authStatus, router]);

  // --- Who is this order for (0120) ---------------------------------------------------------
  const b2b = section === "b2b";
  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });
  const addressId = location?.addressId ?? null;
  const current: Address | undefined = addresses.data?.find((a) => a.id === addressId);
  // checkout build (0176, point 127): the saved address's delivery note and tiles fill in the
  // instructions when it is chosen (read from the account); a change is for this order unless
  // "Save for next time at this address" is ticked (ticked by default while nothing is saved yet).
  // Business orders have their own note for the shop: not filled.
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<DeliveryNote>(EMPTY_NOTE);
  const [saveNote, setSaveNote] = useState<boolean | null>(null);
  if (!b2b && current && notesFor !== current.id) {
    // Adjusting state while rendering when the address changes (React's own pattern, no extra render pass).
    const next = savedNoteOf(current);
    const filled = fillNote(savedNote, { note: typedNote, tiles: ticked }, next);
    setNotesFor(current.id);
    setSavedNote(next);
    setTicked(filled.tiles as Instruction[]);
    setTypedNote(filled.note);
    setSaveNote(null);
  }
  const notesHere = !b2b && !!current && notesFor === current.id;
  const saveDefault = notesHere ? saveNoteDefault(savedNote, { note: typedNote, tiles: ticked }) : null;
  const [sheet, setSheet] = useState(false);
  const [receiver, setReceiver] = useState<Receiver>(EMPTY_RECEIVER);
  // Someone else, not saved: their address is made fresh at each try at placing the order, from
  // what was confirmed with "Deliver to <name>" (a copy: editing the sheet afterwards and closing it
  // without Deliver changes nothing).
  const [confirmed, setSentTo] = useState<Receiver | null>(null);
  // It applies while the delivery point is still theirs: a new location chosen elsewhere ends it.
  const sentTo = confirmed?.point && location && !location.addressId
    && Math.abs(location.lat - confirmed.point.lat) < 1e-6 && Math.abs(location.lng - confirmed.point.lng) < 1e-6 ? confirmed : null;
  const pending = !!sentTo;
  const forWhom: ForWhom = pending ? "someone_else" : forWhomOfKind(current?.kind);
  const [choice, setChoice] = useState<ForWhom>(forWhom);
  const who = sentTo ? firstName(sentTo.name) : current?.kind === "family" ? current.for_name ?? current.recipient_name : current?.kind === "someone_else" ? firstName(current.recipient_name) : null;
  // The customer's own delivery point before ordering for someone else comes back after the order.
  const ownBefore = useRef<DeliveryLocation | null>(null);
  const keepOwn = () => {
    if (!ownBefore.current && location && forWhom === "me" && !pending) ownBefore.current = location;
  };
  const [deliverError, setDeliverError] = useState<string | null>(null);
  // Leaving checkout without ordering: the customer's own delivery point comes back too (the
  // receiver's point is saved in the location store, which the rest of the site shops from).
  const placed = useRef(false);
  useEffect(() => () => {
    if (!placed.current && ownBefore.current) void useLocation.getState().setLocation(ownBefore.current);
  }, []);
  const deliver = useMutation({
    mutationFn: async () => {
      const problem = receiverProblem(receiver);
      if (problem) throw new Error(problem);
      const p = receiver.point!;
      const served = await storesApi.findServingAll(p.lat, p.lng);
      if (!served[section]) throw new Error("We don't deliver there yet. Try another point, or ask them for their location.");
      keepOwn();
      if (receiver.save) {
        const a = await addressesApi.create(userId, receiverAddress({ ...receiver, save: true }));
        await qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
        await selectSavedAddress(a);
        setSentTo(null);
      } else {
        const first = firstName(receiver.name) ?? "Someone else";
        await setLocation({ lat: p.lat, lng: p.lng, label: first, line1: [receiver.house.trim(), p.line1 || p.label].filter(Boolean).join(", "), city: p.city, state: p.state, pincode: p.pincode });
        setSentTo({ ...receiver, point: { ...p }, save: false });
      }
      if (receiver.note.trim()) setTypedNote(receiver.note.trim());
    },
    onSuccess: () => { setDeliverError(null); setSheet(false); },
    onError: (e) => setDeliverError(e instanceof Error && !("code" in e) ? e.message : describeForOthersError(e)),
  });
  const pickAddress = async (a: Address) => {
    if (a.kind !== "mine") keepOwn();
    else ownBefore.current = null;
    setSentTo(null);
    await selectSavedAddress(a);
    setSheet(false);
  };
  // "Is this order for someone else?": a point that isn't one of the customer's saved addresses,
  // far from all of them (a fixed rule in Settings, never asked without a saved address of their own).
  const [askedNew, setAskedNew] = useState<string | null>(null);
  const pointKey = location ? `${location.lat.toFixed(5)},${location.lng.toFixed(5)}` : "";
  const isNew = useQuery({
    queryKey: ["address-is-new", pointKey],
    queryFn: () => forOthersApi.addressIsNew(location!.lat, location!.lng),
    enabled: !!userId && !!location && !addressId && !pending && !b2b,
    staleTime: 5 * 60_000,
  });
  const showNewQuestion = !!isNew.data && !addressId && !pending && !b2b && askedNew !== pointKey;

  // The coupons offered here (store, area and customer targeting, 0087); a private code the customer
  // typed is looked up on its own (it is never listed). b2bfix: with the delivery point's PIN code (a saved
  // address's, or the receiver's), so a coupon aimed at PIN codes is found as the order will be.
  const couponPin = location?.pincode || null;
  const coupons = useQuery({ queryKey: [...queryKeys.coupons, store?.id ?? "", couponPin ?? ""], queryFn: () => couponsApi.list(store?.id ?? null, couponPin) });
  const listed = useMemo(() => coupons.data?.find((c) => c.code.toUpperCase() === (couponCode ?? "").toUpperCase()) ?? null, [coupons.data, couponCode]);
  const typed = useQuery({
    queryKey: ["coupon-code", couponCode, store?.id ?? "", couponPin ?? ""],
    queryFn: () => couponsApi.lookup(couponCode ?? "", store?.id ?? null, couponPin),
    enabled: !!couponCode && coupons.isSuccess && !listed,
  });
  const coupon = listed ?? typed.data ?? null;
  // pricing build (0141): the store's fees and minimum (Console > Pricing and margins); with the
  // saved address, the 2-day slots where a van already passes nearby (a lower minimum). Until they
  // load, the store's own numbers; the server works the bill out again either way.
  const feeRules = useQuery({
    queryKey: ["fee-rules", store?.id ?? "", addressId ?? ""],
    queryFn: () => pricingApi.forStore(store!.id, addressId),
    enabled: !!store,
    staleTime: 60_000,
  });
  const rules = useMemo(
    () => feeRules.data ?? legacyFeeRules(store ?? { min_order_amount: 0, delivery_fee: 0, free_delivery_above: 0 }, b2b ? "b2b" : section === "two_day" ? "two_day" : "ten_min"),
    [feeRules.data, store, b2b, section],
  );
  // Carry bags (review point 3): ticked by default, easy to untick, its own bill line.
  const [carryBags, setCarryBags] = useState(true);
  // B2B: the shop's prices plus its delivery fee and the coupon (0151); no tip or RATION fees.
  const bill: B2bBill = useMemo(
    () => (b2b ? b2bBillWith(computeB2bBill(lines, rules), coupon) : computeBill(lines, rules, coupon, tip, { carryBags, slotStart: slot })),
    [b2b, lines, rules, coupon, tip, carryBags, slot],
  );
  const smallCartMore = !b2b && smallCartFeeFor(bill.subtotal, rules) > 0 ? rules.small_cart_below - bill.subtotal : 0;
  const business = useBusinessProfile(b2b && !!userId);
  // b2border (0151): the delivery time inside the receiving hours, and whether the shop accepts at once.
  const [deliverFrom, setDeliverFrom] = useState<string | null>(null);
  const b2bTimes = useQuery({
    queryKey: ["b2b-times", store?.id ?? ""],
    queryFn: () => b2bOrdersApi.deliveryTimes(store!.id),
    enabled: b2b && !!store && businessDetailsComplete(business.data),
    staleTime: 60_000,
  });
  const timeChosen = b2bTimes.data?.some((t) => t.start === deliverFrom) ? deliverFrom : null;
  const timeMissing = b2b && !!b2bTimes.data?.length && !timeChosen;
  const acceptsAtOnce = b2b && store?.order_mode === "auto";
  const b2bBlocked = b2b && (!gstinValid(business.data?.gstin) || !!bill.coupon_error || timeMissing);
  // Saved carts keep the price from when an item was added; bring them up to date at the store (or,
  // before a location is set, the default list), which also moves the cart there (0098).
  const source = useCatalogSource();
  const productIds = useMemo(() => lines.map((l) => l.productId).sort().join(","), [lines]);
  const prices = useQuery({
    queryKey: ["cart-prices", source, productIds],
    queryFn: () => catalogApi.byIds(source!, productIds.split(",")),
    enabled: !!source && productIds.length > 0,
  });
  useEffect(() => {
    if (prices.data && source) priceAt(source, productIds.split(","), prices.data);
  }, [prices.data, priceAt, source, productIds]);
  // Items the store is out of or does not sell stay in the cart, marked, until removed.
  const issues = cartIssuesBlock(lines);
  const note = orderNote(ticked, typedNote);
  // The total the server quoted after a PRICE_CHANGED refusal, valid until the customer edits the order.
  const orderShape = `${lines.map((l) => `${l.productId}:${l.quantity}`).join(",")}|${tip}|${couponCode ?? ""}|${carryBags ? "bags" : "no-bags"}|${timeChosen ?? ""}`;
  const [quoted, setQuoted] = useState<{ total: number; shape: string } | null>(null);
  const payable = quoted?.shape === orderShape ? quoted.total : bill.total;
  // 2-day orders are delivered in a slot chosen here.
  const twoDay = section === "two_day";
  const slots = useQuery({ queryKey: queryKeys.slots(store?.id ?? ""), queryFn: () => sectionsApi.slots(store!.id), enabled: twoDay && !!store, staleTime: 30_000 });
  const wallet = profile?.wallet_balance ?? 0;
  // Console > Settings > Payment options (0087): which online methods and whether cash on delivery is offered.
  // B2B (0151): UPI, card and netbanking now at a shop that accepts at once; elsewhere online after it confirms.
  const methodOn = (m: PayChoice) => (ONLINE.includes(m) ? onlineOk && (b2b ? acceptsAtOnce || m === "upi" : paymentOptions.methods.includes(m as "upi" | "card" | "netbanking")) : m === "cod" ? b2b || paymentOptions.cod : true);
  const firstOnline: PayChoice = (paymentOptions.methods[0] as PayChoice | undefined) ?? "upi";
  // Nothing is offered, and nothing ticked, until the options are known (a ticked placeholder used to
  // swallow the first click).
  const optionsLoading = paymentOptions.loading;
  const fallback: PayChoice | null = optionsLoading ? null : b2b ? (onlineOk ? "upi" : "cod") : onlineOk ? firstOnline : paymentOptions.cod ? "cod" : null;
  const picked: PayChoice | null = optionsLoading ? null : chosenPay && methodOn(chosenPay) ? chosenPay : fallback;
  // Open dues turn cash on delivery off (0073): online instead, where it is offered.
  const dues = useMyDues();
  const codOff = !!dues.data?.cod_blocked;
  const pay: PayChoice | null = picked === "cod" && codOff && onlineOk ? firstOnline : picked;
  // Wallet first, only while the Wallet switch is On (0114). B2B too (0151): at a shop that confirms
  // stock first the wallet part is taken when it confirms; a B2B order keeps its own way to pay.
  const walletOn = useWalletOn();
  const walletUsable = walletOn && wallet > 0;
  const split = walletSplit(payable, wallet, walletUsable && !walletOff);
  const method: PaymentMethod | null = split.covers && !b2b ? "ration_wallet" : pay;
  const online = !split.covers && pay !== null && ONLINE.includes(pay);
  // checkout build: the busy state now and every minute (10-minute carts), and the gateway's script loaded before Pay.
  const busyText = useCartBusy(lines.length);
  useWarmGateway(paymentOptions, { b2b, acceptsAtOnce, online });

  const place = useMutation({
    mutationFn: async (): Promise<{ orderId: string; paid: boolean }> => {
      // speed build (0152): checkout to payment, from pressing Pay to the payment page (or the order page).
      webTimer.start("checkout_to_payment");
      if (!store || (!addressId && !pending)) throw new Error("Choose a saved delivery address first.");
      if (twoDay && !slot) throw new Error("Choose a delivery slot.");
      if (timeMissing) throw new Error("Choose a delivery time.");
      if (!method) throw new Error("Choose how to pay.");
      if (sentTo) {
        const problem = receiverProblem(sentTo);
        if (problem) throw new Error(problem);
      }
      // Someone else, not saved: a fresh one-time address for this try, from what was confirmed (it
      // leaves the address book once an order is placed with it, so a retry never reuses one).
      const made = sentTo ? (await addressesApi.create(userId, receiverAddress({ ...sentTo, save: false }))).id : null;
      const deliverTo = made ?? addressId!;
      // Place order pressed: the Usage report's "started checkout" step.
      analytics.track({ event: "checkout_started", section, store_id: store.id, quantity: lines.length });
      let result: PlaceOrderResult;
      try {
        result = await ordersApi.place(
          { store_id: store.id, address_id: deliverTo, items: lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })), payment_method: method, coupon_code: bill.coupon_code, tip: b2b ? 0 : tip, note, expected_total: payable, slot_start: twoDay ? slot : null, section, use_wallet: split.wallet > 0 && (b2b || !split.covers), carry_bags: b2b ? undefined : carryBags, deliver_from: b2b ? timeChosen : undefined },
          key.current,
        );
      } catch (e) {
        // Refused or lost: this try's one-time address would otherwise sit unseen (never listed).
        if (made) void addressesApi.remove(made).catch(() => undefined);
        throw e;
      }
      // A try again with the same key returns the order saved the first time (with that try's
      // address), so this try's one-time address was never used: remove it. When it was used, the
      // order already removed it and this does nothing.
      if (made) void addressesApi.remove(made).catch(() => undefined);
      // checkout build (0176, point 127): the note kept with the saved address when asked (or saved
      // once, the first time); a change for this order only leaves the address as it was.
      if (!made && notesHere && deliverTo === notesFor) {
        const now = { note: typedNote, tiles: ticked };
        const keep = noteToSave(savedNote, now, saveNote ?? saveNoteDefault(savedNote, now));
        if (keep) void addressesApi.saveDeliveryNote(deliverTo, keep).catch(() => undefined);
      }
      if (result.checkout) {
        // The order exists now. Paid: done. Failed or cancelled: the server closed it (nothing was
        // taken) and the cart stays for another try. Not sure yet: never place it again from here;
        // the order page shows its payment state (audit X-H3).
        webTimer.done("checkout_to_payment"); // speed build (0152): the gateway's page opens now.
        const sheetResult = await openCheckout(result.order_id, result.checkout);
        const outcome = await settlePayment(ordersApi, result.order_id, sheetResult);
        // The order closed: a wallet part went back to the wallet with it.
        if (outcome === "failed") throw new PaymentFailedError(result.wallet_paid ?? 0);
        return { orderId: result.order_id, paid: outcome === "paid" };
      }
      return { orderId: result.order_id, paid: true };
    },
    onSuccess: ({ orderId, paid }) => {
      // The Usage report's last step; sent now, as the page changes next.
      analytics.track({ event: "order_placed", section, store_id: store?.id ?? null, payload: { order_id: orderId } });
      void analytics.flush();
      clear();
      void qc.invalidateQueries({ queryKey: queryKeys.orders(userId) });
      void qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
      void useAuth.getState().refreshProfile();
      // Ordered for family or someone else: the customer's own delivery point comes back.
      placed.current = true;
      if (ownBefore.current) void setLocation(ownBefore.current);
      ownBefore.current = null;
      router.replace(`/account/orders/${orderId}?${paid ? "placed=1" : "checking=1"}`);
      // speed build (0152): no online payment (cash, the wallet): the order page is the payment step.
      webTimer.done("checkout_to_payment");
    },
    onError: (e) => {
      webTimer.cancel("checkout_to_payment"); // speed build (0152): a refused order is not a payment page.
      // A payment that failed has its own code, so the Usage report can count failed payments.
      analytics.track({ event: "checkout_error", section, store_id: store?.id ?? null, payload: { code: e instanceof PaymentFailedError ? "PAYMENT_FAILED" : e instanceof OrderError ? e.code : "other" } });
      setError(e instanceof PaymentFailedError ? e.message || PAYMENT_FAILED_MESSAGE : describeOrderError(e));
      // A wallet part taken and given back, or a balance that changed: show the wallet as it is now.
      if (walletUsable) void useAuth.getState().refreshProfile();
      // Paused while riders are busy (0081): show it on the store too, which then looks again each minute.
      if (ridersPaused(e)) void useLocation.getState().refreshStore();
      const total = priceChangedTotal(e);
      if (total !== null) {
        setQuoted({ total, shape: orderShape });
        void prices.refetch();
      }
      // A new attempt is a new order only when this one was refused or closed. A lost answer keeps
      // the key, so trying again gets the same order back instead of a second one.
      if (newOrderTry(e)) key.current = newKey();
    },
  });

  if (lines.length === 0) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <span aria-hidden className="grid h-16 w-16 place-items-center rounded-full bg-mint text-primary-ink"><Icon name="bag" size={30} /></span>
        <h1 className="text-title font-extrabold">{word("common.yourCartIsEmpty")}</h1>
        <p className="text-body text-muted">{openingSoon ? word("checkout.lookAroundAndAdd", { value: openingSoonLine({ city: soonInfo?.city ?? "Hyderabad" }) }) : word("checkout.dailyNeedsInMinutes")}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link href="/" className="rounded-xl bg-primary px-4 py-2.5 font-extrabold text-on-primary hover:bg-primary-dark">{word("common.startShopping")}</Link>
          <Link href="/account/buy-again" className="rounded-xl border-[1.5px] border-primary-ink px-4 py-2.5 font-extrabold text-primary-ink hover:bg-mint">{word("common.orderAgain")}</Link>
        </div>
      </div>
    );
  }

  const promise = store ? honestPromise(soonInfo, deliveryPromise(section, store)) : null;
  const deliverable = !!addressId || pending;
  const placeDisabled = !deliverable || status !== "ready" || !!issues || (twoDay && !slot) || bill.short_of_minimum > 0 || b2bBlocked || !!closedNotice(store) || method === null || (!split.covers && pay === "cod" && codOff);
  const placeLabel = b2b ? word("common.sendOrderToThe") : online ? word("checkout.payAndPlaceOrder") : word("common.placeOrder");
  const blocked = !!sectionStatus && !sectionStatus.has_access;
  const shareCart = async () => setShared(await shareMessage(`My RationMart cart:\n${lines.map((l) => `• ${l.name} ${l.unit_label} × ${l.quantity}`).join("\n")}`));
  // heavy build: the saved address's floor and lift ("3rd floor, no lift") after its line.
  const floorLine = addressId && !pending ? floorLiftLine((addresses.data ?? []).find((a) => a.id === addressId)) : null;
  const deliveringTo = pending ? `${who ?? "Someone else"} · ${location?.line1 ?? ""}` : addressId && location ? [location.label, location.line1, floorLine].filter(Boolean).join(" · ") : null;

  // Where it goes and Change, then how to pay, the total and Place order: the phone's and tablet's
  // sticky footer, or on a laptop the side panel (web build). One of the two shows at a time.
  const deliveringToRow = (
    <div className="flex items-center gap-3">
      <span aria-hidden className="text-primary-ink"><Icon name="home" /></span>
      <p className="min-w-0 flex-1 truncate text-caption text-muted">
        {deliveringTo ? <><b className="text-label font-extrabold text-ink">{word("common.deliveringTo2")}{forWhom === "me" ? location?.label : who ?? word("common.them")}</b><span className="block truncate">{deliveringTo.split(" · ").slice(1).join(" · ")}</span></> : word("checkout.noDeliveryAddressYet")}
      </p>
      <button type="button" className="cursor-pointer text-label font-extrabold text-primary-ink hover:underline" onClick={() => (b2b ? openLocation() : (setChoice(forWhom), setSheet(true)))}>{deliveringTo ? word("common.change") : word("common.add2")}</button>
    </div>
  );
  const placeBlock = (
    <>
    {issues ? <p className="pt-2 text-center text-caption text-danger-ink" role="status">{issues}</p> : null}
    {/* checkout build: riders busy or none online; Place order greyed until the next minute's answer opens it. */}
    {busyText ? <p className="pt-2 text-center text-caption font-semibold text-danger-ink" role="status">{busyText}</p> : null}
    <div className="mt-2 flex items-center gap-3">
      <a href="#pay" className="min-w-0 shrink-0">
        <span className="block text-small font-extrabold uppercase tracking-wide text-muted">{word("checkout.payUsing")}</span>
        <span className="block truncate text-label font-extrabold text-ink">{method ? (b2b && method !== "cod" && !acceptsAtOnce ? word("common.onlineAfterItS") : split.wallet > 0 && (b2b || !split.covers) ? word("checkout.wallet", { PAY_LABEL: PAY_LABEL[method] }) : PAY_LABEL[method]) : word("common.choose")}</span>
      </a>
      {blocked ? <p className="flex-1 text-right text-caption text-muted">{word("common.thisSectionIsInvite")}</p> : (
        <button type="button" aria-label={`${placeLabel} · ${formatInr(split.covers ? payable : split.rest)}`} disabled={placeDisabled || place.isPending}
          onClick={() => { setError(null); place.mutate(); }}
          className="flex h-13 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-xl bg-primary px-4 text-on-primary hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50">
          <span className="text-left leading-tight">
            <span className="block text-card-title font-black">{formatInr(split.covers ? payable : split.rest)}</span>
            <span className="block text-small font-bold text-on-primary-muted">{word("common.total")}</span>
          </span>
          <span className="flex items-center gap-2 text-card-title font-extrabold">
            {place.isPending ? <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
            {placeLabel} ›
          </span>
        </button>
      )}
    </div>
    {split.wallet > 0 && !blocked ? <p className="mt-1 text-right text-caption text-muted">{split.covers ? word("checkout.paidFromYourRationmart") : word("checkout.fromYourRationmartWallet", { wallet: formatInr(split.wallet) })}</p> : null}
    </>
  );

  return (
    <div className="pb-44 pt-4 lg:pb-0">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="text-display font-black">{word("common.checkout")}</h1>
        {easyMode ? null : <button type="button" onClick={() => void shareCart()} className="h-9 cursor-pointer rounded-full border border-line bg-card px-4 text-label font-extrabold text-ink hover:bg-sunken">{word("common.shareCart")}</button>}
      </div>
      {shareNote(shared) ? <p className="-mt-1 mb-3 text-caption text-muted" role="status">{shareNote(shared)}</p> : null}
      {/* firstlist build (0149): "14 items from your monthly list are in your 2-day cart." */}
      <ListAddedNote />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
        <div className="min-w-0 space-y-3">
          {b2b ? null : <WhoForRow forWhom={forWhom} who={who} me={firstName(profile?.full_name) ?? ""} onOpen={() => { setChoice(forWhom); setSheet(true); }} />}
          {showNewQuestion && location ? (
            <NewAddressQuestion
              onYes={() => {
                setReceiver({ ...receiver, point: { lat: location.lat, lng: location.lng, label: location.label, line1: location.line1, city: location.city, state: location.state, pincode: location.pincode } });
                setChoice("someone_else");
                setSheet(true);
              }}
              onNo={() => setAskedNew(pointKey)}
            />
          ) : null}
          <FreeDeliveryBar store={store ? { delivery_fee: rules.delivery_fee, free_delivery_above: rules.free_delivery_from } : null} section={section} subtotal={bill.subtotal} items={count} promise={promise} deliveryFee={bill.delivery_fee} />
          {store && (bill.short_of_minimum > 0 || smallCartMore > 0) ? (
            <p className="rounded-box bg-cream px-3 py-2 text-caption text-gold-ink" role="status">
              {bill.short_of_minimum > 0
                ? word("checkout.isAddMoreTo", { value: b2b ? word("checkout.sMinimumOrder", { name: store.name }) : word("checkout.theMinimumOrder"), min_order: formatInr(bill.min_order), short_of_minimum: formatInr(bill.short_of_minimum) })
                : word("common.addMoreToAvoid", { smallCartMore: formatInr(smallCartMore) })}
            </p>
          ) : null}
          <CartLines lines={lines} storeId={store?.id ?? null} atStore={atStore} />
          {store && userId && !b2b && !easyMode ? <CloseDish storeId={store.id} cartIds={lines.map((l) => l.productId)} /> : null}
          {store && !b2b && !easyMode ? <DontForget storeId={store.id} cartIds={lines.map((l) => l.productId)} /> : null}

          {!deliverable || status !== "ready" ? (
            <Card>
              <h2 className="text-card-title font-extrabold">{word("common.whereShouldWeDeliver")}</h2>
              <p className="mt-1 text-body text-muted">{status === "unserviceable" && !openingSoon ? word("checkout.weDonTDeliverTo") : status === "unserviceable" ? word("checkout.weDonTDeliver") : !location && !b2b ? word("checkout.addYourDeliveryAddress") : word("checkout.saveThisAddressWith")}</p>
              {openingSoon && !store && !b2b ? (
                <OpeningSoonNotice className="mt-3 rounded-box bg-mint p-3 text-body" at={location ? { lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode } : null} />
              ) : null}
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => openLocation()}>{location ? word("checkout.saveOrChangeThe") : word("common.addAddress")}</Button>
            </Card>
          ) : null}

          {b2b ? <BusinessProfileCard footer={shopOrderPromise(store)} /> : null}
          {/* b2border (0151): the business's own Buy again ("Kitchen basics, a tap away."). */}
          {b2b && store && !easyMode ? <BuyAgainRow storeId={store.id} /> : null}
          {/* b2border (0151): the delivery time inside the business's receiving hours. */}
          {b2b && businessDetailsComplete(business.data) ? (
            <Card>
              <h2 className="text-section font-extrabold">{word("common.deliveryTime")}</h2>
              <p className="mt-1 text-caption text-muted">
                {b2bTimes.data && b2bTimes.data.length === 0
                  ? word("common.noTimeInsideYour")
                  : word("common.insideYourReceivingHours", { receiving_days: receivingWords(business.data?.receiving_days, business.data?.receiving_times) })}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={word("common.deliveryTime")}>
                {b2bTimes.data?.slice(0, 8).map((t) => (
                  <button key={t.start} type="button" role="radio" aria-checked={timeChosen === t.start} onClick={() => setDeliverFrom(t.start)}
                    className={`cursor-pointer rounded-card border-[1.5px] p-3 text-left text-label font-extrabold ${timeChosen === t.start ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"}`}>
                    {deliveryTimeWords(t)}
                  </button>
                ))}
              </div>
              <Link href="/account/business" className="mt-2 inline-block text-label font-extrabold text-primary-ink hover:underline">{word("common.changeHours")}</Link>
            </Card>
          ) : null}
          {/* Coupons: B2B too since 0151 (the same coupons, B2B as an audience). */}
          {b2b ? (
            <Coupons coupons={coupons.data ?? []} applied={bill.coupon_code ?? (couponCode && !bill.b2b_coupon_error ? couponCode : null)} error={bill.b2b_coupon_error ?? null}
              onApply={(code) => { setError(null); setCoupon(code); }} onRemove={() => setCoupon(null)}
              onCode={async (code) => {
                const m = coupons.data?.find((c) => c.code.toUpperCase() === code) ?? (await couponsApi.lookup(code, store?.id ?? null, couponPin).catch(() => null));
                if (m) setCoupon(m.code);
                return !!m;
              }} />
          ) : null}

          {twoDay ? (
            <Card>
              <h2 className="text-section font-extrabold">{word("common.deliverySlot")}</h2>
              {slots.isLoading ? <p className="mt-2 text-body text-muted">{word("checkout.loadingSlots")}</p> : null}
              {slots.data && slots.data.length === 0 ? <p className="mt-2 text-body text-muted">{word("common.noSlotsAreOpen")}</p> : null}
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {slots.data?.map((s) => (
                  <button key={s.slot_start} type="button" disabled={s.remaining < 1} onClick={() => setSlot(s.slot_start)} aria-pressed={slot === s.slot_start}
                    className={`cursor-pointer rounded-card border-[1.5px] p-3 text-left text-body disabled:cursor-not-allowed disabled:opacity-50 ${slot === s.slot_start ? "border-primary-ink bg-mint" : "border-line bg-card hover:bg-sunken"}`}>
                    <span className="block font-extrabold">{formatSlot(s)}</span>
                    <span className="text-caption text-muted">{slotLabel(s)}</span>
                    {rules.van_min_order !== null && rules.van_min_order < rules.min_order && isVanSlot(rules, s.slot_start) ? (
                      <span className="block text-caption text-mint-ink">{word("checkout.minimum")}{formatInr(rules.van_min_order)}{word("checkout.aVanAlreadyPasses")}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            </Card>
          ) : null}

          {b2b ? null : (
            <>
              <Coupons coupons={coupons.data ?? []} applied={bill.coupon_code ?? (couponCode && !bill.coupon_error ? couponCode : null)} error={bill.coupon_error}
                onApply={(code) => { setError(null); setCoupon(code); }} onRemove={() => setCoupon(null)}
                onCode={async (code) => {
                  const m = coupons.data?.find((c) => c.code.toUpperCase() === code) ?? (await couponsApi.lookup(code, store?.id ?? null, couponPin).catch(() => null));
                  if (m) setCoupon(m.code);
                  return !!m;
                }} />
              {/* Side by side on a laptop (the mockup), one under the other on a phone and a tablet. */}
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
                <DeliveryInstructions ticked={ticked} onToggle={(i) => setTicked((t) => (t.includes(i) ? t.filter((x) => x !== i) : [...t, i]))} typed={typedNote} onType={setTypedNote}
                  save={!notesHere || sentTo ? undefined : { fromAddress: saveDefault === null && (!!savedNote.note || savedNote.tiles.length > 0), show: saveDefault !== null, on: saveNote ?? !!saveDefault, onChange: setSaveNote }} />
                <TipCard tip={tip} onTip={setTip} max={MAX_TIP} />
              </div>
              {rules.bag_fee > 0 ? (
                <Card>
                  <label className="flex cursor-pointer items-center gap-3">
                    <input type="checkbox" checked={carryBags} onChange={(e) => setCarryBags(e.target.checked)} className="h-5 w-5 accent-primary" />
                    <span>
                      <span className="block text-label font-extrabold text-ink">{word("common.carryBags")}{formatInr(rules.bag_fee)}</span>
                      <span className="block text-caption text-muted">{carryBags ? word("common.yourItemsComePacked") : word("common.noBagsTheRider")}</span>
                    </span>
                  </label>
                </Card>
              ) : null}
            </>
          )}
          {b2b ? (
            <Card>
              <h2 className="text-card-title font-extrabold">{word("checkout.noteForTheShop")}</h2>
              <DeliveryInstructionsNote value={typedNote} onChange={setTypedNote} />
            </Card>
          ) : null}
        </div>

        <aside className="space-y-3 lg:sticky lg:top-56 lg:self-start xl:top-40">
          {/* A laptop: where it goes, at the top of the side panel (the phone's footer has it). */}
          <Card className="hidden lg:block">{deliveringToRow}</Card>
          <Card>
            <h2 id="pay" className="scroll-mt-28 text-section font-extrabold">{word("common.payUsing")}</h2>
            {codOff && dues.data ? (
              <p className="mt-2 rounded-card bg-danger-tint p-2 text-body text-danger-ink">{codBlockedText(dues.data)} <Link href="/account/dues" className="font-extrabold underline">{word("common.payDues")}</Link></p>
            ) : null}
            <div className="mt-2 space-y-2">
              {walletUsable ? (
                <label className={`flex cursor-pointer items-center gap-3 rounded-card border-[1.5px] p-3 ${walletOff ? "border-line" : "border-primary-ink bg-mint"}`}>
                  <input type="checkbox" checked={!walletOff} onChange={(e) => setWalletOff(!e.target.checked)} className="h-4 w-4 accent-primary" />
                  <span>
                    <span className="block text-label font-extrabold">{word("common.useRationmartWallet")}</span>
                    <span className="block text-caption text-muted">
                      {walletOff ? word("checkout.balance", { wallet: formatInr(wallet) })
                        : split.covers ? word("checkout.fromYourBalanceOf", { wallet: formatInr(split.wallet), wallet2: formatInr(wallet) })
                        : word("common.fromYourWalletPay", { wallet: formatInr(split.wallet), rest: formatInr(split.rest) })}
                    </span>
                  </span>
                </label>
              ) : null}
              {split.covers && !b2b ? null : optionsLoading ? <p className="px-1 py-2 text-body text-muted" role="status">{word("common.checkingWaysToPay")}</p> : <>
                {split.wallet > 0 && !split.covers ? <p className="px-1 text-caption font-bold text-muted">{word("common.payTheOther")}{formatInr(split.rest)}{word("common.with")}</p> : null}
                {b2b && acceptsAtOnce && onlineOk ? <p className="px-1 text-small font-extrabold uppercase tracking-wide text-muted">{word("common.payOnlineNow")}</p> : null}
                {((b2b ? [
                  // b2border (0151): pay online now where the shop accepts at once; else after it confirms. Never on credit.
                  ...(acceptsAtOnce && onlineOk ? [
                    ["upi", "UPI", "Google Pay, PhonePe, Paytm, BHIM or any UPI app"],
                    ["card", "Debit or credit card", "Visa, Mastercard, RuPay"],
                    ["netbanking", "Netbanking", "All major banks"],
                  ] : onlineOk ? [["upi", "Pay online after the shop confirms", "We will ask you to pay once your order is confirmed"]] : []),
                  ["cod", "Pay on delivery", "Cash or UPI when the order arrives"],
                ] : [
                  ...(methodOn("upi") ? [["upi", "UPI", "Google Pay, PhonePe, Paytm, BHIM or any UPI app"]] : []),
                  ...(methodOn("cod") ? [["cod", "Cash on delivery", split.wallet > 0 ? `Pay the delivery partner ${formatInr(split.rest)} when your order arrives` : "Pay the delivery partner when your order arrives"]] : []),
                ]) as [PayChoice, string, string][]).filter(([v]) => !(v === "cod" && codOff)).map(([v, t, sub]) => (
                  <PayOption key={v} value={v} title={t} subtitle={sub} checked={pay === v} onChoose={setPay} />
                ))}
                {!b2b && (methodOn("card") || methodOn("netbanking")) ? (
                  moreWays || pay === "card" || pay === "netbanking" ? (
                    <div className="space-y-2 rounded-card border border-dashed border-line p-2">
                      <p className="px-1 text-caption font-bold text-muted">{word("common.moreWaysToPay")}</p>
                      {methodOn("card") ? <PayOption value="card" title={word("common.debitOrCreditCard")} subtitle={word("common.visaMastercardRupay")} checked={pay === "card"} onChoose={setPay} /> : null}
                      {methodOn("netbanking") ? <PayOption value="netbanking" title={word("common.netbanking")} subtitle={word("common.allMajorBanks")} checked={pay === "netbanking"} onChoose={setPay} /> : null}
                    </div>
                  ) : (
                    <button type="button" className="cursor-pointer text-label font-extrabold text-primary-ink hover:underline" onClick={() => setMoreWays(true)}>{word("common.moreWaysToPay")}</button>
                  )
                ) : null}
                {b2b ? (
                  <p className="px-1 text-caption text-muted">{acceptsAtOnce ? "" : word("checkout.withAShopThat")}{word("common.neverOnCredit")}</p>
                ) : null}
                {!split.covers && pay === null ? <p className="text-body text-danger-ink">{split.wallet > 0 ? word("common.yourWalletDoesNot") : word("common.noWayToPay")}</p> : null}
              </>}
            </div>
          </Card>

          <Card>
            <h2 className="mb-3 text-section font-extrabold">{word("common.bill")}</h2>
            <BillRows bill={bill} storeDeliveryFee={b2b ? 0 : rules.delivery_fee} freeDeliveryCoupon={coupon?.discount_type === "free_delivery"} />
            {error ? <p className="mt-3 text-body text-danger-ink" role="alert">{error}</p> : null}
            {/* While riders are busy the cart's own line (by Place order) says it, with "Your cart is saved." */}
            {busyText ? null : <StoreClosedNotice className="mt-3" />}
            {blocked ? <div className="mt-4"><InviteOnlyNotice status={sectionStatus!} compact /></div> : null}
            {/* A laptop: Place order under the bill, in the side panel (the mockup); the footer below does it elsewhere. */}
            <div className="mt-4 hidden border-t border-line-soft pt-3 lg:block">{placeBlock}</div>
          </Card>
          {b2b ? (
            // b2border (0151): shown on Business too, in the shop's words.
            <Card>
              <h2 className="text-label font-extrabold">{word("common.cancellingAndRefunds")}</h2>
              <p className="mt-1 text-caption text-muted">{B2B_CANCEL_NOTE}</p>
            </Card>
          ) : <RefundsNote />}
        </aside>
      </div>

      {/* The sticky footer (the mockup): where it goes and Change, how to pay, the total and Place order. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card shadow-[0_-6px_20px_rgba(0,0,0,0.08)] lg:hidden">
        <div className="mx-auto max-w-5xl px-4 pb-3 pt-2 sm:px-6">
          <div className="border-b border-line-soft pb-2">{deliveringToRow}</div>
          {placeBlock}
        </div>
      </div>

      {b2b ? null : (
        <WhoForSheet open={sheet} onClose={() => setSheet(false)} choice={choice} setChoice={setChoice}
          addresses={addresses.data ?? []} currentId={pending ? null : addressId} onPick={(a) => void pickAddress(a)}
          onAddMine={() => { setSheet(false); openLocation(); }}
          onAddFamily={() => { setSheet(false); keepOwn(); setSentTo(null); openFor({ kind: "family", deliver: true }); }}
          receiver={receiver} setReceiver={setReceiver} onDeliver={() => deliver.mutate()} delivering={deliver.isPending} error={deliverError}
          section={section} start={location ? { lat: location.lat, lng: location.lng } : null} />
      )}
    </div>
  );
}

function DeliveryInstructionsNote({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input name="note" aria-label={word("checkout.noteForTheShop")} placeholder={word("checkout.eGDeliverTo")} value={value} onChange={(e) => onChange(e.target.value)} maxLength={200}
    className="mt-2 h-11 w-full rounded-xl border border-line bg-card px-3 text-body text-ink outline-none placeholder:text-muted focus:border-primary-ink" />;
}

function PayOption({ value, title, subtitle, checked, onChoose }: { value: PayChoice; title: string; subtitle: string; checked: boolean; onChoose: (v: PayChoice) => void }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-card border-[1.5px] p-3 ${checked ? "border-primary-ink bg-mint" : "border-line"}`}>
      {/* onClick too: a click on the option already ticked (the fallback) makes it the customer's own choice. */}
      <input type="radio" name="pay" value={value} checked={checked} onChange={() => onChoose(value)} onClick={() => onChoose(value)} className="h-4 w-4 accent-primary" />
      <span><span className="block text-label font-extrabold">{title}</span><span className="block text-caption text-muted">{subtitle}</span></span>
    </label>
  );
}

/** b2border (0151): a B2B bill with the coupon (as b2b_place_order works it out); a coupon that does not fit says why. */
type B2bBill = Bill & { b2b_coupon_error?: string | null };
const b2bBillWith = (base: Bill, coupon: CouponRule | null): B2bBill => {
  if (!coupon) return base;
  const cd = couponDiscount(base.subtotal, base.delivery_fee, coupon);
  if (cd.error) return { ...base, b2b_coupon_error: cd.error };
  if (cd.freeDelivery) return { ...base, discount: base.delivery_fee, delivery_fee: 0, total: base.subtotal, coupon_code: coupon.code };
  return { ...base, discount: cd.discount, total: Math.max(0, base.subtotal - cd.discount) + base.delivery_fee, coupon_code: coupon.code };
};
