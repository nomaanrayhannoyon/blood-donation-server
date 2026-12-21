import type { Types } from "mongoose";

export interface IContactMessage {
  _id: Types.ObjectId;
  name: string;
  email: string;
  subject: string | null;
  message: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContactAcknowledgement {
  id: string;
  message: string;
}
