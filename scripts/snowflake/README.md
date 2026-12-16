# RationMart analytics in Snowflake

Loads one year of RationMart's **simulated store data** (4 dark stores, 224,409 orders, 1,040,974 order lines,
1,057,708 stock movements; no real customers) into Snowflake, builds analytics views on it, and refreshes a
summary table with a scheduled task.

The data comes from RationMart's built-in simulated store (`python3 -m ai.twin.run --size small --seed 1`),
exported from the same Parquet layout the nightly analytics store uses. Times are UTC; money is in paise.

## Making the data files

```
python3 -m ai.twin.run --size small --seed 1 --quiet      # the simulated store, about a minute
python3 scripts/snowflake/export_twin.py                   # one Parquet file per table in snowflake-data/
```

## Steps (about an hour)

1. **Setup.** In Snowsight, open a new SQL worksheet, paste `01_setup.sql`, select all and run.
   It creates the warehouse `RATION_WH` (smallest size, sleeps after 60 s), a 10-credit spend guard,
   the database `RATIONMART` with schemas `RAW` and `ANALYTICS`, a Parquet file format and the stage `LANDING`.
2. **Upload the 8 files** (made by `python3 scripts/snowflake/export_twin.py`; see below) to the stage `RATIONMART.RAW.LANDING`:
   in Snowsight open the database `RATIONMART` > schema `RAW` > Stages > `LANDING`, then use **+ Files**
   (or Add Data / Load files into a stage) and pick all 8 `.parquet` files.
3. **Load.** Run `02_load.sql`. The last query must show `OK = TRUE` on all 8 tables.
4. **Views.** Run `03_views.sql`.
5. **Task.** Run `04_task.sql`. The task history should show `SUCCEEDED` and the summary 1,460 rows.
6. **Check.** Run `05_checks.sql` and compare each result with the EXPECTED line above it.
7. **Dashboard (optional).** Create a Streamlit app in Snowsight and paste `streamlit_app.py`.
8. **Clean up** when finished: `06_cleanup.sql`.

## Expected results (worked out before loading)

| Check | Expected |
|---|---|
| Delivered orders | 222,182 |
| Delivered revenue | ₹180,277,582.00 |
| DAILY_SALES rows | 1,460 (365 days × 4 stores) |
| On time | 89.54% of delivered orders |
| Top product, last 90 days | Maggi Masala Instant Noodles, 20,566 units |
| Stock reconciliation | 164 shelf counts checked, 8 not matching their last stock movement |

## Cost

All of this runs on the free trial credits. The warehouse is XSMALL and suspends itself after 60 seconds,
the resource monitor stops it at 10 credits, and the task stays switched off unless you resume it.

---

# Part 2: dbt, roles, an app on the warehouse, incremental loads

The views above become a **dbt project** (`analytics/dbt/`) that GitLab CI builds and tests against Snowflake,
with **least-privilege roles**, **key-pair service users**, customer ids **hashed in dbt**, a small **FastAPI
app** that reads only the marts (`analytics/app/`), and an **incremental load** through a stream and a task.

| Role | Can do | Used by |
|---|---|---|
| `RATION_LOADER` | read the stage, append to RAW, own the stream, audit table and task | step 8 |
| `RATION_TRANSFORMER` | read RAW, build STAGING and MARTS | dbt (`SVC_DBT`) |
| `RATION_APP_READER` | read MARTS, nothing else | the app (`SVC_APP`) |

## Step 7: roles, service users, keys

1. Run `07_roles.sql` (Run All). Note the `SNOWFLAKE_ACCOUNT` value it prints at the end.
2. In **Git Bash** on your computer, make two key pairs (they never leave your computer except as below):
   ```
   mkdir -p ~/rationmart-keys && cd ~/rationmart-keys
   openssl genrsa 2048 | openssl pkcs8 -topk8 -inform PEM -out dbt_key.p8 -nocrypt
   openssl rsa -in dbt_key.p8 -pubout -out dbt_key.pub
   openssl genrsa 2048 | openssl pkcs8 -topk8 -inform PEM -out app_key.p8 -nocrypt
   openssl rsa -in app_key.p8 -pubout -out app_key.pub
   ```
3. Public keys to Snowflake: `grep -v "PUBLIC KEY" dbt_key.pub | tr -d '\n' | clip` copies the dbt public key;
   paste it into `ALTER USER SVC_DBT SET RSA_PUBLIC_KEY = '...';` and run that line. Same for `app_key.pub` and `SVC_APP`.
4. Private keys to GitLab (Settings > CI/CD > Variables > Add variable; Protect variable ticked, Masked):
   - `SNOWFLAKE_ACCOUNT` = the value from step 1 (visible, not masked)
   - `SNOWFLAKE_DBT_KEY_B64` = the output of `base64 -w0 dbt_key.p8 | clip`
   - `SNOWFLAKE_APP_KEY_B64` = the output of `base64 -w0 app_key.p8 | clip`

## Step 7b: first pipeline

Run a pipeline on `main`. `dbt_build` builds 13 models and runs 26 tests; `warehouse_app` runs the app's tests
against the marts, including the two that prove the app's role is refused on RAW and STAGING.

## Step 8: incremental load

1. `python3 scripts/snowflake/make_next_day.py` writes `orders_next_day.parquet` and `order_items_next_day.parquet`
   (the last simulated day moved one day on, with new ids: 746 orders, 3,681 lines).
2. Upload both to the LANDING stage, run `08_incremental_load.sql`, wait a minute, run `09_incremental_check.sql`.
3. Run the pipeline again: dbt's incremental `fct_orders` merges only the 746 new orders.
4. Run `10_final_checks.sql`.
