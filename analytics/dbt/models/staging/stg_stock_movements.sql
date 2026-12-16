select
    ID               as stock_movement_id,
    STORE_ID         as store_id,
    PRODUCT_ID       as product_id,
    KIND             as kind,
    QUANTITY         as quantity,
    QUANTITY_AFTER   as quantity_after,
    UNIT_COST / 100.0 as unit_cost_inr,
    REFERENCE        as reference,
    CREATED_AT       as created_at_utc
from {{ source('raw', 'stock_movements') }}
