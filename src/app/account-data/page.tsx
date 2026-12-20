import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { DeleteAccountButton, GdprExportButton, SubscriptionActions } from "@/components/settings-actions";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

export const metadata = { title: "Dati e account | LavorAI", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

// Keep this route outside (app): the application/payment gate doesn't apply
// to authenticated self-service access to account data.
export default async function AccountDataPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account-data");
  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!account) redirect("/login?next=/account-data");

  return (
    <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-8 sm:py-12">
      <div className="mx-auto w-full max-w-xl">
        <Logo />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">Dati e account</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Puoi esportare i tuoi dati o eliminare il tuo account anche senza abbonamento o carta.
        </p>

        <section className="mt-6 rounded-xl border border-border bg-card p-5 sm:p-6" aria-labelledby="account-export-heading">
          <h2 id="account-export-heading" className="text-lg font-semibold">Esporta i tuoi dati</h2>
          <div className="mt-3"><GdprExportButton /></div>
        </section>

        <section className="mt-4 rounded-xl border border-border bg-card p-5 sm:p-6" aria-labelledby="account-delete-heading">
          <h2 id="account-delete-heading" className="text-lg font-semibold">Cancella account</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            La cancellazione è definitiva. Per procedere dovrai confermarla.
          </p>
          {user.stripeCustomerId ? (
            <div className="my-4 space-y-3 rounded-lg border border-border p-3 text-sm leading-6">
              <p>Se hai un abbonamento da disdire, gestiscilo in Stripe prima di eliminare l’account. Sono due operazioni separate.</p>
              <SubscriptionActions tier="free" hasStripe />
            </div>
          ) : null}
          <div className="mt-3"><DeleteAccountButton hasPassword={Boolean(account.passwordHash)} /></div>
        </section>

        <Link href="/privacy" className="mt-5 inline-block text-sm underline underline-offset-4">Informativa privacy</Link>
      </div>
    </main>
  );
}
