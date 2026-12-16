-- Fails if any store has more than one row for the same India day.
select order_date_ist, store_code, count(*) as rows_for_day
from {{ ref('fct_daily_sales') }}
group by order_date_ist, store_code
having count(*) > 1
