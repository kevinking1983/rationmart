# Quality evidence: real runs, 18 and 19 December 2026

The files here are copied unedited from real GitLab CI/CD runs of this repository (the GitLab copy
is private, so its pipeline links will not open for you). How each piece works is in
[`quality/README.md`](../../quality/README.md).

## Release readiness report

[`release-report-2026-12-18.md`](release-report-2026-12-18.md) (and `.json` for tools), pipeline
3219304870 on commit `74cabc84`:

- **Ready to release**: all 15 high-risk workflows tested and passing
- 1,520 tests run, 1,520 passed (6 skipped); 0 open defects; 5 open risks, each with its impact and owner

It is built after every pipeline from the tests' JUnit results, the issues labelled `defect`, and
[`quality/risks.yml`](../../quality/risks.yml), so a release can be decided without a meeting.

## Salesforce order to cash

- [`salesforce-tests-2026-12-18.txt`](salesforce-tests-2026-12-18.txt): the 9 live tests against a
  Salesforce Developer Edition org, all passing: client-credentials login; create, read, update and
  delete; an order without its date refused (`REQUIRED_FIELD_MISSING`); one bad record in a batch
  creating nothing; the day matching the warehouse; cancelled orders never sent; a second run changing
  nothing; a run cut short finished by the next; no personal data in Salesforce.
- [`salesforce-sync-2026-12-18.json`](salesforce-sync-2026-12-18.json): the sync and its check for
  store TW01 on 1 June 2026 (simulated store data): 199 delivered orders and Rs 1,72,188.70 in
  Snowflake's `FCT_DAILY_SALES`, the same 199 orders and total in Salesforce, to the paisa. This run
  came after the tests' own run, so it created nothing: all 199 were already there.

- [`salesforce-tests-2026-12-19.txt`](salesforce-tests-2026-12-19.txt): the whole `salesforce` job a
  day later, 31 passed and none skipped: the JWT login's own checks, the 9 tests above, and the
  configuration's 18, of which 3 in the Lightning screens, which run for the first time here.
  Pipeline 3222278625 on commit `eed8bd23`.

## Quote to cash

- [`quote-to-cash-2026-12-19.txt`](quote-to-cash-2026-12-19.txt) (and the JUnit results,
  [`.xml`](quote-to-cash-2026-12-19.xml), with the CI runner's host name removed): the 15 live tests
  from an accepted Salesforce Quote to a Chargebee subscription and the books in Odoo, all passing,
  with the dates and shares behind each prorated amount. Pipeline 3221841198 on commit `461fb457`.

## AI-assisted testing: third real run

[`ai-run-3/`](ai-run-3/), from the `ai_assist` job with Qwen 2.5 (3B) running locally in Ollama on
the CI runner. Every draft is marked for a person to accept, edit or reject; `trace.jsonl` records
each model call and what the checks found.

- `release-summary.md`: both AI tries left out how many tests ran, so the checks rejected them
  and the plain summary built from the report alone was used.
- `tests-family-cart.md`: 33 test cases drafted from the Family cart acceptance criteria, one
  criterion at a time; 11 of 12 criteria fully covered (AC-8 had no case checking its error codes, left
  for a person), 13 near-copies dropped.
  Read with a reviewer's eye, it still has wrong cases; the checks added afterwards catch 9 of them
  (invented error codes, a case past a limit expecting no refusal, contradictory twins, mislabelled
  cases), replayed from this exact output in `quality/tests/test_ai_tools.py`.
- `defect-seeded-refund-bug.md`: a defect draft for a bug planted on purpose in a scratch database
  (see `quality/ai/examples/seeded-refund-bug`). Its call chain, test code and rerun command were
  read from the log and the repo by code; three quoted lines the model stitched together were
  removed as not in the log. It names the error correctly but not the cause (the refund amount),
  which is why a person reviews every draft.

Run 1 and run 2 found the problems these checks were built from; the commits after each run say
what each one caught.
