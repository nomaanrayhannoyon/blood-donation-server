export const DONATION_STATUSES = [
  "pending",
  "inprogress",
  "done",
  "canceled",
] as const;

export const DEFAULT_DONATION_STATUS = "pending";
export const PUBLIC_DONATION_STATUS = "pending";

/** Terminal states: no further status transitions are allowed. */
export const TERMINAL_DONATION_STATUSES = ["done", "canceled"] as const;

export const DONATION_STATUS_TRANSITIONS: Record<
  (typeof DONATION_STATUSES)[number],
  readonly (typeof DONATION_STATUSES)[number][]
> = {
  pending: ["inprogress", "canceled"],
  inprogress: ["done", "canceled"],
  done: [],
  canceled: [],
};
