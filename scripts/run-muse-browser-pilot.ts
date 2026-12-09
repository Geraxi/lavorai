import { runMusePilot } from './muse/pilot';

void runMusePilot({ executablePath: process.env.MUSE_PILOT_CHROMIUM_PATH }).then(result => {
  // Do not log model output, requests, screenshots or provider error bodies.
  console.log(JSON.stringify(result));
  if (result.outcome !== 'preview_ready') process.exitCode = 1;
});
