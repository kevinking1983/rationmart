-- Does each shelf count equal the stock level left by that item's last stock movement?
with last_move as (
    select store_id, product_id, quantity_after
    from {{ ref('stg_stock_movements') }}
    qualify row_number() over (partition by store_id, product_id
                               order by created_at_utc desc, stock_movement_id desc) = 1
)
select
    s.store_code,
    p.product_name,
    i.quantity                                           as inventory_qty,
    l.quantity_after                                     as last_movement_qty,
    i.quantity is not distinct from l.quantity_after     as matches
from {{ ref('stg_inventory') }} i
left join last_move l on l.store_id = i.store_id and l.product_id = i.product_id
join {{ ref('stg_stores') }} s   on s.store_id = i.store_id
join {{ ref('stg_products') }} p on p.product_id = i.product_id
