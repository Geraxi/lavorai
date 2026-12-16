import { redirect } from "next/navigation";

/** Pause the module without deleting its pages or user data. */
export default function FounderCoachLayout() {
  redirect("/dashboard");
}
