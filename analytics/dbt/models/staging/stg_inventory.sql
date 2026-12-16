select
    STORE_ID     as store_id,
    PRODUCT_ID   as product_id,
    QUANTITY     as quantity,
    RESERVED     as reserved,
    LISTED       as listed,
    UPDATED_AT   as updated_at_utc
from {{ source('raw', 'inventory') }}
