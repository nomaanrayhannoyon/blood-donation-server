import { ContactModel } from "./contact.model.js";
import type { ContactAcknowledgement } from "./contact.types.js";
import type { CreateContactInput } from "./contact.validation.js";

/** Persists the message; no email is sent from this deployment. */
export async function createMessage(
  input: CreateContactInput
): Promise<ContactAcknowledgement> {
  const saved = await ContactModel.create({
    name: input.name,
    email: input.email.toLowerCase(),
    subject: input.subject ?? null,
    message: input.message,
  });
  return {
    id: saved._id.toHexString(),
    message: "Thanks for reaching out. Our team will get back to you soon.",
  };
}
