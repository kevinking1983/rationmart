-- RationMart -> Snowflake, step 1: warehouse, spend guard, database, schemas, file format, stage.
-- Run once in a Snowsight SQL worksheet (select all, then Run All).

USE ROLE ACCOUNTADMIN;

-- Smallest warehouse; it sleeps after 60 seconds idle, so it only uses credits while a query runs.
CREATE WAREHOUSE IF NOT EXISTS RATION_WH
  WAREHOUSE_SIZE = 'XSMALL'
  AUTO_SUSPEND = 60
  AUTO_RESUME = TRUE
  INITIALLY_SUSPENDED = TRUE;

-- Spend guard: warn at 80% of 10 credits, stop the warehouse at 100%.
CREATE OR REPLACE RESOURCE MONITOR RATION_MONITOR
  WITH CREDIT_QUOTA = 10
  TRIGGERS ON 80 PERCENT DO NOTIFY
           ON 100 PERCENT DO SUSPEND;
ALTER WAREHOUSE RATION_WH SET RESOURCE_MONITOR = RATION_MONITOR;

USE WAREHOUSE RATION_WH;

CREATE DATABASE IF NOT EXISTS RATIONMART;
CREATE SCHEMA IF NOT EXISTS RATIONMART.RAW;        -- tables loaded as-is from the Parquet files
CREATE SCHEMA IF NOT EXISTS RATIONMART.ANALYTICS;  -- views and the summary table built on RAW

-- Parquet in, with its timestamp types kept.
CREATE OR REPLACE FILE FORMAT RATIONMART.RAW.PARQUET_FMT
  TYPE = PARQUET
  USE_LOGICAL_TYPE = TRUE;

-- Landing area for the uploaded files.
CREATE OR REPLACE STAGE RATIONMART.RAW.LANDING
  FILE_FORMAT = RATIONMART.RAW.PARQUET_FMT;

-- Next: upload the 8 files in data/ to RATIONMART.RAW.LANDING (README.md, step 2), then run 02_load.sql.
