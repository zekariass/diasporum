import { writeToBuyer } from "@/app/business/[account]/messages/actions";
import { ActionForm } from "./action-form";

/** Opens the chat with the buyer of an order. */
export function MessageBuyer({ account, orderId }: { account: string; orderId: string }) {
  return <ActionForm action={writeToBuyer.bind(null, account, orderId)} label="Message buyer" busy="Opening…" />;
}
