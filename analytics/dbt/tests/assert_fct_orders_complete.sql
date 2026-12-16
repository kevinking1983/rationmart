-- Fails if the incremental orders table has missed or duplicated any order.
with a as (select count(*) as n from {{ ref('fct_orders') }}),
     b as (select count(*) as n from {{ ref('stg_orders') }})
select a.n as fct_orders, b.n as stg_orders
from a, b
where a.n <> b.n
