-- One row per order. The customer id is replaced by a one-way hash here, so no model downstream
-- (and nothing the app can read) carries it; the delivery pincode is left out for the same reason.
select
    ID                                                          as order_id,
    ORDER_NUMBER                                                as order_number,
    sha2(USER_ID, 256)                                          as customer_key,
    STORE_ID                                                    as store_id,
    STATUS                                                      as status,
    PAYMENT_METHOD                                              as payment_method,
    CHANNEL                                                     as channel,
    IS_B2B                                                      as is_b2b,
    SUBTOTAL / 100.0                                            as subtotal_inr,
    DISCOUNT / 100.0                                            as discount_inr,
    DELIVERY_FEE / 100.0                                        as delivery_fee_inr,
    HANDLING_FEE / 100.0                                        as handling_fee_inr,
    TIP / 100.0                                                 as tip_inr,
    TOTAL / 100.0                                               as total_inr,
    CREATED_AT                                                  as created_at_utc,
    convert_timezone('UTC', 'Asia/Kolkata', CREATED_AT)         as created_at_ist,
    convert_timezone('UTC', 'Asia/Kolkata', CREATED_AT)::date   as order_date_ist,
    PROMISED_AT                                                 as promised_at_utc,
    DELIVERED_AT                                                as delivered_at_utc,
    CANCELLED_AT                                                as cancelled_at_utc,
    CANCEL_REASON                                               as cancel_reason,
    RIDER_ID                                                    as rider_id
from {{ source('raw', 'orders') }}
