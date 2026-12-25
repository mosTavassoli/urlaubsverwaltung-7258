# Two vacation requests, 10 days left, 14 days requested

A reproduction of [urlaubsverwaltung#7258](https://github.com/urlaubsverwaltung/urlaubsverwaltung/issues/7258)
with the released app and a real browser.

An employee has 10 vacation days and asks for two different vacations of 7 working days each. One after the other,
the second request is refused. When both are sent at almost the same moment, both can be accepted, and the app shows
**-4 remaining days**.

![The overview shows 10 days entitlement, 14 requested and -4 remaining](results/3-at-the-same-time-both-accepted.png)

## Run it

You need Docker with Compose v2. Nothing is published on your computer's network ports.

```
docker compose run --rm runner
docker compose --profile test down -v
```

The first command starts everything, runs the test and writes screenshots and `results.json` to `results/`.
The second one removes the containers and the test data. For a quick look, add `-e TRIALS=3 -e DELAY_TRIALS=2`
before `runner`. A new run overwrites the published files in `results/`, except `output.txt`, which is a saved copy
of the console output.

It was run on Windows only. The images also exist for arm64, but Linux and macOS have not been tried yet.

## What is real and what is not

- The app is the official image `urlaubsverwaltung/urlaubsverwaltung:6.30.0`, unmodified, pinned by digest.
- Login goes through Keycloak with the project's own example users. On its normal page, the office sets 10 days for
  next year and 0 for this year.
- Two separate login sessions of the same employee, in one headless Chromium, fill in the normal form and click the
  normal button. The two-tab test uses one session.
- The database is only used to delete the requests between trials and to count what was saved.
- Playwright clicks for the employee. A person would rarely click in two places this quickly.
- Everything runs on one computer, so there is almost no network delay.

## Result of 25 December 2026

One computer, Docker on Windows. "Gap" is the time between the two form requests as measured by Chromium, not their
arrival at the server, and it ignores which one came first. A scheduled delay is when the script starts the second
click, so the real gap can be much smaller or larger.

| | Both accepted | Gap when both were accepted |
|---|---|---|
| One after the other | no, the second was refused | |
| Two sessions, clicked together | 50 of 50 | 1 to 63 ms |
| Two tabs of one session, clicked together | 46 of 50 | 1 to 32 ms |
| Second click scheduled 10 ms later | 10 of 20 | 2 to 25 ms |
| Second click scheduled 20 ms later | 5 of 20 | 4 to 26 ms |
| Second click scheduled 50 ms later | 3 of 20 | 22 to 51 ms |
| Second click scheduled 100 ms later | 0 of 20 | |
| Second click scheduled 200 ms later | 0 of 20 | |

Accepted and refused gaps overlap: refusals began at 18 ms, and the largest accepted gap was 63 ms.

Results vary between runs. In a second full run on the same computer, both were accepted in 49 of 50 (two sessions),
46 of 50 (two tabs), and 8, 5, 0, 1 and 0 of 20 for the scheduled delays. `results/` contains only the first run,
where "browsers" means the two sessions.

These numbers show that it can happen, not how often it happens in a company.

Both requests are saved as waiting for approval, so somebody still has to approve them. Approval was not tested here.

## Licence

Apache License 2.0, see `LICENSE`. The JSON files in `keycloak/` are unmodified copies from
`.examples/with-docker-compose/keycloak/import` in Urlaubsverwaltung at commit `a0f841b` (Copyright 2012 synyx GmbH &
Co. KG, Apache License 2.0, see `keycloak/LICENSE`). `compose.yaml` is adapted from the same example. All passwords and
keys in this repository are public demo values. Never reuse them.
