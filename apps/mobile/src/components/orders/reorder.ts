import { router } from "expo-router";

import type { Order } from "@/lib/api/orders";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";

/**
 * "Order these again": what was actually delivered (lines the shop removed are left out) goes into
 * the cart at today's store; the cart then prices them there and marks anything sold out.
 */
export const reorder = (o: Pick<Order, "order_items">) => {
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
