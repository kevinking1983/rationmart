-- Hours each product was out of stock at each store (an outage still open counts up to the last order).
select
    s.store_code,
    p.product_name,
    count(*) as outages,
    round(sum(datediff('minute', x.started_at_utc,
          coalesce(x.ended_at_utc, (select max(created_at_utc) from {{ ref('fct_orders') }})))) / 60.0, 1) as hours_out
from {{ ref('stg_stock_outages') }} x
join {{ ref('stg_stores') }} s   on s.store_id = x.store_id
join {{ ref('stg_products') }} p on p.product_id = x.product_id
group by s.store_code, p.product_name
