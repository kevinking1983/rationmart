---
name: dbt-model
description: Add or change a RationMart warehouse model in dbt on Snowflake, with its tests and access checked. Use for any change under analytics/dbt or to what the warehouse API reads.
---

# Add a dbt model with tests

The warehouse is in Snowflake, database `RATIONMART`. Raw loads land in `RAW` (loader role only),
dbt builds `STAGING` views and `MARTS` tables as `RATION_TRANSFORMER`, and the warehouse API reads
only `MARTS` as `RATION_APP_READER`. The data is the simulated store; never load real customer data.

## 1. Write the cases first

Say in plain words what one row means (the grain, e.g. "one row per India day and store"), what
the numbers must add up to, and who may read the model.

## 2. Put it in the right layer

| Layer | Folder | Materialised | Rule |
| --- | --- | --- | --- |
| Staging | `models/staging` | view | one model per raw table: rename, cast, convert to India time; no joins |
| Marts | `models/marts` | table (or incremental) | business models built from staging with `ref()`, never from `RAW` |

- Read raw tables only through `source()` in staging, declared in `models/staging/sources.yml`.
- **No personal data in a mart.** Customer ids are hashed in staging (`sha2(USER_ID, 256) as
  customer_key`); phone numbers, names, addresses and pincodes never leave staging.
  `tests/assert_no_personal_columns_in_marts.sql` fails the build if one does.
- Large, growing facts are incremental: `materialized='incremental'`, `unique_key`, and an
  `is_incremental()` filter on the newest timestamp, as `fct_orders.sql` does.

## 3. Tests

- In the layer's `schema.yml`: the key is `unique` and `not_null`; required columns `not_null`;
  allowed values with `accepted_values`; links with `relationships`. Use the `data_tests:` key with
  `arguments:` for tests that take them.
- For rules a column test cannot say, add a singular test in `tests/` that returns the rows that
  break the rule (zero rows means pass), e.g. one row per store and day, or revenue that matches
  the orders it came from.

## 4. Run it

```bash
cd analytics/dbt
SNOWFLAKE_ACCOUNT=parse-only dbt parse --profiles-dir .   # no account needed; the analytics_unit job does this
dbt build --profiles-dir . --select +<model>+              # with a key: builds it and runs its tests
```

In CI, `dbt_build` builds every model and runs every test as the transformer, and `warehouse_app`
then runs the API's live tests, including that the reader is refused on `RAW` and `STAGING`.

## 5. If the API reads it

Add the endpoint to `analytics/app/main.py` with parameterised queries only (never format user
input into SQL), a unit test with the fake warehouse in `analytics/app/test_app.py`, and a live test
when the access matters.

## 6. Done when

- `dbt build` passes with every test, and the GitLab pipeline is green.
- The model has a description in `schema.yml`, and the README in `scripts/snowflake` lists it if
  people check it by hand.
