import "@/components/home-v2/home-v2.css";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { HomeShell } from "@/components/home-v2/home-shell";

/**
 * Shell del redesign Home (globo + 3 tab), isolato dal workspace con sidebar.
 * Guardia di sessione minima: la dashboard attuale resta invariata; questa è
 * una superficie nuova, dietro route dedicata, in attesa di diventare default.
 */
export default async function HomeV2Layout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) {
    if (process.env.AUTH_SECRET) redirect("/login");
    return null;
  }

  const isDemo = user.email.endsWith(".test") || user.email.startsWith("demo@");

  return (
    <div className="product-workspace hv2-root">
      <HomeShell userName={user.name ?? user.email.split("@")[0]} isDemo={isDemo}>
        {children}
      </HomeShell>
    </div>
  );
}
