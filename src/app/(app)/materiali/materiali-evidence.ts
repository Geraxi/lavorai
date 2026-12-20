import type { DeliveryView } from "@/lib/application-delivery-view";

export function materialSent(item: { delivery?: DeliveryView }) {
  return item.delivery?.phase === "confirmed" || item.delivery?.phase === "delivered";
}
