/**
 * HTTP form-probe + Personio/Lever apply URL preference (no network).
 */
import assert from "node:assert/strict";
import {
  preferredApplyUrl,
  probePortalForm,
  type FormProbeResult,
} from "../src/lib/portal-adapters/form-probe";

async function main() {
  const personioJob = "https://impower.jobs.personio.com/job/2879528#apply";
  assert.equal(
    preferredApplyUrl("personio", personioJob, ""),
    "https://impower.jobs.personio.com/job/2879528/apply",
  );
  assert.equal(
    preferredApplyUrl("lever", "https://jobs.lever.co/360learning/61f6ea5c-5ef1-4890-b1b9-1eee825680f3", ""),
    "https://jobs.lever.co/360learning/61f6ea5c-5ef1-4890-b1b9-1eee825680f3/apply",
  );

  const calls: string[] = [];
  const fakeFetch = async (url: string) => {
    calls.push(url);
    if (url.endsWith("/apply") && url.includes("personio")) {
      return {
        ok: true,
        status: 200,
        finalUrl: url,
        body: '<form><input name="first_name"/><input name="email"/></form>',
      };
    }
    if (url.includes("personio")) {
      return { ok: true, status: 200, finalUrl: url, body: "<html>job page without form</html>" };
    }
    if (url.endsWith("/apply") && url.includes("lever")) {
      return {
        ok: true,
        status: 200,
        finalUrl: url,
        body: '<input name="name"/><input name="email"/><input name="resume"/>',
      };
    }
    return { ok: true, status: 200, finalUrl: url, body: "<html/>" };
  };

  const personio: FormProbeResult = await probePortalForm("personio", personioJob, fakeFetch);
  assert.equal(personio.status, "present");
  assert.match(personio.detail, /\/apply/);
  assert.ok(calls.some((u) => u.includes("/apply")), "Personio probe must try /apply");

  calls.length = 0;
  const lever = await probePortalForm(
    "lever",
    "https://jobs.lever.co/360learning/61f6ea5c-5ef1-4890-b1b9-1eee825680f3",
    fakeFetch,
  );
  assert.equal(lever.status, "present");

  const missing = await probePortalForm(
    "personio",
    "https://missing.jobs.personio.com/job/1",
    async (url) => ({ ok: true, status: 200, finalUrl: url, body: "<html>no form</html>" }),
  );
  assert.equal(missing.status, "missing");

  const greenhouseOld = "https://boards.greenhouse.io/demo-inc/jobs/1234?gh_src=fixture#apply";
  const greenhouseCanonical = "https://job-boards.greenhouse.io/demo-inc/jobs/1234?gh_src=fixture";
  const fixture = '<form><input id="first_name"/><input id="email"/></form>';
  const requests: string[] = [];
  const canonicalForm = await probePortalForm("greenhouse", greenhouseOld, async (url) => {
    requests.push(url);
    return url === greenhouseCanonical
      ? { ok: true, status: 200, finalUrl: url, body: fixture }
      : { ok: false, status: 404, finalUrl: url, body: "" };
  });
  assert.equal(canonicalForm.status, "present");
  assert.equal(preferredApplyUrl("greenhouse", greenhouseOld, canonicalForm.detail), greenhouseCanonical);
  assert.deepEqual(requests, [greenhouseCanonical], "native board form does not need /apply");

  const noForm = await probePortalForm("greenhouse", greenhouseOld, async (url) => ({
    ok: !url.includes("/apply"),
    status: url.includes("/apply") ? 404 : 200,
    finalUrl: url,
    body: `<script type="application/json">${fixture}</script>`,
  }));
  assert.equal(noForm.status, "unknown", "a JS shell and /apply 404 are not closures");

  const wrongJob = await probePortalForm("greenhouse", greenhouseOld, async () => ({
    ok: true, status: 200, finalUrl: greenhouseCanonical.replace("/1234", "/4321"), body: fixture,
  }));
  assert.equal(wrongJob.status, "unknown");

  const nonBoard = await probePortalForm("greenhouse", "https://greenhouse.io.example.invalid/demo/jobs/1234", async () => {
    throw new Error("untrusted URL must not be fetched");
  });
  assert.equal(nonBoard.status, "unknown");

  const legacyForm = await probePortalForm("greenhouse", greenhouseOld, async (url) => ({
    ok: true, status: 200, finalUrl: url, body: url.includes("/apply") ? fixture : "<html/>",
  }));
  assert.equal(legacyForm.status, "present");
  assert.match(legacyForm.detail, /jobs\/1234\/apply\?gh_src=fixture/);

  console.log("PASS form-probe: Greenhouse canonical form and unknown cases, Personio and Lever /apply (no network)");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
