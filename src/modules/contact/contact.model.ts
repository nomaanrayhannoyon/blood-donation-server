import { model, Schema, type Model } from "mongoose";

import type { IContactMessage } from "./contact.types.js";

const contactSchema = new Schema<IContactMessage>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    subject: { type: String, default: null, trim: true },
    message: { type: String, required: true, trim: true },
  },
  { collection: "contactmessages", timestamps: true, versionKey: false }
);

export const ContactModel: Model<IContactMessage> = model<IContactMessage>(
  "ContactMessage",
  contactSchema
);
