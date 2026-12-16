export type MockInterviewContext = {
  jobDescription?: string;
  role?: string;
  company?: string;
};

const fields = { jobDescription: 8000, role: 200, company: 200 } as const;

export function sanitizeMockInterviewContext(input: MockInterviewContext): MockInterviewContext {
  const clean = (key: keyof MockInterviewContext) => input[key]?.trim().slice(0, fields[key]) || undefined;
  return { jobDescription: clean("jobDescription"), role: clean("role"), company: clean("company") };
}

export function workspaceMockHref(applicationId?: string) {
  return applicationId ? `/interview/mock?applicationId=${encodeURIComponent(applicationId)}` : "/interview/mock";
}
