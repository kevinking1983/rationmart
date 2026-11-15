# Working on RATION

## AI never decides (company rule)

AI in RATION recommends and serves; it never decides. "AI" means any language model, analytics
or forecasting model, scoring, or other AI service, bought or built.

- **Serve:** information and drafts are fine: search results, delivery estimates, product text,
  translations, answers to questions, forecasts, alerts, draft replies.
- **Recommend only:** anything that changes money, stock, orders, prices, accounts or people
  (refunds, order changes, stock entries, supplier orders, prices and offers, blocking an account,
  assigning a rider) is stored as a recommendation and waits for a person to accept, edit or
  reject it. Never auto-apply an AI output.
- **Accepting goes through the human path:** the same function a person would call, logged under
  that person (admin log, approvals, ticket actions), never under the AI.
- **No write access:** AI services run with their own database role that can read what they need
  and write only to their recommendations record (what was suggested, why, which service and
  version, status, who decided and when).
- **Labelled:** every AI suggestion is marked as AI on screen, with Accept / Edit / Reject.
- **Not AI:** fixed rules the team configures and controls in Settings (e.g. auto-assigning the
  nearest online rider, cancelling an unconfirmed B2B order on time) stay allowed automation.
- **Privacy:** keep phone numbers, addresses and other personal data out of AI prompts unless the
  feature needs them; customers' consent follows the DPDP Act.

## Console 1 and Console 2 are the same Console (owner's golden rule)

Console 2 is Console 1 plus the owner's tools, nothing else. The only differences: Console 2 creates
orders (and simulations, edits, voids and restores where its rules allow) and has the filters and real
figures that go with them (its own and pushed orders left out). Everything else (pages, reports,
assistants, guides, settings) is the same in both: build a feature once in Console 1 and it is in
Console 2 too (production's Console 2 is its own build of Console 1 with the owner extension). Never
build a Console 1 feature separately for Console 2, or leave one out of it.
