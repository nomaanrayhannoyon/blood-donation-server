import type { IUser } from "../user/user.types.js";

export type AuthSource = "jwt" | "session";

export interface AuthContext {
  user: IUser;
  via: AuthSource;
}
