-- Orders with their store, built incrementally: after the first build, each run adds only the orders
-- newer than the latest one already here (merged on order_id, so a re-run never duplicates).
{{ config(materialized='incremental', unique_key='order_id', incremental_strategy='merge') }}

select
    o.order_id,
    o.order_number,
    o.customer_key,
    o.store_id,
    s.store_code,
    o.status,
    o.payment_method,
    o.is_b2b,
    o.subtotal_inr,
    o.discount_inr,
    o.delivery_fee_inr,
    o.total_inr,
    o.created_at_utc,
    o.created_at_ist,
    o.order_date_ist,
    o.promised_at_utc,
    o.delivered_at_utc,
    o.delivered_at_utc <= o.promised_at_utc as delivered_on_time
from {{ ref('stg_orders') }} o
join {{ ref('stg_stores') }} s on s.store_id = o.store_id
{% if is_incremental() %}
where o.created_at_utc > (select max(created_at_utc) from {{ this }})
{% endif %}
