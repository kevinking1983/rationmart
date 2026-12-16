"""Make a "next day" batch for the incremental-load demo: the simulated store's last India day of orders,
copied one day later with new ids, as orders_next_day.parquet and order_items_next_day.parquet.

    python3 scripts/snowflake/make_next_day.py [--data snowflake-data]

It is clearly simulated (a copy of a real simulated day moved forward), and only used to show that the
stream, the audit task and the incremental dbt model pick up exactly the new rows.
"""
import argparse, uuid
import pyarrow as pa, pyarrow.compute as pc, pyarrow.parquet as pq
import datetime as dt

NS = uuid.UUID("6f1c2a52-6a4e-4b36-9d0e-5b2f6d3c8a11")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="snowflake-data")
    a = ap.parse_args()
    orders = pq.read_table(f"{a.data}/orders.parquet").to_pandas()
    items = pq.read_table(f"{a.data}/order_items.parquet").to_pandas()
    ist = orders["CREATED_AT"] + dt.timedelta(minutes=330)
    last_day = ist.dt.date.max()
    day = orders[ist.dt.date == last_day].copy()
    new_id = {old: str(uuid.uuid5(NS, old)) for old in day["ID"]}
    for col in ["PROMISED_AT", "DELIVERED_AT", "CANCELLED_AT", "CREATED_AT", "UPDATED_AT"]:
        day[col] = day[col] + dt.timedelta(days=1)
    day["ID"] = day["ID"].map(new_id)
    day["ORDER_NUMBER"] = day["ORDER_NUMBER"] + "-N"
    lines = items[items["ORDER_ID"].isin(new_id)].copy()
    lines["ORDER_ID"] = lines["ORDER_ID"].map(new_id)
    lines["ID"] = [str(uuid.uuid5(NS, i)) for i in lines["ID"]]
    pq.write_table(pa.Table.from_pandas(day, schema=pq.read_schema(f"{a.data}/orders.parquet"), preserve_index=False),
                   f"{a.data}/orders_next_day.parquet", compression="snappy")
    pq.write_table(pa.Table.from_pandas(lines, schema=pq.read_schema(f"{a.data}/order_items.parquet"), preserve_index=False),
                   f"{a.data}/order_items_next_day.parquet", compression="snappy")
    delivered = day[day["STATUS"] == "delivered"]
    print(f"next day {last_day + dt.timedelta(days=1)} (India): {len(day)} orders "
          f"({len(delivered)} delivered, revenue Rs {delivered['TOTAL'].sum() / 100:,.2f}), {len(lines)} order lines")


if __name__ == "__main__":
    main()
