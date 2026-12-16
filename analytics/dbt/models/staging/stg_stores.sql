select
    ID                 as store_id,
    CODE               as store_code,
    NAME               as store_name,
    KIND               as store_kind,
    IS_OPEN            as is_open,
    PROMISED_MINUTES   as promised_minutes,
    PRICE_AREA         as price_area
from {{ source('raw', 'stores') }}
