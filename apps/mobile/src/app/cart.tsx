import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BasketSuggestions } from "@/components/cart/BasketSuggestions";
import { composeNote, payLabel, sameSpot, upiAppPay, type Instruction } from "@/components/cart/checkoutRules";
import { DishNudge } from "@/components/cart/DishNudge";
import { FreeDelivery } from "@/components/cart/FreeDelivery";
import { Instructions } from "@/components/cart/Instructions";
import { Offers } from "@/components/cart/Offers";
import { Tip } from "@/components/cart/Tip";
import { BillSummary } from "@/components/checkout/BillSummary";
import { BusinessProfileCard } from "@/components/checkout/BusinessProfileCard";
import { CartLineRow } from "@/components/checkout/CartLineRow";
import { OptionCard } from "@/components/checkout/OptionCard";
import { NewAddressAsk } from "@/components/forOthers/NewAddressAsk";
import { useWho } from "@/components/forOthers/who";
import { WhoRow } from "@/components/forOthers/WhoRow";
import { WhoSheet, useOneTimeActive } from "@/components/forOthers/WhoSheet";
import { OpeningSoonNotice, useOpeningSoonOn } from "@/components/location/OpeningSoon";
import { ListAddedNote } from "@/components/cart/ListAddedNote";
import { BuyAgainRail } from "@/components/orders/BuyAgainRail";
import { InviteOnlyNotice } from "@/components/sections/Sections";
import { Button, Screen, Sheet, Typography } from "@/components/ui";
import { analytics } from "@/lib/analytics";
import { addressesApi } from "@/lib/api/addresses";
import { B2B_CANCEL_NOTE, b2bOrdersApi, businessDetailsComplete, deliveryTimeWords, gstinValid, receivingWords, useBusinessProfile } from "@/lib/api/b2b";
import { catalogApi } from "@/lib/api/catalog";
import { couponsApi } from "@/lib/api/coupons";
import { codBlockedText, useMyDues } from "@/lib/api/door";
import { coerceOrderError, ordersApi, type PlaceOrderResult } from "@/lib/api/orders";
import { sectionsApi, useSectionStatus } from "@/lib/api/sections";
import { useWalletOn } from "@/lib/api/wallet";
import { askLogin } from "@/lib/login";
import { goBack } from "@/lib/nav";
import { openCheckout, openUpiApp, usePaymentOptions } from "@/lib/payments";
// checkout build (point 26): the busy rule re-checked every minute; the payment page made ready early.
import { useCartBusy, useWarmPaymentPage } from "@/lib/checkoutReady";
import { appTimer } from "@/lib/speed";
import { pricingApi } from "@/lib/api/pricing";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useCart, useCartLines } from "@/stores/cart";
import { useCatalogSource, useLocation } from "@/stores/location";
import { OrderError, cartIssuesBlock, fillNote, isCashfree, noteToSave, saveNoteDefault, savedNoteOf, newOrderTry, openingSoonTitle, PAYMENT_CHECKING_MESSAGE, PAYMENT_FAILED_MESSAGE, PaymentFailedError, closedNotice, deliveryPromise, floorLiftLine, formatSlot, honestPromise, openingSoonLine, priceChangedTotal, promiseLabel, ridersPaused, settlePayment, shopOrderPromise, slotLabel, walletSplit } from "@ration/api";
import { computeB2bBill, computeBill, couponDiscount, formatInr, isVanSlot, legacyFeeRules, smallCartFeeFor, type Bill, type CouponRule, type PaymentMethod } from "@ration/shared";
import { word } from "@ration/shared/src/words";

/** UPI first; cards and netbanking under "More ways to pay". The RationMart wallet is a switch on top (0089). */
type PayChoice = "upi" | "card" | "netbanking" | "cod";
const ONLINE: PayChoice[] = ["upi", "card", "netbanking"];

const newIdempotencyKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Cart and checkout (the Cart mockup, top to bottom): who it is for, free delivery, the lines with
 * replacement choices for sold-out ones, a dish one or two items away, "Don't forget", offers and
 * coupons, delivery instructions (kept with the address, 0176), the tip, the bill, cancelling
 * in plain words; the sticky footer with where it goes, how to pay, the total and Place order.
 * B2B carts keep their rules: no tip or RationMart fees, and the business profile. b2border build (0151):
 * B2B also has coupons (B2B as an audience), the wallet, a delivery time inside the receiving hours,
 * Buy again from Business orders, "Pay online now" at a shop that accepts at once, and the
 * Cancelling and refunds note.
 */
