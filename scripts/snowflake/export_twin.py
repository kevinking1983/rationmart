"""Export the simulated store (ai/twin, size small, seed 1) as one Parquet file per table for Snowflake.

    python3 scripts/snowflake/export_twin.py [--twin DIR] [--out snowflake-data]

Column names are upper-cased (Snowflake's unquoted identifiers), timestamps become microsecond UTC wall time,
and all-null columns are dropped. See scripts/snowflake/README.md for loading.
"""
import argparse, glob, os
from pathlib import Path
import pyarrow as pa, pyarrow.compute as pc, pyarrow.parquet as pq

TABLES = ["stores", "products", "suppliers", "inventory", "orders", "order_items", "stock_movements", "stock_outages"]

def main():
    home = Path(os.environ.get("RATION_AI_HOME", Path.home() / "ration-ai"))
    ap = argparse.ArgumentParser()
    ap.add_argument("--twin", default=str(home / "twin" / "small-seed1"))
    ap.add_argument("--out", default="snowflake-data")
    a = ap.parse_args()
    Path(a.out).mkdir(parents=True, exist_ok=True)
    for t in TABLES:
        tb = pa.concat_tables([pq.read_table(f) for f in sorted(glob.glob(f"{a.twin}/{t}/*.parquet"))], promote_options="default")
        cols, names = [], []
        for f, col in zip(tb.schema, tb.columns):
            if pa.types.is_null(f.type):
                continue
            if pa.types.is_timestamp(f.type):
                col = pc.cast(pc.cast(col, pa.timestamp("us", tz="UTC"), safe=False), pa.timestamp("us"), safe=False)
            cols.append(col); names.append(f.name.upper())
        out = pa.table(cols, names=names)
        pq.write_table(out, f"{a.out}/{t}.parquet", compression="snappy")
        print(f"{t}: {out.num_rows} rows")

if __name__ == "__main__":
    main()
