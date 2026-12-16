-- One row per India day and store.
select
    order_date_ist,
    store_code,
    count_if(status = 'delivered')                              as delivered_orders,
    count_if(status = 'cancelled')                              as cancelled_orders,
    sum(iff(status = 'delivered', total_inr, 0))                as revenue_inr,
    round(avg(iff(status = 'delivered', total_inr, null)), 2)   as avg_basket_inr
from {{ ref('fct_orders') }}
group by order_date_ist, store_code
