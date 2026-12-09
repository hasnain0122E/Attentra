import { redirect } from "next/navigation";

/** The Phase 12 routing insights now live on the Overview page. */
export default function AdminRoutingRedirect() {
  redirect("/admin");
}
