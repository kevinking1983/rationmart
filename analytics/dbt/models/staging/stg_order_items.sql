select
    ID                    as order_item_id,
    ORDER_ID              as order_id,
    PRODUCT_ID            as product_id,
    QUANTITY              as quantity,
    ORIGINAL_QUANTITY     as original_quantity,
    UNIT_PRICE / 100.0    as unit_price_inr,
    MRP / 100.0           as mrp_inr,
    LINE_TOTAL / 100.0    as line_total_inr,
    GST_RATE              as gst_rate
from {{ source('raw', 'order_items') }}
