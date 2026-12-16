-- Share of delivered orders that arrived by the promised time, by store and India month.
select
    store_code,
    date_trunc('month', order_date_ist)                         as month_ist,
    count(*)                                                    as delivered_orders,
    round(100 * avg(iff(delivered_on_time, 1, 0)), 2)           as on_time_pct
from {{ ref('fct_orders') }}
where status = 'delivered'
group by store_code, month_ist
