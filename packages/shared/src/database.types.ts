
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "addresses": {
                  Row: {
                    "city": string,"created_at": string,"id": string,"is_default": boolean,"label": Database["public"]['Enums']["address_label"],"landmark": string | null,"lat": number,"line1": string,"line2": string | null,"lng": number,"location": unknown,"pincode": string,"recipient_name": string | null,"recipient_phone": string | null,"state": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city": string,"created_at"?: string,"id"?: string,"is_default"?: boolean,"label"?: Database["public"]['Enums']["address_label"],"landmark"?: string | null,"lat": number,"line1": string,"line2"?: string | null,"lng": number,"location"?: unknown,"pincode": string,"recipient_name"?: string | null,"recipient_phone"?: string | null,"state": string,"user_id": string
                  }
                  Update: {
                    "city"?: string,"created_at"?: string,"id"?: string,"is_default"?: boolean,"label"?: Database["public"]['Enums']["address_label"],"landmark"?: string | null,"lat"?: number,"line1"?: string,"line2"?: string | null,"lng"?: number,"location"?: unknown,"pincode"?: string,"recipient_name"?: string | null,"recipient_phone"?: string | null,"state"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "addresses_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"banners": {
                  Row: {
                    "ends_at": string | null,"id": string,"image_url": string,"is_active": boolean,"sort_order": number,"starts_at": string | null,"target_id": string | null,"target_type": string | null,"title": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ends_at"?: string | null,"id"?: string,"image_url": string,"is_active"?: boolean,"sort_order"?: number,"starts_at"?: string | null,"target_id"?: string | null,"target_type"?: string | null,"title"?: string | null
                  }
                  Update: {
                    "ends_at"?: string | null,"id"?: string,"image_url"?: string,"is_active"?: boolean,"sort_order"?: number,"starts_at"?: string | null,"target_id"?: string | null,"target_type"?: string | null,"title"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"brands": {
                  Row: {
                    "id": string,"logo_url": string | null,"name": string,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"logo_url"?: string | null,"name": string,"slug": string
                  }
                  Update: {
                    "id"?: string,"logo_url"?: string | null,"name"?: string,"slug"?: string
                  }
                  Relationships: [
                    
                  ]
                },"cart_items": {
                  Row: {
                    "cart_id": string,"product_id": string,"quantity": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cart_id": string,"product_id": string,"quantity": number
                  }
                  Update: {
                    "cart_id"?: string,"product_id"?: string,"quantity"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "cart_items_cart_id_fkey"
      columns: ["cart_id"]
isOneToOne: false
      referencedRelation: "carts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cart_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"carts": {
                  Row: {
                    "coupon_id": string | null,"id": string,"store_id": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "coupon_id"?: string | null,"id"?: string,"store_id"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "coupon_id"?: string | null,"id"?: string,"store_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "carts_coupon_id_fkey"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carts_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "carts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"categories": {
                  Row: {
                    "code": string | null,"description": string | null,"icon": string | null,"id": string,"image_url": string | null,"is_active": boolean,"name": string,"owner_store_id": string | null,"parent_id": string | null,"slug": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "code"?: string | null,"description"?: string | null,"icon"?: string | null,"id"?: string,"image_url"?: string | null,"is_active"?: boolean,"name": string,"owner_store_id"?: string | null,"parent_id"?: string | null,"slug": string,"sort_order"?: number
                  }
                  Update: {
                    "code"?: string | null,"description"?: string | null,"icon"?: string | null,"id"?: string,"image_url"?: string | null,"is_active"?: boolean,"name"?: string,"owner_store_id"?: string | null,"parent_id"?: string | null,"slug"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    }
                  ]
                },"coupon_redemptions": {
                  Row: {
                    "coupon_id": string,"created_at": string,"id": string,"order_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "coupon_id": string,"created_at"?: string,"id"?: string,"order_id": string,"user_id": string
                  }
                  Update: {
                    "coupon_id"?: string,"created_at"?: string,"id"?: string,"order_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "coupon_redemptions_coupon_id_fkey"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupon_redemptions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupon_redemptions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"coupons": {
                  Row: {
                    "code": string,"description": string | null,"discount_type": string,"discount_value": number,"ends_at": string | null,"first_order_only": boolean,"id": string,"is_active": boolean,"max_discount": number | null,"min_order_amount": number,"per_user_limit": number,"starts_at": string | null,"title": string,"total_limit": number | null,"used_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"description"?: string | null,"discount_type": string,"discount_value"?: number,"ends_at"?: string | null,"first_order_only"?: boolean,"id"?: string,"is_active"?: boolean,"max_discount"?: number | null,"min_order_amount"?: number,"per_user_limit"?: number,"starts_at"?: string | null,"title": string,"total_limit"?: number | null,"used_count"?: number
                  }
                  Update: {
                    "code"?: string,"description"?: string | null,"discount_type"?: string,"discount_value"?: number,"ends_at"?: string | null,"first_order_only"?: boolean,"id"?: string,"is_active"?: boolean,"max_discount"?: number | null,"min_order_amount"?: number,"per_user_limit"?: number,"starts_at"?: string | null,"title"?: string,"total_limit"?: number | null,"used_count"?: number
                  }
                  Relationships: [
                    
                  ]
                },"idempotency_keys": {
                  Row: {
                    "created_at": string,"key": string,"response": Json | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"key": string,"response"?: Json | null,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"key"?: string,"response"?: Json | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "idempotency_keys_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory": {
                  Row: {
                    "bin": string | null,"listed": boolean,"price_override": number | null,"product_id": string,"quantity": number,"reserved": number,"store_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bin"?: string | null,"listed"?: boolean,"price_override"?: number | null,"product_id": string,"quantity"?: number,"reserved"?: number,"store_id": string,"updated_at"?: string
                  }
                  Update: {
                    "bin"?: string | null,"listed"?: boolean,"price_override"?: number | null,"product_id"?: string,"quantity"?: number,"reserved"?: number,"store_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"order_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"id": string,"note": string | null,"order_id": string,"status": Database["public"]['Enums']["order_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: string,"note"?: string | null,"order_id": string,"status": Database["public"]['Enums']["order_status"]
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: string,"note"?: string | null,"order_id"?: string,"status"?: Database["public"]['Enums']["order_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_events_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_items": {
                  Row: {
                    "change": string | null,"gst_rate": number,"hsn_code": string | null,"id": string,"image_url": string | null,"line_total": number,"mrp": number,"name": string,"order_id": string,"original_quantity": number | null,"product_id": string,"quantity": number,"substitute_for": string | null,"tax_amount": number,"taxable_value": number,"unit_label": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "change"?: string | null,"gst_rate"?: number,"hsn_code"?: string | null,"id"?: string,"image_url"?: string | null,"line_total": number,"mrp": number,"name": string,"order_id": string,"original_quantity"?: number | null,"product_id": string,"quantity": number,"substitute_for"?: string | null,"tax_amount": number,"taxable_value": number,"unit_label": string,"unit_price": number
                  }
                  Update: {
                    "change"?: string | null,"gst_rate"?: number,"hsn_code"?: string | null,"id"?: string,"image_url"?: string | null,"line_total"?: number,"mrp"?: number,"name"?: string,"order_id"?: string,"original_quantity"?: number | null,"product_id"?: string,"quantity"?: number,"substitute_for"?: string | null,"tax_amount"?: number,"taxable_value"?: number,"unit_label"?: string,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_items_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"order_rider_declines": {
                  Row: {
                    "created_at": string,"order_id": string,"reason": string | null,"rider_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"order_id": string,"reason"?: string | null,"rider_id": string
                  }
                  Update: {
                    "created_at"?: string,"order_id"?: string,"reason"?: string | null,"rider_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_rider_declines_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_rider_declines_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"orders": {
                  Row: {
                    "address_snapshot": Json,"bill_photo_path": string | null,"brand_id": string,"business_snapshot": Json | null,"cancel_reason": string | null,"cancelled_at": string | null,"channel": string,"coupon_code": string | null,"created_at": string,"customer_note": string | null,"delivered_at": string | null,"delivery_fee": number,"discount": number,"handling_fee": number,"id": string,"legal_entity_id": string,"order_number": string,"payment_method": Database["public"]['Enums']["payment_method"],"photo_request_id": string | null,"promised_at": string | null,"respond_by": string | null,"rider_id": string | null,"slot_end": string | null,"slot_start": string | null,"status": Database["public"]['Enums']["order_status"],"store_id": string,"substitution_pref": Json | null,"subtotal": number,"tip": number,"total": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_snapshot": Json,"bill_photo_path"?: string | null,"brand_id": string,"business_snapshot"?: Json | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"channel": string,"coupon_code"?: string | null,"created_at"?: string,"customer_note"?: string | null,"delivered_at"?: string | null,"delivery_fee"?: number,"discount"?: number,"handling_fee"?: number,"id"?: string,"legal_entity_id": string,"order_number": string,"payment_method": Database["public"]['Enums']["payment_method"],"photo_request_id"?: string | null,"promised_at"?: string | null,"respond_by"?: string | null,"rider_id"?: string | null,"slot_end"?: string | null,"slot_start"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"store_id": string,"substitution_pref"?: Json | null,"subtotal": number,"tip"?: number,"total": number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "address_snapshot"?: Json,"bill_photo_path"?: string | null,"brand_id"?: string,"business_snapshot"?: Json | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"channel"?: string,"coupon_code"?: string | null,"created_at"?: string,"customer_note"?: string | null,"delivered_at"?: string | null,"delivery_fee"?: number,"discount"?: number,"handling_fee"?: number,"id"?: string,"legal_entity_id"?: string,"order_number"?: string,"payment_method"?: Database["public"]['Enums']["payment_method"],"photo_request_id"?: string | null,"promised_at"?: string | null,"respond_by"?: string | null,"rider_id"?: string | null,"slot_end"?: string | null,"slot_start"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"store_id"?: string,"substitution_pref"?: Json | null,"subtotal"?: number,"tip"?: number,"total"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount": number,"collected_at": string | null,"collected_by": string | null,"collected_via": string | null,"created_at": string,"id": string,"legal_entity_id": string,"method": Database["public"]['Enums']["payment_method"],"order_id": string,"payment_account_id": string | null,"provider": string,"provider_order_id": string | null,"provider_payment_id": string | null,"raw": Json | null,"status": Database["public"]['Enums']["payment_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"collected_at"?: string | null,"collected_by"?: string | null,"collected_via"?: string | null,"created_at"?: string,"id"?: string,"legal_entity_id": string,"method": Database["public"]['Enums']["payment_method"],"order_id": string,"payment_account_id"?: string | null,"provider"?: string,"provider_order_id"?: string | null,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"collected_at"?: string | null,"collected_by"?: string | null,"collected_via"?: string | null,"created_at"?: string,"id"?: string,"legal_entity_id"?: string,"method"?: Database["public"]['Enums']["payment_method"],"order_id"?: string,"payment_account_id"?: string | null,"provider"?: string,"provider_order_id"?: string | null,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"product_categories": {
                  Row: {
                    "category_id": string,"product_id": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"product_id": string,"sort_order"?: number
                  }
                  Update: {
                    "category_id"?: string,"product_id"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_categories_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_categories_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_reviews": {
                  Row: {
                    "body": string | null,"created_at": string,"id": string,"order_id": string | null,"product_id": string,"rating": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"id"?: string,"order_id"?: string | null,"product_id": string,"rating": number,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"id"?: string,"order_id"?: string | null,"product_id"?: string,"rating"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_reviews_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_reviews_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_reviews_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "admin_hidden": boolean,"barcode": string | null,"brand_id": string | null,"category_id": string,"created_at": string,"description": string | null,"hsn_code": string | null,"id": string,"image_credit": string | null,"images": (string)[],"is_active": boolean,"is_veg": boolean | null,"item_code": string | null,"mrp": number,"name": string,"orderable": boolean,"owner_store_id": string | null,"price": number,"rating_avg": number | null,"rating_count": number,"search_text": unknown | null,"slug": string,"tags": (string)[],"tax_rate": number,"unit_label": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_hidden"?: boolean,"barcode"?: string | null,"brand_id"?: string | null,"category_id": string,"created_at"?: string,"description"?: string | null,"hsn_code"?: string | null,"id"?: string,"image_credit"?: string | null,"images"?: (string)[],"is_active"?: boolean,"is_veg"?: boolean | null,"item_code"?: string | null,"mrp": number,"name": string,"orderable"?: boolean,"owner_store_id"?: string | null,"price": number,"rating_avg"?: number | null,"rating_count"?: number,"search_text"?: unknown | null,"slug": string,"tags"?: (string)[],"tax_rate"?: number,"unit_label": string,"updated_at"?: string
                  }
                  Update: {
                    "admin_hidden"?: boolean,"barcode"?: string | null,"brand_id"?: string | null,"category_id"?: string,"created_at"?: string,"description"?: string | null,"hsn_code"?: string | null,"id"?: string,"image_credit"?: string | null,"images"?: (string)[],"is_active"?: boolean,"is_veg"?: boolean | null,"item_code"?: string | null,"mrp"?: number,"name"?: string,"orderable"?: boolean,"owner_store_id"?: string | null,"price"?: number,"rating_avg"?: number | null,"rating_count"?: number,"search_text"?: unknown | null,"slug"?: string,"tags"?: (string)[],"tax_rate"?: number,"unit_label"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"email": string | null,"full_name": string | null,"id": string,"phone": string | null,"referral_code": string | null,"referred_by": string | null,"role": Database["public"]['Enums']["user_role"],"updated_at": string,"wallet_balance": number
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string | null,"id": string,"phone"?: string | null,"referral_code"?: string | null,"referred_by"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string,"wallet_balance"?: number
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string | null,"id"?: string,"phone"?: string | null,"referral_code"?: string | null,"referred_by"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string,"wallet_balance"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_referred_by_fkey"
      columns: ["referred_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"push_tokens": {
                  Row: {
                    "platform": string,"token": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "platform": string,"token": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "platform"?: string,"token"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_tokens_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"refunds": {
                  Row: {
                    "amount": number,"attempts": number,"created_at": string,"id": string,"last_error": string | null,"next_attempt_at": string,"payment_id": string,"processed_at": string | null,"provider_refund_id": string | null,"reason": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"attempts"?: number,"created_at"?: string,"id"?: string,"last_error"?: string | null,"next_attempt_at"?: string,"payment_id": string,"processed_at"?: string | null,"provider_refund_id"?: string | null,"reason"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"attempts"?: number,"created_at"?: string,"id"?: string,"last_error"?: string | null,"next_attempt_at"?: string,"payment_id"?: string,"processed_at"?: string | null,"provider_refund_id"?: string | null,"reason"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_locations": {
                  Row: {
                    "heading": number | null,"hold_until": string | null,"is_online": boolean,"lat": number,"lng": number,"location": unknown | null,"rider_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "heading"?: number | null,"hold_until"?: string | null,"is_online"?: boolean,"lat": number,"lng": number,"location"?: unknown | null,"rider_id": string,"updated_at"?: string
                  }
                  Update: {
                    "heading"?: number | null,"hold_until"?: string | null,"is_online"?: boolean,"lat"?: number,"lng"?: number,"location"?: unknown | null,"rider_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_locations_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_slot_windows": {
                  Row: {
                    "capacity": number,"end_time": string,"id": string,"is_active": boolean,"start_time": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity"?: number,"end_time": string,"id"?: string,"is_active"?: boolean,"start_time": string,"store_id": string
                  }
                  Update: {
                    "capacity"?: number,"end_time"?: string,"id"?: string,"is_active"?: boolean,"start_time"?: string,"store_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"invites": {
                  Row: {
                    "channels": (string)[] | null,"created_at": string,"created_by": string | null,"note": string | null,"phone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channels"?: (string)[] | null,"created_at"?: string,"created_by"?: string | null,"note"?: string | null,"phone": string
                  }
                  Update: {
                    "channels"?: (string)[] | null,"created_at"?: string,"created_by"?: string | null,"note"?: string | null,"phone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sections": {
                  Row: {
                    "channel": string,"closed_message": string | null,"invite_only": boolean,"is_enabled": boolean,"name": string,"sort_order": number,"tagline": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel": string,"closed_message"?: string | null,"invite_only"?: boolean,"is_enabled"?: boolean,"name": string,"sort_order"?: number,"tagline"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "channel"?: string,"closed_message"?: string | null,"invite_only"?: boolean,"is_enabled"?: boolean,"name"?: string,"sort_order"?: number,"tagline"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"stock_movements": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"id": string,"influx_id": string | null,"kind": string,"note": string | null,"product_id": string,"quantity": number,"quantity_after": number,"reference": string | null,"store_id": string,"ticket_id": string | null,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: string,"influx_id"?: string | null,"kind": string,"note"?: string | null,"product_id": string,"quantity": number,"quantity_after": number,"reference"?: string | null,"store_id": string,"ticket_id"?: string | null,"unit_cost"?: number | null
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: string,"influx_id"?: string | null,"kind"?: string,"note"?: string | null,"product_id"?: string,"quantity"?: number,"quantity_after"?: number,"reference"?: string | null,"store_id"?: string,"ticket_id"?: string | null,"unit_cost"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"failed_deliveries": {
                  Row: {
                    "approval_id": string | null,"approved_by": string | null,"failed_at": string,"goods": string,"note": string | null,"order_id": string,"order_total": number,"reason": string,"refund_online": number,"refund_wallet": number,"requested_by": string | null,"rider_id": string | null,"store_id": string,"ticket_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_id"?: string | null,"approved_by"?: string | null,"failed_at"?: string,"goods": string,"note"?: string | null,"order_id": string,"order_total": number,"reason": string,"refund_online"?: number,"refund_wallet"?: number,"requested_by"?: string | null,"rider_id"?: string | null,"store_id": string,"ticket_id"?: string | null
                  }
                  Update: {
                    "approval_id"?: string | null,"approved_by"?: string | null,"failed_at"?: string,"goods"?: string,"note"?: string | null,"order_id"?: string,"order_total"?: number,"reason"?: string,"refund_online"?: number,"refund_wallet"?: number,"requested_by"?: string | null,"rider_id"?: string | null,"store_id"?: string,"ticket_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"waitlist": {
                  Row: {
                    "channel": string,"created_at": string,"id": string,"lat": number | null,"lng": number | null,"notified_at": string | null,"pincode": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel": string,"created_at"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"notified_at"?: string | null,"pincode"?: string | null,"user_id": string
                  }
                  Update: {
                    "channel"?: string,"created_at"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"notified_at"?: string | null,"pincode"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"store_members": {
                  Row: {
                    "created_at": string,"role": string,"store_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"role"?: string,"store_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"role"?: string,"store_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"business_profiles": {
                  Row: {
                    "business_name": string,"created_at": string,"gstin": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_name": string,"created_at"?: string,"gstin"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "business_name"?: string,"created_at"?: string,"gstin"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"photo_requests": {
                  Row: {
                    "address_id": string | null,"channel": string,"created_at": string,"handled_by": string | null,"id": string,"image_paths": (string)[],"note": string | null,"order_id": string | null,"payment_method": Database["public"]['Enums']["payment_method"],"slot_start": string | null,"status": string,"store_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_id"?: string | null,"channel": string,"created_at"?: string,"handled_by"?: string | null,"id"?: string,"image_paths": (string)[],"note"?: string | null,"order_id"?: string | null,"payment_method"?: Database["public"]['Enums']["payment_method"],"slot_start"?: string | null,"status"?: string,"store_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "address_id"?: string | null,"channel"?: string,"created_at"?: string,"handled_by"?: string | null,"id"?: string,"image_paths"?: (string)[],"note"?: string | null,"order_id"?: string | null,"payment_method"?: Database["public"]['Enums']["payment_method"],"slot_start"?: string | null,"status"?: string,"store_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"cash_handovers": {
                  Row: {
                    "amount": number,"created_at": string,"id": string,"note": string | null,"received_by": string | null,"rider_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"id"?: string,"note"?: string | null,"received_by"?: string | null,"rider_id": string,"store_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"id"?: string,"note"?: string | null,"received_by"?: string | null,"rider_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_settings": {
                  Row: {
                    "approval_above": number,"approve_full_order": boolean,"complaint_window_hours": number,"first_response_minutes": number,"id": boolean,"refund_settlement_text": string,"repeat_claims": number,"repeat_claims_days": number,"resolution_hours": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_above"?: number,"approve_full_order"?: boolean,"complaint_window_hours"?: number,"first_response_minutes"?: number,"id"?: boolean,"refund_settlement_text"?: string,"repeat_claims"?: number,"repeat_claims_days"?: number,"resolution_hours"?: number,"updated_at"?: string
                  }
                  Update: {
                    "approval_above"?: number,"approve_full_order"?: boolean,"complaint_window_hours"?: number,"first_response_minutes"?: number,"id"?: boolean,"refund_settlement_text"?: string,"repeat_claims"?: number,"repeat_claims_days"?: number,"resolution_hours"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_playbooks": {
                  Row: {
                    "category": string,"customer_label": string,"item_issue": boolean,"kind": string,"photo_required": boolean,"remedy": Json,"sort_order": number,"steps": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"customer_label": string,"item_issue"?: boolean,"kind"?: string,"photo_required"?: boolean,"remedy"?: Json,"sort_order"?: number,"steps": string,"title": string
                  }
                  Update: {
                    "category"?: string,"customer_label"?: string,"item_issue"?: boolean,"kind"?: string,"photo_required"?: boolean,"remedy"?: Json,"sort_order"?: number,"steps"?: string,"title"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_tickets": {
                  Row: {
                    "assignee_id": string | null,"category": string,"created_at": string,"created_by": string | null,"first_response_at": string | null,"first_response_due": string,"id": string,"kind": string,"linked_ticket_id": string | null,"order_id": string | null,"priority": string,"rating": number | null,"rating_note": string | null,"refund_preference": string,"resolved_at": string | null,"source": string,"status": string,"store_id": string | null,"ticket_number": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignee_id"?: string | null,"category": string,"created_at"?: string,"created_by"?: string | null,"first_response_at"?: string | null,"first_response_due": string,"id"?: string,"kind"?: string,"linked_ticket_id"?: string | null,"order_id"?: string | null,"priority"?: string,"rating"?: number | null,"rating_note"?: string | null,"refund_preference"?: string,"resolved_at"?: string | null,"source"?: string,"status"?: string,"store_id"?: string | null,"ticket_number": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "assignee_id"?: string | null,"category"?: string,"created_at"?: string,"created_by"?: string | null,"first_response_at"?: string | null,"first_response_due"?: string,"id"?: string,"kind"?: string,"linked_ticket_id"?: string | null,"order_id"?: string | null,"priority"?: string,"rating"?: number | null,"rating_note"?: string | null,"refund_preference"?: string,"resolved_at"?: string | null,"source"?: string,"status"?: string,"store_id"?: string | null,"ticket_number"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_ticket_items": {
                  Row: {
                    "order_item_id": string,"quantity": number,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "order_item_id": string,"quantity": number,"ticket_id": string
                  }
                  Update: {
                    "order_item_id"?: string,"quantity"?: number,"ticket_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_messages": {
                  Row: {
                    "attachments": (string)[],"author_id": string | null,"author_kind": string,"body": string,"created_at": string,"id": string,"internal": boolean,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachments"?: (string)[],"author_id"?: string | null,"author_kind": string,"body": string,"created_at"?: string,"id"?: string,"internal"?: boolean,"ticket_id": string
                  }
                  Update: {
                    "attachments"?: (string)[],"author_id"?: string | null,"author_kind"?: string,"body"?: string,"created_at"?: string,"id"?: string,"internal"?: boolean,"ticket_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_refunds": {
                  Row: {
                    "amount": number,"approved_by": string | null,"created_at": string,"created_by": string,"destination": string,"id": string,"items": Json,"order_id": string | null,"reference": string | null,"refund_id": string | null,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"approved_by"?: string | null,"created_at"?: string,"created_by": string,"destination": string,"id"?: string,"items"?: Json,"order_id"?: string | null,"reference"?: string | null,"refund_id"?: string | null,"ticket_id": string
                  }
                  Update: {
                    "amount"?: number,"approved_by"?: string | null,"created_at"?: string,"created_by"?: string,"destination"?: string,"id"?: string,"items"?: Json,"order_id"?: string | null,"reference"?: string | null,"refund_id"?: string | null,"ticket_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_approvals": {
                  Row: {
                    "amount": number,"created_at": string,"decided_amount": number | null,"decided_at": string | null,"decided_by": string | null,"decided_note": string | null,"destination": string | null,"details": Json,"facts": Json,"id": string,"items": Json,"kind": string,"note": string | null,"reference": string | null,"requested_by": string,"rules": (string)[],"status": string,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"decided_amount"?: number | null,"decided_at"?: string | null,"decided_by"?: string | null,"decided_note"?: string | null,"destination"?: string | null,"details"?: Json,"facts": Json,"id"?: string,"items"?: Json,"kind"?: string,"note"?: string | null,"reference"?: string | null,"requested_by": string,"rules": (string)[],"status"?: string,"ticket_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"decided_amount"?: number | null,"decided_at"?: string | null,"decided_by"?: string | null,"decided_note"?: string | null,"destination"?: string | null,"details"?: Json,"facts"?: Json,"id"?: string,"items"?: Json,"kind"?: string,"note"?: string | null,"reference"?: string | null,"requested_by"?: string,"rules"?: (string)[],"status"?: string,"ticket_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_actions": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"details": Json,"id": string,"kind": string,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"details"?: Json,"id"?: string,"kind": string,"ticket_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"details"?: Json,"id"?: string,"kind"?: string,"ticket_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"tester_codes": {
                  Row: {
                    "code": string,"created_at": string,"name": string | null,"phone": string,"removed": boolean,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"name"?: string | null,"phone": string,"removed"?: boolean,"role": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"name"?: string | null,"phone"?: string,"removed"?: boolean,"role"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_agents": {
                  Row: {
                    "customer_limit": number,"first_queue": string,"handles_customer": boolean,"handles_store": boolean,"last_assigned_at": string | null,"last_seen_at": string | null,"online": boolean,"store_limit": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "customer_limit"?: number,"first_queue"?: string,"handles_customer"?: boolean,"handles_store"?: boolean,"last_assigned_at"?: string | null,"last_seen_at"?: string | null,"online"?: boolean,"store_limit"?: number,"user_id": string
                  }
                  Update: {
                    "customer_limit"?: number,"first_queue"?: string,"handles_customer"?: boolean,"handles_store"?: boolean,"last_assigned_at"?: string | null,"last_seen_at"?: string | null,"online"?: boolean,"store_limit"?: number,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"admin_auto_work": {
                  Row: {
                    "deliveries": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "deliveries"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "deliveries"?: boolean,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"admin_settings": {
                  Row: {
                    "id": boolean,"settings": Json,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"settings"?: Json,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"settings"?: Json,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"app_status": {
                  Row: {
                    "app": string,"latest_version": string | null,"message": string | null,"min_version": string | null,"update_url": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"latest_version"?: string | null,"message"?: string | null,"min_version"?: string | null,"update_url"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "app"?: string,"latest_version"?: string | null,"message"?: string | null,"min_version"?: string | null,"update_url"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"owners": {
                  Row: {
                    "added_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"user_id": string
                  }
                  Update: {
                    "added_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "owners_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"order_customer_copies": {
                  Row: {
                    "created_at": string,"edits": Json,"order_id": string,"snapshot": Json,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"edits"?: Json,"order_id": string,"snapshot": Json,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"edits"?: Json,"order_id"?: string,"snapshot"?: Json,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_order_edits": {
                  Row: {
                    "created_at": string,"decided_at": string | null,"decided_by": string | null,"decided_note": string | null,"id": string,"lines": Json,"note": string | null,"order_id": string,"order_number": string,"requested_by": string,"status": string,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_note"?: string | null,"id"?: string,"lines": Json,"note"?: string | null,"order_id": string,"order_number": string,"requested_by": string,"status"?: string,"ticket_id": string
                  }
                  Update: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_note"?: string | null,"id"?: string,"lines"?: Json,"note"?: string | null,"order_id"?: string,"order_number"?: string,"requested_by"?: string,"status"?: string,"ticket_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"analytics_events": {
                  Row: {
                    "app": string,"available": number | null,"created_at": string,"event": string,"id": number,"payload": Json | null,"product_id": string | null,"quantity": number | null,"query": string | null,"results": number | null,"section": string | null,"session_id": string,"store_id": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"available"?: number | null,"created_at"?: string,"event": string,"id"?: number,"payload"?: Json | null,"product_id"?: string | null,"quantity"?: number | null,"query"?: string | null,"results"?: number | null,"section"?: string | null,"session_id": string,"store_id"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "app"?: string,"available"?: number | null,"created_at"?: string,"event"?: string,"id"?: number,"payload"?: Json | null,"product_id"?: string | null,"quantity"?: number | null,"query"?: string | null,"results"?: number | null,"section"?: string | null,"session_id"?: string,"store_id"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"stock_outages": {
                  Row: {
                    "ended_at": string | null,"id": number,"product_id": string,"started_at": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ended_at"?: string | null,"id"?: number,"product_id": string,"started_at"?: string,"store_id": string
                  }
                  Update: {
                    "ended_at"?: string | null,"id"?: number,"product_id"?: string,"started_at"?: string,"store_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"inventory_costs": {
                  Row: {
                    "last_unit_cost": number,"product_id": string,"store_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "last_unit_cost": number,"product_id": string,"store_id": string,"updated_at"?: string
                  }
                  Update: {
                    "last_unit_cost"?: number,"product_id"?: string,"store_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"order_item_costs": {
                  Row: {
                    "created_at": string,"order_id": string,"order_item_id": string,"unit_cost": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"order_id": string,"order_item_id": string,"unit_cost": number
                  }
                  Update: {
                    "created_at"?: string,"order_id"?: string,"order_item_id"?: string,"unit_cost"?: number
                  }
                  Relationships: [
                    
                  ]
                },"stock_batches": {
                  Row: {
                    "batch_code": string | null,"created_at": string,"expiry_date": string | null,"held": number,"id": string,"product_id": string,"quantity_left": number,"quantity_received": number,"received_at": string,"reference": string | null,"source_movement_id": string | null,"status": string,"status_at": string | null,"status_by": string | null,"status_reason": string | null,"store_id": string,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_code"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"held"?: number,"id"?: string,"product_id": string,"quantity_left"?: number,"quantity_received"?: number,"received_at"?: string,"reference"?: string | null,"source_movement_id"?: string | null,"status"?: string,"status_at"?: string | null,"status_by"?: string | null,"status_reason"?: string | null,"store_id": string,"unit_cost"?: number | null
                  }
                  Update: {
                    "batch_code"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"held"?: number,"id"?: string,"product_id"?: string,"quantity_left"?: number,"quantity_received"?: number,"received_at"?: string,"reference"?: string | null,"source_movement_id"?: string | null,"status"?: string,"status_at"?: string | null,"status_by"?: string | null,"status_reason"?: string | null,"store_id"?: string,"unit_cost"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"batch_allocations": {
                  Row: {
                    "batch_id": string,"created_at": string,"id": number,"movement_id": string,"quantity": number
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"created_at"?: string,"id"?: number,"movement_id": string,"quantity": number
                  }
                  Update: {
                    "batch_id"?: string,"created_at"?: string,"id"?: number,"movement_id"?: string,"quantity"?: number
                  }
                  Relationships: [
                    
                  ]
                },"pick_failures": {
                  Row: {
                    "created_at": string,"id": string,"note": string | null,"order_id": string | null,"product_id": string,"reported_by": string | null,"resolution": string | null,"resolved_at": string | null,"resolved_by": string | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"note"?: string | null,"order_id"?: string | null,"product_id": string,"reported_by"?: string | null,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"store_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"note"?: string | null,"order_id"?: string | null,"product_id"?: string,"reported_by"?: string | null,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"store_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"suppliers": {
                  Row: {
                    "address": string | null,"contact_name": string | null,"created_at": string,"email": string | null,"gstin": string | null,"id": string,"is_active": boolean,"lead_time_days": number,"min_order_value": number,"name": string,"notes": string | null,"payment_terms_days": number,"phone": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"contact_name"?: string | null,"created_at"?: string,"email"?: string | null,"gstin"?: string | null,"id"?: string,"is_active"?: boolean,"lead_time_days"?: number,"min_order_value"?: number,"name": string,"notes"?: string | null,"payment_terms_days"?: number,"phone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"contact_name"?: string | null,"created_at"?: string,"email"?: string | null,"gstin"?: string | null,"id"?: string,"is_active"?: boolean,"lead_time_days"?: number,"min_order_value"?: number,"name"?: string,"notes"?: string | null,"payment_terms_days"?: number,"phone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"supplier_products": {
                  Row: {
                    "case_size": number,"is_preferred": boolean,"last_price": number | null,"min_order_qty": number,"price_updated_at": string | null,"product_id": string,"supplier_code": string | null,"supplier_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "case_size"?: number,"is_preferred"?: boolean,"last_price"?: number | null,"min_order_qty"?: number,"price_updated_at"?: string | null,"product_id": string,"supplier_code"?: string | null,"supplier_id": string
                  }
                  Update: {
                    "case_size"?: number,"is_preferred"?: boolean,"last_price"?: number | null,"min_order_qty"?: number,"price_updated_at"?: string | null,"product_id"?: string,"supplier_code"?: string | null,"supplier_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"supplier_price_history": {
                  Row: {
                    "id": number,"previous_price": number | null,"product_id": string,"purchase_order_id": string | null,"recorded_at": string,"supplier_id": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: number,"previous_price"?: number | null,"product_id": string,"purchase_order_id"?: string | null,"recorded_at"?: string,"supplier_id": string,"unit_price": number
                  }
                  Update: {
                    "id"?: number,"previous_price"?: number | null,"product_id"?: string,"purchase_order_id"?: string | null,"recorded_at"?: string,"supplier_id"?: string,"unit_price"?: number
                  }
                  Relationships: [
                    
                  ]
                },"purchase_orders": {
                  Row: {
                    "closed_at": string | null,"created_at": string,"created_by": string | null,"expected_at": string | null,"id": string,"notes": string | null,"po_number": string,"sent_at": string | null,"status": string,"store_id": string,"supplier_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"expected_at"?: string | null,"id"?: string,"notes"?: string | null,"po_number"?: string,"sent_at"?: string | null,"status"?: string,"store_id": string,"supplier_id": string,"updated_at"?: string
                  }
                  Update: {
                    "closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"expected_at"?: string | null,"id"?: string,"notes"?: string | null,"po_number"?: string,"sent_at"?: string | null,"status"?: string,"store_id"?: string,"supplier_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"purchase_order_lines": {
                  Row: {
                    "id": string,"product_id": string,"purchase_order_id": string,"quantity_ordered": number,"quantity_received": number,"quantity_rejected": number,"unit_price": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"product_id": string,"purchase_order_id": string,"quantity_ordered": number,"quantity_received"?: number,"quantity_rejected"?: number,"unit_price"?: number | null
                  }
                  Update: {
                    "id"?: string,"product_id"?: string,"purchase_order_id"?: string,"quantity_ordered"?: number,"quantity_received"?: number,"quantity_rejected"?: number,"unit_price"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"purchase_receipts": {
                  Row: {
                    "bill_reference": string | null,"days_late": number | null,"id": string,"lines": Json,"note": string | null,"purchase_order_id": string,"received_at": string,"received_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_reference"?: string | null,"days_late"?: number | null,"id"?: string,"lines": Json,"note"?: string | null,"purchase_order_id": string,"received_at"?: string,"received_by"?: string | null
                  }
                  Update: {
                    "bill_reference"?: string | null,"days_late"?: number | null,"id"?: string,"lines"?: Json,"note"?: string | null,"purchase_order_id"?: string,"received_at"?: string,"received_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"supplier_claims": {
                  Row: {
                    "amount": number,"batch_id": string | null,"closed_at": string | null,"created_at": string,"created_by": string | null,"credited_amount": number | null,"id": string,"notes": string | null,"product_id": string | null,"purchase_order_id": string | null,"quantity": number | null,"reason": string,"reference": string | null,"status": string,"store_id": string | null,"supplier_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number,"batch_id"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"credited_amount"?: number | null,"id"?: string,"notes"?: string | null,"product_id"?: string | null,"purchase_order_id"?: string | null,"quantity"?: number | null,"reason": string,"reference"?: string | null,"status"?: string,"store_id"?: string | null,"supplier_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"batch_id"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"credited_amount"?: number | null,"id"?: string,"notes"?: string | null,"product_id"?: string | null,"purchase_order_id"?: string | null,"quantity"?: number | null,"reason"?: string,"reference"?: string | null,"status"?: string,"store_id"?: string | null,"supplier_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"product_links": {
                  Row: {
                    "created_at": string,"created_by": string | null,"kind": string,"product_id": string,"related_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"kind": string,"product_id": string,"related_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"kind"?: string,"product_id"?: string,"related_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"customer_preferences": {
                  Row: {
                    "max_price_increase_pct": number,"personal_suggestions": boolean,"same_brand_only": boolean,"substitution_mode": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "max_price_increase_pct"?: number,"personal_suggestions"?: boolean,"same_brand_only"?: boolean,"substitution_mode"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "max_price_increase_pct"?: number,"personal_suggestions"?: boolean,"same_brand_only"?: boolean,"substitution_mode"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"customer_product_prefs": {
                  Row: {
                    "created_at": string,"never_substitute": boolean,"product_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"never_substitute"?: boolean,"product_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"never_substitute"?: boolean,"product_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"substitution_events": {
                  Row: {
                    "actor": string | null,"agreed_by_call": boolean,"created_at": string,"id": string,"mode": string,"order_id": string,"original_item_id": string,"original_product_id": string,"quantity": number,"substitute_product_id": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "actor"?: string | null,"agreed_by_call"?: boolean,"created_at"?: string,"id"?: string,"mode": string,"order_id": string,"original_item_id": string,"original_product_id": string,"quantity": number,"substitute_product_id": string,"unit_price": number
                  }
                  Update: {
                    "actor"?: string | null,"agreed_by_call"?: boolean,"created_at"?: string,"id"?: string,"mode"?: string,"order_id"?: string,"original_item_id"?: string,"original_product_id"?: string,"quantity"?: number,"substitute_product_id"?: string,"unit_price"?: number
                  }
                  Relationships: [
                    
                  ]
                },"metric_definitions": {
                  Row: {
                    "definition": string,"key": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "definition": string,"key": string,"name": string
                  }
                  Update: {
                    "definition"?: string,"key"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ai_features": {
                  Row: {
                    "fallback": string,"gemini_model": string,"key": string,"last_reviewed": string | null,"local_model": string,"mode": string,"model": string,"monthly_budget_usd": number,"name": string,"notes": string | null,"owner": string | null,"purpose": string,"route": (string)[],"success_measure": string,"updated_at": string,"updated_by": string | null,"daily_allowance": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "fallback": string,"gemini_model"?: string,"key": string,"last_reviewed"?: string | null,"local_model"?: string,"mode"?: string,"model"?: string,"monthly_budget_usd"?: number,"name": string,"notes"?: string | null,"owner"?: string | null,"purpose": string,"route"?: (string)[],"success_measure": string,"updated_at"?: string,"updated_by"?: string | null,"daily_allowance"?: number | null
                  }
                  Update: {
                    "fallback"?: string,"gemini_model"?: string,"key"?: string,"last_reviewed"?: string | null,"local_model"?: string,"mode"?: string,"model"?: string,"monthly_budget_usd"?: number,"name"?: string,"notes"?: string | null,"owner"?: string | null,"purpose"?: string,"route"?: (string)[],"success_measure"?: string,"updated_at"?: string,"updated_by"?: string | null,"daily_allowance"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"ai_recommendations": {
                  Row: {
                    "attempts": Json,"cost_usd": number | null,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"error": string | null,"feature": string,"id": string,"input_summary": Json | null,"input_tokens": number | null,"latency_ms": number | null,"model": string | null,"output": Json | null,"output_tokens": number | null,"provider": string | null,"requested_by": string,"service_version": string | null,"status": string,"subject_id": string | null,"subject_type": string | null,"text_deleted_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: Json,"cost_usd"?: number | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"error"?: string | null,"feature": string,"id"?: string,"input_summary"?: Json | null,"input_tokens"?: number | null,"latency_ms"?: number | null,"model"?: string | null,"output"?: Json | null,"output_tokens"?: number | null,"provider"?: string | null,"requested_by": string,"service_version"?: string | null,"status"?: string,"subject_id"?: string | null,"subject_type"?: string | null,"text_deleted_at"?: string | null
                  }
                  Update: {
                    "attempts"?: Json,"cost_usd"?: number | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"error"?: string | null,"feature"?: string,"id"?: string,"input_summary"?: Json | null,"input_tokens"?: number | null,"latency_ms"?: number | null,"model"?: string | null,"output"?: Json | null,"output_tokens"?: number | null,"provider"?: string | null,"requested_by"?: string,"service_version"?: string | null,"status"?: string,"subject_id"?: string | null,"subject_type"?: string | null,"text_deleted_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"search_words": {
                  Row: {
                    "created_at": string,"id": string,"lang": string,"means": string,"show_as_name": boolean,"term": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"lang": string,"means": string,"show_as_name"?: boolean,"term": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"lang"?: string,"means"?: string,"show_as_name"?: boolean,"term"?: string
                  }
                  Relationships: [
                    
                  ]
                },"product_names": {
                  Row: {
                    "lang": string,"name": string,"product_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "lang": string,"name": string,"product_id": string
                  }
                  Update: {
                    "lang"?: string,"name"?: string,"product_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ration_staples": {
                  Row: {
                    "active": boolean,"base": string,"category_slug": string,"id": string,"label": string,"name_like": string | null,"per_person_month": number,"priority": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"base": string,"category_slug": string,"id"?: string,"label": string,"name_like"?: string | null,"per_person_month": number,"priority"?: number
                  }
                  Update: {
                    "active"?: boolean,"base"?: string,"category_slug"?: string,"id"?: string,"label"?: string,"name_like"?: string | null,"per_person_month"?: number,"priority"?: number
                  }
                  Relationships: [
                    
                  ]
                },"ration_plans": {
                  Row: {
                    "items": Json,"monthly_budget": number,"people": number,"section": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "items"?: Json,"monthly_budget": number,"people": number,"section": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "items"?: Json,"monthly_budget"?: number,"people"?: number,"section"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"freshness_rules": {
                  Row: {
                    "category_slug": string,"days": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_slug": string,"days": number,"updated_at"?: string
                  }
                  Update: {
                    "category_slug"?: string,"days"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"freshness_breaches": {
                  Row: {
                    "batch_id": string | null,"created_at": string,"expiry_date": string | null,"id": number,"movement_id": string,"product_id": string,"promised_days": number,"quantity": number,"reference": string | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"id"?: number,"movement_id": string,"product_id": string,"promised_days": number,"quantity": number,"reference"?: string | null,"store_id": string
                  }
                  Update: {
                    "batch_id"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"id"?: number,"movement_id"?: string,"product_id"?: string,"promised_days"?: number,"quantity"?: number,"reference"?: string | null,"store_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"purchase_bill_photos": {
                  Row: {
                    "created_at": string,"id": string,"path": string,"purchase_order_id": string,"receipt_id": string | null,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"path": string,"purchase_order_id": string,"receipt_id"?: string | null,"uploaded_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"path"?: string,"purchase_order_id"?: string,"receipt_id"?: string | null,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"default_lists": {
                  Row: {
                    "note": string | null,"section": string,"slot": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "note"?: string | null,"section": string,"slot": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "note"?: string | null,"section"?: string,"slot"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"default_list_items": {
                  Row: {
                    "listed": boolean,"price_override": number | null,"product_id": string,"section": string,"slot": string
                  }
                  ComputedFields: never
                  Insert: {
                    "listed"?: boolean,"price_override"?: number | null,"product_id": string,"section": string,"slot": string
                  }
                  Update: {
                    "listed"?: boolean,"price_override"?: number | null,"product_id"?: string,"section"?: string,"slot"?: string
                  }
                  Relationships: [
                    
                  ]
                },"stores": {
                  Row: {
                    "address": string,"assign_radius_m": number,"auto_assign_riders": boolean,"brand_id": string,"closes_at": string,"code": string,"confirm_minutes": number,"contact_phone": string | null,"created_at": string,"delivery_fee": number,"delivery_mode": string,"free_delivery_above": number,"gstin": string | null,"id": string,"is_open": boolean,"kind": string,"lat": number,"lng": number,"location": unknown | null,"min_order_amount": number,"name": string,"opens_at": string,"order_mode": string,"promised_minutes": number,"service_area": unknown | null,"service_radius_m": number,"slot_days": number,"slot_lead_days": number
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"assign_radius_m"?: number,"auto_assign_riders"?: boolean,"brand_id"?: string,"closes_at"?: string,"code": string,"confirm_minutes"?: number,"contact_phone"?: string | null,"created_at"?: string,"delivery_fee"?: number,"delivery_mode"?: string,"free_delivery_above"?: number,"gstin"?: string | null,"id"?: string,"is_open"?: boolean,"kind"?: string,"lat": number,"lng": number,"location"?: unknown | null,"min_order_amount"?: number,"name": string,"opens_at"?: string,"order_mode"?: string,"promised_minutes"?: number,"service_area"?: unknown | null,"service_radius_m"?: number,"slot_days"?: number,"slot_lead_days"?: number
                  }
                  Update: {
                    "address"?: string,"assign_radius_m"?: number,"auto_assign_riders"?: boolean,"brand_id"?: string,"closes_at"?: string,"code"?: string,"confirm_minutes"?: number,"contact_phone"?: string | null,"created_at"?: string,"delivery_fee"?: number,"delivery_mode"?: string,"free_delivery_above"?: number,"gstin"?: string | null,"id"?: string,"is_open"?: boolean,"kind"?: string,"lat"?: number,"lng"?: number,"location"?: unknown | null,"min_order_amount"?: number,"name"?: string,"opens_at"?: string,"order_mode"?: string,"promised_minutes"?: number,"service_area"?: unknown | null,"service_radius_m"?: number,"slot_days"?: number,"slot_lead_days"?: number
                  }
                  Relationships: [
                    
                  ]
                },"wallet_transactions": {
                  Row: {
                    "amount": number,"created_at": string,"id": string,"kind": string,"note": string | null,"order_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"id"?: string,"kind": string,"note"?: string | null,"order_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"id"?: string,"kind"?: string,"note"?: string | null,"order_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallet_transactions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallet_transactions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"webhook_events": {
                  Row: {
                    "event_id": string,"provider": string,"received_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"provider": string,"received_at"?: string
                  }
                  Update: {
                    "event_id"?: string,"provider"?: string,"received_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
"event_sign_up_state":
{ Args: never; Returns: string
                           },
"ordering_open":
{ Args: never; Returns: boolean
                           },
"ordering_settings_get":
{ Args: never; Returns: Json
                           },
"ordering_settings_set":
{ Args: { "p_open": boolean }; Returns: Json
                           },
"app_status_set":
{ Args: { "p_app": string; "p_min_version": string; "p_latest_version": string; "p_update_url": string; "p_message": string }; Returns: Database["public"]["Tables"]["app_status"]["Row"]
                           },
"order_rider":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"partner_apply_default_list":
{ Args: { "p_store_id": string; "p_mode": string }; Returns: Json
                           },
"partner_fill_default_list":
{ Args: { "p_store_id": string }; Returns: number
                           },
"location_default_list":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"admin_update_default_list":
{ Args: { "p_section": string; "p_slot": string; "p_product_ids": string[]; "p_action": string; "p_value"?: number }; Returns: Json
                           },
"admin_replace_default_list":
{ Args: { "p_section": string; "p_slot": string; "p_source": string; "p_store_id"?: string; "p_from_section"?: string; "p_from_slot"?: string }; Returns: number
                           },
"admin_default_lists":
{ Args: never; Returns: Json
                           },
"admin_add_bill_photo":
{ Args: { "p_po_id": string; "p_path": string }; Returns: string
                           },
"product_freshness":
{ Args: { "p_store_id": string; "p_product_id": string }; Returns: Json
                           },
"ration_plan_delete":
{ Args: { "p_section": string }; Returns: undefined
                           },
"ration_plan_save":
{ Args: { "p_section": string; "p_budget": number; "p_people": number; "p_items": Json }; Returns: undefined
                           },
"ration_plan_suggest":
{ Args: { "p_store_id": string; "p_budget": number; "p_people": number }; Returns: Json
                           },
"basket_suggestions":
{ Args: { "p_store_id": string; "p_product_ids": string[]; "p_limit"?: number }; Returns: { product_id: string; kind: string; reason: string }[]
                           },
"match_shopping_list":
{ Args: { "p_store_id": string; "p_text": string }; Returns: Json
                           },
"local_names":
{ Args: { "p_lang": string; "p_ids": string[] }; Returns: { product_id: string; name: string | null }[]
                           },
"admin_ai_feature_stats":
{ Args: { "p_days"?: number }; Returns: { feature: string; suggestions: number; accepted: number; edited: number; rejected: number; failed: number; pending: number; cost_usd: number; avg_latency_ms: number | null; by_provider: Json }[]
                           },
"admin_update_ai_feature":
{ Args: { "p_key": string; "p_patch": Json }; Returns: undefined
                           },
"ai_decide":
{ Args: { "p_id": string; "p_status": string; "p_note"?: string; "p_applied"?: Json }; Returns: undefined
                           },
"ai_decide_final":
{ Args: { "p_id": string; "p_status": string; "p_final": Json | null; "p_note"?: string | null; "p_applied"?: Json | null }; Returns: undefined
                           },
"ai_feature_modes":
{ Args: never; Returns: Json
                           },
"admin_control_room":
{ Args: never; Returns: Json
                           },
"admin_stock_health":
{ Args: { "p_days"?: number; "p_store_id"?: string }; Returns: Json
                           },
"admin_failed_deliveries":
{ Args: { "p_from": string; "p_to": string; "p_store_id"?: string }; Returns: Json
                           },
"admin_usage_report":
{ Args: { "p_from": string; "p_to": string; "p_store_id"?: string; "p_channel"?: string }; Returns: Json
                           },
"admin_demand_forecast":
{ Args: { "p_store_id": string; "p_product_id"?: string }; Returns: Json
                           },
"admin_refresh_analytics":
{ Args: never; Returns: Json
                           },
"admin_delivery_estimates":
{ Args: never; Returns: Json
                           },
"order_delivery_estimate":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"admin_analytics_alerts":
{ Args: { "p_as_of"?: string }; Returns: Json
                           },
"admin_review_alert":
{ Args: { "p_key": string; "p_note"?: string }; Returns: undefined
                           },
"admin_update_alert_settings":
{ Args: { "p_patch": Json }; Returns: undefined
                           },
"admin_price_sensitivity":
{ Args: { "p_store_id": string; "p_product_id"?: string }; Returns: Json
                           },
"admin_purchase_receipts":
{ Args: { "p_po_id": string }; Returns: Json
                           },
"support_request_failed_delivery":
{ Args: { "p_ticket_id": string; "p_reason": string; "p_goods": string; "p_note"?: string }; Returns: Json
                           },
"support_request_missing_items":
{ Args: { "p_ticket_id": string; "p_items": Json; "p_destination": string; "p_note"?: string; "p_reference"?: string }; Returns: Json
                           },
"support_request_stock_left":
{ Args: { "p_ticket_id": string; "p_product_id": string; "p_quantity_left": number; "p_note"?: string }; Returns: Json
                           },
"stock_inward_register":
{ Args: { "p_from": string,"p_to": string,"p_store_id"?: string,"p_product_id"?: string }; Returns: {
              "movement_id": string,"created_at": string,"store_id": string,"store_code": string,"store_name": string,"product_id": string,"item_code": string | null,"product_name": string,"unit_label": string,"kind": string,"quantity": number,"recorded_quantity": number,"stock_after": number,"unit_cost": number | null,"influx_id": string | null,"reference": string | null,"note": string | null,"order_id": string | null,"order_number": string | null,"ticket_id": string | null,"ticket_number": string | null,"supplier": string | null,"po_number": string | null,"bill": string | null,"taken_from": (string)[] | null,"batch_codes": (string)[] | null,"recorded_by": string | null,"raised_by": string | null,"entered_by": string | null,"approved_by": string | null
            }[]
                           },
"stock_outward_register":
{ Args: { "p_from": string,"p_to": string,"p_store_id"?: string,"p_product_id"?: string }; Returns: {
              "movement_id": string,"created_at": string,"store_id": string,"store_code": string,"store_name": string,"product_id": string,"item_code": string | null,"product_name": string,"unit_label": string,"kind": string,"quantity": number,"recorded_quantity": number,"stock_after": number,"unit_cost": number | null,"influx_id": string | null,"reference": string | null,"note": string | null,"order_id": string | null,"order_number": string | null,"ticket_id": string | null,"ticket_number": string | null,"supplier": string | null,"po_number": string | null,"bill": string | null,"taken_from": (string)[] | null,"batch_codes": (string)[] | null,"recorded_by": string | null,"raised_by": string | null,"entered_by": string | null,"approved_by": string | null
            }[]
                           },
"stock_net_register":
{ Args: { "p_from": string,"p_to": string,"p_store_id"?: string,"p_product_id"?: string }; Returns: {
              "store_id": string,"store_code": string,"store_name": string,"product_id": string,"item_code": string | null,"product_name": string,"unit_label": string,"opening": number,"inward": number,"outward": number,"closing": number,"held": number,"matches": boolean
            }[]
                           },
"admin_margin_report":
{ Args: { "p_from": string; "p_to": string; "p_store_id"?: string }; Returns: Json
                           },
"customer_forget_preferences":
{ Args: never; Returns: undefined
                           },
"customer_clear_shopping_history":
{ Args: never; Returns: number
                           },
"customer_memory":
{ Args: never; Returns: Json
                           },
"customer_stock_alert":
{ Args: { "p_store_id": string; "p_product_id": string; "p_on"?: boolean }; Returns: undefined
                           },
"customer_stock_alerts":
{ Args: never; Returns: Json
                           },
"customer_rate_order":
{ Args: { "p_order_id": string; "p_rating": number; "p_note"?: string }; Returns: undefined
                           },
"customer_order_rating":
{ Args: { "p_order_id": string }; Returns: number
                           },
"customer_set_pairing":
{ Args: { "p_product_id": string; "p_suggest_id": string; "p_on"?: boolean }; Returns: undefined
                           },
"assistant_related":
{ Args: { "p_store_id": string; "p_product_ids": string[]; "p_limit"?: number }; Returns: { product_id: string; for_product_id: string | null; kind: string; reason: string }[]
                           },
"staff_substitute_item":
{ Args: { "p_order_item_id": string; "p_substitute_product_id": string; "p_agreed_by_call"?: boolean }; Returns: Json
                           },
"substitution_options":
{ Args: { "p_order_item_id": string }; Returns: Json[]
                           },
"admin_link_candidates":
{ Args: { "p_product_id": string; "p_limit"?: number }; Returns: Json[]
                           },
"admin_link_products":
{ Args: { "p_product_id": string; "p_related_id": string; "p_kind": string; "p_remove"?: boolean }; Returns: undefined
                           },
"admin_supplier_scorecard":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"admin_reorder_suggestions":
{ Args: { "p_store_id": string; "p_budget"?: number; "p_cover_days"?: number; "p_safety_days"?: number }; Returns: Json[]
                           },
"admin_set_claim_status":
{ Args: { "p_id": string; "p_status": string; "p_credited_amount"?: number; "p_reference"?: string }; Returns: undefined
                           },
"admin_receive_purchase_order":
{ Args: { "p_id": string; "p_lines": Json; "p_bill_reference"?: string; "p_note"?: string }; Returns: Json
                           },
"admin_set_purchase_order_status":
{ Args: { "p_id": string; "p_status": string }; Returns: undefined
                           },
"admin_save_purchase_order":
{ Args: { "p_id"?: string; "p_supplier_id": string; "p_store_id": string; "p_lines": Json; "p_expected_at"?: string; "p_notes"?: string }; Returns: string
                           },
"set_item_bin":
{ Args: { "p_store_id": string; "p_product_id": string; "p_bin": string }; Returns: undefined
                           },
"stock_check_priorities":
{ Args: { "p_store_id": string; "p_limit"?: number }; Returns: { product_id: string; item_code: string; name: string; unit_label: string; bin: string; quantity: number; score: number; cant_find: number; corrections: number; moves_7d: number; days_since_count: number; expiring: number }[]
                           },
"resolve_pick_failures":
{ Args: { "p_store_id": string; "p_product_id": string; "p_resolution"?: string }; Returns: number
                           },
"report_pick_failure":
{ Args: { "p_order_item_id": string; "p_note"?: string }; Returns: string
                           },
"admin_batch_trace":
{ Args: { "p_batch_id": string }; Returns: Json
                           },
"admin_set_batch_status":
{ Args: { "p_batch_id": string; "p_action": string; "p_reason"?: string }; Returns: Json
                           },
"admin_unmet_demand":
{ Args: { "p_days"?: number; "p_store_id"?: string }; Returns: Json
                           },
"log_events":
{ Args: { "p_session": string; "p_app": string; "p_events": Json }; Returns: number
                           },
"admin_settings_set":
{ Args: { "p_settings": Json }; Returns: Json
                           },
"admin_settings_get":
{ Args: never; Returns: Json
                           },
"partner_move_item":
{ Args: { "p_category_id": string,"p_product_id": string }; Returns: undefined
                           },
"partner_delete_category":
{ Args: { "p_category_id": string,"p_store_id": string }; Returns: undefined
                           },
"partner_add_category":
{ Args: { "p_name": string,"p_parent_id"?: string,"p_store_id": string }; Returns: string
                           },
"partner_set_category":
{ Args: { "p_category_id": string,"p_hidden"?: boolean,"p_name"?: string,"p_sort_order"?: number,"p_store_id": string }; Returns: undefined
                           },
"store_categories":
{ Args: { "p_store_id"?: string,"p_all"?: boolean }; Returns: { "id": string,"parent_id": string | null,"name": string,"slug": string,"image_url": string | null,"sort_order": number,"icon": string | null,"description": string | null,"own": boolean,"hidden": boolean,"ration_name": string | null }[]
                           },
"can_edit_listing":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"partner_clear_listing":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"partner_dashboard":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"partner_add_staff":
{ Args: { "p_actor": string,"p_name": string,"p_phone": string,"p_store_id": string }; Returns: string
                           },
"partner_remove_member":
{ Args: { "p_store_id": string,"p_user_id": string }; Returns: undefined
                           },
"partner_update_shop":
{ Args: { "p_settings": Json,"p_store_id": string }; Returns: undefined
                           },
"partner_import_listing":
{ Args: { "p_rows": Json,"p_store_id": string }; Returns: Json
                           },
"partner_bulk_update":
{ Args: { "p_action": string,"p_product_ids": string[],"p_store_id": string,"p_value"?: number }; Returns: Json
                           },
"partner_fill_catalogue":
{ Args: { "p_store_id": string }; Returns: number
                           },
"admin_set_auto_deliveries":
{ Args: { "p_on": boolean }; Returns: boolean
                           },
"partner_remove_delivery_partner":
{ Args: { "p_store_id": string,"p_user_id": string }; Returns: undefined
                           },
"admin_hide_shop_item":
{ Args: { "p_hidden": boolean,"p_product_id": string }; Returns: undefined
                           },
"partner_update_item":
{ Args: { "p_active"?: boolean,"p_description"?: string,"p_mrp": number,"p_name": string,"p_price": number,"p_product_id": string,"p_tax_rate"?: number,"p_unit_label": string }; Returns: undefined
                           },
"partner_add_item":
{ Args: { "p_category_id": string,"p_description"?: string,"p_hsn_code"?: string,"p_is_veg"?: boolean,"p_mrp": number,"p_name": string,"p_price": number,"p_quantity"?: number,"p_store_id": string,"p_tax_rate"?: number,"p_unit_label": string }; Returns: string
                           },
"support_go_offline":
{ Args: never; Returns: undefined
                           },
"support_heartbeat":
{ Args: never; Returns: Json
                           },
"orders_holding_stock":
{ Args: { "p_product_id": string,"p_store_id": string }; Returns: {
              "order_id": string,"order_number": string,"quantity": number,"status": Database["public"]['Enums']["order_status"]
            }[]
                           },
"support_stock_change":
{ Args: { "p_force"?: boolean,"p_kind": string,"p_note"?: string,"p_product_id": string,"p_quantity": number,"p_reference"?: string,"p_ticket_id": string,"p_to_store"?: string,"p_unit_cost"?: number }; Returns: number
                           },
"create_store_ticket":
{ Args: { "p_attachments"?: (string)[],"p_body": string,"p_category": string,"p_store_id": string }; Returns: string
                           },
            "available_slots":
{ Args: { "p_store_id": string }; Returns: {
              "remaining": number,"slot_end": string,"slot_start": string
            }[]
                           },
"join_waitlist":
{ Args: { "p_channel": string,"p_lat"?: number,"p_lng"?: number,"p_pincode"?: string }; Returns: undefined
                           },
"section_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "channel": string,"closed_message": string,"has_access": boolean,"invite_only": boolean,"is_enabled": boolean,"name": string,"on_waitlist": boolean,"tagline": string
            }[]
                           },
"serving_locations":
{ Args: { "p_lat": number,"p_lng": number }; Returns: {
              "channel": string,"closes_at": string,"code": string,"delivery_fee": number,"distance_m": number,"free_delivery_above": number,"id": string,"is_open": boolean,"kind": string,"min_order_amount": number,"name": string,"opens_at": string,"promised_minutes": number
            }[]
                           },
"staff_count_stock":
{ Args: { "p_counted": number,"p_force"?: boolean,"p_note"?: string,"p_product_id": string,"p_store_id": string }; Returns: number
                           },
"staff_record_stock":
{ Args: { "p_store_id": string; "p_product_id": string; "p_kind": string; "p_quantity": number; "p_note"?: string; "p_reference"?: string; "p_unit_cost"?: number; "p_force"?: boolean; "p_batch_code"?: string; "p_expiry"?: string }; Returns: number
                           },
"staff_transfer_stock":
{ Args: { "p_from_store": string,"p_note"?: string,"p_product_id": string,"p_quantity": number,"p_to_store": string }; Returns: string
                           },
"admin_add_store_member":
{ Args: { "p_phone": string,"p_role"?: string,"p_store_id": string }; Returns: string
                           },
"b2b_retailers":
{ Args: { "p_lat": number,"p_lng": number }; Returns: {
              "address": string,"code": string,"confirm_minutes": number,"delivery_fee": number,"delivery_mode": string,"distance_m": number,"free_delivery_above": number,"id": string,"is_open": boolean,"min_order_amount": number,"name": string,"order_mode": string
            }[]
                           },
"bill_photo_request":
{ Args: { "p_bill_path"?: string,"p_items"?: Json,"p_note"?: string,"p_request_id": string,"p_total"?: number }; Returns: string
                           },
"cancel_photo_request":
{ Args: { "p_request_id": string }; Returns: undefined
                           },
"cash_reconciliation":
{ Args: { "p_day"?: string,"p_store_id"?: string }; Returns: {
              "cash_collected": number,"cash_due": number,"cash_handed_over": number,"orders": number,"rider_id": string,"rider_name": string,"rider_phone": string,"upi_collected": number
            }[]
                           },
"create_photo_request":
{ Args: { "p_address_id": string,"p_note"?: string,"p_paths": (string)[],"p_payment_method"?: Database["public"]['Enums']["payment_method"],"p_slot_start"?: string,"p_store_id": string }; Returns: string
                           },
"partner_advance_order":
{ Args: { "p_collected_via"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"partner_order_contact":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"partner_reject_order":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: undefined
                           },
"partner_review_order":
{ Args: { "p_note"?: string,"p_order_id": string,"p_reductions"?: Json,"p_substitutes"?: Json }; Returns: Database["public"]['Enums']["order_status"]
                           },
"partner_set_listing":
{ Args: { "p_listed"?: boolean,"p_price"?: number,"p_product_id": string,"p_quantity": number,"p_store_id": string }; Returns: undefined
                           },
"respond_to_proposal":
{ Args: { "p_accept": boolean,"p_order_id": string,"p_payment_method"?: Database["public"]['Enums']["payment_method"] }; Returns: Database["public"]['Enums']["order_status"]
                           },
"rider_complete_delivery":
{ Args: { "p_collected_via"?: string,"p_note"?: string,"p_order_id": string }; Returns: undefined
                           },
"staff_record_handover":
{ Args: { "p_amount": number,"p_note"?: string,"p_rider_id": string,"p_store_id": string }; Returns: string
                           },
"create_support_ticket":
{ Args: { "p_attachments"?: (string)[],"p_body": string,"p_category": string,"p_items"?: Json,"p_order_id": string,"p_refund_preference"?: string }; Returns: string
                           },
"support_customer_reply":
{ Args: { "p_attachments"?: (string)[],"p_body": string,"p_ticket_id": string }; Returns: undefined
                           },
"support_customer_summary":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"support_decide_approval":
{ Args: { "p_amount"?: number,"p_approval_id": string,"p_approve": boolean,"p_note"?: string }; Returns: undefined
                           },
"support_link_duplicate":
{ Args: { "p_original": string,"p_ticket_id": string }; Returns: undefined
                           },
"support_log_ticket":
{ Args: { "p_body": string,"p_category": string,"p_order_number": string,"p_phone": string,"p_refund_preference"?: string,"p_source": string }; Returns: string
                           },
"support_rate":
{ Args: { "p_note"?: string,"p_rating": number,"p_ticket_id": string }; Returns: undefined
                           },
"support_refund":
{ Args: { "p_amount": number,"p_destination": string,"p_items"?: Json,"p_note"?: string,"p_off_policy"?: boolean,"p_reference"?: string,"p_ticket_id": string }; Returns: Json
                           },
"support_reply":
{ Args: { "p_attachments"?: (string)[],"p_body": string,"p_internal"?: boolean,"p_ticket_id": string }; Returns: undefined
                           },
"support_update_ticket":
{ Args: { "p_assignee"?: string,"p_category"?: string,"p_priority"?: string,"p_status"?: string,"p_ticket_id": string,"p_unassign"?: boolean }; Returns: undefined
                           },
"advance_order":
{ Args: { "p_actor": string,"p_note"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"append_order_event":
{ Args: { "p_actor"?: string,"p_note"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"apply_referral_code":
{ Args: { "p_code": string }; Returns: boolean
                           },
"assign_waiting_orders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"attach_provider_order":
{ Args: { "p_order_id": string,"p_provider_order_id": string }; Returns: undefined
                           },
"auto_assign_rider":
{ Args: { "p_order_id": string }; Returns: string
                           },
"cancel_order":
{ Args: { "p_actor": string,"p_by_customer": boolean,"p_order_id": string,"p_reason": string }; Returns: Json
                           },
"company_details":
{ Args: { "p_brand"?: string }; Returns: Json
                           },
"confirm_payment":
{ Args: { "p_method"?: Database["public"]['Enums']["payment_method"],"p_order_id": string,"p_provider_order_id": string,"p_amount"?: number,"p_provider_payment_id": string,"p_raw"?: Json }; Returns: Database["public"]['Enums']["order_status"]
                           },
"current_role":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["user_role"]
                           },
"find_serving_store":
{ Args: { "lat": number,"lng": number }; Returns: {
              "address": string,
"assign_radius_m": number,
"auto_assign_riders": boolean,
"closes_at": string,
"code": string,
"created_at": string,
"delivery_fee": number,
"free_delivery_above": number,
"id": string,
"is_open": boolean,
"lat": number,
"lng": number,
"location": unknown,
"min_order_amount": number,
"name": string,
"opens_at": string,
"promised_minutes": number,
"service_area": unknown,
"service_radius_m": number
            }
                          SetofOptions: {
        from: "*"
        to: "stores"
        isOneToOne: true
        isSetofReturn: false
      } },
"immutable_array_to_text":
{ Args: { "arr": (string)[] }; Returns: string
                           },
"default_brand_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_owner":
{ Args: { "p_uid"?: string }; Returns: boolean
                           },
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"place_order":
{ Args: { "p_address_id": string,"p_coupon_code"?: string,"p_customer_note"?: string,"p_expected_total"?: number,"p_items": Json,"p_slot_start"?: string,"p_payment_method": Database["public"]['Enums']["payment_method"],"p_store_id": string,"p_tip"?: number,"p_user_id": string }; Returns: Json
                           },
"rider_advance_order":
{ Args: { "p_note"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"rider_busy_statuses":
{ Args: Record<PropertyKey, never>; Returns: (Database["public"]['Enums']["order_status"])[]
                           },
"rider_claim_order":
{ Args: { "p_order_id": string }; Returns: undefined
                           },
"rider_decline_order":
{ Args: { "p_order_id": string,"p_reason"?: string }; Returns: undefined
                           },
"rider_set_online":
{ Args: { "p_lat"?: number,"p_lng"?: number,"p_online": boolean }; Returns: undefined
                           },
"rider_summary":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"rider_update_location":
{ Args: { "p_heading"?: number,"p_lat": number,"p_lng": number }; Returns: undefined
                           },
"search_products":
{ Args: { "p_limit"?: number,"p_query": string,"p_store_id": string }; Returns: {
              "available": number,"brand_name": string,"category_id": string,"description": string,"id": string,"images": (string)[],"is_veg": boolean,"mrp": number,"name": string,"orderable": boolean,"price": number,"rank": number,"slug": string,"unit_label": string
            }[]
                           },
"serving_store":
{ Args: { "lat": number,"lng": number }; Returns: {
              "closes_at": string,"code": string,"delivery_fee": number,"distance_m": number,"free_delivery_above": number,"id": string,"is_open": boolean,"min_order_amount": number,"name": string,"opens_at": string,"promised_minutes": number
            }[]
                           },
"set_notify_config":
{ Args: { "p_functions_url": string,"p_service_role_key": string }; Returns: undefined
                           },
"staff_advance_order":
{ Args: { "p_note"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"staff_assign_rider":
{ Args: { "p_order_id": string,"p_rider_id"?: string }; Returns: undefined
                           },
"staff_cancel_order":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: Json
                           },
"staff_dashboard":
{ Args: { "p_store_id"?: string }; Returns: Json
                           },
"staff_import_products":
{ Args: { "p_rows": Json,"p_store_id"?: string }; Returns: Json
                           },
"staff_set_role":
{ Args: { "p_role": Database["public"]['Enums']["user_role"],"p_user_id": string }; Returns: undefined
                           },
"staff_set_stock":
{ Args: { "p_price_override"?: number,"p_product_id": string,"p_quantity": number,"p_store_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "address_label": "home"|"work"|"other","order_status": "pending_payment"|"awaiting_confirmation"|"awaiting_customer"|"placed"|"accepted"|"packing"|"ready"|"picked_up"|"out_for_delivery"|"delivered"|"cancelled"|"refunded","payment_method": "upi"|"card"|"netbanking"|"wallet"|"cod"|"ration_wallet","payment_status": "created"|"authorized"|"captured"|"failed"|"refunded"|"partially_refunded","user_role": "customer"|"rider"|"store_staff"|"admin"|"partner"|"support"|"accountant"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "address_label": ["home", "work", "other"],"order_status": ["pending_payment", "awaiting_confirmation", "awaiting_customer", "placed", "accepted", "packing", "ready", "picked_up", "out_for_delivery", "delivered", "cancelled", "refunded"],"payment_method": ["upi", "card", "netbanking", "wallet", "cod", "ration_wallet"],"payment_status": ["created", "authorized", "captured", "failed", "refunded", "partially_refunded"],"user_role": ["customer", "rider", "store_staff", "admin", "partner", "support", "accountant"]
          }
        }
} as const
