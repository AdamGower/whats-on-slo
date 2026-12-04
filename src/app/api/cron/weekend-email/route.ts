// Vercel cron entry point for the weekly "This weekend in SLO" email.
//
// vercel.json calls this Wednesday afternoon and twice on Thursday, all before
// the 5 PM Pacific send time. Each call schedules the email in Kit unless it is
// already scheduled, so the extra calls are backups. GitHub Actions runs the
// same script as a third line of defense (.github/workflows/weekend-email.yml).
//
// If a call ends without the email scheduled, it emails an alert to
// WEEKEND_EMAIL_ALERT_TO (or NOTIFY_EMAIL) so there is time to step in before
// 5 PM. See docs/weekly-email.md.

import { Resend } from "resend";
import { scheduleWeekendEmail } from "../../../../../scripts/send-weekend-email.mjs";

export const dynamic = "force-dynamic";
// Room for the page-refresh retries below (4 tries, 30 seconds apart).
export const maxDuration = 300;

// Vercel sends "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set.
// Without it, accept only Vercel's cron user agent. Either way a stray call
// can do no harm: scheduling is idempotent and never sends early.
function isCronCall(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) return request.headers.get("authorization") === `Bearer ${secret}`;
  return (request.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
}

async function sendAlert(message: string, log: string[]) {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.WEEKEND_EMAIL_ALERT_TO || process.env.NOTIFY_EMAIL;
  if (!apiKey || !to) {
    console.error("Weekend email alert not sent: RESEND_API_KEY or NOTIFY_EMAIL is not set");
    return;
  }
  await new Resend(apiKey).emails.send({
    from: "What's On SLO <hello@whatsonslo.com>",
    to,
    subject: "Weekend email NOT scheduled - action needed before 5 PM",
    text: [
      "The weekly What's On SLO email is not scheduled in Kit yet.",
      "",
      `Reason: ${message}`,
      "",
      "Later automatic tries may still fix this. To act now, open GitHub > whats-on-slo > Actions > Weekend email > Run workflow (mode: schedule).",
      "",
      "Run log:",
      ...log,
    ].join("\n"),
  });
}

export async function GET(request: Request) {
  if (!isCronCall(request)) return new Response("Unauthorized", { status: 401 });

  const log: string[] = [];
  const record = (line: string) => {
    log.push(line);
    console.log(line);
  };

  try {
    const summary = await scheduleWeekendEmail({
      apiKey: process.env.KIT_API_KEY,
      mode: "schedule",
      siteUrl: "https://whatsonslo.com",
      fetchTries: 4,
      log: record,
    });
    record(summary);
    return Response.json({ ok: true, summary, log });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Weekend email failed: ${message}`);
    try {
      await sendAlert(message, log);
    } catch (alertErr) {
      console.error("Weekend email alert failed too:", alertErr);
    }
    return Response.json({ ok: false, error: message, log }, { status: 500 });
  }
}
