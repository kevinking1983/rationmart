select
    ID             as product_id,
    SLUG           as product_slug,
    NAME           as product_name,
    DEPARTMENT     as department,
    UNIT_LABEL     as unit_label,
    MRP / 100.0    as mrp_inr,
    PRICE / 100.0  as price_inr,
    TAX_RATE       as tax_rate,
    IS_VEG         as is_veg,
    IS_ACTIVE      as is_active
from {{ source('raw', 'products') }}
