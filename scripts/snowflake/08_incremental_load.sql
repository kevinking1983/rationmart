-- RationMart -> Snowflake, step 8: an incremental load, run as the loader role.
-- Before running: upload orders_next_day.parquet and order_items_next_day.parquet to the LANDING stage
-- (made by make_next_day.py). Then Run All. The stream is created first, so it sees exactly the new rows.

USE ROLE RATION_LOADER;
USE WAREHOUSE RATION_WH;
USE SCHEMA RATIONMART.RAW;

-- 1. A stream remembers which ORDERS rows are new since it was last read.
CREATE STREAM IF NOT EXISTS ORDERS_NEW ON TABLE RATIONMART.RAW.ORDERS APPEND_ONLY = TRUE;

-- 2. An audit table and a task that records each batch of new orders, but only when there is one.
CREATE TABLE IF NOT EXISTS LOAD_AUDIT (
  LOADED_AT        TIMESTAMP_LTZ,
  NEW_ORDERS       NUMBER,
  DELIVERED_ORDERS NUMBER,
  REVENUE_INR      NUMBER(18, 2),
  FIRST_ORDER_AT   TIMESTAMP_NTZ,
  LAST_ORDER_AT    TIMESTAMP_NTZ
);
CREATE OR REPLACE TASK AUDIT_NEW_ORDERS
  WAREHOUSE = RATION_WH
  SCHEDULE = '60 MINUTE'
  WHEN SYSTEM$STREAM_HAS_DATA('RATIONMART.RAW.ORDERS_NEW')
AS
  INSERT INTO LOAD_AUDIT
  SELECT CURRENT_TIMESTAMP(), COUNT(*), COUNT_IF(STATUS = 'delivered'),
         SUM(IFF(STATUS = 'delivered', TOTAL, 0)) / 100, MIN(CREATED_AT), MAX(CREATED_AT)
  FROM ORDERS_NEW;

-- 3. Append the next day's files (COPY skips files it has loaded before, so this is safe to re-run).
COPY INTO ORDERS      FROM @LANDING PATTERN = '.*orders_next_day[.]parquet.*'
  MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE ON_ERROR = ABORT_STATEMENT;
COPY INTO ORDER_ITEMS FROM @LANDING PATTERN = '.*order_items_next_day[.]parquet.*'
  MATCH_BY_COLUMN_NAME = CASE_INSENSITIVE ON_ERROR = ABORT_STATEMENT;

-- 4. Record the batch now (the task stays suspended; this runs it once).
EXECUTE TASK AUDIT_NEW_ORDERS;

-- Next: wait about a minute, then run 09_incremental_check.sql.
