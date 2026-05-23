export const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "assigned",
  "worker_en_route",
  "in_progress",
  "completed",
  "cancelled",
  "rescheduled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["confirmed", "cancelled", "rescheduled"],
  confirmed: ["assigned", "cancelled", "rescheduled"],
  assigned: ["worker_en_route", "confirmed", "cancelled", "rescheduled"],
  worker_en_route: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
  rescheduled: ["confirmed", "assigned", "cancelled"],
};

export function isValidStatus(status: unknown): status is OrderStatus {
  return typeof status === "string" && ORDER_STATUSES.includes(status as OrderStatus);
}

export function canTransition(
  fromStatus: unknown,
  toStatus: unknown
): boolean {
  if (!isValidStatus(fromStatus) || !isValidStatus(toStatus)) {
    return false;
  }
  return TRANSITIONS[fromStatus].includes(toStatus);
}
