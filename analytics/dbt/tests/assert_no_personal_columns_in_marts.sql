-- Fails if a raw customer id, pincode or address column appears anywhere the app can read.
select table_name, column_name
from {{ target.database }}.information_schema.columns
where table_schema = 'MARTS'
  and column_name in ('USER_ID', 'PINCODE', 'ADDRESS', 'PHONE')
