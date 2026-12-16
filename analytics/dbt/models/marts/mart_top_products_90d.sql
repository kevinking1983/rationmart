-- Best sellers over the last 90 days of the data.
select
    p.product_name,
    p.department,
    sum(i.quantity)          as units,
    sum(i.line_total_inr)    as revenue_inr
from {{ ref('stg_order_items') }} i
join {{ ref('fct_orders') }} o  on o.order_id = i.order_id
join {{ ref('stg_products') }} p on p.product_id = i.product_id
where o.status = 'delivered'
  and o.created_at_utc >= (select dateadd(day, -90, max(created_at_utc)) from {{ ref('fct_orders') }})
group by p.product_name, p.department
