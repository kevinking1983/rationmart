import { router } from "expo-router";
import { Alert } from "react-native";

import { b2bApi } from "@/lib/api/b2b";
import type { Order } from "@/lib/api/orders";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";

/**
 * "Order these again": what was actually delivered (lines the shop removed are left out) goes into
 * the cart at today's store; the cart then prices them there and marks anything sold out.
 * b2border (0151, the fix): into the order's own section's cart: a Business order fills the Business
 * cart at that same shop (not the 10-minute store); a 2-day order the 2-day cart.
 */
export const reorder = async (o: Pick<Order, "order_items"> & Partial<Pick<Order, "channel" | "store_id">>) => {
  const loc = useLocation.getState();
  if (!loc.location) return router.push("/location");
  const section = o.channel === "b2b" ? "b2b" : o.channel === "two_day" ? "two_day" : "ten_min";
  if (section === "b2b") {
    // The same shop, if it still delivers here (its list is behind the login and GSTIN, 0099).
    const shops = await b2bApi.retailers(loc.location.lat, loc.location.lng).catch(() => null);
    const shop = shops?.find((r) => r.id === o.store_id) ?? null;
    if (!shop) {
      Alert.alert("Not delivering here now", shops ? "That shop does not deliver to this address now. Choose another shop on Business." : "Could not reach us. Check your internet connection and try again.");
      return;
    }
    loc.setSection("b2b");
    useLocation.getState().chooseRetailer(shop);
  } else {
    loc.setSection(section);
  }
  const storeId = useLocation.getState().store?.id;
  if (!storeId) return router.push("/location");
  const add = useCart.getState().add;
  for (const item of o.order_items.filter((i) => i.quantity > 0 && i.change !== "removed")) {
    add(
      { id: item.product_id, slug: "", name: item.name, description: null, unit_label: item.unit_label, mrp: item.mrp, price: item.unit_price, images: item.image_url ? [item.image_url] : [], is_veg: null, category_id: "", brand_name: null, available: 50, orderable: true },
      storeId,
    );
    for (let i = 1; i < item.quantity; i++) useCart.getState().increment(item.product_id);
  }
  router.push("/cart");
};
