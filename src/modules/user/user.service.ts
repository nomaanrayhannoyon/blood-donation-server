import type { QueryFilter } from "mongoose";

import { ApiError } from "../../utils/api-error.js";
import { UserModel } from "./user.model.js";
import type {
  IUser,
  ListUsersResult,
  PublicUser,
  UserRole,
  UserStatus,
} from "./user.types.js";
import type { ListUsersQuery, UpdateProfileInput } from "./user.validation.js";

export function toPublicUser(user: IUser): PublicUser {
  return {
    id: user._id.toHexString(),
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    image: user.image ?? null,
    role: user.role,
    status: user.status,
    bloodGroup: user.bloodGroup ?? null,
    phone: user.phone ?? null,
    district: user.district ?? null,
    upazila: user.upazila ?? null,
    dateOfBirth: user.dateOfBirth ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export async function findById(id: string): Promise<IUser | null> {
  return UserModel.findById(id);
}

/** Internal lookup for future Better Auth hooks — never exposed as an endpoint. */
export async function findByEmail(email: string): Promise<IUser | null> {
  return UserModel.findOne({ email: email.trim().toLowerCase() });
}

export async function listUsers(query: ListUsersQuery): Promise<ListUsersResult> {
  const filter: QueryFilter<IUser> = {};

  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.district) filter.district = query.district;

  if (query.search) {
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { name: { $regex: escaped, $options: "i" } },
      { email: { $regex: escaped, $options: "i" } },
    ];
  }

  const [users, total] = await Promise.all([
    UserModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    UserModel.countDocuments(filter),
  ]);

  return {
    items: users.map(toPublicUser),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function updateProfile(
  id: string,
  input: UpdateProfileInput
): Promise<PublicUser> {
  const user = await UserModel.findByIdAndUpdate(
    id,
    { $set: input },
    { returnDocument: "after", runValidators: true }
  );
  if (!user) throw ApiError.notFound("User not found");
  return toPublicUser(user);
}

export async function updateRole(
  id: string,
  role: UserRole
): Promise<PublicUser> {
  const user = await UserModel.findByIdAndUpdate(
    id,
    { $set: { role } },
    { returnDocument: "after", runValidators: true }
  );
  if (!user) throw ApiError.notFound("User not found");
  return toPublicUser(user);
}

export async function updateStatus(
  id: string,
  status: UserStatus
): Promise<PublicUser> {
  const user = await UserModel.findByIdAndUpdate(
    id,
    { $set: { status } },
    { returnDocument: "after", runValidators: true }
  );
  if (!user) throw ApiError.notFound("User not found");
  return toPublicUser(user);
}
