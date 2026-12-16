-- Fails if the daily sales mart and the orders it came from disagree on delivered revenue by more than a paisa.
with mart as (select sum(revenue_inr) as r from {{ ref('fct_daily_sales') }}),
     src  as (select sum(total_inr)   as r from {{ ref('stg_orders') }} where status = 'delivered')
select mart.r as mart_revenue, src.r as source_revenue
from mart, src
where abs(mart.r - src.r) > 0.01
