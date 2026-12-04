# Weekly "This weekend in SLO" email

Signups go to the existing Kit form (9399228), from `/subscribe` and from the
inline signup blocks on event pages and `/this-weekend`. Kit holds the one
list and handles double opt-in and unsubscribe links.

The email fills itself from the Friday to Sunday events (Pacific time). Three
URLs serve it, each refreshed at most every 15 minutes:

| URL | What it is |
| --- | --- |
| `/email/this-weekend` | Ready-to-send HTML (600px, inline styles, up to 10 events a day) |
| `/email/this-weekend/text` | Plain-text version |
| `/this-weekend/feed.xml` | RSS feed of every event that weekend |

Subject line: `This weekend in SLO: Nov 20 to 22` (see `weekendEmailSubject`
in `src/lib/weekend-email.ts`). Event links carry
`utm_source=newsletter&utm_medium=email&utm_campaign=this-weekend`.

## How it's sent

Automatically, every week, by two independent schedulers. Both call the same
code (`scheduleWeekendEmail` in `scripts/send-weekend-email.mjs`), which skips
a week that is already scheduled or sent, so they never send twice.

1. **Vercel cron (primary).** `vercel.json` calls `/api/cron/weekend-email`
   on Wednesday at 23:00 UTC and Thursday at 17:00 and 22:00 UTC (3 PM
   Wednesday, 9 AM and 2 PM Thursday Pacific standard time; an hour later in
   daylight time). On the Hobby plan Vercel may fire anywhere within that
   hour, which still leaves two hours before the send.
2. **GitHub Actions (backup).** `.github/workflows/weekend-email.yml` runs
   Wednesday evening and Thursday morning and early afternoon. GitHub treats
   scheduled runs as best-effort and sometimes skips them entirely (it skipped
   all three on Dec 3, 2026), which is why it is no longer the only trigger.

Each run:

1. checks Kit first and stops if this week's email is already scheduled;
2. fetches `/email/this-weekend` and waits until it shows the coming weekend
   (the page is cached, so the first request can return last week's copy);
3. stops with an error if no events are listed, rather than send an empty email;
4. creates a Kit broadcast to all subscribers, scheduled for **Thursday at
   5 PM Pacific**, and checks Kit reports it as scheduled.

**Alerts.** If a Vercel cron call ends without the email scheduled, it emails
`WEEKEND_EMAIL_ALERT_TO` (falling back to `NOTIFY_EMAIL`) through Resend with
the reason and the run log. GitHub emails the repository owner when its run
fails.

Vercel needs `KIT_API_KEY` (Production) in the project's environment
variables; GitHub needs the same name as a repository secret. Both are v4 API
keys from Kit (Settings, Developer). `CRON_SECRET` is optional: when set, the
cron route only accepts calls carrying it.

To test without sending, open Actions, "Weekend email", "Run workflow" and
pick `draft`. The email is saved in Kit as a draft and nothing goes out.

To skip a week, create and schedule any broadcast for that Thursday at 5 PM
Pacific yourself, or remove the crons and disable the workflow for that
week; deleting the scheduled broadcast is not enough, because a later run
would recreate it. To stop the emails altogether, remove the `crons` from
`vercel.json` and disable the workflow in Actions.

Kit adds its own footer with the unsubscribe link and mailing address on
every send; the template leaves that out on purpose.
