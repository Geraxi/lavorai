import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { AppTopbar } from "@/components/design/topbar";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { sanitizeMockInterviewContext } from "@/lib/interview-mock-context";
import { InterviewBuddyClient } from "../../../(marketing)/interview-buddy/interview-buddy-client";

export const metadata: Metadata = { title: "Mock Interview", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function WorkspaceMockPage({ searchParams }: {
  searchParams?: Promise<{ applicationId?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { applicationId } = (await searchParams) ?? {};
  const english = await getLocale() === "en";
  let initialContext;
  if (applicationId !== undefined) {
    if (typeof applicationId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(applicationId)) notFound();
    const application = await prisma.application.findFirst({
      where: { id: applicationId, userId: user.id },
      select: { job: { select: { title: true, company: true, description: true } } },
    });
    if (!application?.job) notFound();
    initialContext = sanitizeMockInterviewContext({
      role: application.job.title,
      company: application.job.company ?? undefined,
      jobDescription: application.job.description ?? undefined,
    });
  }
  return (
    <>
      <AppTopbar title="Mock Interview" breadcrumb={english ? "Interviews" : "Colloqui"} />
      <InterviewBuddyClient key={applicationId ?? "generic"} workspace initialContext={initialContext} />
    </>
  );
}
