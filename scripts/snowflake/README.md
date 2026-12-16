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
