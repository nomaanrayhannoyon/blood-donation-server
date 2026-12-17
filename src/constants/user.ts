export const USER_ROLES = ["admin", "donor", "volunteer"] as const;
export const USER_STATUSES = ["active", "blocked"] as const;
export const BLOOD_GROUPS = [
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
] as const;

export const DEFAULT_USER_ROLE = "donor";
export const DEFAULT_USER_STATUS = "active";
