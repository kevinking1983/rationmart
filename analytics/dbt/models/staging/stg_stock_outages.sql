select
    ID           as stock_outage_id,
    STORE_ID     as store_id,
    PRODUCT_ID   as product_id,
    STARTED_AT   as started_at_utc,
    ENDED_AT     as ended_at_utc
from {{ source('raw', 'stock_outages') }}