export default function CartScreen() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const lines = useCartLines();
  const { couponCode, tip, setCoupon, setTip, clear, priceAt } = useCart();
  const { location, store, status, section } = useLocation();
  // Opening soon (0116): no store serves yet; checking out says so, with the waitlist.
  const openingSoon = useOpeningSoonOn() && !store && section !== "b2b";
  const soonCity = useLocation((st) => st.openingSoon?.city ?? "Hyderabad");
  // Honest while Opening soon (waitlist build): no delivery time before a store opens.
  const soonInfo = useLocation((st) => st.openingSoon);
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
  const profile = useAuth((st) => st.profile);
  const userId = useAuth((st) => st.session?.user.id ?? "");
  // A visitor fills the cart and sees the bill; login is asked at "Place order" and comes back here.
  const guest = !userId;

  // Who it is for (0120): a one-time receiver's address is made at Place order, a fresh one each try.
  const oneTime = useOneTimeActive();
  // Leaving the cart without ordering: the one-time receiver's point is not the customer's own
  // location (the whole app shops from it, and it is saved on the phone), so theirs comes back.
  useEffect(() => () => {
    const w = useWho.getState();
    if (w.oneTime && w.before) {
      void useLocation.getState().setLocation(w.before);
      w.set({ oneTime: null, before: null });
    }
  }, []);
  // Back from the map picker opened in "Who is this order for?": the sheet again, with the point picked.
  useFocusEffect(
    useCallback(() => {
      const w = useWho.getState();
      if (!w.picking) return;
      const loc = useLocation.getState().location;
      if (loc && !sameSpot(loc, w.picking.from)) {
        w.setDraft({ point: { lat: loc.lat, lng: loc.lng, house: "", area: loc.line1, landmark: null, city: loc.city, state: loc.state, pincode: loc.pincode, requestId: null }, house: "" });
      }
      // The point is the receiver's: never ask "Is this order for someone else?" about it.
      w.set({ picking: null, open: true, askedAt: loc ? { lat: loc.lat, lng: loc.lng } : w.askedAt });
    }, []),
  );

  // The assistant may have opened the cart with the method the customer said; they still choose and pay.
  // Online payment only when the server has a gateway's keys (payment-options), never from the build.
  const paymentOptions = usePaymentOptions();
  const onlineOk = paymentOptions.online;
  const [askedPay, setPay] = useState<PayChoice | null>(() => {
    const asked = useCart.getState().prefillPay;
    return asked === "online" ? "upi" : asked === "ration_wallet" ? null : asked;
  });
  // The RationMart wallet pays what it can (on unless the customer turns it off); the rest by the method chosen.
  const [walletOff, setWalletOff] = useState(false);
  const [moreWays, setMoreWays] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  useEffect(() => {
    if (useCart.getState().prefillPay) useCart.getState().setPrefillPay(null);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey());

  // The coupons offered here (store, area and customer targeting, 0087); a private code the customer
  // typed is looked up on its own (it is never listed). b2bfix: with the delivery address's PIN code (a
  // one-time receiver's, or the saved one's), so a coupon aimed at PIN codes is found as the order will be.
  const couponPin = (oneTime ? oneTime.point.pincode : location?.pincode) || null;
  const coupons = useQuery({ queryKey: [...queryKeys.coupons, store?.id ?? "", couponPin ?? ""], queryFn: () => couponsApi.list(store?.id ?? null, couponPin) });
  const listed = useMemo(() => coupons.data?.find((x) => x.code.toUpperCase() === (couponCode ?? "").toUpperCase()) ?? null, [coupons.data, couponCode]);
  const typed = useQuery({
    queryKey: ["coupon-code", couponCode, store?.id ?? "", couponPin ?? ""],
    queryFn: () => couponsApi.lookup(couponCode ?? "", store?.id ?? null, couponPin),
    enabled: !!couponCode && coupons.isSuccess && !listed,
  });
  const coupon = listed ?? typed.data ?? null;

  // B2B: the shop's prices plus its delivery fee and the coupon (0151); no tip or RationMart fees.
  const b2b = section === "b2b";
  // pricing build (0141): the store's fees and minimum (Console > Pricing and margins); with the
  // saved address, the 2-day slots where a van already passes nearby (a lower minimum). Until they
  // load, the store's own numbers; the server works the bill out again either way.
  const rulesAddress = location?.addressId ?? null;
  const feeRules = useQuery({
    queryKey: ["fee-rules", store?.id ?? "", rulesAddress ?? ""],
    queryFn: () => pricingApi.forStore(store!.id, rulesAddress),
    enabled: !!store,
    staleTime: 60_000,
  });
  const rules = useMemo(
    () => feeRules.data ?? legacyFeeRules(store ?? { min_order_amount: 0, delivery_fee: 0, free_delivery_above: 0 }, b2b ? "b2b" : twoDaySection(section)),
    [feeRules.data, store, b2b, section],
  );
  // Carry bags (ticked by default, easy to untick): without them the rider hands the items over from the box.
  const [carryBags, setCarryBags] = useState(true);
  const [slot, setSlot] = useState<string | null>(null);
  const bill = useMemo(
    () => (b2b ? b2bBillWith(computeB2bBill(lines, rules), coupon) : computeBill(lines, rules, coupon, tip, { carryBags, slotStart: slot })),
    [b2b, lines, rules, coupon, tip, carryBags, slot],
  );
  const business = useBusinessProfile(b2b);
  // b2border (0151): the delivery time inside the receiving hours, and whether the shop accepts at once.
  const [deliverFrom, setDeliverFrom] = useState<string | null>(null);
  const b2bTimes = useQuery({
    queryKey: ["b2b-times", store?.id ?? ""],
    queryFn: () => b2bOrdersApi.deliveryTimes(store!.id),
    enabled: b2b && !!store && !guest && businessDetailsComplete(business.data),
    staleTime: 60_000,
  });
  const timeChosen = b2bTimes.data?.some((t) => t.start === deliverFrom) ? deliverFrom : null;
  const acceptsAtOnce = b2b && store?.order_mode === "auto";
  // B2B orders need a business profile and the shop's minimum (computeB2bBill reports it as coupon_error).
  const b2bBlocked = b2b && ((!guest && !gstinValid(business.data?.gstin)) || !!bill.coupon_error);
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
  // The total the server quoted after a PRICE_CHANGED refusal, valid until the customer edits the order.
  const orderShape = `${lines.map((l) => `${l.productId}:${l.quantity}`).join(",")}|${tip}|${couponCode ?? ""}|${carryBags ? "bags" : "no-bags"}|${timeChosen ?? ""}`;
  const [quoted, setQuoted] = useState<{ total: number; shape: string } | null>(null);
  const payable = quoted?.shape === orderShape ? quoted.total : bill.total;
  // 2-day orders are delivered in a slot chosen here.
  const twoDay = section === "two_day";
  const slots = useQuery({ queryKey: queryKeys.slots(store?.id ?? ""), queryFn: () => sectionsApi.slots(store!.id), enabled: twoDay && !!store, staleTime: 30_000 });

  const walletBalance = profile?.wallet_balance ?? 0;
  // Console > Settings > Payment options (0087): which online methods and whether cash on delivery is offered.
  // B2B (0151): UPI, card and netbanking now at a shop that accepts at once; elsewhere online after it confirms.
  const methodOn = (m: PayChoice) => (ONLINE.includes(m) ? onlineOk && (b2b ? acceptsAtOnce || m === "upi" : paymentOptions.methods.includes(m as "upi" | "card" | "netbanking")) : m === "cod" ? b2b || paymentOptions.cod : true);
  const firstOnline: PayChoice = (paymentOptions.methods[0] as PayChoice | undefined) ?? "upi";
  // Nothing is offered or marked until the options are known (as the website's checkout, 0095): the
  // placeholder (cash only) would show cash as chosen and then redraw it to UPI.
  const optionsLoading = paymentOptions.loading;
  const otherwise: PayChoice | null = optionsLoading ? null : b2b ? (onlineOk ? "upi" : "cod") : onlineOk ? firstOnline : paymentOptions.cod ? "cod" : null;
  const chosenPay: PayChoice | null = optionsLoading ? null : askedPay && methodOn(askedPay) ? askedPay : otherwise;
  // Open dues turn cash on delivery off (0073): online instead, where it is offered.
  const dues = useMyDues();
  const codOff = !!dues.data?.cod_blocked;
  const pay: PayChoice | null = chosenPay === "cod" && codOff && onlineOk ? firstOnline : chosenPay;
  // Wallet first. Only while the Wallet switch is On (0114). B2B too (0151): at a shop that confirms
  // stock first the wallet part is taken when it confirms; a B2B order keeps its own way to pay.
  const walletOn = useWalletOn();
  const walletUsable = !guest && walletOn && walletBalance > 0;
  const split = walletSplit(payable, walletBalance, walletUsable && !walletOff);
  const method: PaymentMethod | null = split.covers && !b2b ? "ration_wallet" : pay;
  // checkout build: the busy state when the cart opens and every minute (10-minute carts), and the
  // phone's browser warmed for the payment page while an online way to pay is chosen.
  const busyText = useCartBusy(lines.length);
  useWarmPaymentPage(paymentOptions, { b2b, acceptsAtOnce, online: !split.covers && pay !== null && ONLINE.includes(pay) });
  const addressId = location?.addressId ?? null;
  const deliverReady = !!addressId || !!oneTime;
  // heavy build: the saved address's floor and lift ("3rd floor, no lift"), read fresh from the account (never kept on the phone).
  const floorLine = useQuery({
    queryKey: queryKeys.addresses(userId),
    queryFn: addressesApi.list,
    enabled: !!userId && !!addressId,
    select: (rows) => floorLiftLine(rows.find((a) => a.id === addressId)),
  }).data ?? null;
  // checkout build (0176, point 127): the saved address's delivery note and tiles, read fresh from the
  // account (never kept on the phone), fill in the delivery instructions when the address is chosen.
  const savedNote = useQuery({
    queryKey: queryKeys.addresses(userId),
    queryFn: addressesApi.list,
    enabled: !!userId && !!addressId,
    select: (rows) => {
      const a = rows.find((x) => x.id === addressId);
      return a ? savedNoteOf(a) : null;
    },
  }).data ?? null;
  useEffect(() => {
    if (!addressId || !savedNote) return;
    const w = useWho.getState();
    if (w.notesFor === addressId) return;
    const next = fillNote(w.saved, { note: w.note, tiles: w.tiles }, savedNote);
    w.set({ notesFor: addressId, saved: savedNote, note: next.note, tiles: next.tiles as Instruction[], saveNote: null });
  }, [addressId, savedNote]);
  // checkout build (point 133): "Pay with any UPI app" (Cashfree's UPI intent with the phone's own chooser).
  const upiApp = upiAppPay({ os: Platform.OS, provider: paymentOptions.provider, upiOn: methodOn("upi") });
  const serviceable = status === "ready" && !!store;
  // The minimum order (every section, 0141), and the small cart fee still to avoid.
  const belowMinimum = !!store && bill.short_of_minimum > 0;
  const smallCartMore = !b2b && smallCartFeeFor(bill.subtotal, rules) > 0 ? rules.small_cart_below - bill.subtotal : 0;

  const place = useMutation({
    mutationFn: async (): Promise<{ orderId: string; paid: boolean; oneTime: boolean }> => {
      // speed build (0152): checkout to payment, from pressing Pay to the payment page (or the order page).
      appTimer.start("checkout_to_payment");
      if (!store || !deliverReady) throw new Error("Choose a saved delivery address first.");
      if (twoDay && !slot) throw new Error("Choose a delivery slot.");
      if (b2b && b2bTimes.data?.length && !timeChosen) throw new Error("Choose a delivery time.");
      if (!method) throw new Error("Choose how to pay.");
      // Place order pressed: the Usage report's "started checkout" step.
      analytics.track({ event: "checkout_started", section, store_id: store.id, quantity: lines.length });
      // Someone else, not saved for next time: a one-time address, made now (it leaves the address
      // book once the order is saved with it; a failed try removes it, and the next try makes another).
      let address = addressId;
      let made: string | null = null;
      if (!address && oneTime) {
        const p = oneTime.point;
        const a = await addressesApi.create(userId, {
          label: "other", recipient_name: oneTime.name, recipient_phone: oneTime.phone, line1: p.house || p.area, line2: p.house ? p.area || null : null,
          landmark: p.landmark, city: p.city, state: p.state, pincode: p.pincode, lat: p.lat, lng: p.lng, is_default: false,
          kind: "someone_else", saved: false, location_request_id: p.requestId,
          // leftovers build (0185): the floor and the lift from the sheet.
          floor: p.floor ?? null, lift: p.lift ?? null,
        });
        address = a.id;
        made = a.id;
      }
      try {
        const w = useWho.getState();
        const result: PlaceOrderResult = await ordersApi.place(
          {
            store_id: store.id,
            address_id: address!,
            items: lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
            payment_method: method,
            coupon_code: bill.coupon_code,
            tip: b2b ? 0 : tip,
            note: composeNote(w.tiles, w.note),
            expected_total: payable,
            slot_start: twoDay ? slot : null,
            section,
            use_wallet: split.wallet > 0 && (b2b || !split.covers),
            carry_bags: b2b ? undefined : carryBags,
            deliver_from: b2b ? timeChosen : undefined,
          },
          idempotencyKey.current,
        );
        // A try again with the same key returns the order saved the first time (with that try's
        // address), so this try's one-time address was never used: remove it. When it was used, the
        // order already removed it and this does nothing.
        if (made) void addressesApi.remove(made).catch(() => undefined);
        // checkout build (0176, point 127): the note kept with the saved address when asked (or saved
        // once, the first time); a change for this order only leaves the address as it was.
        const current = { note: w.note, tiles: w.tiles };
        const keep = address && !made && w.notesFor === address ? noteToSave(w.saved, current, w.saveNote ?? saveNoteDefault(w.saved, current)) : null;
        if (keep && address) {
          void addressesApi.saveDeliveryNote(address, keep).then(() => qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) })).catch(() => undefined);
        }
        if (result.checkout) {
          // Paid: done. Failed or cancelled: the server closed the order (nothing was taken) and the
          // cart stays for another try. Not sure yet: never place it again from here; the order page
          // shows its payment state (and "Pay now" if it really is unpaid).
          appTimer.done("checkout_to_payment"); // speed build (0152): the gateway's page opens now.
          // checkout build (point 133): UPI on Android opens the phone's UPI apps straight away
          // (Cashfree's UPI intent); cards, netbanking and the iPhone keep Cashfree's page.
          const sheet = upiApp && method === "upi" && isCashfree(result.checkout) ? await openUpiApp(result.order_id, result.checkout) : await openCheckout(result.checkout);
          const outcome = await settlePayment(ordersApi, result.order_id, sheet);
          // The order closed: a wallet part went back to the wallet with it.
          if (outcome === "failed") throw new PaymentFailedError(result.wallet_paid ?? 0);
          return { orderId: result.order_id, paid: outcome === "paid", oneTime: !!made };
        }
        return { orderId: result.order_id, paid: true, oneTime: !!made };
      } catch (e) {
        // Usually already gone with its order; otherwise it would sit unseen (never listed).
        if (made) void addressesApi.remove(made).catch(() => undefined);
        throw e;
      }
    },
    onSuccess: ({ orderId, paid, oneTime: wasOneTime }) => {
      // The Usage report's last step; sent now, as the page changes next.
      analytics.track({ event: "order_placed", section, store_id: store?.id ?? null, payload: { order_id: orderId } });
      void analytics.flush();
      clear();
      // A one-time delivery for someone else: the app goes back to where the customer was.
      const before = useWho.getState().before;
      useWho.getState().reset();
      if (wasOneTime && before) void useLocation.getState().setLocation(before);
      void qc.invalidateQueries({ queryKey: queryKeys.orders(userId) });
      void useAuth.getState().refreshProfile();
      router.replace({ pathname: "/order/[id]", params: { id: orderId, placed: "1" } });
      // speed build (0152): no online payment (cash, the wallet): the order page is the payment step.
      appTimer.done("checkout_to_payment");
      if (!paid) {
        Alert.alert(word("common.checkingYourPayment"), PAYMENT_CHECKING_MESSAGE);
      }
    },
    onError: (e) => {
      appTimer.cancel("checkout_to_payment"); // speed build (0152): a refused order is not a payment page.
      // A payment that failed has its own code, so the Usage report can count failed payments.
      analytics.track({ event: "checkout_error", section, store_id: store?.id ?? null, payload: { code: e instanceof PaymentFailedError ? "PAYMENT_FAILED" : e instanceof OrderError ? e.code : "other" } });
      const message = e instanceof PaymentFailedError ? e.message || PAYMENT_FAILED_MESSAGE : coerceOrderError(e);
      // A wallet part taken and given back, or a balance that changed: show the wallet as it is now.
      if (walletUsable) void useAuth.getState().refreshProfile();
      setError(message);
      // Paused while riders are busy (0081): show it on the store too, which then looks again each minute.
      if (ridersPaused(e)) void useLocation.getState().refreshStore();
      const total = priceChangedTotal(e);
      if (total !== null) {
        setQuoted({ total, shape: orderShape });
        void prices.refetch();
      }
      // A new attempt is a new order only when this one was refused or closed. A lost answer keeps
      // the key, so trying again gets the same order back instead of a second one.
      if (newOrderTry(e)) idempotencyKey.current = newIdempotencyKey();
    },
  });

  /** A code from the offers sheet: listed here, or looked up (private codes). Null once applied. */
  const applyCoupon = async (code: string): Promise<string | null> => {
    const inList = coupons.data?.find((x) => x.code.toUpperCase() === code);
    const match = inList ?? (await couponsApi.lookup(code, store?.id ?? null, couponPin).catch(() => null));
    if (!match) return "That coupon code is not valid here.";
    setCoupon(match.code);
    return null;
  };

  // Items the store is out of or does not sell stay in the cart, marked, until removed.
  const soldOut = cartIssuesBlock(lines);
  const closed = closedNotice(store);
  // Why the order cannot be placed yet, shown next to the button (a saved address is asked for on tap).
  const blockReason = openingSoon
    ? openingSoonTitle({ city: soonCity })
    : !location
    ? word("cart.setYourDeliveryLocation")
    : !serviceable
    ? word("cart.weDoNotDeliver")
    : busyText
      ? busyText
    : closed
      ? word("cart.yourCartIsSaved", { closed })
      : soldOut
        ? soldOut
        : twoDay && !slot
          ? word("common.chooseADeliverySlot")
          : belowMinimum
            ? word("cart.theMinimumOrderIs", { min_order: formatInr(bill.min_order), short_of_minimum: formatInr(bill.short_of_minimum) })
          : sectionStatus?.has_access === false
            ? word("common.thisSectionIsInvite")
            : !split.covers && pay === null && optionsLoading
              ? word("common.checkingWaysToPay")
            : !split.covers && pay === null
              ? (split.wallet > 0 ? word("common.yourWalletDoesNot") : word("common.noWayToPay"))
            : !split.covers && pay === "cod" && codOff
              ? word("cart.cashOnDeliveryIs")
            : b2b && !guest && !gstinValid(business.data?.gstin)
              ? word("cart.addYourBusinessName")
              : b2b && !!b2bTimes.data?.length && !timeChosen
                ? word("cart.chooseADeliveryTime")
              : b2bBlocked
                ? (bill.coupon_error ?? word("cart.thisOrderCannotBe"))
                : null;
  const canPlace = !blockReason && lines.length > 0 && deliverReady && !place.isPending && method !== null;

  const confirmPlace = () => {
    if (guest) {
      askLogin({ reason: word("cart.logInToPlaceYour") });
      return;
    }
    // Shopping from the default list: the delivery location picks the store the cart moves to.
    if (!location) {
      router.push("/location");
      return;
    }
    if (!deliverReady) {
      Alert.alert(word("common.saveYourAddress"), word("common.weNeedASaved"), [
        { text: word("common.cancel"), style: "cancel" },
        { text: word("common.addAddress"), onPress: () => router.push("/location/form") },
      ]);
      return;
    }
    setError(null);
    place.mutate();
  };

  const shareCart = () => {
    const list = lines.filter((l) => l.available > 0).map((l) => `• ${l.quantity} × ${l.name} ${l.unit_label}`).join("\n");
    void Share.share({ message: word("cart.myRationmartCartTotal", { lines: lines.length, value: lines.length === 1 ? word("common.item3") : word("common.items2"), list, total: formatInr(bill.total) }) }).catch(() => undefined);
  };

  if (lines.length === 0) {
    return (
      <Screen edges={["top", "bottom"]} padded={false}>
        <Header />
        <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}>
          <View style={s.empty}>
            <Ionicons name="cart-outline" size={56} color={c.mintInk} />
            <Typography variant="heading">{word("common.yourCartIsEmpty")}</Typography>
            <Typography tone="muted" center>{soonInfo?.on ? word("cart.lookAroundAndAdd", { soonInfo: openingSoonLine(soonInfo) }) : word("cart.addFreshGroceriesAndWe")}</Typography>
            <Button title={word("common.startShopping")} onPress={() => goBack()} />
          </View>
          {guest ? null : <BuyAgainRail business={b2b} />}
        </ScrollView>
      </Screen>
    );
  }

  const promise = !store ? "" : honestPromise(b2b ? null : soonInfo, twoDay ? "2-day delivery in your slot" : b2b ? deliveryPromise(section, store) : `Arrives in about ${promiseLabel(store)}`);
  const payWords = b2b
    ? (pay === "cod" ? word("cart.onDelivery") : !pay ? word("common.choose") : acceptsAtOnce ? payLabel(pay, { covers: false, part: split.wallet }) : word("common.onlineAfterItS"))
    : payLabel(pay, { covers: split.covers, part: split.wallet });
  const deliveringTo = location ? `Delivering to ${location.label.replace(/^For /, "")}${floorLine ? ` · ${floorLine}` : ""}` : "Where should we deliver?";
  const addressLine = !location ? word("common.setYourDeliveryLocation") : deliverReady ? location.line1 : word("cart.addYourHouseOr");
  const changeAddress = () => (!location ? router.push("/location") : !deliverReady && !guest ? router.push("/location/form") : router.push("/location"));

  return (
    <Screen edges={["top"]} padded={false} keyboard>
      <Header onShare={shareCart} />
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 190 + insets.bottom }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* firstlist build (0149): "14 items from your monthly list are in your 2-day cart." */}
        <ListAddedNote />
        {!guest && !b2b ? <WhoRow /> : null}
        {!guest && !b2b ? <NewAddressAsk /> : null}
        {store ? <FreeDelivery subtotal={bill.subtotal} fees={b2b ? null : { delivery_fee: rules.delivery_fee, free_delivery_above: rules.free_delivery_from }} promise={promise} items={lines.length} deliveryFee={bill.delivery_fee} /> : null}

        {(belowMinimum || smallCartMore > 0) && store ? (
          <View style={s.notice}>
            <Typography variant="caption" tone="gold">
              {belowMinimum
                ? b2b ? word("cart.sMinimumOrderIs", { name: store.name, min_order: formatInr(bill.min_order), short_of_minimum: formatInr(bill.short_of_minimum) }) : word("cart.theMinimumOrderIs", { min_order: formatInr(bill.min_order), short_of_minimum: formatInr(bill.short_of_minimum) })
                : word("common.addMoreToAvoid", { smallCartMore: formatInr(smallCartMore) })}
            </Typography>
          </View>
        ) : null}

        <View style={s.box}>
          {lines.map((l, i) => (
            <View key={l.productId} style={i < lines.length - 1 ? s.sep : undefined}>
              <CartLineRow line={l} />
            </View>
          ))}
        </View>

        {/* b2border (0151): the business's own Buy again ("Kitchen basics, a tap away."). */}
        {b2b && store && !guest && !easyMode ? <BuyAgainRail business /> : null}
        {/* Easy mode keeps what the customer came for: no discovery rows. */}
        {store && !guest && !b2b && !easyMode ? <DishNudge storeId={store.id} cartIds={lines.map((l) => l.productId)} /> : null}
        {store && !easyMode ? <BasketSuggestions storeId={store.id} cartIds={lines.map((l) => l.productId)} /> : null}

        {b2b ? (
          <View style={{ marginTop: 12 }}>
            {guest ? (
              <View style={s.box}><Typography tone="muted">{word("cart.businessOrdersNeedYour")}</Typography></View>
            ) : (
              <BusinessProfileCard footer={shopOrderPromise(store)} />
            )}
          </View>
        ) : null}
        {/* b2border (0151): the delivery time inside the business's receiving hours. */}
        {b2b && !guest && businessDetailsComplete(business.data) ? (
          <View style={s.panel}>
            <Typography variant="heading" weight="heavy" accessibilityRole="header">{word("common.deliveryTime")}</Typography>
            <Typography variant="caption" tone="muted">
              {b2bTimes.data && b2bTimes.data.length === 0
                ? word("common.noTimeInsideYour")
                : word("common.insideYourReceivingHours", { receiving_days: receivingWords(business.data?.receiving_days, business.data?.receiving_times) })}
            </Typography>
            {b2bTimes.data?.slice(0, 8).map((t) => (
              <OptionCard key={t.start} icon="time-outline" title={deliveryTimeWords(t)} selected={timeChosen === t.start} onPress={() => setDeliverFrom(t.start)} />
            ))}
            <Button title={word("common.changeHours")} variant="ghost" size="sm" onPress={() => router.push("/account/business")} />
          </View>
        ) : null}
        {/* Coupons: B2B too since 0151 (the same coupons, B2B as an audience). */}
        <Offers
          coupons={coupons.data ?? []}
          applied={couponCode}
          saving={bill.discount}
          subtotal={bill.subtotal}
          error={b2b ? (bill as B2bBill).b2b_coupon_error ?? null : bill.coupon_error}
          onApply={applyCoupon}
          onRemove={() => setCoupon(null)}
        />

        {twoDay ? (
          <View style={s.panel}>
            <Typography variant="heading" weight="heavy" accessibilityRole="header">{word("common.deliverySlot")}</Typography>
            {slots.data && slots.data.length === 0 ? <Typography tone="muted">{word("common.noSlotsAreOpen")}</Typography> : null}
            {slots.data?.map((x) => (
              <OptionCard key={x.slot_start} icon="calendar-outline" title={formatSlot(x)}
                subtitle={[slotLabel(x), rules.van_min_order !== null && rules.van_min_order < rules.min_order && isVanSlot(rules, x.slot_start) ? `Minimum ${formatInr(rules.van_min_order)}: a van already passes nearby` : null].filter(Boolean).join(" · ")}
                selected={slot === x.slot_start} disabled={x.remaining < 1} onPress={() => setSlot(x.slot_start)} />
            ))}
          </View>
        ) : null}

        <Instructions canSave={!!addressId && !oneTime && !guest} />
        {b2b ? null : <Tip tip={tip} onChange={setTip} />}
        {b2b || rules.bag_fee <= 0 ? null : <CarryBags fee={rules.bag_fee} on={carryBags} onChange={setCarryBags} />}

        <View style={{ marginTop: 12 }}>
          <BillSummary bill={bill} waivedDelivery={!b2b && rules.delivery_fee > 0 && bill.subtotal >= rules.free_delivery_from && rules.free_delivery_from > 0 ? rules.delivery_fee : undefined} />
        </View>

        {b2b ? (
          // b2border (0151): shown on Business too, in the shop's words.
          <View style={s.panel}>
            <Typography variant="label" weight="heavy">{word("common.cancellingAndRefunds")}</Typography>
            <Typography variant="caption" tone="muted">{B2B_CANCEL_NOTE}</Typography>
          </View>
        ) : (
          <View style={s.panel}>
            <Typography variant="label" weight="heavy">{word("common.cancellingAndRefunds")}</Typography>
            <Typography variant="caption" tone="muted">
              {word("cart.yourOrderGoesTo")}{walletOn ? word("cart.orToYourWallet") : ""}.
            </Typography>
          </View>
        )}

        {sectionStatus && !sectionStatus.has_access ? <View style={{ marginTop: 12 }}><InviteOnlyNotice status={sectionStatus} /></View> : null}
        {openingSoon && lines.length > 0 ? <View style={{ marginTop: 12 }}><OpeningSoonNotice at={location ? { lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode } : null} /></View> : null}
      </ScrollView>

      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {/* Errors and the reason the button is disabled sit right above it, where the customer is looking. */}
        {error || blockReason ? (
          <Typography variant="caption" tone="danger" style={s.footerNote} accessibilityLiveRegion="polite">{error ?? blockReason}</Typography>
        ) : null}
        <Pressable onPress={changeAddress} style={s.addr} accessibilityRole="button" accessibilityLabel={word("cart.change2", { deliveringTo, addressLine })}>
          <Ionicons name={oneTime || /^For /.test(location?.label ?? "") ? "person-outline" : "home-outline"} size={20} color={c.primaryInk} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Typography variant="label" weight="heavy" numberOfLines={1}>{deliveringTo}</Typography>
            <Typography variant="caption" tone="muted" numberOfLines={1}>{addressLine}</Typography>
          </View>
          <Typography variant="label" weight="heavy" tone="primary">{word("common.change")}</Typography>
        </Pressable>
        <View style={s.payRow}>
          <Pressable onPress={() => setPayOpen(true)} style={s.payUsing} accessibilityRole="button" accessibilityLabel={word("cart.payUsingChange", { payWords })} hitSlop={6}>
            <Typography variant="micro" weight="heavy" tone="muted">{word("cart.payUsing")}</Typography>
            <Typography variant="body" weight="heavy" numberOfLines={1}>{payWords}</Typography>
          </Pressable>
          <Pressable
            onPress={confirmPlace}
            disabled={place.isPending || (!guest && !canPlace && deliverReady)}
            style={({ pressed }) => [s.place, (!guest && !canPlace && deliverReady) && s.placeOff, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel={`${guest ? word("cart.logInToPlace") : b2b ? word("common.sendOrderToThe") : word("common.placeOrder")}, ${formatInr(split.covers ? payable : split.rest)}`}
            accessibilityState={{ disabled: !guest && !canPlace && deliverReady, busy: place.isPending }}
          >
            <View>
              <Typography variant="body" weight="heavy" tone="onPrimary">{formatInr(split.covers ? payable : split.rest)}</Typography>
              <Typography variant="micro" tone="onPrimaryMuted">{split.covers ? word("cart.fromWallet") : split.wallet > 0 ? word("cart.wallet", { wallet: formatInr(split.wallet) }) : word("common.total")}</Typography>
            </View>
            <Typography variant="body" weight="heavy" tone="onPrimary">{place.isPending ? word("cart.placing") : guest ? word("cart.logInToOrder") : b2b ? word("cart.sendToTheShop") : word("cart.placeOrder")}</Typography>
          </Pressable>
        </View>
      </View>

      <Sheet visible={payOpen} onClose={() => setPayOpen(false)} title={word("common.payUsing")} footer={<Button title={word("common.done")} fullWidth onPress={() => setPayOpen(false)} />}>
        <View style={s.options}>
          {codOff && dues.data ? (
            <Pressable onPress={() => { setPayOpen(false); router.push("/account/dues"); }} accessibilityRole="link" style={s.codOff}>
              <Typography variant="label" tone="danger">{codBlockedText(dues.data)}</Typography>
              <Typography variant="label" weight="heavy" tone="primary">{word("common.payDues")}</Typography>
            </Pressable>
          ) : null}
          {b2b && optionsLoading ? (
            <Typography variant="caption" tone="muted">{word("common.checkingWaysToPay")}</Typography>
          ) : b2b ? (
            <>
              {/* b2border (0151): the wallet, paying online now where the shop accepts at once, or at delivery. Never on credit. */}
              {walletUsable ? (
                <OptionCard
                  icon="wallet-outline"
                  title={word("common.useRationmartWallet")}
                  subtitle={walletOff ? word("cart.balance", { walletBalance: formatInr(walletBalance) }) : word("cart.fromYourBalanceOf2", { wallet: formatInr(split.wallet), walletBalance: formatInr(walletBalance), value: split.covers ? "" : word("cart.payTheOtherBelow", { rest: formatInr(split.rest) }) })}
                  selected={!walletOff}
                  onPress={() => setWalletOff((v) => !v)}
                  right={<Switch value={!walletOff} onValueChange={(on) => setWalletOff(!on)} accessibilityLabel={word("common.useRationmartWallet")} trackColor={{ true: c.primary, false: c.line }} thumbColor={c.onPrimary} />}
                />
              ) : null}
              {acceptsAtOnce && onlineOk ? (
                <>
                  <Typography variant="micro" weight="heavy" tone="muted">{word("cart.payOnlineNow")}</Typography>
                  <OptionCard icon="phone-portrait-outline" title={word("common.upi")} subtitle={word("cart.googlePayPhonepePaytm")} selected={pay === "upi"} onPress={() => setPay("upi")} />
                  <OptionCard icon="card-outline" title={word("common.debitOrCreditCard")} subtitle={word("common.visaMastercardRupay")} selected={pay === "card"} onPress={() => setPay("card")} />
                  <OptionCard icon="business-outline" title={word("common.netbanking")} subtitle={word("common.allMajorBanks")} selected={pay === "netbanking"} onPress={() => setPay("netbanking")} />
                </>
              ) : onlineOk ? (
                <OptionCard icon="phone-portrait-outline" title={word("cart.payOnlineAfterThe")} subtitle={word("cart.weWillAskYou")} selected={pay === "upi"} onPress={() => setPay("upi")} />
              ) : null}
              {codOff ? null : <OptionCard icon="cash-outline" title={word("common.payOnDelivery")} subtitle={word("common.cashOrUpiWhen")} selected={pay === "cod"} onPress={() => setPay("cod")} />}
              {acceptsAtOnce ? null : <Typography variant="caption" tone="muted">{word("cart.withAShopThat")}</Typography>}
              <Typography variant="caption" tone="muted">{word("common.neverOnCredit")}</Typography>
            </>
          ) : (
            <>
              {walletUsable ? (
                <OptionCard
                  icon="wallet-outline"
                  title={word("common.useRationmartWallet")}
                  subtitle={
                    walletOff ? word("cart.balance", { walletBalance: formatInr(walletBalance) })
                    : split.covers ? word("cart.fromYourBalanceOf", { wallet: formatInr(split.wallet), walletBalance: formatInr(walletBalance) })
                    : word("common.fromYourWalletPay", { wallet: formatInr(split.wallet), rest: formatInr(split.rest) })
                  }
                  selected={!walletOff}
                  onPress={() => setWalletOff((v) => !v)}
                  right={<Switch value={!walletOff} onValueChange={(on) => setWalletOff(!on)} accessibilityLabel={word("common.useRationmartWallet")} trackColor={{ true: c.primary, false: c.line }} thumbColor={c.onPrimary} />}
                />
              ) : null}
              {split.covers ? null : optionsLoading ? (
                <Typography variant="caption" tone="muted">{word("common.checkingWaysToPay")}</Typography>
              ) : (
                <>
                  {split.wallet > 0 ? <Typography variant="caption" tone="muted">{word("common.payTheOther")}{formatInr(split.rest)}{word("common.with")}</Typography> : null}
                  {methodOn("upi") ? (
                    upiApp
                      ? <OptionCard icon="phone-portrait-outline" title={word("cart.payWithAnyUpi")} subtitle={word("cart.yourPhoneAsksWhich")} selected={pay === "upi"} onPress={() => setPay("upi")} />
                      : <OptionCard icon="phone-portrait-outline" title={word("common.upi")} subtitle={word("cart.googlePayPhonepePaytm")} selected={pay === "upi"} onPress={() => setPay("upi")} />
                  ) : null}
                  {codOff || !methodOn("cod") ? null : <OptionCard icon="cash-outline" title={word("cart.cashOnDelivery")} subtitle={split.wallet > 0 ? word("cart.payTheDeliveryPartnerWhen", { rest: formatInr(split.rest) }) : word("cart.payTheDeliveryPartner")} selected={pay === "cod"} onPress={() => setPay("cod")} />}
                  {methodOn("card") || methodOn("netbanking") ? (
                    moreWays || pay === "card" || pay === "netbanking" ? (
                      <>
                        <Typography variant="caption" tone="muted">{word("common.moreWaysToPay")}</Typography>
                        {methodOn("card") ? <OptionCard icon="card-outline" title={word("common.debitOrCreditCard")} subtitle={word("common.visaMastercardRupay")} selected={pay === "card"} onPress={() => setPay("card")} /> : null}
                        {methodOn("netbanking") ? <OptionCard icon="business-outline" title={word("common.netbanking")} subtitle={word("common.allMajorBanks")} selected={pay === "netbanking"} onPress={() => setPay("netbanking")} /> : null}
                      </>
                    ) : (
                      <Button title={word("common.moreWaysToPay")} variant="ghost" onPress={() => setMoreWays(true)} />
                    )
                  ) : null}
                </>
              )}
            </>
          )}
        </View>
      </Sheet>
      <WhoSheet />
    </Screen>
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

/** Which rules a section without its own answer falls back to. */
const twoDaySection = (section: string): "ten_min" | "two_day" => (section === "two_day" ? "two_day" : "ten_min");

/**
 * Carry bags (review point 3): a paid choice, ticked by default and easy to untick; its own line on
 * the bill. Without bags the rider hands the items over from the delivery box.
 */
function CarryBags({ fee, on, onChange }: { fee: number; on: boolean; onChange: (on: boolean) => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable
      onPress={() => onChange(!on)}
      style={({ pressed }) => [s.panel, s.bagsRow, pressed && { opacity: 0.85 }]}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={word("cart.carryBags", { fee: formatInr(fee) })}
    >
      <Ionicons name={on ? "checkbox" : "square-outline"} size={24} color={on ? c.primaryInk : c.muted} />
      <View style={{ flex: 1 }}>
        <Typography variant="label" weight="heavy">{word("common.carryBags")}{formatInr(fee)}</Typography>
        <Typography variant="caption" tone="muted">{on ? word("common.yourItemsComePacked") : word("common.noBagsTheRider")}</Typography>
      </View>
    </Pressable>
  );
}

function Header({ onShare }: { onShare?: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.header}>
      <Pressable onPress={() => goBack()} hitSlop={8} style={s.round} accessibilityRole="button" accessibilityLabel={word("common.back")}>
        <Ionicons name="chevron-back" size={20} color={c.ink} />
      </Pressable>
      <Typography variant="heading" weight="heavy" accessibilityRole="header" style={{ flex: 1 }}>{word("common.checkout")}</Typography>
      {onShare ? (
        <Pressable onPress={onShare} hitSlop={6} style={s.share} accessibilityRole="button" accessibilityLabel={word("common.shareCart")}>
          <Typography variant="label" weight="bold">{word("common.shareCart")}</Typography>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, backgroundColor: c.card, borderBottomWidth: 1, borderBottomColor: c.line },
    round: { width: t.fs(38), height: t.fs(38), minWidth: 44, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
    share: { borderWidth: 1, borderColor: c.line, borderRadius: t.radius.pill, paddingHorizontal: 12, minHeight: t.touch - 6, justifyContent: "center" },
    scroll: { paddingHorizontal: 12 },
    box: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, paddingHorizontal: 14, paddingVertical: 4, marginTop: 12 },
    panel: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8, marginTop: 12 },
    sep: { borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    notice: { marginTop: 12, padding: 10, borderRadius: 12, backgroundColor: c.cream },
    codOff: { backgroundColor: c.dangerTint, borderRadius: 12, padding: 12, gap: 4 },
    options: { gap: 8 },
    footer: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.line },
    footerNote: { paddingHorizontal: 14, paddingTop: 8 },
    addr: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.lineSoft, minHeight: t.touch },
    payRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingTop: 10 },
    payUsing: { width: t.fs(110), minHeight: t.touch, justifyContent: "center" },
    place: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: c.primary, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8, minHeight: t.fs(52) },
    placeOff: { opacity: 0.5 },
    bagsRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: t.touch },
    empty: { alignItems: "center", justifyContent: "center", gap: 12, padding: 24, marginTop: 48 },
  }),
);
