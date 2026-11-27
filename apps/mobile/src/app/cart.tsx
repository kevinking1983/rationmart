import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BasketSuggestions } from "@/components/cart/BasketSuggestions";
import { BillSummary } from "@/components/checkout/BillSummary";
import { BusinessProfileCard } from "@/components/checkout/BusinessProfileCard";
import { CartLineRow } from "@/components/checkout/CartLineRow";
import { OptionCard } from "@/components/checkout/OptionCard";
import { SubstitutionChoice } from "@/components/preferences/SubstitutionChoice";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { gstinValid, useBusinessProfile } from "@/lib/api/b2b";
import { catalogApi } from "@/lib/api/catalog";
import { couponsApi } from "@/lib/api/coupons";
import { sectionsApi, useSectionStatus } from "@/lib/api/sections";
import { InviteOnlyNotice } from "@/components/sections/Sections";
import { codBlockedText, useMyDues } from "@/lib/api/door";
import { coerceOrderError, ordersApi, type PlaceOrderResult } from "@/lib/api/orders";
import { analytics } from "@/lib/analytics";
import { goBack } from "@/lib/nav";
import { useWalletOn } from "@/lib/api/wallet";
import { openCheckout, usePaymentOptions } from "@/lib/payments";
import { queryKeys } from "@/lib/query";
import { askLogin } from "@/lib/login";
import { useAuth } from "@/stores/auth";
import { useCart, useCartLines } from "@/stores/cart";
import { useCatalogSource, useLocation } from "@/stores/location";
import { OpeningSoonNotice, useOpeningSoonOn } from "@/components/location/OpeningSoon";
import { OrderError, cartIssuesBlock, openingSoonTitle, PAYMENT_CHECKING_MESSAGE, PAYMENT_FAILED_MESSAGE, PaymentFailedError, closedNotice, deliveryPromise, formatSlot, priceChangedTotal, promiseLabel, ridersPaused, settlePayment, shopOrderPromise, slotLabel, walletSplit } from "@ration/api";
import { computeB2bBill, computeBill, formatInr, type PaymentMethod } from "@ration/shared";

/** UPI first; cards and netbanking under "More ways to pay". The RATION wallet is a switch on top (0089). */
type PayChoice = "upi" | "card" | "netbanking" | "cod";
const ONLINE: PayChoice[] = ["upi", "card", "netbanking"];
const TIPS = [0, 1000, 2000, 3000];

const newIdempotencyKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export default function CartScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const lines = useCartLines();
  const { couponCode, tip, setCoupon, setTip, clear, priceAt } = useCart();
  const { location, store, status, section } = useLocation();
  // Opening soon (0116): no store serves yet; checking out says so, with the waitlist.
  const openingSoon = useOpeningSoonOn() && !store && section !== "b2b";
  const soonCity = useLocation((s) => s.openingSoon?.city ?? "Hyderabad");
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
  const profile = useAuth((s) => s.profile);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  // A visitor fills the cart and sees the bill; login is asked at "Place order" and comes back here.
  const guest = !userId;

  // The assistant may have opened the cart with the method the customer said; they still choose and pay.
  // Online payment only when the server has a gateway's keys (payment-options), never from the build.
  const paymentOptions = usePaymentOptions();
  const onlineOk = paymentOptions.online;
  const [askedPay, setPay] = useState<PayChoice | null>(() => {
    const asked = useCart.getState().prefillPay;
    return asked === "online" ? "upi" : asked === "ration_wallet" ? null : asked;
  });
  // The RATION wallet pays what it can (on unless the customer turns it off); the rest by the method chosen below.
  const [walletOff, setWalletOff] = useState(false);
  const [moreWays, setMoreWays] = useState(false);
  useEffect(() => {
    if (useCart.getState().prefillPay) useCart.getState().setPrefillPay(null);
  }, []);
  const [couponInput, setCouponInput] = useState(couponCode ?? "");
  const [note, setNote] = useState("");
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey());

  // The coupons offered here (store, area and customer targeting, 0087); a private code the customer
  // typed is looked up on its own (it is never listed).
  const coupons = useQuery({ queryKey: [...queryKeys.coupons, store?.id ?? ""], queryFn: () => couponsApi.list(store?.id ?? null) });
  const listed = useMemo(() => coupons.data?.find((c) => c.code.toUpperCase() === (couponCode ?? "").toUpperCase()) ?? null, [coupons.data, couponCode]);
  const typed = useQuery({
    queryKey: ["coupon-code", couponCode, store?.id ?? ""],
    queryFn: () => couponsApi.lookup(couponCode ?? "", store?.id ?? null),
    enabled: !!couponCode && coupons.isSuccess && !listed,
  });
  const coupon = listed ?? typed.data ?? null;

  // B2B: the shop's prices plus its delivery fee; no coupon, tip or RATION fees.
  const b2b = section === "b2b";
  const bill = useMemo(() => {
    const fees = store ?? { min_order_amount: 0, delivery_fee: 0, free_delivery_above: 0 };
    return b2b ? computeB2bBill(lines, fees) : computeBill(lines, fees, coupon, tip);
  }, [b2b, lines, store, coupon, tip]);
  const business = useBusinessProfile(b2b);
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
  const orderShape = `${lines.map((l) => `${l.productId}:${l.quantity}`).join(",")}|${tip}|${couponCode ?? ""}`;
  const [quoted, setQuoted] = useState<{ total: number; shape: string } | null>(null);
  const payable = quoted?.shape === orderShape ? quoted.total : bill.total;
  // 2-day orders are delivered in a slot chosen here.
  const twoDay = section === "two_day";
  const slots = useQuery({ queryKey: queryKeys.slots(store?.id ?? ""), queryFn: () => sectionsApi.slots(store!.id), enabled: twoDay && !!store, staleTime: 30_000 });

  const walletBalance = profile?.wallet_balance ?? 0;
  // Console > Settings > Payment options (0087): which online methods and whether cash on delivery is offered.
  const methodOn = (m: PayChoice) => (ONLINE.includes(m) ? onlineOk && (b2b || paymentOptions.methods.includes(m as "upi" | "card" | "netbanking")) : m === "cod" ? b2b || paymentOptions.cod : true);
  const firstOnline: PayChoice = (paymentOptions.methods[0] as PayChoice | undefined) ?? "upi";
  // Nothing is offered or marked until the options are known (as the website's checkout, 0095): the
  // placeholder (cash only) would show cash as chosen and then redraw it to UPI.
  const optionsLoading = paymentOptions.loading;
  const otherwise: PayChoice | null = optionsLoading ? null : b2b ? (onlineOk ? "upi" : "cod") : onlineOk ? firstOnline : paymentOptions.cod ? "cod" : null;
  const chosenPay: PayChoice | null = optionsLoading ? null : askedPay && methodOn(askedPay) && (!b2b || askedPay === "upi" || askedPay === "cod") ? askedPay : otherwise;
  // Open dues turn cash on delivery off (0073): online instead, where it is offered.
  const dues = useMyDues();
  const codOff = !!dues.data?.cod_blocked;
  const pay: PayChoice | null = chosenPay === "cod" && codOff && onlineOk ? firstOnline : chosenPay;
  // Wallet first (not for B2B orders, which are paid after the shop confirms them).
  // Only while the Wallet switch is On (0114).
  const walletOn = useWalletOn();
  const walletUsable = !b2b && !guest && walletOn && walletBalance > 0;
  const split = walletSplit(payable, walletBalance, walletUsable && !walletOff);
  const method: PaymentMethod | null = split.covers ? "ration_wallet" : pay;
  const online = !split.covers && pay !== null && ONLINE.includes(pay);
  const addressId = location?.addressId ?? null;
  const serviceable = status === "ready" && !!store;
  const belowMinimum = store ? bill.subtotal < store.min_order_amount : false;

  const place = useMutation({
    mutationFn: async (): Promise<{ orderId: string; paid: boolean }> => {
      if (!store || !addressId) throw new Error("Choose a saved delivery address first.");
      if (twoDay && !slot) throw new Error("Choose a delivery slot.");
      if (!method) throw new Error("Choose how to pay.");
      // Place order pressed: the Usage report's "started checkout" step.
      analytics.track({ event: "checkout_started", section, store_id: store.id, quantity: lines.length });
      const result: PlaceOrderResult = await ordersApi.place(
        {
          store_id: store.id,
          address_id: addressId,
          items: lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
          payment_method: method,
          coupon_code: b2b ? null : bill.coupon_code,
          tip: b2b ? 0 : tip,
          note: note.trim() || null,
          expected_total: payable,
          slot_start: twoDay ? slot : null,
          section,
          use_wallet: split.wallet > 0 && !split.covers,
        },
        idempotencyKey.current,
      );
      if (result.checkout) {
        // Paid: done. Failed or cancelled: the server closed the order (nothing was taken) and the
        // cart stays for another try. Not sure yet: never place it again from here; the order page
        // shows its payment state (and "Pay now" if it really is unpaid).
        const outcome = await settlePayment(ordersApi, result.order_id, await openCheckout(result.checkout));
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
      void useAuth.getState().refreshProfile();
      router.replace({ pathname: "/order/[id]", params: { id: orderId, placed: "1" } });
      if (!paid) {
        Alert.alert("Checking your payment", PAYMENT_CHECKING_MESSAGE);
      }
    },
    onError: (e) => {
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
      if (e instanceof PaymentFailedError || (e instanceof OrderError && e.code !== "INTERNAL")) idempotencyKey.current = newIdempotencyKey();
    },
  });

  const applyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return setCoupon(null);
    const inList = coupons.data?.find((c) => c.code.toUpperCase() === code);
    void (inList ? Promise.resolve(inList) : couponsApi.lookup(code, store?.id ?? null).catch(() => null)).then((match) => {
      if (!match) return setCouponError("That coupon code is not valid here.");
      setCouponError(null);
      setCoupon(match.code);
    });
  };


  // Items the store is out of or does not sell stay in the cart, marked, until removed.
  const soldOut = cartIssuesBlock(lines);
  const closed = closedNotice(store);
  // Why the order cannot be placed yet, shown next to the button (a saved address is asked for on tap).
  const blockReason = openingSoon
    ? openingSoonTitle({ city: soonCity })
    : !location
    ? "Set your delivery location to place your order. Your cart moves to your nearest store."
    : !serviceable
    ? "We do not deliver to this location right now. Change the delivery address."
    : closed
      ? `${closed}. Your cart is saved: order when the store is open.`
      : soldOut
        ? soldOut
        : twoDay && !slot
          ? "Choose a delivery slot."
          : sectionStatus?.has_access === false
            ? "This section is invite-only for now."
            : !split.covers && pay === null && optionsLoading
              ? "Checking ways to pay…"
            : !split.covers && pay === null
              ? (split.wallet > 0 ? "Your wallet does not cover this order, and no other way to pay is on right now." : "No way to pay is on right now. Please try again later.")
            : !split.covers && pay === "cod" && codOff
              ? "Cash on delivery is off until your dues are paid."
            : b2b && !guest && !gstinValid(business.data?.gstin)
              ? "Add your business name and GSTIN above."
              : b2bBlocked
                ? (bill.coupon_error ?? "This order cannot be sent yet.")
                : null;
  const canPlace = !blockReason && lines.length > 0 && !!addressId && !place.isPending && method !== null;

  const confirmPlace = () => {
    if (guest) {
      askLogin({ reason: "Log in to place your order. Your cart stays as it is." });
      return;
    }
    // Shopping from the default list: the delivery location picks the store the cart moves to.
    if (!location) {
      router.push("/location");
      return;
    }
    if (!addressId) {
      Alert.alert("Save your address", "We need a saved address with your house or flat number to deliver.", [
        { text: "Cancel", style: "cancel" },
        { text: "Add address", onPress: () => router.push("/location/form") },
      ]);
      return;
    }
    setError(null);
    place.mutate();
  };

  if (lines.length === 0) {
    return (
      <Screen edges={["top", "bottom"]}>
        <Header />
        <View style={styles.empty}>
          <Ionicons name="cart-outline" size={56} color={colors.primaryLight} />
          <Typography variant="heading">Your cart is empty</Typography>
          <Typography tone="muted" center>Add fresh groceries and we will bring them to your door in minutes.</Typography>
          <Button title="Start shopping" onPress={() => goBack()} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={["top"]} padded={false} keyboard>
      <Header />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 170 + insets.bottom }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {store ? (
          <View style={styles.eta}>
            <Ionicons name="time-outline" size={18} color={colors.primary} />
            <Typography variant="label" weight="semibold">{twoDay ? "2-day delivery in your slot" : b2b ? deliveryPromise(section, store) : `Delivery in ${promiseLabel(store)}`}</Typography>
            <Typography variant="caption" tone="muted">· {lines.length} {lines.length === 1 ? "item" : "items"}</Typography>
          </View>
        ) : null}

        <View style={styles.card}>
          {lines.map((l, i) => (
            <View key={l.productId}>
              <CartLineRow line={l} />
              {i < lines.length - 1 ? <View style={styles.sep} /> : null}
            </View>
          ))}
        </View>
        {store ? <BasketSuggestions storeId={store.id} cartIds={lines.map((l) => l.productId)} /> : null}

        {belowMinimum && store ? (
          <View style={styles.notice}>
            <Typography variant="caption" tone="accent">
              {b2b ? `${store.name}'s minimum order is ${formatInr(store.min_order_amount)}. Add ${formatInr(store.min_order_amount - bill.subtotal)} more to order.` : `Add ${formatInr(store.min_order_amount - bill.subtotal)} more to avoid the small order fee.`}
            </Typography>
          </View>
        ) : null}

        {b2b ? (
          <View style={styles.section}>
            {guest ? (
              <Typography tone="muted">Business orders need your business name and GSTIN: you add them after logging in.</Typography>
            ) : (
              <BusinessProfileCard
                footer={shopOrderPromise(store)}
              />
            )}
          </View>
        ) : (
          <>
            <Typography variant="heading" style={styles.section}>Coupon</Typography>
            <View style={styles.couponRow}>
              <View style={{ flex: 1 }}>
                <TextField
                  accessibilityLabel="Coupon code"
                  placeholder="Enter coupon code"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  value={couponInput}
                  onChangeText={(v) => {
                    setCouponInput(v);
                    setCouponError(null);
                  }}
                  onSubmitEditing={applyCoupon}
                  returnKeyType="done"
                  error={couponError ?? bill.coupon_error}
                />
              </View>
              <Button title={couponCode ? "Remove" : "Apply"} variant="secondary" onPress={couponCode ? () => { setCoupon(null); setCouponInput(""); } : applyCoupon} style={{ alignSelf: "flex-start" }} />
            </View>
            {coupons.data?.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {coupons.data.map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => { setCouponInput(c.code); setCoupon(c.code); setCouponError(null); }}
                    style={[styles.chip, couponCode === c.code && styles.chipActive]}
                    accessibilityRole="radio"
                    accessibilityLabel={`Coupon ${c.code}, ${c.title}`}
                    accessibilityState={{ selected: couponCode === c.code }}
                  >
                    <Typography variant="caption" weight="bold" style={{ color: couponCode === c.code ? colors.textOnPrimary : colors.primary }}>{c.code}</Typography>
                    <Typography variant="caption" style={{ color: couponCode === c.code ? colors.textOnPrimary : colors.textMuted }}>{c.title}</Typography>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}

            <Typography variant="heading" style={styles.section}>Tip your delivery partner</Typography>
            <View style={styles.chips}>
              {TIPS.map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setTip(t)}
                  style={[styles.chip, tip === t && styles.chipActive]}
                  accessibilityRole="radio"
                  accessibilityLabel={t === 0 ? "No tip" : `Tip ${formatInr(t)}`}
                  accessibilityState={{ selected: tip === t }}
                >
                  <Typography variant="label" style={{ color: tip === t ? colors.textOnPrimary : colors.text }}>{t === 0 ? "No tip" : formatInr(t)}</Typography>
                </Pressable>
              ))}
            </View>
          </>
        )}

        <Typography variant="heading" style={styles.section}>Deliver to</Typography>
        <OptionCard
          icon="location-outline"
          title={location ? location.label : "Choose address"}
          subtitle={addressId ? location?.line1 : guest ? "You add your house or flat number after logging in" : "Save an address with your house or flat number"}
          selected={!!addressId}
          onPress={() => router.push("/location")}
          right={<Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Change</Typography>}
        />
        {!addressId && !guest ? (
          <Button title="Add house / flat details" variant="ghost" fullWidth onPress={() => router.push("/location/form")} style={{ marginTop: spacing.xs }} />
        ) : null}

        {b2b ? null : <View style={styles.section}><SubstitutionChoice /></View>}

        <Typography variant="heading" style={styles.section}>Payment</Typography>
        {codOff && dues.data ? (
          <Pressable onPress={() => router.push("/account/dues")} accessibilityRole="link" style={styles.codOff}>
            <Typography variant="label" tone="danger">{codBlockedText(dues.data)}</Typography>
            <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Pay dues</Typography>
          </Pressable>
        ) : null}
        {b2b && optionsLoading ? (
          <Typography variant="caption" tone="muted">Checking ways to pay…</Typography>
        ) : b2b ? (
          <View style={styles.options}>
            {codOff ? null : <OptionCard icon="cash-outline" title="Pay on delivery" subtitle="Cash or UPI when the order arrives" selected={pay === "cod"} onPress={() => setPay("cod")} />}
            {onlineOk ? <OptionCard icon="phone-portrait-outline" title="Pay online after the shop confirms" subtitle="We will ask you to pay once your order is confirmed" selected={pay === "upi"} onPress={() => setPay("upi")} /> : null}
          </View>
        ) : (
          <View style={styles.options}>
            {walletUsable ? (
              <OptionCard
                icon="wallet-outline"
                title="Use RationMart wallet"
                subtitle={
                  walletOff ? `Balance ${formatInr(walletBalance)}`
                  : split.covers ? `${formatInr(split.wallet)} from your balance of ${formatInr(walletBalance)}: pays the whole order`
                  : `${formatInr(split.wallet)} from your wallet · pay the other ${formatInr(split.rest)} below`
                }
                selected={!walletOff}
                onPress={() => setWalletOff((v) => !v)}
                right={<Switch value={!walletOff} onValueChange={(on) => setWalletOff(!on)} accessibilityLabel="Use RationMart wallet" trackColor={{ true: colors.primary }} />}
              />
            ) : null}
            {split.covers ? null : optionsLoading ? (
              <Typography variant="caption" tone="muted">Checking ways to pay…</Typography>
            ) : (
              <>
                {split.wallet > 0 ? <Typography variant="caption" tone="muted">Pay the other {formatInr(split.rest)} with</Typography> : null}
                {methodOn("upi") ? <OptionCard icon="phone-portrait-outline" title="UPI" subtitle="Google Pay, PhonePe, Paytm, BHIM or any UPI app" selected={pay === "upi"} onPress={() => setPay("upi")} /> : null}
                {codOff || !methodOn("cod") ? null : <OptionCard icon="cash-outline" title="Cash on delivery" subtitle={split.wallet > 0 ? `Pay the delivery partner ${formatInr(split.rest)} when your order arrives` : "Pay the delivery partner when your order arrives"} selected={pay === "cod"} onPress={() => setPay("cod")} />}
                {methodOn("card") || methodOn("netbanking") ? (
                  moreWays || pay === "card" || pay === "netbanking" ? (
                    <>
                      <Typography variant="caption" tone="muted">More ways to pay</Typography>
                      {methodOn("card") ? <OptionCard icon="card-outline" title="Debit or credit card" subtitle="Visa, Mastercard, RuPay" selected={pay === "card"} onPress={() => setPay("card")} /> : null}
                      {methodOn("netbanking") ? <OptionCard icon="business-outline" title="Netbanking" subtitle="All major banks" selected={pay === "netbanking"} onPress={() => setPay("netbanking")} /> : null}
                    </>
                  ) : (
                    <Button title="More ways to pay" variant="ghost" onPress={() => setMoreWays(true)} />
                  )
                ) : null}
              </>
            )}
          </View>
        )}

        {twoDay ? (
          <>
            <Typography variant="heading" style={styles.section}>Delivery slot</Typography>
            {slots.data && slots.data.length === 0 ? <Typography tone="muted">No slots are open right now. Please check again later.</Typography> : null}
            <View style={styles.options}>
              {slots.data?.map((s) => (
                <OptionCard
                  key={s.slot_start}
                  icon="calendar-outline"
                  title={formatSlot(s)}
                  subtitle={slotLabel(s)}
                  selected={slot === s.slot_start}
                  disabled={s.remaining < 1}
                  onPress={() => setSlot(s.slot_start)}
                />
              ))}
            </View>
          </>
        ) : null}

        <Typography variant="heading" style={styles.section}>Delivery instructions</Typography>
        <TextField accessibilityLabel="Delivery instructions" placeholder="e.g. Leave at the door, call on arrival" value={note} onChangeText={setNote} maxLength={200} />

        <View style={styles.section}>
          <BillSummary bill={bill} />
        </View>

        {sectionStatus && !sectionStatus.has_access ? <InviteOnlyNotice status={sectionStatus} /> : null}
        {openingSoon && lines.length > 0 ? <OpeningSoonNotice at={location ? { lat: location.lat, lng: location.lng, label: location.label, pincode: location.pincode } : null} /> : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        {/* Errors and the reason the button is disabled sit right above it, where the customer is looking. */}
        {error || (blockReason && lines.length > 0) ? (
          <Typography variant="caption" tone="danger" style={styles.footerNote} accessibilityLiveRegion="polite">{error ?? blockReason}</Typography>
        ) : null}
        <View style={styles.footerRow}>
        <View>
          <Typography variant="caption" tone="muted">{split.covers ? "From your wallet" : "To pay"}</Typography>
          <Typography variant="heading">{formatInr(split.covers ? payable : split.rest)}</Typography>
          {split.wallet > 0 && !split.covers ? <Typography variant="caption" tone="muted">+ {formatInr(split.wallet)} from wallet</Typography> : null}
        </View>
        <Button
          title={guest ? "Log in to place order" : b2b ? "Send order to the shop" : online ? "Pay and place order" : "Place order"}
          variant="accent"
          size="lg"
          loading={place.isPending}
          disabled={!guest && !canPlace && !!addressId}
          onPress={confirmPlace}
          style={{ flex: 1, marginLeft: spacing.lg }}
        />
        </View>
      </View>
    </Screen>
  );
}

function Header() {
  return (
    <View style={styles.header}>
      <Pressable onPress={() => goBack()} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel="Close checkout">
        <Ionicons name="close" size={26} color={colors.text} />
      </Pressable>
      <Typography variant="heading" accessibilityRole="header">Checkout</Typography>
      <View style={styles.close} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  scroll: { paddingHorizontal: spacing.lg },
  codOff: { backgroundColor: colors.dangerTint, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs, marginBottom: spacing.sm },
  eta: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginBottom: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md },
  sep: { height: 1, backgroundColor: colors.divider },
  notice: { marginTop: spacing.sm, padding: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.accentTint },
  section: { marginTop: spacing.xl, marginBottom: spacing.sm },
  couponRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  chips: { flexDirection: "row", gap: spacing.sm, paddingVertical: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: "center" },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  options: { gap: spacing.sm },
  footer: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    paddingHorizontal: spacing.lg, paddingTop: spacing.sm,
    backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border,
  },
  footerRow: { flexDirection: "row", alignItems: "center", paddingTop: spacing.xs },
  footerNote: { paddingBottom: spacing.xs },
  close: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xl },
});
