
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "account_deletion_settings": {
                  Row: {
                    "grace_days": number,"id": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "grace_days"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "grace_days"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "account_deletion_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"account_deletions": {
                  Row: {
                    "cancelled_at": string | null,"cancelled_by": string | null,"done_at": string | null,"done_by": string | null,"erase_after": string | null,"id": string,"kind": string,"phone_hash": string | null,"reason": string | null,"requested_at": string,"requested_by": string | null,"source": string,"status": string,"summary": Json | null,"user_id": string,"waiting_for": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"cancelled_by"?: string | null,"done_at"?: string | null,"done_by"?: string | null,"erase_after"?: string | null,"id"?: string,"kind": string,"phone_hash"?: string | null,"reason"?: string | null,"requested_at"?: string,"requested_by"?: string | null,"source": string,"status"?: string,"summary"?: Json | null,"user_id": string,"waiting_for"?: string | null
                  }
                  Update: {
                    "cancelled_at"?: string | null,"cancelled_by"?: string | null,"done_at"?: string | null,"done_by"?: string | null,"erase_after"?: string | null,"id"?: string,"kind"?: string,"phone_hash"?: string | null,"reason"?: string | null,"requested_at"?: string,"requested_by"?: string | null,"source"?: string,"status"?: string,"summary"?: Json | null,"user_id"?: string,"waiting_for"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "account_deletions_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "account_deletions_done_by_fkey"
      columns: ["done_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "account_deletions_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "account_deletions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"account_messages_settings": {
                  Row: {
                    "id": boolean,"keep_days": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"keep_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"keep_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "account_messages_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"addresses": {
                  Row: {
                    "city": string,"created_at": string,"delivery_note": string | null,"delivery_tiles": (string)[],"floor": number | null,"for_name": string | null,"id": string,"is_default": boolean,"kind": string,"label": Database["public"]['Enums']["address_label"],"landmark": string | null,"lat": number,"lift": boolean | null,"line1": string,"line2": string | null,"lng": number,"location": unknown,"location_request_id": string | null,"pincode": string,"recipient_name": string | null,"recipient_phone": string | null,"saved": boolean,"state": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "city": string,"created_at"?: string,"delivery_note"?: string | null,"delivery_tiles"?: (string)[],"floor"?: number | null,"for_name"?: string | null,"id"?: string,"is_default"?: boolean,"kind"?: string,"label"?: Database["public"]['Enums']["address_label"],"landmark"?: string | null,"lat": number,"lift"?: boolean | null,"line1": string,"line2"?: string | null,"lng": number,"location"?: unknown,"location_request_id"?: string | null,"pincode": string,"recipient_name"?: string | null,"recipient_phone"?: string | null,"saved"?: boolean,"state": string,"user_id": string
                  }
                  Update: {
                    "city"?: string,"created_at"?: string,"delivery_note"?: string | null,"delivery_tiles"?: (string)[],"floor"?: number | null,"for_name"?: string | null,"id"?: string,"is_default"?: boolean,"kind"?: string,"label"?: Database["public"]['Enums']["address_label"],"landmark"?: string | null,"lat"?: number,"lift"?: boolean | null,"line1"?: string,"line2"?: string | null,"lng"?: number,"location"?: unknown,"location_request_id"?: string | null,"pincode"?: string,"recipient_name"?: string | null,"recipient_phone"?: string | null,"saved"?: boolean,"state"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "addresses_location_request_id_fkey"
      columns: ["location_request_id"]
isOneToOne: false
      referencedRelation: "location_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "addresses_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "admin_auto_work_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"admin_settings": {
                  Row: {
                    "id": boolean,"settings": NonNullable<Json>,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"settings"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"settings"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "admin_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"admin_settings_log": {
                  Row: {
                    "admin_id": string | null,"after": Json | null,"at": string,"before": Json | null,"id": number,"setting": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_id"?: string | null,"after"?: Json | null,"at"?: string,"before"?: Json | null,"id"?: never,"setting": string
                  }
                  Update: {
                    "admin_id"?: string | null,"after"?: Json | null,"at"?: string,"before"?: Json | null,"id"?: never,"setting"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "admin_settings_log_admin_id_fkey"
      columns: ["admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_features": {
                  Row: {
                    "daily_allowance": number | null,"fallback": string,"gemini_model": string,"keep_for_training": boolean,"key": string,"last_reviewed": string | null,"local_model": string,"mode": string,"model": string | null,"monthly_budget_usd": number,"name": string,"notes": string | null,"owner": string | null,"purpose": string,"route": (string)[],"success_measure": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "daily_allowance"?: number | null,"fallback": string,"gemini_model"?: string,"keep_for_training"?: boolean,"key": string,"last_reviewed"?: string | null,"local_model"?: string,"mode"?: string,"model"?: string | null,"monthly_budget_usd"?: number,"name": string,"notes"?: string | null,"owner"?: string | null,"purpose": string,"route"?: (string)[],"success_measure": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "daily_allowance"?: number | null,"fallback"?: string,"gemini_model"?: string,"keep_for_training"?: boolean,"key"?: string,"last_reviewed"?: string | null,"local_model"?: string,"mode"?: string,"model"?: string | null,"monthly_budget_usd"?: number,"name"?: string,"notes"?: string | null,"owner"?: string | null,"purpose"?: string,"route"?: (string)[],"success_measure"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_features_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_recommendations": {
                  Row: {
                    "applied": Json | null,"applied_at": string | null,"attempts": NonNullable<Json>,"cost_usd": number | null,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"error": string | null,"feature": string,"final_output": Json | null,"id": string,"input_summary": Json | null,"input_tokens": number | null,"latency_ms": number | null,"model": string | null,"output": Json | null,"output_tokens": number | null,"provider": string | null,"requested_by": string | null,"service_version": string | null,"status": string,"subject_id": string | null,"subject_type": string | null,"text_deleted_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "applied"?: Json | null,"applied_at"?: string | null,"attempts"?: NonNullable<Json>,"cost_usd"?: number | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"error"?: string | null,"feature": string,"final_output"?: Json | null,"id"?: string,"input_summary"?: Json | null,"input_tokens"?: number | null,"latency_ms"?: number | null,"model"?: string | null,"output"?: Json | null,"output_tokens"?: number | null,"provider"?: string | null,"requested_by"?: string | null,"service_version"?: string | null,"status"?: string,"subject_id"?: string | null,"subject_type"?: string | null,"text_deleted_at"?: string | null
                  }
                  Update: {
                    "applied"?: Json | null,"applied_at"?: string | null,"attempts"?: NonNullable<Json>,"cost_usd"?: number | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"error"?: string | null,"feature"?: string,"final_output"?: Json | null,"id"?: string,"input_summary"?: Json | null,"input_tokens"?: number | null,"latency_ms"?: number | null,"model"?: string | null,"output"?: Json | null,"output_tokens"?: number | null,"provider"?: string | null,"requested_by"?: string | null,"service_version"?: string | null,"status"?: string,"subject_id"?: string | null,"subject_type"?: string | null,"text_deleted_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_recommendations_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_recommendations_feature_fkey"
      columns: ["feature"]
isOneToOne: false
      referencedRelation: "ai_features"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "ai_recommendations_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_reports": {
                  Row: {
                    "answer": string,"asked": string | null,"created_at": string,"feature": string,"handled_at": string | null,"handled_by": string | null,"id": string,"note": string | null,"reason": string,"recommendation_id": string | null,"reporter_id": string | null,"staff_note": string | null,"status": string,"surface": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer": string,"asked"?: string | null,"created_at"?: string,"feature": string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"note"?: string | null,"reason": string,"recommendation_id"?: string | null,"reporter_id"?: string | null,"staff_note"?: string | null,"status"?: string,"surface": string
                  }
                  Update: {
                    "answer"?: string,"asked"?: string | null,"created_at"?: string,"feature"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"note"?: string | null,"reason"?: string,"recommendation_id"?: string | null,"reporter_id"?: string | null,"staff_note"?: string | null,"status"?: string,"surface"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_reports_feature_fkey"
      columns: ["feature"]
isOneToOne: false
      referencedRelation: "ai_features"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "ai_reports_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_reports_recommendation_id_fkey"
      columns: ["recommendation_id"]
isOneToOne: false
      referencedRelation: "ai_recommendations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_reports_reporter_id_fkey"
      columns: ["reporter_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_waiting_settings": {
                  Row: {
                    "expire_days": number,"id": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "expire_days"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "expire_days"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_waiting_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"analytics_alert_reviews": {
                  Row: {
                    "alert_key": string,"note": string | null,"reviewed_at": string,"reviewed_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alert_key": string,"note"?: string | null,"reviewed_at"?: string,"reviewed_by": string
                  }
                  Update: {
                    "alert_key"?: string,"note"?: string | null,"reviewed_at"?: string,"reviewed_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "analytics_alert_reviews_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"analytics_alert_settings": {
                  Row: {
                    "baseline_days": number,"demand_min_units": number,"demand_ratio": number,"failed_min": number,"failed_ratio": number,"id": boolean,"recent_days": number,"refund_min_claims": number,"refund_min_rate": number,"refund_ratio": number,"refund_window_days": number,"stock_lost_min_value": number,"stock_lost_ratio": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "baseline_days"?: number,"demand_min_units"?: number,"demand_ratio"?: number,"failed_min"?: number,"failed_ratio"?: number,"id"?: boolean,"recent_days"?: number,"refund_min_claims"?: number,"refund_min_rate"?: number,"refund_ratio"?: number,"refund_window_days"?: number,"stock_lost_min_value"?: number,"stock_lost_ratio"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "baseline_days"?: number,"demand_min_units"?: number,"demand_ratio"?: number,"failed_min"?: number,"failed_ratio"?: number,"id"?: boolean,"recent_days"?: number,"refund_min_claims"?: number,"refund_min_rate"?: number,"refund_ratio"?: number,"refund_window_days"?: number,"stock_lost_min_value"?: number,"stock_lost_ratio"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "analytics_alert_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"analytics_events": {
                  Row: {
                    "app": string,"available": number | null,"created_at": string,"event": string,"id": number,"payload": Json | null,"product_id": string | null,"quantity": number | null,"query": string | null,"results": number | null,"section": string | null,"session_id": string,"store_id": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"available"?: number | null,"created_at"?: string,"event": string,"id"?: never,"payload"?: Json | null,"product_id"?: string | null,"quantity"?: number | null,"query"?: string | null,"results"?: number | null,"section"?: string | null,"session_id": string,"store_id"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "app"?: string,"available"?: number | null,"created_at"?: string,"event"?: string,"id"?: never,"payload"?: Json | null,"product_id"?: string | null,"quantity"?: number | null,"query"?: string | null,"results"?: number | null,"section"?: string | null,"session_id"?: string,"store_id"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"app_download_settings": {
                  Row: {
                    "id": boolean,"is_on": boolean,"link": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"is_on"?: boolean,"link"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"is_on"?: boolean,"link"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_download_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                },"area_waitlist": {
                  Row: {
                    "area": string | null,"consent_at": string,"created_at": string,"id": string,"lat": number,"lng": number,"notified_at": string | null,"notified_by": string | null,"notified_store_id": string | null,"pincode": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area"?: string | null,"consent_at"?: string,"created_at"?: string,"id"?: string,"lat": number,"lng": number,"notified_at"?: string | null,"notified_by"?: string | null,"notified_store_id"?: string | null,"pincode"?: string | null,"user_id": string
                  }
                  Update: {
                    "area"?: string | null,"consent_at"?: string,"created_at"?: string,"id"?: string,"lat"?: number,"lng"?: number,"notified_at"?: string | null,"notified_by"?: string | null,"notified_store_id"?: string | null,"pincode"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "area_waitlist_notified_by_fkey"
      columns: ["notified_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "area_waitlist_notified_store_id_fkey"
      columns: ["notified_store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "area_waitlist_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_auto_price_items": {
                  Row: {
                    "basis": string | null,"cap": string | null,"changed_at": string | null,"checked_at": string,"commodity": string,"formula_price": number | null,"group_key": string | null,"outcome": string | null,"place": string | null,"product_id": string,"rule_price": number | null,"source": string | null,"source_date": string | null,"source_price": number | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "basis"?: string | null,"cap"?: string | null,"changed_at"?: string | null,"checked_at"?: string,"commodity": string,"formula_price"?: number | null,"group_key"?: string | null,"outcome"?: string | null,"place"?: string | null,"product_id": string,"rule_price"?: number | null,"source"?: string | null,"source_date"?: string | null,"source_price"?: number | null,"store_id": string
                  }
                  Update: {
                    "basis"?: string | null,"cap"?: string | null,"changed_at"?: string | null,"checked_at"?: string,"commodity"?: string,"formula_price"?: number | null,"group_key"?: string | null,"outcome"?: string | null,"place"?: string | null,"product_id"?: string,"rule_price"?: number | null,"source"?: string | null,"source_date"?: string | null,"source_price"?: number | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_auto_price_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "b2b_auto_price_items_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_auto_price_settings": {
                  Row: {
                    "at_hour": number,"enabled": boolean,"every_hours": number,"hold_move_pct": number,"id": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "at_hour"?: number,"enabled"?: boolean,"every_hours"?: number,"hold_move_pct"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "at_hour"?: number,"enabled"?: boolean,"every_hours"?: number,"hold_move_pct"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_auto_price_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_business_patterns": {
                  Row: {
                    "first_order_at": string | null,"last_order_at": string | null,"learned_at": string,"month_start": boolean,"order_days": (number)[],"orders": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "first_order_at"?: string | null,"last_order_at"?: string | null,"learned_at"?: string,"month_start"?: boolean,"order_days"?: (number)[],"orders"?: number,"user_id": string
                  }
                  Update: {
                    "first_order_at"?: string | null,"last_order_at"?: string | null,"learned_at"?: string,"month_start"?: boolean,"order_days"?: (number)[],"orders"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_business_patterns_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_home_settings": {
                  Row: {
                    "bulk_line": string,"bulk_min_g": number,"festival_banner": string,"festival_line": string,"festival_title": string,"id": boolean,"popular_min_orders": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bulk_line"?: string,"bulk_min_g"?: number,"festival_banner"?: string,"festival_line"?: string,"festival_title"?: string,"id"?: boolean,"popular_min_orders"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "bulk_line"?: string,"bulk_min_g"?: number,"festival_banner"?: string,"festival_line"?: string,"festival_title"?: string,"id"?: boolean,"popular_min_orders"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_home_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_item_patterns": {
                  Row: {
                    "buys": number,"due_at": string | null,"group_key": string | null,"item_key": string,"last_bought_at": string,"last_quantity": number,"learned_at": string,"product_id": string | null,"source": string,"status": string,"stops_at": string | null,"user_id": string,"usual_gap_days": number | null,"window_opens_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "buys": number,"due_at"?: string | null,"group_key"?: string | null,"item_key": string,"last_bought_at": string,"last_quantity": number,"learned_at"?: string,"product_id"?: string | null,"source": string,"status": string,"stops_at"?: string | null,"user_id": string,"usual_gap_days"?: number | null,"window_opens_at"?: string | null
                  }
                  Update: {
                    "buys"?: number,"due_at"?: string | null,"group_key"?: string | null,"item_key"?: string,"last_bought_at"?: string,"last_quantity"?: number,"learned_at"?: string,"product_id"?: string | null,"source"?: string,"status"?: string,"stops_at"?: string | null,"user_id"?: string,"usual_gap_days"?: number | null,"window_opens_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_item_patterns_group_key_fkey"
      columns: ["group_key"]
isOneToOne: false
      referencedRelation: "notify_item_groups"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "b2b_item_patterns_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "b2b_item_patterns_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_price_groups": {
                  Row: {
                    "commodities": (string)[],"key": string,"margin_pct": number,"name": string,"round_to": number,"sort_order": number,"source": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "commodities"?: (string)[],"key": string,"margin_pct"?: number,"name": string,"round_to"?: number,"sort_order"?: number,"source": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "commodities"?: (string)[],"key"?: string,"margin_pct"?: number,"name"?: string,"round_to"?: number,"sort_order"?: number,"source"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_price_groups_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_price_holds": {
                  Row: {
                    "basis": string,"cap": string | null,"commodity": string,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decided_price": number | null,"group_key": string | null,"id": number,"move_pct": number,"note": string | null,"place": string | null,"price_before": number,"product_id": string,"proposed_price": number,"reason": string,"run_id": number | null,"source": string,"source_date": string,"source_price": number,"status": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "basis": string,"cap"?: string | null,"commodity": string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_price"?: number | null,"group_key"?: string | null,"id"?: number,"move_pct": number,"note"?: string | null,"place"?: string | null,"price_before": number,"product_id": string,"proposed_price": number,"reason": string,"run_id"?: number | null,"source": string,"source_date": string,"source_price": number,"status"?: string,"store_id": string
                  }
                  Update: {
                    "basis"?: string,"cap"?: string | null,"commodity"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_price"?: number | null,"group_key"?: string | null,"id"?: number,"move_pct"?: number,"note"?: string | null,"place"?: string | null,"price_before"?: number,"product_id"?: string,"proposed_price"?: number,"reason"?: string,"run_id"?: number | null,"source"?: string,"source_date"?: string,"source_price"?: number,"status"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_price_holds_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "b2b_price_holds_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "b2b_price_holds_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "b2b_price_runs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "b2b_price_holds_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_price_runs": {
                  Row: {
                    "asked_at": string,"asked_by": string | null,"capped": number,"changed": number,"finished_at": string | null,"held": number,"id": number,"key_present": boolean | null,"no_source": number,"not_updated": number,"quotes": number,"rule_on": boolean | null,"same": number,"sources": NonNullable<Json>,"trigger": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asked_at"?: string,"asked_by"?: string | null,"capped"?: number,"changed"?: number,"finished_at"?: string | null,"held"?: number,"id"?: number,"key_present"?: boolean | null,"no_source"?: number,"not_updated"?: number,"quotes"?: number,"rule_on"?: boolean | null,"same"?: number,"sources"?: NonNullable<Json>,"trigger": string
                  }
                  Update: {
                    "asked_at"?: string,"asked_by"?: string | null,"capped"?: number,"changed"?: number,"finished_at"?: string | null,"held"?: number,"id"?: number,"key_present"?: boolean | null,"no_source"?: number,"not_updated"?: number,"quotes"?: number,"rule_on"?: boolean | null,"same"?: number,"sources"?: NonNullable<Json>,"trigger"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_price_runs_asked_by_fkey"
      columns: ["asked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_settings": {
                  Row: {
                    "cutoff": string,"days_ahead": number,"id": boolean,"lead_minutes": number,"message_at": string,"rider_before_min": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cutoff"?: string,"days_ahead"?: number,"id"?: boolean,"lead_minutes"?: number,"message_at"?: string,"rider_before_min"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cutoff"?: string,"days_ahead"?: number,"id"?: boolean,"lead_minutes"?: number,"message_at"?: string,"rider_before_min"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"b2b_type_profiles": {
                  Row: {
                    "bulk_title": string,"business_type": string,"chips": NonNullable<Json>,"hero_line": string | null,"hero_link": string,"hero_tiles": NonNullable<Json>,"hero_title": string,"hints": (string)[],"items": NonNullable<Json>,"label": string,"noun": string,"sort_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bulk_title": string,"business_type": string,"chips"?: NonNullable<Json>,"hero_line"?: string | null,"hero_link"?: string,"hero_tiles"?: NonNullable<Json>,"hero_title": string,"hints"?: (string)[],"items"?: NonNullable<Json>,"label": string,"noun": string,"sort_order": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "bulk_title"?: string,"business_type"?: string,"chips"?: NonNullable<Json>,"hero_line"?: string | null,"hero_link"?: string,"hero_tiles"?: NonNullable<Json>,"hero_title"?: string,"hints"?: (string)[],"items"?: NonNullable<Json>,"label"?: string,"noun"?: string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "b2b_type_profiles_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"backup_runs": {
                  Row: {
                    "copied_at": string | null,"copied_to": string | null,"expect_copy": boolean,"made_at": string,"name": string,"size_bytes": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "copied_at"?: string | null,"copied_to"?: string | null,"expect_copy"?: boolean,"made_at"?: string,"name": string,"size_bytes"?: number | null
                  }
                  Update: {
                    "copied_at"?: string | null,"copied_to"?: string | null,"expect_copy"?: boolean,"made_at"?: string,"name"?: string,"size_bytes"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"bag_purchases": {
                  Row: {
                    "amount": number,"bags": number,"bought_on": string,"id": string,"note": string | null,"recorded_at": string,"recorded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"bags": number,"bought_on": string,"id"?: string,"note"?: string | null,"recorded_at"?: string,"recorded_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"bags"?: number,"bought_on"?: string,"id"?: string,"note"?: string | null,"recorded_at"?: string,"recorded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "bag_purchases_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"banned_goods_hidden": {
                  Row: {
                    "hidden_at": string,"kind": string,"product_id": string,"was_active": boolean,"word": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hidden_at"?: string,"kind": string,"product_id": string,"was_active"?: boolean,"word": string
                  }
                  Update: {
                    "hidden_at"?: string,"kind"?: string,"product_id"?: string,"was_active"?: boolean,"word"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "banned_goods_hidden_product_id_fkey"
      columns: ["product_id"]
isOneToOne: true
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"banned_goods_log": {
                  Row: {
                    "action": string,"admin_id": string | null,"at": string,"id": number,"kind": string | null,"product_id": string | null,"product_name": string,"reason": string | null,"word": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"admin_id"?: string | null,"at"?: string,"id"?: never,"kind"?: string | null,"product_id"?: string | null,"product_name": string,"reason"?: string | null,"word"?: string | null
                  }
                  Update: {
                    "action"?: string,"admin_id"?: string | null,"at"?: string,"id"?: never,"kind"?: string | null,"product_id"?: string | null,"product_name"?: string,"reason"?: string | null,"word"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "banned_goods_log_admin_id_fkey"
      columns: ["admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "banned_goods_log_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"banned_goods_marks": {
                  Row: {
                    "kind": string,"marked_at": string,"marked_by": string | null,"product_id": string,"reason": string,"words": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "kind": string,"marked_at"?: string,"marked_by"?: string | null,"product_id": string,"reason": string,"words"?: (string)[]
                  }
                  Update: {
                    "kind"?: string,"marked_at"?: string,"marked_by"?: string | null,"product_id"?: string,"reason"?: string,"words"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "banned_goods_marks_marked_by_fkey"
      columns: ["marked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "banned_goods_marks_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"banned_goods_words": {
                  Row: {
                    "added_at": string,"added_by": string | null,"kind": string,"word": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"kind": string,"word": string
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"kind"?: string,"word"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "banned_goods_words_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"banners": {
                  Row: {
                    "ends_at": string | null,"id": string,"image_url": string,"inactive_days": number | null,"is_active": boolean,"new_customers": boolean,"pincodes": (string)[],"sections": (string)[],"sort_order": number,"starts_at": string | null,"store_ids": (string)[],"target_id": string | null,"target_type": string | null,"title": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ends_at"?: string | null,"id"?: string,"image_url": string,"inactive_days"?: number | null,"is_active"?: boolean,"new_customers"?: boolean,"pincodes"?: (string)[],"sections"?: (string)[],"sort_order"?: number,"starts_at"?: string | null,"store_ids"?: (string)[],"target_id"?: string | null,"target_type"?: string | null,"title"?: string | null
                  }
                  Update: {
                    "ends_at"?: string | null,"id"?: string,"image_url"?: string,"inactive_days"?: number | null,"is_active"?: boolean,"new_customers"?: boolean,"pincodes"?: (string)[],"sections"?: (string)[],"sort_order"?: number,"starts_at"?: string | null,"store_ids"?: (string)[],"target_id"?: string | null,"target_type"?: string | null,"title"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"basin_store_leeway": {
                  Row: {
                    "group_id": string,"leeway": number,"store_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"leeway": number,"store_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "group_id"?: string,"leeway"?: number,"store_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "basin_store_leeway_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "product_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "basin_store_leeway_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "basin_store_leeway_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"batch_allocations": {
                  Row: {
                    "batch_id": string,"created_at": string,"id": number,"movement_id": string,"quantity": number
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"created_at"?: string,"id"?: never,"movement_id": string,"quantity": number
                  }
                  Update: {
                    "batch_id"?: string,"created_at"?: string,"id"?: never,"movement_id"?: string,"quantity"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "batch_allocations_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "stock_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "batch_allocations_movement_id_fkey"
      columns: ["movement_id"]
isOneToOne: false
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    }
                  ]
                },"books_filed_months": {
                  Row: {
                    "filed_at": string,"filed_by": string | null,"month": string,"note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "filed_at"?: string,"filed_by"?: string | null,"month": string,"note"?: string | null
                  }
                  Update: {
                    "filed_at"?: string,"filed_by"?: string | null,"month"?: string,"note"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"books_month_log": {
                  Row: {
                    "action": string,"at": string,"by_user": string | null,"id": number,"month": string,"note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"at"?: string,"by_user"?: string | null,"id"?: never,"month": string,"note"?: string | null
                  }
                  Update: {
                    "action"?: string,"at"?: string,"by_user"?: string | null,"id"?: never,"month"?: string,"note"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"brands": {
                  Row: {
                    "country_of_origin": string | null,"customer_care": string | null,"id": string,"logo_url": string | null,"maker_kind": string | null,"manufacturer": string | null,"manufacturer_address": string | null,"name": string,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "country_of_origin"?: string | null,"customer_care"?: string | null,"id"?: string,"logo_url"?: string | null,"maker_kind"?: string | null,"manufacturer"?: string | null,"manufacturer_address"?: string | null,"name": string,"slug": string
                  }
                  Update: {
                    "country_of_origin"?: string | null,"customer_care"?: string | null,"id"?: string,"logo_url"?: string | null,"maker_kind"?: string | null,"manufacturer"?: string | null,"manufacturer_address"?: string | null,"name"?: string,"slug"?: string
                  }
                  Relationships: [
                    
                  ]
                },"business_profiles": {
                  Row: {
                    "billing_city": string | null,"billing_line": string | null,"billing_pincode": string | null,"billing_same": boolean,"billing_state": string | null,"business_name": string,"business_type": string | null,"created_at": string,"gstin": string | null,"legal_name": string | null,"receiving_days": (number)[],"receiving_times": NonNullable<Json>,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_city"?: string | null,"billing_line"?: string | null,"billing_pincode"?: string | null,"billing_same"?: boolean,"billing_state"?: string | null,"business_name": string,"business_type"?: string | null,"created_at"?: string,"gstin"?: string | null,"legal_name"?: string | null,"receiving_days"?: (number)[],"receiving_times"?: NonNullable<Json>,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "billing_city"?: string | null,"billing_line"?: string | null,"billing_pincode"?: string | null,"billing_same"?: boolean,"billing_state"?: string | null,"business_name"?: string,"business_type"?: string | null,"created_at"?: string,"gstin"?: string | null,"legal_name"?: string | null,"receiving_days"?: (number)[],"receiving_times"?: NonNullable<Json>,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"business_statement_sends": {
                  Row: {
                    "invoices": number,"message_id": string | null,"month": string,"sent_at": string,"total": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "invoices": number,"message_id"?: string | null,"month": string,"sent_at"?: string,"total": number,"user_id": string
                  }
                  Update: {
                    "invoices"?: number,"message_id"?: string | null,"month"?: string,"sent_at"?: string,"total"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_statement_sends_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"busy_rules": {
                  Row: {
                    "busy_retry_min": number,"id": boolean,"is_on": boolean,"no_riders_retry_min": number,"pause_per_rider": number,"stretch_from_min": number,"stretch_per_rider": number,"stretch_to_min": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "busy_retry_min"?: number,"id"?: boolean,"is_on"?: boolean,"no_riders_retry_min"?: number,"pause_per_rider"?: number,"stretch_from_min"?: number,"stretch_per_rider"?: number,"stretch_to_min"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "busy_retry_min"?: number,"id"?: boolean,"is_on"?: boolean,"no_riders_retry_min"?: number,"pause_per_rider"?: number,"stretch_from_min"?: number,"stretch_per_rider"?: number,"stretch_to_min"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "busy_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                },"cash_handover_corrections": {
                  Row: {
                    "corrected_at": string,"corrected_by": string | null,"handover_id": string,"id": string,"new_amount": number,"old_amount": number,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "corrected_at"?: string,"corrected_by"?: string | null,"handover_id": string,"id"?: string,"new_amount": number,"old_amount": number,"reason": string
                  }
                  Update: {
                    "corrected_at"?: string,"corrected_by"?: string | null,"handover_id"?: string,"id"?: string,"new_amount"?: number,"old_amount"?: number,"reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_handover_corrections_corrected_by_fkey"
      columns: ["corrected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_handover_corrections_handover_id_fkey"
      columns: ["handover_id"]
isOneToOne: false
      referencedRelation: "cash_handovers"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_handovers": {
                  Row: {
                    "amount": number,"check_note": string | null,"checked_at": string | null,"checked_by": string | null,"corrected_at": string | null,"corrected_by": string | null,"correction_reason": string | null,"created_at": string,"id": string,"note": string | null,"received_by": string | null,"rider_amount": number | null,"rider_answered_at": string | null,"rider_confirm": boolean,"rider_id": string,"rider_note": string | null,"rider_store_ok": boolean | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"check_note"?: string | null,"checked_at"?: string | null,"checked_by"?: string | null,"corrected_at"?: string | null,"corrected_by"?: string | null,"correction_reason"?: string | null,"created_at"?: string,"id"?: string,"note"?: string | null,"received_by"?: string | null,"rider_amount"?: number | null,"rider_answered_at"?: string | null,"rider_confirm"?: boolean,"rider_id": string,"rider_note"?: string | null,"rider_store_ok"?: boolean | null,"store_id": string
                  }
                  Update: {
                    "amount"?: number,"check_note"?: string | null,"checked_at"?: string | null,"checked_by"?: string | null,"corrected_at"?: string | null,"corrected_by"?: string | null,"correction_reason"?: string | null,"created_at"?: string,"id"?: string,"note"?: string | null,"received_by"?: string | null,"rider_amount"?: number | null,"rider_answered_at"?: string | null,"rider_confirm"?: boolean,"rider_id"?: string,"rider_note"?: string | null,"rider_store_ok"?: boolean | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_handovers_checked_by_fkey"
      columns: ["checked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_handovers_corrected_by_fkey"
      columns: ["corrected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_handovers_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_handovers_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_handovers_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_rules": {
                  Row: {
                    "id": boolean,"rider_cash_limit": number,"rider_handover_hours": number,"store_alert_amount": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"rider_cash_limit"?: number,"rider_handover_hours"?: number,"store_alert_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"rider_cash_limit"?: number,"rider_handover_hours"?: number,"store_alert_amount"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"catalog_purge_state": {
                  Row: {
                    "id": boolean,"kicked_at": string | null,"last_error": string | null,"last_ok_at": string | null,"last_run_at": string | null,"token_seen_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"kicked_at"?: string | null,"last_error"?: string | null,"last_ok_at"?: string | null,"last_run_at"?: string | null,"token_seen_at"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"kicked_at"?: string | null,"last_error"?: string | null,"last_ok_at"?: string | null,"last_run_at"?: string | null,"token_seen_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"catalog_purges": {
                  Row: {
                    "attempts": number,"done_at": string | null,"id": number,"last_error": string | null,"next_try_at": string,"path": string,"purged_at": string | null,"queued_at": string,"reason": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"done_at"?: string | null,"id"?: never,"last_error"?: string | null,"next_try_at"?: string,"path": string,"purged_at"?: string | null,"queued_at"?: string,"reason": string,"status"?: string
                  }
                  Update: {
                    "attempts"?: number,"done_at"?: string | null,"id"?: never,"last_error"?: string | null,"next_try_at"?: string,"path"?: string,"purged_at"?: string | null,"queued_at"?: string,"reason"?: string,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"catalog_settings": {
                  Row: {
                    "area_waitlist_months": number,"id": boolean,"rating_band_high": number,"rating_band_low": number,"rating_edit_days": number,"rating_min_high": number,"rating_min_low": number,"rating_min_mid": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "area_waitlist_months"?: number,"id"?: boolean,"rating_band_high"?: number,"rating_band_low"?: number,"rating_edit_days"?: number,"rating_min_high"?: number,"rating_min_low"?: number,"rating_min_mid"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "area_waitlist_months"?: number,"id"?: boolean,"rating_band_high"?: number,"rating_band_low"?: number,"rating_edit_days"?: number,"rating_min_high"?: number,"rating_min_low"?: number,"rating_min_mid"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "catalog_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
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
      foreignKeyName: "categories_owner_store_id_fkey"
      columns: ["owner_store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "categories_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    }
                  ]
                },"close_day_settings": {
                  Row: {
                    "alert_at": string,"id": boolean,"started_on": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "alert_at"?: string,"id"?: boolean,"started_on"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "alert_at"?: string,"id"?: boolean,"started_on"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "close_day_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"cold_intake_checks": {
                  Row: {
                    "arrived_cold": boolean,"at": string,"checked_by": string | null,"id": number,"product_id": string,"quantity": number,"reference": string | null,"source": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "arrived_cold": boolean,"at"?: string,"checked_by"?: string | null,"id"?: never,"product_id": string,"quantity": number,"reference"?: string | null,"source": string,"store_id": string
                  }
                  Update: {
                    "arrived_cold"?: boolean,"at"?: string,"checked_by"?: string | null,"id"?: never,"product_id"?: string,"quantity"?: number,"reference"?: string | null,"source"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cold_intake_checks_checked_by_fkey"
      columns: ["checked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cold_intake_checks_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cold_intake_checks_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"combo_names": {
                  Row: {
                    "active": boolean,"category_slugs": (string)[],"id": number,"name": string,"sort_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"category_slugs": (string)[],"id"?: never,"name": string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"category_slugs"?: (string)[],"id"?: never,"name"?: string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "combo_names_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"complaint_settings": {
                  Row: {
                    "id": boolean,"line_per_100": number,"min_sold": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"line_per_100"?: number,"min_sold"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"line_per_100"?: number,"min_sold"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "complaint_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"console_alerts": {
                  Row: {
                    "close_reason": string | null,"closed_at": string | null,"details": NonNullable<Json>,"id": string,"kind": string,"opened_at": string,"product_id": string | null,"seen_at": string | null,"seen_by": string | null,"store_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "close_reason"?: string | null,"closed_at"?: string | null,"details"?: NonNullable<Json>,"id"?: string,"kind": string,"opened_at"?: string,"product_id"?: string | null,"seen_at"?: string | null,"seen_by"?: string | null,"store_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "close_reason"?: string | null,"closed_at"?: string | null,"details"?: NonNullable<Json>,"id"?: string,"kind"?: string,"opened_at"?: string,"product_id"?: string | null,"seen_at"?: string | null,"seen_by"?: string | null,"store_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "console_alerts_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "console_alerts_seen_by_fkey"
      columns: ["seen_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "console_alerts_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"console_export_log": {
                  Row: {
                    "at": string,"filters": (string)[],"id": number,"person_id": string | null,"role": string,"rows": number,"what": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"filters"?: (string)[],"id"?: never,"person_id"?: string | null,"role": string,"rows": number,"what": string
                  }
                  Update: {
                    "at"?: string,"filters"?: (string)[],"id"?: never,"person_id"?: string | null,"role"?: string,"rows"?: number,"what"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "console_export_log_person_id_fkey"
      columns: ["person_id"]
isOneToOne: false
      referencedRelation: "profiles"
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
                    "code": string,"deleted_at": string | null,"deleted_by": string | null,"description": string | null,"discount_type": string,"discount_value": number,"ends_at": string | null,"first_order_only": boolean,"id": string,"inactive_days": number | null,"is_active": boolean,"listed": boolean,"max_discount": number | null,"min_order_amount": number,"per_user_limit": number,"pincodes": (string)[],"refund_order_id": string | null,"sections": (string)[],"starts_at": string | null,"store_ids": (string)[],"title": string,"total_limit": number | null,"used_count": number,"user_id": string | null,"coupon_public": Json | null
                  }
                  ComputedFields: "coupon_public"
                  Insert: {
                    "code": string,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"discount_type": string,"discount_value"?: number,"ends_at"?: string | null,"first_order_only"?: boolean,"id"?: string,"inactive_days"?: number | null,"is_active"?: boolean,"listed"?: boolean,"max_discount"?: number | null,"min_order_amount"?: number,"per_user_limit"?: number,"pincodes"?: (string)[],"refund_order_id"?: string | null,"sections"?: (string)[],"starts_at"?: string | null,"store_ids"?: (string)[],"title": string,"total_limit"?: number | null,"used_count"?: number,"user_id"?: string | null
                  }
                  Update: {
                    "code"?: string,"deleted_at"?: string | null,"deleted_by"?: string | null,"description"?: string | null,"discount_type"?: string,"discount_value"?: number,"ends_at"?: string | null,"first_order_only"?: boolean,"id"?: string,"inactive_days"?: number | null,"is_active"?: boolean,"listed"?: boolean,"max_discount"?: number | null,"min_order_amount"?: number,"per_user_limit"?: number,"pincodes"?: (string)[],"refund_order_id"?: string | null,"sections"?: (string)[],"starts_at"?: string | null,"store_ids"?: (string)[],"title"?: string,"total_limit"?: number | null,"used_count"?: number,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "coupons_deleted_by_fkey"
      columns: ["deleted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupons_refund_order_id_fkey"
      columns: ["refund_order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupons_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_dues": {
                  Row: {
                    "amount": number,"approval_id": string | null,"breakdown": NonNullable<Json>,"created_at": string,"from_refund": number,"id": string,"order_id": string,"order_number": string,"owed": number,"paid_via": string | null,"reason": string,"settle_note": string | null,"settled_at": string | null,"settled_by": string | null,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"approval_id"?: string | null,"breakdown": NonNullable<Json>,"created_at"?: string,"from_refund"?: number,"id"?: string,"order_id": string,"order_number": string,"owed": number,"paid_via"?: string | null,"reason": string,"settle_note"?: string | null,"settled_at"?: string | null,"settled_by"?: string | null,"status": string,"user_id": string
                  }
                  Update: {
                    "amount"?: number,"approval_id"?: string | null,"breakdown"?: NonNullable<Json>,"created_at"?: string,"from_refund"?: number,"id"?: string,"order_id"?: string,"order_number"?: string,"owed"?: number,"paid_via"?: string | null,"reason"?: string,"settle_note"?: string | null,"settled_at"?: string | null,"settled_by"?: string | null,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_dues_approval_id_fkey"
      columns: ["approval_id"]
isOneToOne: false
      referencedRelation: "support_approvals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_dues_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_dues_settled_by_fkey"
      columns: ["settled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_dues_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_dues_payments": {
                  Row: {
                    "amount": number,"created_at": string,"dues_id": string,"id": string,"provider": string,"provider_order_id": string,"provider_payment_id": string | null,"raw": Json | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"dues_id": string,"id"?: string,"provider"?: string,"provider_order_id": string,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"dues_id"?: string,"id"?: string,"provider"?: string,"provider_order_id"?: string,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_dues_payments_dues_id_fkey"
      columns: ["dues_id"]
isOneToOne: false
      referencedRelation: "customer_dues"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_pairings": {
                  Row: {
                    "created_at": string,"product_id": string,"suggest_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"product_id": string,"suggest_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"product_id"?: string,"suggest_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_pairings_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_pairings_suggest_id_fkey"
      columns: ["suggest_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_pairings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_preferences": {
                  Row: {
                    "max_price_increase_pct": number,"personal_suggestions": boolean,"refund_to": string,"refund_to_set_at": string | null,"same_brand_only": boolean,"substitution_mode": string,"updated_at": string,"user_id": string,"veg_home": string
                  }
                  ComputedFields: never
                  Insert: {
                    "max_price_increase_pct"?: number,"personal_suggestions"?: boolean,"refund_to"?: string,"refund_to_set_at"?: string | null,"same_brand_only"?: boolean,"substitution_mode"?: string,"updated_at"?: string,"user_id": string,"veg_home"?: string
                  }
                  Update: {
                    "max_price_increase_pct"?: number,"personal_suggestions"?: boolean,"refund_to"?: string,"refund_to_set_at"?: string | null,"same_brand_only"?: boolean,"substitution_mode"?: string,"updated_at"?: string,"user_id"?: string,"veg_home"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_preferences_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "customer_product_prefs_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_product_prefs_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_sources": {
                  Row: {
                    "created_at": string,"first_app": string | null,"first_order_at": string | null,"first_order_id": string | null,"heard": string | null,"heard_at": string | null,"link_at": string | null,"link_label": string | null,"source": string | null,"source_detail": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"first_app"?: string | null,"first_order_at"?: string | null,"first_order_id"?: string | null,"heard"?: string | null,"heard_at"?: string | null,"link_at"?: string | null,"link_label"?: string | null,"source"?: string | null,"source_detail"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"first_app"?: string | null,"first_order_at"?: string | null,"first_order_id"?: string | null,"heard"?: string | null,"heard_at"?: string | null,"link_at"?: string | null,"link_label"?: string | null,"source"?: string | null,"source_detail"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_sources_first_order_id_fkey"
      columns: ["first_order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_sources_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"default_list_batches": {
                  Row: {
                    "created_at": string | null,"created_by": string | null,"label": string,"number": number,"section": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string | null,"created_by"?: string | null,"label": string,"number": number,"section": string
                  }
                  Update: {
                    "created_at"?: string | null,"created_by"?: string | null,"label"?: string,"number"?: number,"section"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "default_list_batches_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"default_list_changes": {
                  Row: {
                    "change": string,"changed_at": string,"changed_by": string | null,"id": number,"listed": boolean | null,"price_override": number | null,"product_id": string,"section": string
                  }
                  ComputedFields: never
                  Insert: {
                    "change": string,"changed_at"?: string,"changed_by"?: string | null,"id"?: number,"listed"?: boolean | null,"price_override"?: number | null,"product_id": string,"section": string
                  }
                  Update: {
                    "change"?: string,"changed_at"?: string,"changed_by"?: string | null,"id"?: number,"listed"?: boolean | null,"price_override"?: number | null,"product_id"?: string,"section"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "default_list_changes_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "default_list_changes_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"default_list_items": {
                  Row: {
                    "batch": number | null,"listed": boolean,"price_override": number | null,"product_id": string,"section": string,"slot": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch"?: number | null,"listed"?: boolean,"price_override"?: number | null,"product_id": string,"section": string,"slot": string
                  }
                  Update: {
                    "batch"?: number | null,"listed"?: boolean,"price_override"?: number | null,"product_id"?: string,"section"?: string,"slot"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "default_list_items_batch_fkey"
      columns: ["section","batch"]
isOneToOne: false
      referencedRelation: "default_list_batches"
      referencedColumns: ["section","number"]
    },{
      foreignKeyName: "default_list_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "default_list_items_section_slot_fkey"
      columns: ["section","slot"]
isOneToOne: false
      referencedRelation: "default_lists"
      referencedColumns: ["section","slot"]
    }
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
                    {
      foreignKeyName: "default_lists_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_ratings": {
                  Row: {
                    "created_at": string,"order_id": string,"rider_id": string,"stars": number,"tags": (string)[],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"order_id": string,"rider_id": string,"stars": number,"tags"?: (string)[],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"order_id"?: string,"rider_id"?: string,"stars"?: number,"tags"?: (string)[],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "delivery_ratings_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "delivery_ratings_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "delivery_ratings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_rules": {
                  Row: {
                    "area_radius_m": number,"auto_drops": number,"auto_max_kg": number,"avg_speed_kmh": number,"bike_drops": number,"bike_max_kg": number,"bulky_three_kg": number,"bulky_two_kg": number,"conflict_min": number,"cutoff_time": string,"few_left_pct": number,"fill_pct": number,"group_angle_deg": number,"group_extra_min": number,"group_max": number,"group_on": boolean,"group_radius_m": number,"group_wait_min": number,"heavy_order_kg": number,"id": boolean,"item_fallback_kg": number,"pack_orders_per_hour": number,"pickup_lead_min": number,"release_time": string,"road_factor": number,"stop_min": number,"updated_at": string,"updated_by": string | null,"van_drops": number,"van_max_kg": number
                  }
                  ComputedFields: never
                  Insert: {
                    "area_radius_m"?: number,"auto_drops"?: number,"auto_max_kg"?: number,"avg_speed_kmh"?: number,"bike_drops"?: number,"bike_max_kg"?: number,"bulky_three_kg"?: number,"bulky_two_kg"?: number,"conflict_min"?: number,"cutoff_time"?: string,"few_left_pct"?: number,"fill_pct"?: number,"group_angle_deg"?: number,"group_extra_min"?: number,"group_max"?: number,"group_on"?: boolean,"group_radius_m"?: number,"group_wait_min"?: number,"heavy_order_kg"?: number,"id"?: boolean,"item_fallback_kg"?: number,"pack_orders_per_hour"?: number,"pickup_lead_min"?: number,"release_time"?: string,"road_factor"?: number,"stop_min"?: number,"updated_at"?: string,"updated_by"?: string | null,"van_drops"?: number,"van_max_kg"?: number
                  }
                  Update: {
                    "area_radius_m"?: number,"auto_drops"?: number,"auto_max_kg"?: number,"avg_speed_kmh"?: number,"bike_drops"?: number,"bike_max_kg"?: number,"bulky_three_kg"?: number,"bulky_two_kg"?: number,"conflict_min"?: number,"cutoff_time"?: string,"few_left_pct"?: number,"fill_pct"?: number,"group_angle_deg"?: number,"group_extra_min"?: number,"group_max"?: number,"group_on"?: boolean,"group_radius_m"?: number,"group_wait_min"?: number,"heavy_order_kg"?: number,"id"?: boolean,"item_fallback_kg"?: number,"pack_orders_per_hour"?: number,"pickup_lead_min"?: number,"release_time"?: string,"road_factor"?: number,"stop_min"?: number,"updated_at"?: string,"updated_by"?: string | null,"van_drops"?: number,"van_max_kg"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "delivery_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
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
                    {
      foreignKeyName: "delivery_slot_windows_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_time_estimates": {
                  Row: {
                    "basis": string,"hour": number,"made_at": string,"minutes": number,"minutes_p80": number,"orders": number,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "basis": string,"hour": number,"made_at"?: string,"minutes": number,"minutes_p80": number,"orders": number,"store_id": string
                  }
                  Update: {
                    "basis"?: string,"hour"?: number,"made_at"?: string,"minutes"?: number,"minutes_p80"?: number,"orders"?: number,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "delivery_time_estimates_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_time_models": {
                  Row: {
                    "as_of": string,"checked_orders": number,"made_at": string,"mae_minutes": number | null,"minutes": number | null,"minutes_p80": number | null,"orders": number,"store_id": string,"within_5_pct": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "as_of": string,"checked_orders"?: number,"made_at"?: string,"mae_minutes"?: number | null,"minutes"?: number | null,"minutes_p80"?: number | null,"orders": number,"store_id": string,"within_5_pct"?: number | null
                  }
                  Update: {
                    "as_of"?: string,"checked_orders"?: number,"made_at"?: string,"mae_minutes"?: number | null,"minutes"?: number | null,"minutes_p80"?: number | null,"orders"?: number,"store_id"?: string,"within_5_pct"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "delivery_time_models_store_id_fkey"
      columns: ["store_id"]
isOneToOne: true
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"demand_forecast_days": {
                  Row: {
                    "day": string,"made_as_of": string,"made_at": string,"product_id": string,"store_id": string,"units": number
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"made_as_of": string,"made_at"?: string,"product_id": string,"store_id": string,"units": number
                  }
                  Update: {
                    "day"?: string,"made_as_of"?: string,"made_at"?: string,"product_id"?: string,"store_id"?: string,"units"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "demand_forecast_days_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "demand_forecast_days_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"demand_forecasts": {
                  Row: {
                    "accuracy_days": number,"adjusted_days": number,"as_of": string,"bias": number | null,"calendar": NonNullable<Json>,"censored_days": number,"dow_index": (number)[],"error_sd": number | null,"forecast": (number)[],"history_days": number,"level": number,"made_at": string,"mape": number | null,"method": string,"month_basis": string | null,"month_factor": number | null,"next_14": number,"next_7": number,"observed_days": number,"product_id": string,"store_id": string,"units_history": number,"wanted_while_out": number,"wape": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_days"?: number,"adjusted_days": number,"as_of": string,"bias"?: number | null,"calendar"?: NonNullable<Json>,"censored_days": number,"dow_index": (number)[],"error_sd"?: number | null,"forecast": (number)[],"history_days": number,"level": number,"made_at"?: string,"mape"?: number | null,"method"?: string,"month_basis"?: string | null,"month_factor"?: number | null,"next_14": number,"next_7": number,"observed_days": number,"product_id": string,"store_id": string,"units_history": number,"wanted_while_out": number,"wape"?: number | null
                  }
                  Update: {
                    "accuracy_days"?: number,"adjusted_days"?: number,"as_of"?: string,"bias"?: number | null,"calendar"?: NonNullable<Json>,"censored_days"?: number,"dow_index"?: (number)[],"error_sd"?: number | null,"forecast"?: (number)[],"history_days"?: number,"level"?: number,"made_at"?: string,"mape"?: number | null,"method"?: string,"month_basis"?: string | null,"month_factor"?: number | null,"next_14"?: number,"next_7"?: number,"observed_days"?: number,"product_id"?: string,"store_id"?: string,"units_history"?: number,"wanted_while_out"?: number,"wape"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "demand_forecasts_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "demand_forecasts_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"discover_combos": {
                  Row: {
                    "id": number,"name": string,"orders": number,"product_ids": (string)[],"quantities": (number)[],"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"name": string,"orders": number,"product_ids": (string)[],"quantities": (number)[],"store_id": string
                  }
                  Update: {
                    "id"?: never,"name"?: string,"orders"?: number,"product_ids"?: (string)[],"quantities"?: (number)[],"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "discover_combos_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"discover_pairs": {
                  Row: {
                    "orders": number,"other_id": string,"product_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "orders": number,"other_id": string,"product_id": string,"store_id": string
                  }
                  Update: {
                    "orders"?: number,"other_id"?: string,"product_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "discover_pairs_other_id_fkey"
      columns: ["other_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "discover_pairs_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "discover_pairs_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"discover_trending": {
                  Row: {
                    "base_orders": number,"morning": boolean,"product_id": string,"ratio": number | null,"reason": string,"store_id": string,"week_orders": number
                  }
                  ComputedFields: never
                  Insert: {
                    "base_orders": number,"morning"?: boolean,"product_id": string,"ratio"?: number | null,"reason": string,"store_id": string,"week_orders": number
                  }
                  Update: {
                    "base_orders"?: number,"morning"?: boolean,"product_id"?: string,"ratio"?: number | null,"reason"?: string,"store_id"?: string,"week_orders"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "discover_trending_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "discover_trending_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"dish_ingredients": {
                  Row: {
                    "basic": boolean,"category_slug": string | null,"dish_id": string,"id": string,"keeps_days": number | null,"label": string,"not_words": (string)[],"optional": boolean,"per_person": number,"sort_order": number,"unit": string,"words": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "basic"?: boolean,"category_slug"?: string | null,"dish_id": string,"id"?: string,"keeps_days"?: number | null,"label": string,"not_words"?: (string)[],"optional"?: boolean,"per_person": number,"sort_order"?: number,"unit": string,"words"?: (string)[]
                  }
                  Update: {
                    "basic"?: boolean,"category_slug"?: string | null,"dish_id"?: string,"id"?: string,"keeps_days"?: number | null,"label"?: string,"not_words"?: (string)[],"optional"?: boolean,"per_person"?: number,"sort_order"?: number,"unit"?: string,"words"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "dish_ingredients_dish_id_fkey"
      columns: ["dish_id"]
isOneToOne: false
      referencedRelation: "dishes"
      referencedColumns: ["id"]
    }
                  ]
                },"dish_settings": {
                  Row: {
                    "festival_days": number,"id": boolean,"max_to_add": number,"min_have": number,"recent_days": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "festival_days"?: number,"id"?: boolean,"max_to_add"?: number,"min_have"?: number,"recent_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "festival_days"?: number,"id"?: boolean,"max_to_add"?: number,"min_have"?: number,"recent_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "dish_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"dishes": {
                  Row: {
                    "active": boolean,"created_at": string,"cuisine": string,"id": string,"is_veg": boolean,"meals": (string)[],"minutes": number | null,"name": string,"photo_url": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"serves": number,"short_line": string | null,"slug": string,"sort_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"cuisine": string,"id"?: string,"is_veg"?: boolean,"meals": (string)[],"minutes"?: number | null,"name": string,"photo_url"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"serves"?: number,"short_line"?: string | null,"slug": string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"cuisine"?: string,"id"?: string,"is_veg"?: boolean,"meals"?: (string)[],"minutes"?: number | null,"name"?: string,"photo_url"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"serves"?: number,"short_line"?: string | null,"slug"?: string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "dishes_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dishes_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"door_rules": {
                  Row: {
                    "b2b_wait_calls": number,"b2b_wait_min": number,"cod_off_years": number,"code_any_above": number,"code_b2b": boolean,"code_cash_above": number,"code_tries": number,"emergency_phone": string,"gateway_fee_pct": number,"id": boolean,"location_fresh_min": number,"packing_cost": number,"radius_m": number,"support_phone": string | null,"updated_at": string,"updated_by": string | null,"wait_calls": number,"wait_min": number
                  }
                  ComputedFields: never
                  Insert: {
                    "b2b_wait_calls"?: number,"b2b_wait_min"?: number,"cod_off_years"?: number,"code_any_above"?: number,"code_b2b"?: boolean,"code_cash_above"?: number,"code_tries"?: number,"emergency_phone"?: string,"gateway_fee_pct"?: number,"id"?: boolean,"location_fresh_min"?: number,"packing_cost"?: number,"radius_m"?: number,"support_phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"wait_calls"?: number,"wait_min"?: number
                  }
                  Update: {
                    "b2b_wait_calls"?: number,"b2b_wait_min"?: number,"cod_off_years"?: number,"code_any_above"?: number,"code_b2b"?: boolean,"code_cash_above"?: number,"code_tries"?: number,"emergency_phone"?: string,"gateway_fee_pct"?: number,"id"?: boolean,"location_fresh_min"?: number,"packing_cost"?: number,"radius_m"?: number,"support_phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"wait_calls"?: number,"wait_min"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "door_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"extra_payments": {
                  Row: {
                    "attempts": number,"created_at": string,"dues_id": string | null,"id": string,"last_error": string | null,"morning_payment_id": string | null,"next_attempt_at": string,"paid": number,"processed_at": string | null,"provider": string,"provider_order_id": string,"provider_payment_id": string,"provider_refund_id": string | null,"reason": string,"ref": string | null,"refund_amount": number,"source": string,"status": string,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"dues_id"?: string | null,"id"?: string,"last_error"?: string | null,"morning_payment_id"?: string | null,"next_attempt_at"?: string,"paid": number,"processed_at"?: string | null,"provider": string,"provider_order_id": string,"provider_payment_id": string,"provider_refund_id"?: string | null,"reason": string,"ref"?: string | null,"refund_amount": number,"source": string,"status": string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"dues_id"?: string | null,"id"?: string,"last_error"?: string | null,"morning_payment_id"?: string | null,"next_attempt_at"?: string,"paid"?: number,"processed_at"?: string | null,"provider"?: string,"provider_order_id"?: string,"provider_payment_id"?: string,"provider_refund_id"?: string | null,"reason"?: string,"ref"?: string | null,"refund_amount"?: number,"source"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "extra_payments_dues_id_fkey"
      columns: ["dues_id"]
isOneToOne: false
      referencedRelation: "customer_dues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "extra_payments_morning_payment_id_fkey"
      columns: ["morning_payment_id"]
isOneToOne: false
      referencedRelation: "morning_payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "extra_payments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"failed_deliveries": {
                  Row: {
                    "approval_id": string | null,"approved_by": string | null,"failed_at": string,"goods": string,"note": string | null,"order_id": string,"order_total": number,"penalty": number,"penalty_from_refund": number,"reason": string,"refund_online": number,"refund_wallet": number,"requested_by": string | null,"rider_id": string | null,"store_id": string,"ticket_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_id"?: string | null,"approved_by"?: string | null,"failed_at"?: string,"goods": string,"note"?: string | null,"order_id": string,"order_total": number,"penalty"?: number,"penalty_from_refund"?: number,"reason": string,"refund_online"?: number,"refund_wallet"?: number,"requested_by"?: string | null,"rider_id"?: string | null,"store_id": string,"ticket_id"?: string | null
                  }
                  Update: {
                    "approval_id"?: string | null,"approved_by"?: string | null,"failed_at"?: string,"goods"?: string,"note"?: string | null,"order_id"?: string,"order_total"?: number,"penalty"?: number,"penalty_from_refund"?: number,"reason"?: string,"refund_online"?: number,"refund_wallet"?: number,"requested_by"?: string | null,"rider_id"?: string | null,"store_id"?: string,"ticket_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "failed_deliveries_approval_id_fkey"
      columns: ["approval_id"]
isOneToOne: false
      referencedRelation: "support_approvals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "failed_deliveries_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "failed_deliveries_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "failed_deliveries_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "failed_deliveries_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "failed_deliveries_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "failed_deliveries_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"family_cart_handoffs": {
                  Row: {
                    "closed_at": string | null,"household_id": string,"id": string,"lines_ordered": number,"lines_returned": number,"moved_at": string,"order_id": string | null,"payer_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"household_id": string,"id"?: string,"lines_ordered"?: number,"lines_returned"?: number,"moved_at"?: string,"order_id"?: string | null,"payer_id": string,"status"?: string
                  }
                  Update: {
                    "closed_at"?: string | null,"household_id"?: string,"id"?: string,"lines_ordered"?: number,"lines_returned"?: number,"moved_at"?: string,"order_id"?: string | null,"payer_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "family_cart_handoffs_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "family_cart_handoffs_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "family_cart_handoffs_payer_id_fkey"
      columns: ["payer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"family_cart_items": {
                  Row: {
                    "added_at": string,"added_by": string,"handoff_id": string | null,"household_id": string,"id": string,"note": string | null,"product_id": string,"quantity": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by": string,"handoff_id"?: string | null,"household_id": string,"id"?: string,"note"?: string | null,"product_id": string,"quantity": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string,"handoff_id"?: string | null,"household_id"?: string,"id"?: string,"note"?: string | null,"product_id"?: string,"quantity"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "family_cart_items_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "family_cart_items_handoff_id_fkey"
      columns: ["handoff_id"]
isOneToOne: false
      referencedRelation: "family_cart_handoffs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "family_cart_items_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "family_cart_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "family_cart_items_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"family_cart_settings": {
                  Row: {
                    "id": boolean,"invite_days": number,"max_lines": number,"max_members": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"invite_days"?: number,"max_lines"?: number,"max_members"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"invite_days"?: number,"max_lines"?: number,"max_members"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "family_cart_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"festival_dates": {
                  Row: {
                    "day": string,"festival_id": string,"note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"festival_id": string,"note"?: string | null
                  }
                  Update: {
                    "day"?: string,"festival_id"?: string,"note"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "festival_dates_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    }
                  ]
                },"festival_dishes": {
                  Row: {
                    "dish_id": string,"festival_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "dish_id": string,"festival_id": string
                  }
                  Update: {
                    "dish_id"?: string,"festival_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "festival_dishes_dish_id_fkey"
      columns: ["dish_id"]
isOneToOne: false
      referencedRelation: "dishes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "festival_dishes_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    }
                  ]
                },"festival_items": {
                  Row: {
                    "category_slug": string | null,"festival_id": string,"id": string,"label": string,"not_words": (string)[],"optional": boolean,"quantity": number,"sort_order": number,"unit": string,"words": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "category_slug"?: string | null,"festival_id": string,"id"?: string,"label": string,"not_words"?: (string)[],"optional"?: boolean,"quantity": number,"sort_order"?: number,"unit": string,"words"?: (string)[]
                  }
                  Update: {
                    "category_slug"?: string | null,"festival_id"?: string,"id"?: string,"label"?: string,"not_words"?: (string)[],"optional"?: boolean,"quantity"?: number,"sort_order"?: number,"unit"?: string,"words"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "festival_items_festival_id_fkey"
      columns: ["festival_id"]
isOneToOne: false
      referencedRelation: "festivals"
      referencedColumns: ["id"]
    }
                  ]
                },"festivals": {
                  Row: {
                    "active": boolean,"created_at": string,"id": string,"name": string,"region": string,"reviewed_at": string | null,"reviewed_by": string | null,"short_line": string | null,"slug": string,"sort_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"name": string,"region"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"short_line"?: string | null,"slug": string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"name"?: string,"region"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"short_line"?: string | null,"slug"?: string,"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "festivals_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "festivals_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"for_others_settings": {
                  Row: {
                    "id": boolean,"location_request_hours": number,"new_address_m": number,"share_hours": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"location_request_hours"?: number,"new_address_m"?: number,"share_hours"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"location_request_hours"?: number,"new_address_m"?: number,"share_hours"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "for_others_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"forecast_settings": {
                  Row: {
                    "festival_days": number,"festival_pct": number,"id": boolean,"learn_festival_days": number,"learn_month_days": number,"month_start_days": number,"month_start_pct": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "festival_days"?: number,"festival_pct"?: number,"id"?: boolean,"learn_festival_days"?: number,"learn_month_days"?: number,"month_start_days"?: number,"month_start_pct"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "festival_days"?: number,"festival_pct"?: number,"id"?: boolean,"learn_festival_days"?: number,"learn_month_days"?: number,"month_start_days"?: number,"month_start_pct"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "forecast_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"freshness_breaches": {
                  Row: {
                    "batch_id": string | null,"created_at": string,"expiry_date": string | null,"id": number,"movement_id": string,"product_id": string,"promised_days": number,"quantity": number,"reference": string | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"id"?: never,"movement_id": string,"product_id": string,"promised_days": number,"quantity": number,"reference"?: string | null,"store_id": string
                  }
                  Update: {
                    "batch_id"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"id"?: never,"movement_id"?: string,"product_id"?: string,"promised_days"?: number,"quantity"?: number,"reference"?: string | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "freshness_breaches_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "stock_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "freshness_breaches_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "freshness_breaches_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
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
                },"freshness_settings": {
                  Row: {
                    "id": boolean,"near_expiry_days": number,"short_life_days": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"near_expiry_days"?: number,"short_life_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"near_expiry_days"?: number,"short_life_days"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "freshness_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"home_hero_days": {
                  Row: {
                    "action_label": string,"action_link": string,"kind": string,"line": string | null,"sort_order": number,"tiles": NonNullable<Json>,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action_label"?: string,"action_link"?: string,"kind": string,"line"?: string | null,"sort_order": number,"tiles"?: NonNullable<Json>,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "action_label"?: string,"action_link"?: string,"kind"?: string,"line"?: string | null,"sort_order"?: number,"tiles"?: NonNullable<Json>,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "home_hero_days_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"home_personal_packages": {
                  Row: {
                    "arrangement": NonNullable<Json>,"built_at": string,"built_on": string,"source": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "arrangement": NonNullable<Json>,"built_at"?: string,"built_on": string,"source": string,"user_id": string
                  }
                  Update: {
                    "arrangement"?: NonNullable<Json>,"built_at"?: string,"built_on"?: string,"source"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "home_personal_packages_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"home_row_settings": {
                  Row: {
                    "because_on": boolean,"big_pack_departments": (string)[],"big_pack_min_g": number,"big_packs_on": boolean,"brands_on": boolean,"combo_min_orders": number,"combos_on": boolean,"deal_min_pct": number,"deals_on": boolean,"different_on": boolean,"different_words": (string)[],"festival_week_days": number,"fresh_on": boolean,"fresh_shelf_days": number,"id": boolean,"morning_share_pct": number,"new_days": number,"new_on": boolean,"package_backstop_minutes": number,"pair_min_orders": number,"recent_on": boolean,"refreshed_at": string | null,"regional_on": boolean,"regional_words": (string)[],"row_items": number,"row_min_items": number,"top_up_on": boolean,"trend_min_orders": number,"trend_ratio": number,"trending_on": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "because_on"?: boolean,"big_pack_departments"?: (string)[],"big_pack_min_g"?: number,"big_packs_on"?: boolean,"brands_on"?: boolean,"combo_min_orders"?: number,"combos_on"?: boolean,"deal_min_pct"?: number,"deals_on"?: boolean,"different_on"?: boolean,"different_words"?: (string)[],"festival_week_days"?: number,"fresh_on"?: boolean,"fresh_shelf_days"?: number,"id"?: boolean,"morning_share_pct"?: number,"new_days"?: number,"new_on"?: boolean,"package_backstop_minutes"?: number,"pair_min_orders"?: number,"recent_on"?: boolean,"refreshed_at"?: string | null,"regional_on"?: boolean,"regional_words"?: (string)[],"row_items"?: number,"row_min_items"?: number,"top_up_on"?: boolean,"trend_min_orders"?: number,"trend_ratio"?: number,"trending_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "because_on"?: boolean,"big_pack_departments"?: (string)[],"big_pack_min_g"?: number,"big_packs_on"?: boolean,"brands_on"?: boolean,"combo_min_orders"?: number,"combos_on"?: boolean,"deal_min_pct"?: number,"deals_on"?: boolean,"different_on"?: boolean,"different_words"?: (string)[],"festival_week_days"?: number,"fresh_on"?: boolean,"fresh_shelf_days"?: number,"id"?: boolean,"morning_share_pct"?: number,"new_days"?: number,"new_on"?: boolean,"package_backstop_minutes"?: number,"pair_min_orders"?: number,"recent_on"?: boolean,"refreshed_at"?: string | null,"regional_on"?: boolean,"regional_words"?: (string)[],"row_items"?: number,"row_min_items"?: number,"top_up_on"?: boolean,"trend_min_orders"?: number,"trend_ratio"?: number,"trending_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "home_row_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"home_store_packages": {
                  Row: {
                    "body": NonNullable<Json>,"build_ms": number | null,"built_at": string,"dirty_at": string | null,"source": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": NonNullable<Json>,"build_ms"?: number | null,"built_at"?: string,"dirty_at"?: string | null,"source": string,"version": string
                  }
                  Update: {
                    "body"?: NonNullable<Json>,"build_ms"?: number | null,"built_at"?: string,"dirty_at"?: string | null,"source"?: string,"version"?: string
                  }
                  Relationships: [
                    
                  ]
                },"household_invites": {
                  Row: {
                    "created_at": string,"created_by": string,"expires_at": string,"household_id": string,"id": string,"stopped_at": string | null,"token_hash": string,"uses": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"expires_at": string,"household_id": string,"id"?: string,"stopped_at"?: string | null,"token_hash": string,"uses"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"expires_at"?: string,"household_id"?: string,"id"?: string,"stopped_at"?: string | null,"token_hash"?: string,"uses"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "household_invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "household_invites_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"household_members": {
                  Row: {
                    "household_id": string,"id": string,"joined_at": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "household_id": string,"id"?: string,"joined_at"?: string,"role": string,"user_id": string
                  }
                  Update: {
                    "household_id"?: string,"id"?: string,"joined_at"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "household_members_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "household_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"household_pings": {
                  Row: {
                    "changed_at": string,"household_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"household_id": string
                  }
                  Update: {
                    "changed_at"?: string,"household_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "household_pings_household_id_fkey"
      columns: ["household_id"]
isOneToOne: true
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"households": {
                  Row: {
                    "created_at": string,"id": string,"payer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"payer_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"payer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "households_payer_id_fkey"
      columns: ["payer_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                },"instant_refund_settings": {
                  Row: {
                    "fee_paise": number,"id": boolean,"is_on": boolean,"max_paise": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "fee_paise"?: number,"id"?: boolean,"is_on"?: boolean,"max_paise"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "fee_paise"?: number,"id"?: boolean,"is_on"?: boolean,"max_paise"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "instant_refund_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory": {
                  Row: {
                    "bin": string | null,"listed": boolean,"listed_by_push": number | null,"price_override": number | null,"product_id": string,"quantity": number,"reserved": number,"store_id": string,"updated_at": string,"waiting_for_stock": boolean,"available": number | null
                  }
                  ComputedFields: "available"
                  Insert: {
                    "bin"?: string | null,"listed"?: boolean,"listed_by_push"?: number | null,"price_override"?: number | null,"product_id": string,"quantity"?: number,"reserved"?: number,"store_id": string,"updated_at"?: string,"waiting_for_stock"?: boolean
                  }
                  Update: {
                    "bin"?: string | null,"listed"?: boolean,"listed_by_push"?: number | null,"price_override"?: number | null,"product_id"?: string,"quantity"?: number,"reserved"?: number,"store_id"?: string,"updated_at"?: string,"waiting_for_stock"?: boolean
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
                    {
      foreignKeyName: "inventory_costs_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_costs_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"item_code_counters": {
                  Row: {
                    "last_serial": number,"prefix": string
                  }
                  ComputedFields: never
                  Insert: {
                    "last_serial"?: number,"prefix": string
                  }
                  Update: {
                    "last_serial"?: number,"prefix"?: string
                  }
                  Relationships: [
                    
                  ]
                },"location_requests": {
                  Row: {
                    "answered_at": string | null,"answered_by": string | null,"area": string | null,"cancelled_at": string | null,"city": string | null,"created_at": string,"expires_at": string,"floor": number | null,"id": string,"landmark": string | null,"lat": number | null,"lift": boolean | null,"line1": string | null,"lng": number | null,"phone": string | null,"pincode": string | null,"receiver_name": string,"share_phone": boolean,"state": string | null,"token_hash": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answered_at"?: string | null,"answered_by"?: string | null,"area"?: string | null,"cancelled_at"?: string | null,"city"?: string | null,"created_at"?: string,"expires_at": string,"floor"?: number | null,"id"?: string,"landmark"?: string | null,"lat"?: number | null,"lift"?: boolean | null,"line1"?: string | null,"lng"?: number | null,"phone"?: string | null,"pincode"?: string | null,"receiver_name": string,"share_phone"?: boolean,"state"?: string | null,"token_hash": string,"user_id": string
                  }
                  Update: {
                    "answered_at"?: string | null,"answered_by"?: string | null,"area"?: string | null,"cancelled_at"?: string | null,"city"?: string | null,"created_at"?: string,"expires_at"?: string,"floor"?: number | null,"id"?: string,"landmark"?: string | null,"lat"?: number | null,"lift"?: boolean | null,"line1"?: string | null,"lng"?: number | null,"phone"?: string | null,"pincode"?: string | null,"receiver_name"?: string,"share_phone"?: boolean,"state"?: string | null,"token_hash"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "location_requests_answered_by_fkey"
      columns: ["answered_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "location_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"login_code_hours": {
                  Row: {
                    "codes": number,"hour": string,"new_customers": number | null,"numbers": number,"refused": number,"verified": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "codes"?: number,"hour": string,"new_customers"?: number | null,"numbers"?: number,"refused"?: number,"verified"?: number | null
                  }
                  Update: {
                    "codes"?: number,"hour"?: string,"new_customers"?: number | null,"numbers"?: number,"refused"?: number,"verified"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"login_code_settings": {
                  Row: {
                    "alert_share": number,"alert_times_usual": number,"id": boolean,"per_hour": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "alert_share"?: number,"alert_times_usual"?: number,"id"?: boolean,"per_hour"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "alert_share"?: number,"alert_times_usual"?: number,"id"?: boolean,"per_hour"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "login_code_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"loose_kinds": {
                  Row: {
                    "base_unit": string,"kind": string,"label": string,"leeway": number,"sizes": (string)[],"sort_order": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "base_unit": string,"kind": string,"label": string,"leeway"?: number,"sizes"?: (string)[],"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "base_unit"?: string,"kind"?: string,"label"?: string,"leeway"?: number,"sizes"?: (string)[],"sort_order"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "loose_kinds_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"market_commodities": {
                  Row: {
                    "active": boolean,"dca_names": (string)[],"exclude_words": (string)[],"key": string,"label": string,"mandi_names": (string)[],"per": string,"words": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"dca_names"?: (string)[],"exclude_words"?: (string)[],"key": string,"label": string,"mandi_names"?: (string)[],"per": string,"words": (string)[]
                  }
                  Update: {
                    "active"?: boolean,"dca_names"?: (string)[],"exclude_words"?: (string)[],"key"?: string,"label"?: string,"mandi_names"?: (string)[],"per"?: string,"words"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"market_prices": {
                  Row: {
                    "commodity": string,"fetched_at": string,"id": number,"max_price": number | null,"min_price": number | null,"per": string,"place": string,"price": number,"price_area": string,"price_date": string,"recommendation_id": string | null,"source": string,"source_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "commodity": string,"fetched_at"?: string,"id"?: number,"max_price"?: number | null,"min_price"?: number | null,"per": string,"place": string,"price": number,"price_area": string,"price_date": string,"recommendation_id"?: string | null,"source": string,"source_url"?: string | null
                  }
                  Update: {
                    "commodity"?: string,"fetched_at"?: string,"id"?: number,"max_price"?: number | null,"min_price"?: number | null,"per"?: string,"place"?: string,"price"?: number,"price_area"?: string,"price_date"?: string,"recommendation_id"?: string | null,"source"?: string,"source_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "market_prices_commodity_fkey"
      columns: ["commodity"]
isOneToOne: false
      referencedRelation: "market_commodities"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "market_prices_price_area_fkey"
      columns: ["price_area"]
isOneToOne: false
      referencedRelation: "price_areas"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "market_prices_recommendation_id_fkey"
      columns: ["recommendation_id"]
isOneToOne: false
      referencedRelation: "ai_recommendations"
      referencedColumns: ["id"]
    }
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
                },"morning_booking_items": {
                  Row: {
                    "booking_id": string,"image_url": string | null,"mrp": number,"name": string,"product_id": string,"quantity": number,"unit_label": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"image_url"?: string | null,"mrp": number,"name": string,"product_id": string,"quantity": number,"unit_label": string,"unit_price": number
                  }
                  Update: {
                    "booking_id"?: string,"image_url"?: string | null,"mrp"?: number,"name"?: string,"product_id"?: string,"quantity"?: number,"unit_label"?: string,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_booking_items_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "morning_bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_booking_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"morning_bookings": {
                  Row: {
                    "address_id": string | null,"address_snapshot": NonNullable<Json>,"booking_number": string,"created_at": string,"deliveries": number,"each_morning": number,"end_message_at": string | null,"ended_at": string | null,"fee_per_morning": number,"fees_total": number,"first_booking": boolean,"free_reason": string | null,"id": string,"items_total": number,"paid_at": string | null,"pattern": (number)[],"status": string,"store_id": string,"total": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_id"?: string | null,"address_snapshot": NonNullable<Json>,"booking_number": string,"created_at"?: string,"deliveries": number,"each_morning": number,"end_message_at"?: string | null,"ended_at"?: string | null,"fee_per_morning"?: number,"fees_total": number,"first_booking": boolean,"free_reason"?: string | null,"id"?: string,"items_total": number,"paid_at"?: string | null,"pattern": (number)[],"status"?: string,"store_id": string,"total": number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "address_id"?: string | null,"address_snapshot"?: NonNullable<Json>,"booking_number"?: string,"created_at"?: string,"deliveries"?: number,"each_morning"?: number,"end_message_at"?: string | null,"ended_at"?: string | null,"fee_per_morning"?: number,"fees_total"?: number,"first_booking"?: boolean,"free_reason"?: string | null,"id"?: string,"items_total"?: number,"paid_at"?: string | null,"pattern"?: (number)[],"status"?: string,"store_id"?: string,"total"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_bookings_address_id_fkey"
      columns: ["address_id"]
isOneToOne: false
      referencedRelation: "addresses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_bookings_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_bookings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"morning_day_items": {
                  Row: {
                    "day_id": string,"id": number,"payment_id": string | null,"product_id": string,"quantity": number,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "day_id": string,"id"?: never,"payment_id"?: string | null,"product_id": string,"quantity": number,"unit_price": number
                  }
                  Update: {
                    "day_id"?: string,"id"?: never,"payment_id"?: string | null,"product_id"?: string,"quantity"?: number,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_day_items_day_id_fkey"
      columns: ["day_id"]
isOneToOne: false
      referencedRelation: "morning_days"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_day_items_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "morning_payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_day_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"morning_days": {
                  Row: {
                    "bag": string | null,"booking_id": string,"created_at": string,"fee": number,"id": string,"kind": string,"moved_from": string | null,"on_date": string,"order_id": string | null,"payment_id": string | null,"photo_at": string | null,"photo_path": string | null,"round": number | null,"seq": number | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bag"?: string | null,"booking_id": string,"created_at"?: string,"fee"?: number,"id"?: string,"kind"?: string,"moved_from"?: string | null,"on_date": string,"order_id"?: string | null,"payment_id"?: string | null,"photo_at"?: string | null,"photo_path"?: string | null,"round"?: number | null,"seq"?: number | null,"status"?: string
                  }
                  Update: {
                    "bag"?: string | null,"booking_id"?: string,"created_at"?: string,"fee"?: number,"id"?: string,"kind"?: string,"moved_from"?: string | null,"on_date"?: string,"order_id"?: string | null,"payment_id"?: string | null,"photo_at"?: string | null,"photo_path"?: string | null,"round"?: number | null,"seq"?: number | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_days_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "morning_bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_days_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_days_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "morning_payments"
      referencedColumns: ["id"]
    }
                  ]
                },"morning_items": {
                  Row: {
                    "added_at": string,"added_by": string | null,"name": string,"product_id": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"name": string,"product_id": string,"sort"?: number
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"name"?: string,"product_id"?: string,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_items_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: true
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"morning_levels": {
                  Row: {
                    "key": string,"level": number | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"level"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "key"?: string,"level"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_levels_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"morning_payment_attempts": {
                  Row: {
                    "amount": number,"created_at": string,"payment_id": string,"provider_order_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"payment_id": string,"provider_order_id": string,"status"?: string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"payment_id"?: string,"provider_order_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_payment_attempts_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "morning_payments"
      referencedColumns: ["id"]
    }
                  ]
                },"morning_payments": {
                  Row: {
                    "amount": number,"applied_at": string | null,"applied_note": string | null,"booking_id": string,"change": NonNullable<Json>,"created_at": string,"id": string,"kind": string,"method": Database["public"]['Enums']["payment_method"] | null,"paid_at": string | null,"provider": string,"provider_order_id": string | null,"provider_payment_id": string | null,"raw": Json | null,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"applied_at"?: string | null,"applied_note"?: string | null,"booking_id": string,"change"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"kind": string,"method"?: Database["public"]['Enums']["payment_method"] | null,"paid_at"?: string | null,"provider"?: string,"provider_order_id"?: string | null,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount"?: number,"applied_at"?: string | null,"applied_note"?: string | null,"booking_id"?: string,"change"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"kind"?: string,"method"?: Database["public"]['Enums']["payment_method"] | null,"paid_at"?: string | null,"provider"?: string,"provider_order_id"?: string | null,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_payments_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "morning_bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "morning_payments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"morning_settings": {
                  Row: {
                    "cutoff": string,"doors_per_round": number,"end_message_on": boolean,"id": boolean,"make_at": string,"store_ids": (string)[],"unknown_cost_margin_pct": number,"updated_at": string,"updated_by": string | null,"window_from": string,"window_to": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cutoff"?: string,"doors_per_round"?: number,"end_message_on"?: boolean,"id"?: boolean,"make_at"?: string,"store_ids"?: (string)[],"unknown_cost_margin_pct"?: number,"updated_at"?: string,"updated_by"?: string | null,"window_from"?: string,"window_to"?: string
                  }
                  Update: {
                    "cutoff"?: string,"doors_per_round"?: number,"end_message_on"?: boolean,"id"?: boolean,"make_at"?: string,"store_ids"?: (string)[],"unknown_cost_margin_pct"?: number,"updated_at"?: string,"updated_by"?: string | null,"window_from"?: string,"window_to"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "morning_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_prefs": {
                  Row: {
                    "business_messages": boolean | null,"offers": string,"order_updates": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_messages"?: boolean | null,"offers"?: string,"order_updates"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "business_messages"?: boolean | null,"offers"?: string,"order_updates"?: boolean,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_prefs_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_admin_messages": {
                  Row: {
                    "audience": string,"body": string,"cancelled_at": string | null,"cancelled_by": string | null,"category_id": string | null,"created_at": string,"created_by": string,"finished_at": string | null,"id": string,"opens": NonNullable<Json>,"reach": number,"section": string | null,"send_at": string,"status": string,"store_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "audience"?: string,"body": string,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"category_id"?: string | null,"created_at"?: string,"created_by": string,"finished_at"?: string | null,"id"?: string,"opens"?: NonNullable<Json>,"reach"?: number,"section"?: string | null,"send_at": string,"status"?: string,"store_id"?: string | null
                  }
                  Update: {
                    "audience"?: string,"body"?: string,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"category_id"?: string | null,"created_at"?: string,"created_by"?: string,"finished_at"?: string | null,"id"?: string,"opens"?: NonNullable<Json>,"reach"?: number,"section"?: string | null,"send_at"?: string,"status"?: string,"store_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_admin_messages_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_admin_messages_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_admin_messages_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_admin_messages_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_habits": {
                  Row: {
                    "buys": number,"due_at": string | null,"group_key": string | null,"item_key": string,"last_amount": number,"last_bought_at": string,"last_in_window": boolean | null,"learned_at": string,"product_id": string | null,"relearned_at": string | null,"status": string,"stops_at": string | null,"user_id": string,"usual_gap_days": number | null,"window_opens_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "buys": number,"due_at"?: string | null,"group_key"?: string | null,"item_key": string,"last_amount": number,"last_bought_at": string,"last_in_window"?: boolean | null,"learned_at"?: string,"product_id"?: string | null,"relearned_at"?: string | null,"status": string,"stops_at"?: string | null,"user_id": string,"usual_gap_days"?: number | null,"window_opens_at"?: string | null
                  }
                  Update: {
                    "buys"?: number,"due_at"?: string | null,"group_key"?: string | null,"item_key"?: string,"last_amount"?: number,"last_bought_at"?: string,"last_in_window"?: boolean | null,"learned_at"?: string,"product_id"?: string | null,"relearned_at"?: string | null,"status"?: string,"stops_at"?: string | null,"user_id"?: string,"usual_gap_days"?: number | null,"window_opens_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_habits_group_key_fkey"
      columns: ["group_key"]
isOneToOne: false
      referencedRelation: "notify_item_groups"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "notify_habits_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_habits_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_item_groups": {
                  Row: {
                    "category_slugs": (string)[],"key": string,"label": string,"phrase": string,"search_word": string,"sort_order": number,"words": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "category_slugs"?: (string)[],"key": string,"label": string,"phrase": string,"search_word": string,"sort_order"?: number,"words"?: (string)[]
                  }
                  Update: {
                    "category_slugs"?: (string)[],"key"?: string,"label"?: string,"phrase"?: string,"search_word"?: string,"sort_order"?: number,"words"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"notify_log": {
                  Row: {
                    "action": string,"admin_id": string | null,"at": string,"detail": Json | null,"id": number,"message_id": string | null,"phrase_id": string | null,"suggestion_id": string | null,"topic_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"admin_id"?: string | null,"at"?: string,"detail"?: Json | null,"id"?: never,"message_id"?: string | null,"phrase_id"?: string | null,"suggestion_id"?: string | null,"topic_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"admin_id"?: string | null,"at"?: string,"detail"?: Json | null,"id"?: never,"message_id"?: string | null,"phrase_id"?: string | null,"suggestion_id"?: string | null,"topic_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_log_admin_id_fkey"
      columns: ["admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_log_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "notify_admin_messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_log_phrase_id_fkey"
      columns: ["phrase_id"]
isOneToOne: false
      referencedRelation: "notify_phrases"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_log_suggestion_id_fkey"
      columns: ["suggestion_id"]
isOneToOne: false
      referencedRelation: "notify_suggestions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_log_topic_id_fkey"
      columns: ["topic_id"]
isOneToOne: false
      referencedRelation: "notify_topics"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_phrases": {
                  Row: {
                    "added_by": string | null,"body": string,"created_at": string,"id": string,"names": (string)[],"recommendation_id": string | null,"retired_at": string | null,"retired_by": string | null,"source": string,"status": string,"topic_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"body": string,"created_at"?: string,"id"?: string,"names"?: (string)[],"recommendation_id"?: string | null,"retired_at"?: string | null,"retired_by"?: string | null,"source"?: string,"status"?: string,"topic_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "added_by"?: string | null,"body"?: string,"created_at"?: string,"id"?: string,"names"?: (string)[],"recommendation_id"?: string | null,"retired_at"?: string | null,"retired_by"?: string | null,"source"?: string,"status"?: string,"topic_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_phrases_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_phrases_recommendation_id_fkey"
      columns: ["recommendation_id"]
isOneToOne: false
      referencedRelation: "ai_recommendations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_phrases_retired_by_fkey"
      columns: ["retired_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_phrases_topic_id_fkey"
      columns: ["topic_id"]
isOneToOne: false
      referencedRelation: "notify_topics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_phrases_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_sends": {
                  Row: {
                    "admin_message_id": string | null,"body": string,"devices": number | null,"error": string | null,"hook": string,"id": string,"item_keys": (string)[],"kind": string,"occasion": string,"opened_at": string | null,"opens": NonNullable<Json>,"order_id": string | null,"phrase_id": string | null,"planned_at": string,"posted_at": string | null,"product_id": string | null,"product_ids": (string)[],"sent_at": string | null,"sms": string | null,"status": string,"store_id": string | null,"title": string,"topic_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_message_id"?: string | null,"body": string,"devices"?: number | null,"error"?: string | null,"hook": string,"id"?: string,"item_keys"?: (string)[],"kind"?: string,"occasion": string,"opened_at"?: string | null,"opens"?: NonNullable<Json>,"order_id"?: string | null,"phrase_id"?: string | null,"planned_at"?: string,"posted_at"?: string | null,"product_id"?: string | null,"product_ids"?: (string)[],"sent_at"?: string | null,"sms"?: string | null,"status"?: string,"store_id"?: string | null,"title": string,"topic_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "admin_message_id"?: string | null,"body"?: string,"devices"?: number | null,"error"?: string | null,"hook"?: string,"id"?: string,"item_keys"?: (string)[],"kind"?: string,"occasion"?: string,"opened_at"?: string | null,"opens"?: NonNullable<Json>,"order_id"?: string | null,"phrase_id"?: string | null,"planned_at"?: string,"posted_at"?: string | null,"product_id"?: string | null,"product_ids"?: (string)[],"sent_at"?: string | null,"sms"?: string | null,"status"?: string,"store_id"?: string | null,"title"?: string,"topic_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_sends_admin_message_id_fkey"
      columns: ["admin_message_id"]
isOneToOne: false
      referencedRelation: "notify_admin_messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_sends_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_sends_phrase_id_fkey"
      columns: ["phrase_id"]
isOneToOne: false
      referencedRelation: "notify_phrases"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_sends_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_sends_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_sends_topic_id_fkey"
      columns: ["topic_id"]
isOneToOne: false
      referencedRelation: "notify_topics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_sends_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_settings": {
                  Row: {
                    "festival_days": number,"group_items": boolean,"habit_factor": number,"id": boolean,"is_on": boolean,"min_buys": number,"min_gap_hours": number,"month_days": number,"monthly_recent_days": number,"morning_from": string,"morning_to": string,"no_same_hook": boolean,"pack_adjust": boolean,"per_occasion": number,"skip_offers_off": boolean,"store_hours_only": boolean,"updated_at": string,"updated_by": string | null,"weekend_from": string,"weekend_from_dow": number,"weekend_to": string,"weekend_to_dow": number,"window_days": number
                  }
                  ComputedFields: never
                  Insert: {
                    "festival_days"?: number,"group_items"?: boolean,"habit_factor"?: number,"id"?: boolean,"is_on"?: boolean,"min_buys"?: number,"min_gap_hours"?: number,"month_days"?: number,"monthly_recent_days"?: number,"morning_from"?: string,"morning_to"?: string,"no_same_hook"?: boolean,"pack_adjust"?: boolean,"per_occasion"?: number,"skip_offers_off"?: boolean,"store_hours_only"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"weekend_from"?: string,"weekend_from_dow"?: number,"weekend_to"?: string,"weekend_to_dow"?: number,"window_days"?: number
                  }
                  Update: {
                    "festival_days"?: number,"group_items"?: boolean,"habit_factor"?: number,"id"?: boolean,"is_on"?: boolean,"min_buys"?: number,"min_gap_hours"?: number,"month_days"?: number,"monthly_recent_days"?: number,"morning_from"?: string,"morning_to"?: string,"no_same_hook"?: boolean,"pack_adjust"?: boolean,"per_occasion"?: number,"skip_offers_off"?: boolean,"store_hours_only"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"weekend_from"?: string,"weekend_from_dow"?: number,"weekend_to"?: string,"weekend_to_dow"?: number,"window_days"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_state": {
                  Row: {
                    "full_learned_at": string | null,"id": boolean,"learned_at": string | null,"planned_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "full_learned_at"?: string | null,"id"?: boolean,"learned_at"?: string | null,"planned_at"?: string | null
                  }
                  Update: {
                    "full_learned_at"?: string | null,"id"?: boolean,"learned_at"?: string | null,"planned_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"notify_suggestions": {
                  Row: {
                    "created_at": string,"decided_at": string | null,"decided_by": string | null,"id": string,"kind": string,"phrase": string,"problems": (string)[],"recommendation_id": string,"result_phrase_id": string | null,"result_topic_id": string | null,"status": string,"topic": Json | null,"topic_id": string | null,"why": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"kind": string,"phrase": string,"problems"?: (string)[],"recommendation_id": string,"result_phrase_id"?: string | null,"result_topic_id"?: string | null,"status"?: string,"topic"?: Json | null,"topic_id"?: string | null,"why"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"kind"?: string,"phrase"?: string,"problems"?: (string)[],"recommendation_id"?: string,"result_phrase_id"?: string | null,"result_topic_id"?: string | null,"status"?: string,"topic"?: Json | null,"topic_id"?: string | null,"why"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_suggestions_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_suggestions_recommendation_id_fkey"
      columns: ["recommendation_id"]
isOneToOne: false
      referencedRelation: "ai_recommendations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_suggestions_result_phrase_id_fkey"
      columns: ["result_phrase_id"]
isOneToOne: false
      referencedRelation: "notify_phrases"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_suggestions_result_topic_id_fkey"
      columns: ["result_topic_id"]
isOneToOne: false
      referencedRelation: "notify_topics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_suggestions_topic_id_fkey"
      columns: ["topic_id"]
isOneToOne: false
      referencedRelation: "notify_topics"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_topics": {
                  Row: {
                    "audience": string,"created_at": string,"created_by": string | null,"date_from": string | null,"date_to": string | null,"extra_words": (string)[],"id": string,"is_system": boolean,"key": string,"mentions": (string)[],"name": string,"occasion": string,"opens": string,"sort_order": number,"status": string,"time_from": string | null,"time_to": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "audience"?: string,"created_at"?: string,"created_by"?: string | null,"date_from"?: string | null,"date_to"?: string | null,"extra_words"?: (string)[],"id"?: string,"is_system"?: boolean,"key": string,"mentions"?: (string)[],"name": string,"occasion": string,"opens": string,"sort_order"?: number,"status"?: string,"time_from"?: string | null,"time_to"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "audience"?: string,"created_at"?: string,"created_by"?: string | null,"date_from"?: string | null,"date_to"?: string | null,"extra_words"?: (string)[],"id"?: string,"is_system"?: boolean,"key"?: string,"mentions"?: (string)[],"name"?: string,"occasion"?: string,"opens"?: string,"sort_order"?: number,"status"?: string,"time_from"?: string | null,"time_to"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_topics_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notify_topics_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"open_waitlist": {
                  Row: {
                    "area": string,"area_key": string | null,"business_name": string | null,"business_type": string | null,"consent_at": string,"created_at": string,"for_business": boolean,"id": string,"lat": number | null,"lng": number | null,"name": string,"open_message": string | null,"open_queued_at": string | null,"open_queued_by": string | null,"open_sent_at": string | null,"open_store_id": string | null,"open_tried_at": string | null,"open_tries": number,"phone": string,"pincode": string | null,"push_state": string | null,"push_token": string | null,"sms_skipped": boolean,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area": string,"area_key"?: never,"business_name"?: string | null,"business_type"?: string | null,"consent_at"?: string,"created_at"?: string,"for_business"?: boolean,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name": string,"open_message"?: string | null,"open_queued_at"?: string | null,"open_queued_by"?: string | null,"open_sent_at"?: string | null,"open_store_id"?: string | null,"open_tried_at"?: string | null,"open_tries"?: number,"phone": string,"pincode"?: string | null,"push_state"?: string | null,"push_token"?: string | null,"sms_skipped"?: boolean,"source": string
                  }
                  Update: {
                    "area"?: string,"area_key"?: never,"business_name"?: string | null,"business_type"?: string | null,"consent_at"?: string,"created_at"?: string,"for_business"?: boolean,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name"?: string,"open_message"?: string | null,"open_queued_at"?: string | null,"open_queued_by"?: string | null,"open_sent_at"?: string | null,"open_store_id"?: string | null,"open_tried_at"?: string | null,"open_tries"?: number,"phone"?: string,"pincode"?: string | null,"push_state"?: string | null,"push_token"?: string | null,"sms_skipped"?: boolean,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "open_waitlist_open_queued_by_fkey"
      columns: ["open_queued_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "open_waitlist_open_store_id_fkey"
      columns: ["open_store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"open_waitlist_log": {
                  Row: {
                    "action": string,"admin_id": string | null,"area": string | null,"at": string,"count": number,"id": number,"phone_end": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"admin_id"?: string | null,"area"?: string | null,"at"?: string,"count": number,"id"?: never,"phone_end"?: string | null
                  }
                  Update: {
                    "action"?: string,"admin_id"?: string | null,"area"?: string | null,"at"?: string,"count"?: number,"id"?: never,"phone_end"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "open_waitlist_log_admin_id_fkey"
      columns: ["admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"open_waitlist_sends": {
                  Row: {
                    "at": string,"channel": string,"id": number,"list": string,"phone_end": string | null,"result": string,"signup_ids": (string)[],"store_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"channel": string,"id"?: never,"list": string,"phone_end"?: string | null,"result": string,"signup_ids": (string)[],"store_id"?: string | null
                  }
                  Update: {
                    "at"?: string,"channel"?: string,"id"?: never,"list"?: string,"phone_end"?: string | null,"result"?: string,"signup_ids"?: (string)[],"store_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "open_waitlist_sends_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"open_waitlist_tries": {
                  Row: {
                    "at": string,"device": string,"id": number,"network": string | null,"outcome": string,"phone_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"device": string,"id"?: never,"network"?: string | null,"outcome": string,"phone_hash": string
                  }
                  Update: {
                    "at"?: string,"device"?: string,"id"?: never,"network"?: string | null,"outcome"?: string,"phone_hash"?: string
                  }
                  Relationships: [
                    
                  ]
                },"opening_soon_settings": {
                  Row: {
                    "city": string,"id": boolean,"is_on": boolean,"planned_areas": (string)[],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city"?: string,"id"?: boolean,"is_on"?: boolean,"planned_areas"?: (string)[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "city"?: string,"id"?: boolean,"is_on"?: boolean,"planned_areas"?: (string)[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "opening_soon_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ops_report_rules": {
                  Row: {
                    "bag_kg": number,"id": boolean,"store_reach_m": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bag_kg"?: number,"id"?: boolean,"store_reach_m"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "bag_kg"?: number,"id"?: boolean,"store_reach_m"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ops_report_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"order_acks": {
                  Row: {
                    "acked_at": string,"acked_by": string | null,"order_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acked_at"?: string,"acked_by"?: string | null,"order_id": string
                  }
                  Update: {
                    "acked_at"?: string,"acked_by"?: string | null,"order_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_acks_acked_by_fkey"
      columns: ["acked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_acks_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_adjustments": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"destination": string,"id": string,"item_name": string,"kind": string,"note": string,"order_id": string,"refund_id": string | null,"to_wallet": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"destination": string,"id"?: string,"item_name": string,"kind": string,"note": string,"order_id": string,"refund_id"?: string | null,"to_wallet"?: number
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"destination"?: string,"id"?: string,"item_name"?: string,"kind"?: string,"note"?: string,"order_id"?: string,"refund_id"?: string | null,"to_wallet"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_adjustments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_adjustments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_adjustments_refund_id_fkey"
      columns: ["refund_id"]
isOneToOne: false
      referencedRelation: "refunds"
      referencedColumns: ["id"]
    }
                  ]
                },"order_bag_costs": {
                  Row: {
                    "bag_cost": number,"created_at": string,"order_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bag_cost": number,"created_at"?: string,"order_id": string
                  }
                  Update: {
                    "bag_cost"?: number,"created_at"?: string,"order_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"order_check_log": {
                  Row: {
                    "at": string,"checked_by": string | null,"code": string | null,"how": string,"id": number,"order_id": string,"order_item_id": string | null,"outcome": string,"quantity": number | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"checked_by"?: string | null,"code"?: string | null,"how": string,"id"?: never,"order_id": string,"order_item_id"?: string | null,"outcome": string,"quantity"?: number | null,"store_id": string
                  }
                  Update: {
                    "at"?: string,"checked_by"?: string | null,"code"?: string | null,"how"?: string,"id"?: never,"order_id"?: string,"order_item_id"?: string | null,"outcome"?: string,"quantity"?: number | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_check_log_checked_by_fkey"
      columns: ["checked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_check_log_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_check_log_order_item_id_fkey"
      columns: ["order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_check_log_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"order_customer_copies": {
                  Row: {
                    "created_at": string,"edits": NonNullable<Json>,"order_id": string,"snapshot": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"edits"?: NonNullable<Json>,"order_id": string,"snapshot": NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"edits"?: NonNullable<Json>,"order_id"?: string,"snapshot"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"order_delivery_codes": {
                  Row: {
                    "code": string,"created_at": string,"order_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"order_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"order_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_delivery_codes_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_door": {
                  Row: {
                    "arrived_at": string | null,"arrived_m": number | null,"away_reason": string | null,"calls_made": number | null,"calls_needed": number | null,"code_override_at": string | null,"code_override_by": string | null,"code_override_note": string | null,"delivered_m": number | null,"flag_cleared_at": string | null,"flag_cleared_by": string | null,"flag_note": string | null,"flagged_at": string | null,"gave_up_at": string | null,"gave_up_kind": string | null,"gave_up_m": number | null,"mock_at": string | null,"mock_checked_at": string | null,"mock_checked_by": string | null,"mock_genuine": boolean | null,"mock_note": string | null,"order_id": string,"rider_id": string | null,"updated_at": string,"wait_min": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "arrived_at"?: string | null,"arrived_m"?: number | null,"away_reason"?: string | null,"calls_made"?: number | null,"calls_needed"?: number | null,"code_override_at"?: string | null,"code_override_by"?: string | null,"code_override_note"?: string | null,"delivered_m"?: number | null,"flag_cleared_at"?: string | null,"flag_cleared_by"?: string | null,"flag_note"?: string | null,"flagged_at"?: string | null,"gave_up_at"?: string | null,"gave_up_kind"?: string | null,"gave_up_m"?: number | null,"mock_at"?: string | null,"mock_checked_at"?: string | null,"mock_checked_by"?: string | null,"mock_genuine"?: boolean | null,"mock_note"?: string | null,"order_id": string,"rider_id"?: string | null,"updated_at"?: string,"wait_min"?: number | null
                  }
                  Update: {
                    "arrived_at"?: string | null,"arrived_m"?: number | null,"away_reason"?: string | null,"calls_made"?: number | null,"calls_needed"?: number | null,"code_override_at"?: string | null,"code_override_by"?: string | null,"code_override_note"?: string | null,"delivered_m"?: number | null,"flag_cleared_at"?: string | null,"flag_cleared_by"?: string | null,"flag_note"?: string | null,"flagged_at"?: string | null,"gave_up_at"?: string | null,"gave_up_kind"?: string | null,"gave_up_m"?: number | null,"mock_at"?: string | null,"mock_checked_at"?: string | null,"mock_checked_by"?: string | null,"mock_genuine"?: boolean | null,"mock_note"?: string | null,"order_id"?: string,"rider_id"?: string | null,"updated_at"?: string,"wait_min"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_door_code_override_by_fkey"
      columns: ["code_override_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_door_flag_cleared_by_fkey"
      columns: ["flag_cleared_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_door_mock_checked_by_fkey"
      columns: ["mock_checked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_door_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_door_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"order_door_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"distance_m": number | null,"id": string,"kind": string,"lat": number | null,"lng": number | null,"mocked": boolean,"note": string | null,"order_id": string,"rider_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"distance_m"?: number | null,"id"?: string,"kind": string,"lat"?: number | null,"lng"?: number | null,"mocked"?: boolean,"note"?: string | null,"order_id": string,"rider_id"?: string | null
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"distance_m"?: number | null,"id"?: string,"kind"?: string,"lat"?: number | null,"lng"?: number | null,"mocked"?: boolean,"note"?: string | null,"order_id"?: string,"rider_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_door_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_door_events_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_door_events_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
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
                },"order_item_checks": {
                  Row: {
                    "checked": number,"cold_bag": boolean | null,"order_id": string,"order_item_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "checked"?: number,"cold_bag"?: boolean | null,"order_id": string,"order_item_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "checked"?: number,"cold_bag"?: boolean | null,"order_id"?: string,"order_item_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_item_checks_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_item_checks_order_item_id_fkey"
      columns: ["order_item_id"]
isOneToOne: true
      referencedRelation: "order_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_item_checks_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                },"order_item_expiries": {
                  Row: {
                    "batch_expiry": string | null,"batch_id": string | null,"days_left": number,"expiry_date": string,"id": number,"order_id": string,"order_item_id": string,"outcome": string,"product_id": string,"quantity": number,"store_id": string,"typed_at": string,"typed_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_expiry"?: string | null,"batch_id"?: string | null,"days_left": number,"expiry_date": string,"id"?: never,"order_id": string,"order_item_id": string,"outcome": string,"product_id": string,"quantity": number,"store_id": string,"typed_at"?: string,"typed_by"?: string | null
                  }
                  Update: {
                    "batch_expiry"?: string | null,"batch_id"?: string | null,"days_left"?: number,"expiry_date"?: string,"id"?: never,"order_id"?: string,"order_item_id"?: string,"outcome"?: string,"product_id"?: string,"quantity"?: number,"store_id"?: string,"typed_at"?: string,"typed_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_item_expiries_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "stock_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_item_expiries_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_item_expiries_order_item_id_fkey"
      columns: ["order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_item_expiries_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_item_expiries_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_item_expiries_typed_by_fkey"
      columns: ["typed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"order_items": {
                  Row: {
                    "basin_amount": number | null,"basin_unit": string | null,"change": string | null,"gst_rate": number,"hsn_code": string | null,"id": string,"image_url": string | null,"line_total": number,"mrp": number,"name": string,"order_id": string,"original_quantity": number | null,"price_kept_at": string | null,"product_id": string,"quantity": number,"substitute_for": string | null,"tax_amount": number,"taxable_value": number,"unit_label": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "basin_amount"?: number | null,"basin_unit"?: string | null,"change"?: string | null,"gst_rate"?: number,"hsn_code"?: string | null,"id"?: string,"image_url"?: string | null,"line_total": number,"mrp": number,"name": string,"order_id": string,"original_quantity"?: number | null,"price_kept_at"?: string | null,"product_id": string,"quantity": number,"substitute_for"?: string | null,"tax_amount": number,"taxable_value": number,"unit_label": string,"unit_price": number
                  }
                  Update: {
                    "basin_amount"?: number | null,"basin_unit"?: string | null,"change"?: string | null,"gst_rate"?: number,"hsn_code"?: string | null,"id"?: string,"image_url"?: string | null,"line_total"?: number,"mrp"?: number,"name"?: string,"order_id"?: string,"original_quantity"?: number | null,"price_kept_at"?: string | null,"product_id"?: string,"quantity"?: number,"substitute_for"?: string | null,"tax_amount"?: number,"taxable_value"?: number,"unit_label"?: string,"unit_price"?: number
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
    },{
      foreignKeyName: "order_items_substitute_for_fkey"
      columns: ["substitute_for"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["id"]
    }
                  ]
                },"order_notes": {
                  Row: {
                    "author_id": string | null,"body": string,"created_at": string,"id": string,"order_id": string,"show_to_rider": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"created_at"?: string,"id"?: string,"order_id": string,"show_to_rider"?: boolean
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"created_at"?: string,"id"?: string,"order_id"?: string,"show_to_rider"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_notes_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_notes_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_ratings": {
                  Row: {
                    "created_at": string,"note": string | null,"order_id": string,"rating": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"note"?: string | null,"order_id": string,"rating": number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"note"?: string | null,"order_id"?: string,"rating"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_ratings_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_ratings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"order_retrips": {
                  Row: {
                    "amount": number,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"id": string,"limit_kg": number,"low_kg": number,"margin_pct": number,"note": string | null,"order_id": string,"requested_at": string,"requested_by": string | null,"rider_id": string | null,"status": string,"tab_entry_id": string | null,"vehicle_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"id"?: string,"limit_kg": number,"low_kg": number,"margin_pct": number,"note"?: string | null,"order_id": string,"requested_at"?: string,"requested_by"?: string | null,"rider_id"?: string | null,"status"?: string,"tab_entry_id"?: string | null,"vehicle_type": string
                  }
                  Update: {
                    "amount"?: number,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"id"?: string,"limit_kg"?: number,"low_kg"?: number,"margin_pct"?: number,"note"?: string | null,"order_id"?: string,"requested_at"?: string,"requested_by"?: string | null,"rider_id"?: string | null,"status"?: string,"tab_entry_id"?: string | null,"vehicle_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_retrips_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_retrips_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_retrips_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_retrips_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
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
                },"order_shares": {
                  Row: {
                    "created_at": string,"id": string,"order_id": string,"stopped_at": string | null,"token_hash": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"order_id": string,"stopped_at"?: string | null,"token_hash": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"order_id"?: string,"stopped_at"?: string | null,"token_hash"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_shares_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_shares_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"order_wait_alerts": {
                  Row: {
                    "admin_people": number,"admins_alerted_at": string | null,"cancel_offered_at": string | null,"order_id": string,"store_alerted_at": string | null,"store_people": number,"waiting_since": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_people"?: number,"admins_alerted_at"?: string | null,"cancel_offered_at"?: string | null,"order_id": string,"store_alerted_at"?: string | null,"store_people"?: number,"waiting_since": string
                  }
                  Update: {
                    "admin_people"?: number,"admins_alerted_at"?: string | null,"cancel_offered_at"?: string | null,"order_id"?: string,"store_alerted_at"?: string | null,"store_people"?: number,"waiting_since"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_wait_alerts_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"order_wait_rules": {
                  Row: {
                    "admins_after_min": number,"b2b_cancel_min": number,"b2b_store_min": number,"id": boolean,"ten_min_cancel_min": number,"ten_min_store_min": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admins_after_min"?: number,"b2b_cancel_min"?: number,"b2b_store_min"?: number,"id"?: boolean,"ten_min_cancel_min"?: number,"ten_min_store_min"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "admins_after_min"?: number,"b2b_cancel_min"?: number,"b2b_store_min"?: number,"id"?: boolean,"ten_min_cancel_min"?: number,"ten_min_store_min"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_wait_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ordering_settings": {
                  Row: {
                    "customer_ordering_open": boolean,"id": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "customer_ordering_open"?: boolean,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "customer_ordering_open"?: boolean,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ordering_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"orders": {
                  Row: {
                    "address_snapshot": NonNullable<Json>,"b2b_use_wallet": boolean | null,"bag_fee": number,"bill_photo_path": string | null,"brand_id": string,"business_snapshot": Json | null,"cancel_reason": string | null,"cancelled_at": string | null,"carry_bags": boolean | null,"channel": string,"coupon_code": string | null,"created_at": string,"customer_note": string | null,"deliver_from": string | null,"deliver_to": string | null,"delivered_at": string | null,"delivery_fee": number,"discount": number,"for_whom": string,"handling_fee": number,"id": string,"legal_entity_id": string,"order_number": string,"payment_method": Database["public"]['Enums']["payment_method"],"photo_request_id": string | null,"promised_at": string | null,"redelivery_fee": number,"respond_by": string | null,"rider_id": string | null,"slot_end": string | null,"slot_start": string | null,"small_order_fee": number,"standing_billed_at": string | null,"standing_estimate": number | null,"standing_order_id": string | null,"standing_prepaid": boolean | null,"status": Database["public"]['Enums']["order_status"],"store_id": string,"substitution_pref": Json | null,"subtotal": number,"tip": number,"total": number,"updated_at": string,"user_id": string,"wallet_paid": number
                  }
                  ComputedFields: never
                  Insert: {
                    "address_snapshot": NonNullable<Json>,"b2b_use_wallet"?: boolean | null,"bag_fee"?: number,"bill_photo_path"?: string | null,"brand_id": string,"business_snapshot"?: Json | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"carry_bags"?: boolean | null,"channel": string,"coupon_code"?: string | null,"created_at"?: string,"customer_note"?: string | null,"deliver_from"?: string | null,"deliver_to"?: string | null,"delivered_at"?: string | null,"delivery_fee"?: number,"discount"?: number,"for_whom"?: string,"handling_fee"?: number,"id"?: string,"legal_entity_id": string,"order_number": string,"payment_method": Database["public"]['Enums']["payment_method"],"photo_request_id"?: string | null,"promised_at"?: string | null,"redelivery_fee"?: number,"respond_by"?: string | null,"rider_id"?: string | null,"slot_end"?: string | null,"slot_start"?: string | null,"small_order_fee"?: number,"standing_billed_at"?: string | null,"standing_estimate"?: number | null,"standing_order_id"?: string | null,"standing_prepaid"?: boolean | null,"status"?: Database["public"]['Enums']["order_status"],"store_id": string,"substitution_pref"?: Json | null,"subtotal": number,"tip"?: number,"total": number,"updated_at"?: string,"user_id": string,"wallet_paid"?: number
                  }
                  Update: {
                    "address_snapshot"?: NonNullable<Json>,"b2b_use_wallet"?: boolean | null,"bag_fee"?: number,"bill_photo_path"?: string | null,"brand_id"?: string,"business_snapshot"?: Json | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"carry_bags"?: boolean | null,"channel"?: string,"coupon_code"?: string | null,"created_at"?: string,"customer_note"?: string | null,"deliver_from"?: string | null,"deliver_to"?: string | null,"delivered_at"?: string | null,"delivery_fee"?: number,"discount"?: number,"for_whom"?: string,"handling_fee"?: number,"id"?: string,"legal_entity_id"?: string,"order_number"?: string,"payment_method"?: Database["public"]['Enums']["payment_method"],"photo_request_id"?: string | null,"promised_at"?: string | null,"redelivery_fee"?: number,"respond_by"?: string | null,"rider_id"?: string | null,"slot_end"?: string | null,"slot_start"?: string | null,"small_order_fee"?: number,"standing_billed_at"?: string | null,"standing_estimate"?: number | null,"standing_order_id"?: string | null,"standing_prepaid"?: boolean | null,"status"?: Database["public"]['Enums']["order_status"],"store_id"?: string,"substitution_pref"?: Json | null,"subtotal"?: number,"tip"?: number,"total"?: number,"updated_at"?: string,"user_id"?: string,"wallet_paid"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_photo_request_fk"
      columns: ["photo_request_id"]
isOneToOne: false
      referencedRelation: "photo_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_standing_order_id_fkey"
      columns: ["standing_order_id"]
isOneToOne: false
      referencedRelation: "standing_orders"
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
                },"out_of_area_checks": {
                  Row: {
                    "cell_lat": number,"cell_lng": number,"day": string,"section": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cell_lat": number,"cell_lng": number,"day": string,"section": string
                  }
                  Update: {
                    "cell_lat"?: number,"cell_lng"?: number,"day"?: string,"section"?: string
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
                },"packing_calls": {
                  Row: {
                    "created_at": string,"id": string,"order_id": string,"order_item_id": string,"outcome": string,"pick_failure_id": string | null,"product_id": string,"quantity": number,"recorded_by": string | null,"refunded": number,"replacement_product_id": string | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"order_id": string,"order_item_id": string,"outcome": string,"pick_failure_id"?: string | null,"product_id": string,"quantity": number,"recorded_by"?: string | null,"refunded"?: number,"replacement_product_id"?: string | null,"store_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"order_id"?: string,"order_item_id"?: string,"outcome"?: string,"pick_failure_id"?: string | null,"product_id"?: string,"quantity"?: number,"recorded_by"?: string | null,"refunded"?: number,"replacement_product_id"?: string | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "packing_calls_pick_failure_id_fkey"
      columns: ["pick_failure_id"]
isOneToOne: false
      referencedRelation: "pick_failures"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "packing_calls_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "packing_calls_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "packing_calls_replacement_product_id_fkey"
      columns: ["replacement_product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "packing_calls_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_settings": {
                  Row: {
                    "card_on": boolean,"cod_on": boolean,"id": boolean,"netbanking_on": boolean,"online_on": boolean,"updated_at": string,"updated_by": string | null,"upi_on": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "card_on"?: boolean,"cod_on"?: boolean,"id"?: boolean,"netbanking_on"?: boolean,"online_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"upi_on"?: boolean
                  }
                  Update: {
                    "card_on"?: boolean,"cod_on"?: boolean,"id"?: boolean,"netbanking_on"?: boolean,"online_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"upi_on"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount": number,"back_to_wallet": number,"collected_at": string | null,"collected_by": string | null,"collected_via": string | null,"created_at": string,"id": string,"legal_entity_id": string,"method": Database["public"]['Enums']["payment_method"],"order_id": string,"payment_account_id": string | null,"provider": string,"provider_order_at": string | null,"provider_order_id": string | null,"provider_payment_id": string | null,"raw": Json | null,"status": Database["public"]['Enums']["payment_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"back_to_wallet"?: number,"collected_at"?: string | null,"collected_by"?: string | null,"collected_via"?: string | null,"created_at"?: string,"id"?: string,"legal_entity_id": string,"method": Database["public"]['Enums']["payment_method"],"order_id": string,"payment_account_id"?: string | null,"provider"?: string,"provider_order_at"?: string | null,"provider_order_id"?: string | null,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"back_to_wallet"?: number,"collected_at"?: string | null,"collected_by"?: string | null,"collected_via"?: string | null,"created_at"?: string,"id"?: string,"legal_entity_id"?: string,"method"?: Database["public"]['Enums']["payment_method"],"order_id"?: string,"payment_account_id"?: string | null,"provider"?: string,"provider_order_at"?: string | null,"provider_order_id"?: string | null,"provider_payment_id"?: string | null,"raw"?: Json | null,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_collected_by_fkey"
      columns: ["collected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"photo_order_settings": {
                  Row: {
                    "id": boolean,"retry_minutes": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"retry_minutes"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"retry_minutes"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_order_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"photo_request_events": {
                  Row: {
                    "body": string | null,"by_user": string | null,"created_at": string,"id": number,"kind": string,"next_call_at": string | null,"outcome": string | null,"request_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"by_user"?: string | null,"created_at"?: string,"id"?: never,"kind": string,"next_call_at"?: string | null,"outcome"?: string | null,"request_id": string,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"by_user"?: string | null,"created_at"?: string,"id"?: never,"kind"?: string,"next_call_at"?: string | null,"outcome"?: string | null,"request_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_request_events_by_user_fkey"
      columns: ["by_user"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_request_events_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "photo_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_request_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"photo_request_lines": {
                  Row: {
                    "ai_n": number | null,"ai_product_id": string | null,"ai_quantity": number | null,"ai_sure": string | null,"decided_at": string,"decided_by": string | null,"decision": string,"id": string,"position": number,"product_id": string | null,"quantity": number | null,"recommendation_id": string | null,"removed": boolean,"request_id": string,"written": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_n"?: number | null,"ai_product_id"?: string | null,"ai_quantity"?: number | null,"ai_sure"?: string | null,"decided_at"?: string,"decided_by"?: string | null,"decision": string,"id"?: string,"position": number,"product_id"?: string | null,"quantity"?: number | null,"recommendation_id"?: string | null,"removed"?: boolean,"request_id": string,"written"?: string | null
                  }
                  Update: {
                    "ai_n"?: number | null,"ai_product_id"?: string | null,"ai_quantity"?: number | null,"ai_sure"?: string | null,"decided_at"?: string,"decided_by"?: string | null,"decision"?: string,"id"?: string,"position"?: number,"product_id"?: string | null,"quantity"?: number | null,"recommendation_id"?: string | null,"removed"?: boolean,"request_id"?: string,"written"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_request_lines_ai_product_id_fkey"
      columns: ["ai_product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_request_lines_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_request_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_request_lines_recommendation_id_fkey"
      columns: ["recommendation_id"]
isOneToOne: false
      referencedRelation: "ai_recommendations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_request_lines_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "photo_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"photo_requests": {
                  Row: {
                    "address_id": string | null,"agreed_note": string | null,"call_attempts": number,"call_status": string,"called_at": string | null,"called_by": string | null,"channel": string,"created_at": string,"handled_by": string | null,"id": string,"image_paths": (string)[],"next_call_at": string | null,"note": string | null,"order_id": string | null,"payment_method": Database["public"]['Enums']["payment_method"],"sent_at": string | null,"slot_start": string | null,"status": string,"store_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_id"?: string | null,"agreed_note"?: string | null,"call_attempts"?: number,"call_status"?: string,"called_at"?: string | null,"called_by"?: string | null,"channel": string,"created_at"?: string,"handled_by"?: string | null,"id"?: string,"image_paths": (string)[],"next_call_at"?: string | null,"note"?: string | null,"order_id"?: string | null,"payment_method"?: Database["public"]['Enums']["payment_method"],"sent_at"?: string | null,"slot_start"?: string | null,"status"?: string,"store_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "address_id"?: string | null,"agreed_note"?: string | null,"call_attempts"?: number,"call_status"?: string,"called_at"?: string | null,"called_by"?: string | null,"channel"?: string,"created_at"?: string,"handled_by"?: string | null,"id"?: string,"image_paths"?: (string)[],"next_call_at"?: string | null,"note"?: string | null,"order_id"?: string | null,"payment_method"?: Database["public"]['Enums']["payment_method"],"sent_at"?: string | null,"slot_start"?: string | null,"status"?: string,"store_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "photo_requests_address_id_fkey"
      columns: ["address_id"]
isOneToOne: false
      referencedRelation: "addresses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_requests_called_by_fkey"
      columns: ["called_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_requests_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_requests_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_requests_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photo_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"pick_failures": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"note": string | null,"order_id": string | null,"order_item_id": string | null,"product_id": string,"reported_by": string | null,"resolution": string | null,"resolved_at": string | null,"resolved_by": string | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"note"?: string | null,"order_id"?: string | null,"order_item_id"?: string | null,"product_id": string,"reported_by"?: string | null,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"store_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"note"?: string | null,"order_id"?: string | null,"order_item_id"?: string | null,"product_id"?: string,"reported_by"?: string | null,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pick_failures_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pick_failures_reported_by_fkey"
      columns: ["reported_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pick_failures_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pick_failures_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"price_areas": {
                  Row: {
                    "code": string,"dca_centre": string | null,"is_default": boolean,"lat": number,"lng": number,"mandi_district": string | null,"name": string,"radius_km": number,"state": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"dca_centre"?: string | null,"is_default"?: boolean,"lat": number,"lng": number,"mandi_district"?: string | null,"name": string,"radius_km"?: number,"state": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "code"?: string,"dca_centre"?: string | null,"is_default"?: boolean,"lat"?: number,"lng"?: number,"mandi_district"?: string | null,"name"?: string,"radius_km"?: number,"state"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_areas_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"price_changes": {
                  Row: {
                    "b2b_hold_id": number | null,"changed_at": string,"changed_by": string | null,"id": number,"price_after": number | null,"price_before": number | null,"product_id": string,"rule": string | null,"section": string | null,"store_id": string | null,"suggestion_id": number | null,"target": string,"with_list": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "b2b_hold_id"?: number | null,"changed_at"?: string,"changed_by"?: string | null,"id"?: number,"price_after"?: number | null,"price_before"?: number | null,"product_id": string,"rule"?: string | null,"section"?: string | null,"store_id"?: string | null,"suggestion_id"?: number | null,"target": string,"with_list"?: boolean
                  }
                  Update: {
                    "b2b_hold_id"?: number | null,"changed_at"?: string,"changed_by"?: string | null,"id"?: number,"price_after"?: number | null,"price_before"?: number | null,"product_id"?: string,"rule"?: string | null,"section"?: string | null,"store_id"?: string | null,"suggestion_id"?: number | null,"target"?: string,"with_list"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_changes_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_changes_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_changes_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"price_suggestions": {
                  Row: {
                    "applied": Json | null,"clearing": boolean,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decided_price": number | null,"decision_note": string | null,"expected": Json | null,"feature": string,"guard_notes": (string)[],"id": number,"market_price": number | null,"price_area": string,"price_now": number,"product_id": string,"reasons": NonNullable<Json>,"recommendation_id": string,"section": string | null,"source": string,"source_date": string,"source_url": string | null,"status": string,"store_id": string | null,"suggested_price": number,"surge": boolean,"wait_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "applied"?: Json | null,"clearing"?: boolean,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_price"?: number | null,"decision_note"?: string | null,"expected"?: Json | null,"feature": string,"guard_notes"?: (string)[],"id"?: number,"market_price"?: number | null,"price_area": string,"price_now": number,"product_id": string,"reasons"?: NonNullable<Json>,"recommendation_id": string,"section"?: string | null,"source": string,"source_date": string,"source_url"?: string | null,"status"?: string,"store_id"?: string | null,"suggested_price": number,"surge"?: boolean,"wait_until"?: string | null
                  }
                  Update: {
                    "applied"?: Json | null,"clearing"?: boolean,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_price"?: number | null,"decision_note"?: string | null,"expected"?: Json | null,"feature"?: string,"guard_notes"?: (string)[],"id"?: number,"market_price"?: number | null,"price_area"?: string,"price_now"?: number,"product_id"?: string,"reasons"?: NonNullable<Json>,"recommendation_id"?: string,"section"?: string | null,"source"?: string,"source_date"?: string,"source_url"?: string | null,"status"?: string,"store_id"?: string | null,"suggested_price"?: number,"surge"?: boolean,"wait_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_suggestions_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_suggestions_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_suggestions_recommendation_id_fkey"
      columns: ["recommendation_id"]
isOneToOne: false
      referencedRelation: "ai_recommendations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_suggestions_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"pricing_keys": {
                  Row: {
                    "default_value": number | null,"hint": string | null,"key": string,"label": string,"max_value": number,"min_value": number,"nullable": boolean,"section": string,"sort": number,"source": string,"source_column": string | null,"store_override": boolean,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "default_value"?: number | null,"hint"?: string | null,"key": string,"label": string,"max_value": number,"min_value"?: number,"nullable"?: boolean,"section": string,"sort": number,"source"?: string,"source_column"?: string | null,"store_override"?: boolean,"unit": string
                  }
                  Update: {
                    "default_value"?: number | null,"hint"?: string | null,"key"?: string,"label"?: string,"max_value"?: number,"min_value"?: number,"nullable"?: boolean,"section"?: string,"sort"?: number,"source"?: string,"source_column"?: string | null,"store_override"?: boolean,"unit"?: string
                  }
                  Relationships: [
                    
                  ]
                },"pricing_settings": {
                  Row: {
                    "clearing_days": number,"id": boolean,"max_step_pct": number,"min_days_between": number,"profit_floor_pct": number,"staples_never_surged": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "clearing_days"?: number,"id"?: boolean,"max_step_pct"?: number,"min_days_between"?: number,"profit_floor_pct"?: number,"staples_never_surged"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "clearing_days"?: number,"id"?: boolean,"max_step_pct"?: number,"min_days_between"?: number,"profit_floor_pct"?: number,"staples_never_surged"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pricing_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"pricing_values": {
                  Row: {
                    "id": number,"key": string,"source": string,"store_id": string | null,"to_review": boolean,"updated_at": string,"updated_by": string | null,"value": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"key": string,"source"?: string,"store_id"?: string | null,"to_review"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"value"?: number | null
                  }
                  Update: {
                    "id"?: never,"key"?: string,"source"?: string,"store_id"?: string | null,"to_review"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"value"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "pricing_values_key_fkey"
      columns: ["key"]
isOneToOne: false
      referencedRelation: "pricing_keys"
      referencedColumns: ["key"]
    },{
      foreignKeyName: "pricing_values_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pricing_values_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"privacy_notice_acks": {
                  Row: {
                    "agreed_at": string,"user_id": string,"version": string,"via": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agreed_at"?: string,"user_id": string,"version": string,"via": string
                  }
                  Update: {
                    "agreed_at"?: string,"user_id"?: string,"version"?: string,"via"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "privacy_notice_acks_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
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
                },"product_groups": {
                  Row: {
                    "base_unit": string | null,"basin_product_id": string | null,"brand_id": string | null,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"default_product_id": string | null,"id": string,"kind": string,"leeway": number | null,"loose_kind": string | null,"name": string,"note": string | null,"source_url": string | null,"split_members": (string)[],"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base_unit"?: string | null,"basin_product_id"?: string | null,"brand_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"default_product_id"?: string | null,"id"?: string,"kind": string,"leeway"?: number | null,"loose_kind"?: string | null,"name": string,"note"?: string | null,"source_url"?: string | null,"split_members"?: (string)[],"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "base_unit"?: string | null,"basin_product_id"?: string | null,"brand_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"default_product_id"?: string | null,"id"?: string,"kind"?: string,"leeway"?: number | null,"loose_kind"?: string | null,"name"?: string,"note"?: string | null,"source_url"?: string | null,"split_members"?: (string)[],"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_groups_basin_product_id_fkey"
      columns: ["basin_product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_groups_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_groups_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_groups_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_groups_default_product_id_fkey"
      columns: ["default_product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_groups_loose_kind_fkey"
      columns: ["loose_kind"]
isOneToOne: false
      referencedRelation: "loose_kinds"
      referencedColumns: ["kind"]
    }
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
                    {
      foreignKeyName: "product_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_links_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_links_related_id_fkey"
      columns: ["related_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "product_names_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_photo_fingerprints": {
                  Row: {
                    "embedding": (number)[],"image_url": string,"indexed_at": string,"model": string,"product_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "embedding": (number)[],"image_url": string,"indexed_at"?: string,"model": string,"product_id": string
                  }
                  Update: {
                    "embedding"?: (number)[],"image_url"?: string,"indexed_at"?: string,"model"?: string,"product_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_photo_fingerprints_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_photo_verdicts": {
                  Row: {
                    "decided_at": string,"decided_by": string | null,"photo": string | null,"product_id": string,"reason": string | null,"source": string,"verdict": string
                  }
                  ComputedFields: never
                  Insert: {
                    "decided_at"?: string,"decided_by"?: string | null,"photo"?: string | null,"product_id": string,"reason"?: string | null,"source": string,"verdict": string
                  }
                  Update: {
                    "decided_at"?: string,"decided_by"?: string | null,"photo"?: string | null,"product_id"?: string,"reason"?: string | null,"source"?: string,"verdict"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_photo_verdicts_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_photo_verdicts_product_id_fkey"
      columns: ["product_id"]
isOneToOne: true
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_requests": {
                  Row: {
                    "created_at": string,"decided_at": string | null,"decided_by": string | null,"id": string,"notified_at": string | null,"product_id": string | null,"status": string,"store_id": string | null,"user_id": string,"words": string,"words_key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"notified_at"?: string | null,"product_id"?: string | null,"status"?: string,"store_id"?: string | null,"user_id": string,"words": string,"words_key": string
                  }
                  Update: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"notified_at"?: string | null,"product_id"?: string | null,"status"?: string,"store_id"?: string | null,"user_id"?: string,"words"?: string,"words_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_requests_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_requests_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_requests_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"product_reviews": {
                  Row: {
                    "body": string | null,"created_at": string,"id": string,"order_id": string | null,"product_id": string,"rating": number,"updated_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"id"?: string,"order_id"?: string | null,"product_id": string,"rating": number,"updated_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"id"?: string,"order_id"?: string | null,"product_id"?: string,"rating"?: number,"updated_at"?: string | null,"user_id"?: string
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
                },"product_value_marks": {
                  Row: {
                    "batch": string | null,"brand_id": string | null,"confidence": string | null,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"field": string,"id": number,"notes": string | null,"product_id": string | null,"source": string,"status": string,"value": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch"?: string | null,"brand_id"?: string | null,"confidence"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"field": string,"id"?: never,"notes"?: string | null,"product_id"?: string | null,"source": string,"status"?: string,"value": string
                  }
                  Update: {
                    "batch"?: string | null,"brand_id"?: string | null,"confidence"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"field"?: string,"id"?: never,"notes"?: string | null,"product_id"?: string | null,"source"?: string,"status"?: string,"value"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_value_marks_brand_id_fkey"
      columns: ["brand_id"]
isOneToOne: false
      referencedRelation: "brands"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_value_marks_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_value_marks_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_value_marks_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_views": {
                  Row: {
                    "product_id": string,"user_id": string,"viewed_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "product_id": string,"user_id": string,"viewed_at"?: string
                  }
                  Update: {
                    "product_id"?: string,"user_id"?: string,"viewed_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_views_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_views_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "admin_hidden": boolean,"barcode": string | null,"best_before": string | null,"brand_id": string | null,"category_id": string,"cold_chain": string | null,"country_of_origin": string | null,"created_at": string,"customer_care": string | null,"description": string | null,"group_id": string | null,"hsn_code": string | null,"id": string,"image_credit": string | null,"images": (string)[],"is_active": boolean,"is_basin": boolean,"is_veg": boolean | null,"item_code": string | null,"listed_by_push": number | null,"manufacturer": string | null,"manufacturer_address": string | null,"mrp": number,"name": string,"orderable": boolean,"owner_store_id": string | null,"packed_by": string | null,"price": number,"rating_avg": number | null,"rating_count": number,"search_text": unknown,"shelf_life_days": number | null,"size_amount": number | null,"size_sort": number,"size_unit": string | null,"slug": string,"tags": (string)[],"tax_rate": number,"unit_label": string,"updated_at": string,"weight_g": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_hidden"?: boolean,"barcode"?: string | null,"best_before"?: string | null,"brand_id"?: string | null,"category_id": string,"cold_chain"?: string | null,"country_of_origin"?: string | null,"created_at"?: string,"customer_care"?: string | null,"description"?: string | null,"group_id"?: string | null,"hsn_code"?: string | null,"id"?: string,"image_credit"?: string | null,"images"?: (string)[],"is_active"?: boolean,"is_basin"?: boolean,"is_veg"?: boolean | null,"item_code"?: string | null,"listed_by_push"?: number | null,"manufacturer"?: string | null,"manufacturer_address"?: string | null,"mrp": number,"name": string,"orderable"?: boolean,"owner_store_id"?: string | null,"packed_by"?: string | null,"price": number,"rating_avg"?: number | null,"rating_count"?: number,"search_text"?: never,"shelf_life_days"?: number | null,"size_amount"?: number | null,"size_sort"?: number,"size_unit"?: string | null,"slug": string,"tags"?: (string)[],"tax_rate"?: number,"unit_label": string,"updated_at"?: string,"weight_g"?: number | null
                  }
                  Update: {
                    "admin_hidden"?: boolean,"barcode"?: string | null,"best_before"?: string | null,"brand_id"?: string | null,"category_id"?: string,"cold_chain"?: string | null,"country_of_origin"?: string | null,"created_at"?: string,"customer_care"?: string | null,"description"?: string | null,"group_id"?: string | null,"hsn_code"?: string | null,"id"?: string,"image_credit"?: string | null,"images"?: (string)[],"is_active"?: boolean,"is_basin"?: boolean,"is_veg"?: boolean | null,"item_code"?: string | null,"listed_by_push"?: number | null,"manufacturer"?: string | null,"manufacturer_address"?: string | null,"mrp"?: number,"name"?: string,"orderable"?: boolean,"owner_store_id"?: string | null,"packed_by"?: string | null,"price"?: number,"rating_avg"?: number | null,"rating_count"?: number,"search_text"?: never,"shelf_life_days"?: number | null,"size_amount"?: number | null,"size_sort"?: number,"size_unit"?: string | null,"slug"?: string,"tags"?: (string)[],"tax_rate"?: number,"unit_label"?: string,"updated_at"?: string,"weight_g"?: number | null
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
    },{
      foreignKeyName: "products_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "product_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_owner_store_id_fkey"
      columns: ["owner_store_id"]
isOneToOne: false
      referencedRelation: "stores"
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
                    {
      foreignKeyName: "purchase_bill_photos_purchase_order_id_fkey"
      columns: ["purchase_order_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_bill_photos_receipt_id_fkey"
      columns: ["receipt_id"]
isOneToOne: false
      referencedRelation: "purchase_receipts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_bill_photos_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "purchase_order_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_order_lines_purchase_order_id_fkey"
      columns: ["purchase_order_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "purchase_orders_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"purchase_receipts": {
                  Row: {
                    "bill_reference": string | null,"days_late": number | null,"id": string,"lines": NonNullable<Json>,"note": string | null,"purchase_order_id": string,"received_at": string,"received_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_reference"?: string | null,"days_late"?: number | null,"id"?: string,"lines": NonNullable<Json>,"note"?: string | null,"purchase_order_id": string,"received_at"?: string,"received_by"?: string | null
                  }
                  Update: {
                    "bill_reference"?: string | null,"days_late"?: number | null,"id"?: string,"lines"?: NonNullable<Json>,"note"?: string | null,"purchase_order_id"?: string,"received_at"?: string,"received_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_receipts_purchase_order_id_fkey"
      columns: ["purchase_order_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_receipts_received_by_fkey"
      columns: ["received_by"]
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
                },"ration_plans": {
                  Row: {
                    "food": string | null,"grain": string | null,"items": NonNullable<Json>,"monthly_budget": number | null,"people": number,"section": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "food"?: string | null,"grain"?: string | null,"items"?: NonNullable<Json>,"monthly_budget"?: number | null,"people": number,"section": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "food"?: string | null,"grain"?: string | null,"items"?: NonNullable<Json>,"monthly_budget"?: number | null,"people"?: number,"section"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ration_plans_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ration_staples": {
                  Row: {
                    "active": boolean,"base": string,"category_slug": string,"food": string,"grain": string | null,"grain_half": number | null,"grain_mostly": number | null,"grain_other": number | null,"id": string,"label": string,"name_like": string | null,"per_person_month": number,"priority": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"base": string,"category_slug": string,"food"?: string,"grain"?: string | null,"grain_half"?: number | null,"grain_mostly"?: number | null,"grain_other"?: number | null,"id"?: string,"label": string,"name_like"?: string | null,"per_person_month": number,"priority"?: number
                  }
                  Update: {
                    "active"?: boolean,"base"?: string,"category_slug"?: string,"food"?: string,"grain"?: string | null,"grain_half"?: number | null,"grain_mostly"?: number | null,"grain_other"?: number | null,"id"?: string,"label"?: string,"name_like"?: string | null,"per_person_month"?: number,"priority"?: number
                  }
                  Relationships: [
                    
                  ]
                },"real_figure_settings": {
                  Row: {
                    "id": boolean,"min_batches": number,"min_businesses": number,"min_orders": number,"profile_days": number,"updated_at": string,"updated_by": string | null,"window_days": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"min_batches"?: number,"min_businesses"?: number,"min_orders"?: number,"profile_days"?: number,"updated_at"?: string,"updated_by"?: string | null,"window_days"?: number
                  }
                  Update: {
                    "id"?: boolean,"min_batches"?: number,"min_businesses"?: number,"min_orders"?: number,"profile_days"?: number,"updated_at"?: string,"updated_by"?: string | null,"window_days"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "real_figure_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"real_figure_uses": {
                  Row: {
                    "basis": NonNullable<Json>,"guess": Json | null,"id": number,"key": string,"kind": string,"used_at": string,"used_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "basis"?: NonNullable<Json>,"guess"?: Json | null,"id"?: never,"key": string,"kind": string,"used_at"?: string,"used_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "basis"?: NonNullable<Json>,"guess"?: Json | null,"id"?: never,"key"?: string,"kind"?: string,"used_at"?: string,"used_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "real_figure_uses_used_by_fkey"
      columns: ["used_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"recall_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"details": NonNullable<Json>,"id": number,"kind": string,"recall_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: never,"kind": string,"recall_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: never,"kind"?: string,"recall_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recall_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recall_events_recall_id_fkey"
      columns: ["recall_id"]
isOneToOne: false
      referencedRelation: "recalls"
      referencedColumns: ["id"]
    }
                  ]
                },"recall_orders": {
                  Row: {
                    "message_id": string | null,"order_id": string,"recall_id": string,"ticket_at": string | null,"ticket_by": string | null,"ticket_id": string | null,"told_at": string | null,"told_by": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "message_id"?: string | null,"order_id": string,"recall_id": string,"ticket_at"?: string | null,"ticket_by"?: string | null,"ticket_id"?: string | null,"told_at"?: string | null,"told_by"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "message_id"?: string | null,"order_id"?: string,"recall_id"?: string,"ticket_at"?: string | null,"ticket_by"?: string | null,"ticket_id"?: string | null,"told_at"?: string | null,"told_by"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "recall_orders_recall_id_fkey"
      columns: ["recall_id"]
isOneToOne: false
      referencedRelation: "recalls"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recall_orders_ticket_by_fkey"
      columns: ["ticket_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recall_orders_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recall_orders_told_by_fkey"
      columns: ["told_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recall_orders_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"recalls": {
                  Row: {
                    "created_at": string,"created_by": string | null,"delivered_from": string | null,"delivered_to": string | null,"id": string,"influx_id": string | null,"product_id": string,"reason": string,"recall_number": string,"units_blocked": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"delivered_from"?: string | null,"delivered_to"?: string | null,"id"?: string,"influx_id"?: string | null,"product_id": string,"reason": string,"recall_number"?: string,"units_blocked"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"delivered_from"?: string | null,"delivered_to"?: string | null,"id"?: string,"influx_id"?: string | null,"product_id"?: string,"reason"?: string,"recall_number"?: string,"units_blocked"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "recalls_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recalls_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"referral_rewards_owed": {
                  Row: {
                    "amount": number,"created_at": string,"friend_id": string,"order_id": string,"paid_at": string | null,"referrer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"friend_id": string,"order_id": string,"paid_at"?: string | null,"referrer_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"friend_id"?: string,"order_id"?: string,"paid_at"?: string | null,"referrer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "referral_rewards_owed_friend_id_fkey"
      columns: ["friend_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_rewards_owed_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_rewards_owed_referrer_id_fkey"
      columns: ["referrer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"refunds": {
                  Row: {
                    "amount": number,"attempts": number,"created_at": string,"id": string,"instant_fee": number | null,"last_error": string | null,"next_attempt_at": string,"paid_reference": string | null,"payment_id": string,"processed_at": string | null,"provider_refund_id": string | null,"reason": string | null,"resolve_note": string | null,"resolved_at": string | null,"resolved_by": string | null,"speed": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"attempts"?: number,"created_at"?: string,"id"?: string,"instant_fee"?: number | null,"last_error"?: string | null,"next_attempt_at"?: string,"paid_reference"?: string | null,"payment_id": string,"processed_at"?: string | null,"provider_refund_id"?: string | null,"reason"?: string | null,"resolve_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"speed"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"attempts"?: number,"created_at"?: string,"id"?: string,"instant_fee"?: number | null,"last_error"?: string | null,"next_attempt_at"?: string,"paid_reference"?: string | null,"payment_id"?: string,"processed_at"?: string | null,"provider_refund_id"?: string | null,"reason"?: string | null,"resolve_note"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"speed"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"reviewer_login_log": {
                  Row: {
                    "app": string,"at": string,"detail": string | null,"id": number,"login_id": string | null,"outcome": string,"phone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"at"?: string,"detail"?: string | null,"id"?: never,"login_id"?: string | null,"outcome": string,"phone": string
                  }
                  Update: {
                    "app"?: string,"at"?: string,"detail"?: string | null,"id"?: never,"login_id"?: string | null,"outcome"?: string,"phone"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviewer_login_log_login_id_fkey"
      columns: ["login_id"]
isOneToOne: false
      referencedRelation: "reviewer_logins"
      referencedColumns: ["id"]
    }
                  ]
                },"reviewer_login_settings": {
                  Row: {
                    "id": boolean,"is_on": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"is_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"is_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviewer_login_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"reviewer_logins": {
                  Row: {
                    "app": string,"code_hash": string,"code_salt": string,"created_at": string,"created_by": string | null,"enabled": boolean,"failed_tries": number,"id": string,"last_login_at": string | null,"locked_until": string | null,"note": string | null,"phone": string,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "app": string,"code_hash": string,"code_salt": string,"created_at"?: string,"created_by"?: string | null,"enabled"?: boolean,"failed_tries"?: number,"id"?: string,"last_login_at"?: string | null,"locked_until"?: string | null,"note"?: string | null,"phone": string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "app"?: string,"code_hash"?: string,"code_salt"?: string,"created_at"?: string,"created_by"?: string | null,"enabled"?: boolean,"failed_tries"?: number,"id"?: string,"last_login_at"?: string | null,"locked_until"?: string | null,"note"?: string | null,"phone"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviewer_logins_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviewer_logins_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_cash_freezes": {
                  Row: {
                    "cash_limit": number,"frozen_at": string,"frozen_by": string | null,"held": number,"id": string,"reason": string,"rider_id": string,"unfreeze_note": string | null,"unfrozen_at": string | null,"unfrozen_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cash_limit": number,"frozen_at"?: string,"frozen_by"?: string | null,"held": number,"id"?: string,"reason": string,"rider_id": string,"unfreeze_note"?: string | null,"unfrozen_at"?: string | null,"unfrozen_by"?: string | null
                  }
                  Update: {
                    "cash_limit"?: number,"frozen_at"?: string,"frozen_by"?: string | null,"held"?: number,"id"?: string,"reason"?: string,"rider_id"?: string,"unfreeze_note"?: string | null,"unfrozen_at"?: string | null,"unfrozen_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_cash_freezes_frozen_by_fkey"
      columns: ["frozen_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_cash_freezes_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_cash_freezes_unfrozen_by_fkey"
      columns: ["unfrozen_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_locations": {
                  Row: {
                    "heading": number | null,"hold_until": string | null,"is_online": boolean,"lat": number,"lng": number,"location": unknown,"mocked": boolean,"mocked_at": string | null,"rider_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "heading"?: number | null,"hold_until"?: string | null,"is_online"?: boolean,"lat": number,"lng": number,"location"?: unknown,"mocked"?: boolean,"mocked_at"?: string | null,"rider_id": string,"updated_at"?: string
                  }
                  Update: {
                    "heading"?: number | null,"hold_until"?: string | null,"is_online"?: boolean,"lat"?: number,"lng"?: number,"location"?: unknown,"mocked"?: boolean,"mocked_at"?: string | null,"rider_id"?: string,"updated_at"?: string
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
                },"rider_notice_acks": {
                  Row: {
                    "accepted_at": string,"rider_id": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"rider_id": string,"version": string
                  }
                  Update: {
                    "accepted_at"?: string,"rider_id"?: string,"version"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_notice_acks_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_offers": {
                  Row: {
                    "closed_at": string | null,"expires_at": string,"id": string,"offered_at": string,"order_id": string,"rider_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"expires_at": string,"id"?: string,"offered_at"?: string,"order_id": string,"rider_id": string,"status"?: string
                  }
                  Update: {
                    "closed_at"?: string | null,"expires_at"?: string,"id"?: string,"offered_at"?: string,"order_id"?: string,"rider_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_offers_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_offers_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_online_log": {
                  Row: {
                    "at": string,"id": number,"online": boolean,"rider_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"id"?: never,"online": boolean,"rider_id": string
                  }
                  Update: {
                    "at"?: string,"id"?: never,"online"?: boolean,"rider_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_online_log_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_pay_rates": {
                  Row: {
                    "company_minimum": number,"company_per_drop": number,"company_per_km": number,"id": boolean,"own_minimum": number,"own_per_drop": number,"own_per_km": number,"road_factor": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_minimum"?: number,"company_per_drop"?: number,"company_per_km"?: number,"id"?: boolean,"own_minimum"?: number,"own_per_drop"?: number,"own_per_km"?: number,"road_factor"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "company_minimum"?: number,"company_per_drop"?: number,"company_per_km"?: number,"id"?: boolean,"own_minimum"?: number,"own_per_drop"?: number,"own_per_km"?: number,"road_factor"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_pay_rates_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_rules": {
                  Row: {
                    "id": boolean,"no_rider_alert_min": number,"offer_accept_s": number,"pool_radius_m": number,"rating_days": number,"retrip_margin_pct": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"no_rider_alert_min"?: number,"offer_accept_s"?: number,"pool_radius_m"?: number,"rating_days"?: number,"retrip_margin_pct"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"no_rider_alert_min"?: number,"offer_accept_s"?: number,"pool_radius_m"?: number,"rating_days"?: number,"retrip_margin_pct"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_shifts": {
                  Row: {
                    "created_at": string,"created_by": string | null,"day": string,"id": string,"rider_id": string,"store_id": string,"window_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"day": string,"id"?: string,"rider_id": string,"store_id": string,"window_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"day"?: string,"id"?: string,"rider_id"?: string,"store_id"?: string,"window_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_shifts_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_shifts_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_shifts_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_shifts_window_id_fkey"
      columns: ["window_id"]
isOneToOne: false
      referencedRelation: "delivery_slot_windows"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_sos_alerts": {
                  Row: {
                    "created_at": string,"handled_at": string | null,"handled_by": string | null,"handled_note": string | null,"id": string,"lat": number | null,"lng": number | null,"location_at": string | null,"order_id": string | null,"rider_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"handled_note"?: string | null,"id"?: string,"lat"?: number | null,"lng"?: number | null,"location_at"?: string | null,"order_id"?: string | null,"rider_id": string,"status"?: string
                  }
                  Update: {
                    "created_at"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"handled_note"?: string | null,"id"?: string,"lat"?: number | null,"lng"?: number | null,"location_at"?: string | null,"order_id"?: string | null,"rider_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_sos_alerts_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_sos_alerts_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_sos_alerts_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_store_arrivals": {
                  Row: {
                    "distance_m": number,"order_id": string,"reached_at": string,"rider_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "distance_m": number,"order_id": string,"reached_at"?: string,"rider_id": string,"store_id": string
                  }
                  Update: {
                    "distance_m"?: number,"order_id"?: string,"reached_at"?: string,"rider_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_store_arrivals_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_store_arrivals_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_store_arrivals_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_tab_entries": {
                  Row: {
                    "amount": number,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string,"id": string,"kind": string,"method": string | null,"note": string | null,"paid_on": string,"rider_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"kind": string,"method"?: string | null,"note"?: string | null,"paid_on"?: string,"rider_id": string
                  }
                  Update: {
                    "amount"?: number,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"kind"?: string,"method"?: string | null,"note"?: string | null,"paid_on"?: string,"rider_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rider_tab_lines": {
                  Row: {
                    "allotted_at": string,"amount": number,"drop_pay": number,"earned_at": string | null,"id": string,"km": number,"km_pay": number,"order_id": string,"order_number": string,"pay": number,"rates": NonNullable<Json>,"rider_id": string,"status": string,"store_id": string | null,"tip": number,"updated_at": string,"vehicle": string,"void_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "allotted_at"?: string,"amount"?: number,"drop_pay"?: number,"earned_at"?: string | null,"id"?: string,"km"?: number,"km_pay"?: number,"order_id": string,"order_number": string,"pay"?: number,"rates": NonNullable<Json>,"rider_id": string,"status": string,"store_id"?: string | null,"tip"?: number,"updated_at"?: string,"vehicle": string,"void_reason"?: string | null
                  }
                  Update: {
                    "allotted_at"?: string,"amount"?: number,"drop_pay"?: number,"earned_at"?: string | null,"id"?: string,"km"?: number,"km_pay"?: number,"order_id"?: string,"order_number"?: string,"pay"?: number,"rates"?: NonNullable<Json>,"rider_id"?: string,"status"?: string,"store_id"?: string | null,"tip"?: number,"updated_at"?: string,"vehicle"?: string,"void_reason"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"rider_vehicles": {
                  Row: {
                    "rider_id": string,"ten_min": boolean,"two_day": boolean,"updated_at": string,"updated_by": string | null,"vehicle": string,"vehicle_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "rider_id": string,"ten_min"?: boolean,"two_day"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"vehicle"?: string,"vehicle_type"?: string
                  }
                  Update: {
                    "rider_id"?: string,"ten_min"?: boolean,"two_day"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"vehicle"?: string,"vehicle_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_vehicles_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_vehicles_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rider_waits": {
                  Row: {
                    "alerted_at": string | null,"last_try_at": string | null,"order_id": string,"store_id": string,"tries": number,"waiting_since": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alerted_at"?: string | null,"last_try_at"?: string | null,"order_id": string,"store_id": string,"tries"?: number,"waiting_since"?: string
                  }
                  Update: {
                    "alerted_at"?: string | null,"last_try_at"?: string | null,"order_id"?: string,"store_id"?: string,"tries"?: number,"waiting_since"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rider_waits_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rider_waits_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"scorecard_targets": {
                  Row: {
                    "amber": number,"key": string,"target": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amber": number,"key": string,"target": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amber"?: number,"key"?: string,"target"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "scorecard_targets_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"search_word_runs": {
                  Row: {
                    "id": number,"ran_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"ran_at"?: string
                  }
                  Update: {
                    "id"?: never,"ran_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"search_word_settings": {
                  Row: {
                    "every_days": number,"id": boolean,"look_back_days": number,"min_closeness": number,"min_searches": number,"top_searches": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "every_days"?: number,"id"?: boolean,"look_back_days"?: number,"min_closeness"?: number,"min_searches"?: number,"top_searches"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "every_days"?: number,"id"?: boolean,"look_back_days"?: number,"min_closeness"?: number,"min_searches"?: number,"top_searches"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "search_word_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                },"server_settings": {
                  Row: {
                    "backup_copy_warn_days": number,"backup_made_warn_hours": number,"id": boolean,"laptop_ai_features": (string)[],"laptop_ai_rule": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "backup_copy_warn_days"?: number,"backup_made_warn_hours"?: number,"id"?: boolean,"laptop_ai_features"?: (string)[],"laptop_ai_rule"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "backup_copy_warn_days"?: number,"backup_made_warn_hours"?: number,"id"?: boolean,"laptop_ai_features"?: (string)[],"laptop_ai_rule"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "server_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"server_status": {
                  Row: {
                    "id": boolean,"local_ai_changed_at": string | null,"local_ai_checked_at": string | null,"local_ai_fails": number,"local_ai_up": boolean,"other_ai_providers": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"local_ai_changed_at"?: string | null,"local_ai_checked_at"?: string | null,"local_ai_fails"?: number,"local_ai_up"?: boolean,"other_ai_providers"?: (string)[]
                  }
                  Update: {
                    "id"?: boolean,"local_ai_changed_at"?: string | null,"local_ai_checked_at"?: string | null,"local_ai_fails"?: number,"local_ai_up"?: boolean,"other_ai_providers"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"shelf_cold_items": {
                  Row: {
                    "cold": string,"item_key": string,"set_at": string,"set_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cold": string,"item_key": string,"set_at"?: string,"set_by"?: string | null
                  }
                  Update: {
                    "cold"?: string,"item_key"?: string,"set_at"?: string,"set_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shelf_cold_items_set_by_fkey"
      columns: ["set_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"shelf_guide_done": {
                  Row: {
                    "done_at": string,"done_by": string,"guide_id": string,"id": string,"item_key": string | null,"list": string
                  }
                  ComputedFields: never
                  Insert: {
                    "done_at"?: string,"done_by": string,"guide_id": string,"id"?: string,"item_key"?: string | null,"list": string
                  }
                  Update: {
                    "done_at"?: string,"done_by"?: string,"guide_id"?: string,"id"?: string,"item_key"?: string | null,"list"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shelf_guide_done_done_by_fkey"
      columns: ["done_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shelf_guide_done_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "shelf_guides"
      referencedColumns: ["id"]
    }
                  ]
                },"shelf_guide_items": {
                  Row: {
                    "category": string | null,"chosen": string | null,"cold": string | null,"final": string | null,"group_id": string | null,"guide_id": string,"heavy": boolean,"item_key": string,"name": string,"previous": string | null,"product_ids": (string)[],"rank": number,"reasons": NonNullable<Json>,"score": number,"sizes": (string)[],"suggested": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string | null,"chosen"?: string | null,"cold"?: string | null,"final"?: string | null,"group_id"?: string | null,"guide_id": string,"heavy"?: boolean,"item_key": string,"name": string,"previous"?: string | null,"product_ids": (string)[],"rank": number,"reasons"?: NonNullable<Json>,"score": number,"sizes"?: (string)[],"suggested": string
                  }
                  Update: {
                    "category"?: string | null,"chosen"?: string | null,"cold"?: string | null,"final"?: string | null,"group_id"?: string | null,"guide_id"?: string,"heavy"?: boolean,"item_key"?: string,"name"?: string,"previous"?: string | null,"product_ids"?: (string)[],"rank"?: number,"reasons"?: NonNullable<Json>,"score"?: number,"sizes"?: (string)[],"suggested"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shelf_guide_items_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "product_groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shelf_guide_items_guide_id_fkey"
      columns: ["guide_id"]
isOneToOne: false
      referencedRelation: "shelf_guides"
      referencedColumns: ["id"]
    }
                  ]
                },"shelf_guide_settings": {
                  Row: {
                    "average_place": string,"easy_share": number,"heavy_grams": number,"id": boolean,"middle_share": number,"min_orders": number,"peak_rise": number,"together_share": number,"updated_at": string,"updated_by": string | null,"weeks": number
                  }
                  ComputedFields: never
                  Insert: {
                    "average_place"?: string,"easy_share"?: number,"heavy_grams"?: number,"id"?: boolean,"middle_share"?: number,"min_orders"?: number,"peak_rise"?: number,"together_share"?: number,"updated_at"?: string,"updated_by"?: string | null,"weeks"?: number
                  }
                  Update: {
                    "average_place"?: string,"easy_share"?: number,"heavy_grams"?: number,"id"?: boolean,"middle_share"?: number,"min_orders"?: number,"peak_rise"?: number,"together_share"?: number,"updated_at"?: string,"updated_by"?: string | null,"weeks"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "shelf_guide_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"shelf_guides": {
                  Row: {
                    "average_from": (string)[],"basis": string,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"id": string,"made_at": string,"made_by": string | null,"method": string,"orders_counted": number,"previous_guide_id": string | null,"recommendation_id": string | null,"status": string,"store_id": string,"week_start": string,"weeks": number
                  }
                  ComputedFields: never
                  Insert: {
                    "average_from"?: (string)[],"basis": string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"id"?: string,"made_at"?: string,"made_by"?: string | null,"method"?: string,"orders_counted": number,"previous_guide_id"?: string | null,"recommendation_id"?: string | null,"status"?: string,"store_id": string,"week_start": string,"weeks": number
                  }
                  Update: {
                    "average_from"?: (string)[],"basis"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"id"?: string,"made_at"?: string,"made_by"?: string | null,"method"?: string,"orders_counted"?: number,"previous_guide_id"?: string | null,"recommendation_id"?: string | null,"status"?: string,"store_id"?: string,"week_start"?: string,"weeks"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "shelf_guides_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shelf_guides_made_by_fkey"
      columns: ["made_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shelf_guides_previous_guide_id_fkey"
      columns: ["previous_guide_id"]
isOneToOne: false
      referencedRelation: "shelf_guides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shelf_guides_recommendation_id_fkey"
      columns: ["recommendation_id"]
isOneToOne: false
      referencedRelation: "ai_recommendations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shelf_guides_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"shelf_life_rules": {
                  Row: {
                    "category_slug": string,"confidence": string | null,"days": number,"reviewed_at": string | null,"reviewed_by": string | null,"source": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category_slug": string,"confidence"?: string | null,"days": number,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"source"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "category_slug"?: string,"confidence"?: string | null,"days"?: number,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"source"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shelf_life_rules_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shelf_life_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"shop_clawbacks": {
                  Row: {
                    "amount": number,"created_at": string,"decided_at": string | null,"decided_by": string | null,"id": string,"items": NonNullable<Json>,"note": string | null,"order_id": string | null,"order_number": string,"status": string,"store_id": string,"support_refund_id": string | null,"ticket_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"items"?: NonNullable<Json>,"note"?: string | null,"order_id"?: string | null,"order_number": string,"status"?: string,"store_id": string,"support_refund_id"?: string | null,"ticket_id"?: string | null
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"items"?: NonNullable<Json>,"note"?: string | null,"order_id"?: string | null,"order_number"?: string,"status"?: string,"store_id"?: string,"support_refund_id"?: string | null,"ticket_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "shop_clawbacks_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shop_clawbacks_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shop_clawbacks_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shop_clawbacks_support_refund_id_fkey"
      columns: ["support_refund_id"]
isOneToOne: true
      referencedRelation: "support_refunds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shop_clawbacks_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"shop_invoice_series": {
                  Row: {
                    "fy": string,"last_number": number,"prefix": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "fy": string,"last_number"?: number,"prefix": string,"store_id": string
                  }
                  Update: {
                    "fy"?: string,"last_number"?: number,"prefix"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shop_invoice_series_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"size_settings": {
                  Row: {
                    "few_left_at": number,"id": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "few_left_at"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "few_left_at"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "size_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"sms_messages": {
                  Row: {
                    "body": string,"dlt_template_id": string | null,"kind": string,"name": string,"position": number,"updated_at": string,"updated_by": string | null,"variables": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"dlt_template_id"?: string | null,"kind": string,"name": string,"position": number,"updated_at"?: string,"updated_by"?: string | null,"variables": (string)[]
                  }
                  Update: {
                    "body"?: string,"dlt_template_id"?: string | null,"kind"?: string,"name"?: string,"position"?: number,"updated_at"?: string,"updated_by"?: string | null,"variables"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "sms_messages_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"sms_sends": {
                  Row: {
                    "id": number,"phone_hash": string,"phone_tail": string,"sent_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"phone_hash": string,"phone_tail": string,"sent_at"?: string
                  }
                  Update: {
                    "id"?: never,"phone_hash"?: string,"phone_tail"?: string,"sent_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sms_settings": {
                  Row: {
                    "id": boolean,"sender_id": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"sender_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"sender_id"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sms_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"source_links": {
                  Row: {
                    "archived_at": string | null,"archived_by": string | null,"created_at": string,"created_by": string | null,"kind": string,"label": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"kind"?: string,"label": string,"title": string
                  }
                  Update: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"kind"?: string,"label"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "source_links_archived_by_fkey"
      columns: ["archived_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "source_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"speed_query_marks": {
                  Row: {
                    "calls": number,"queryid": number,"taken_at": string,"total_ms": number
                  }
                  ComputedFields: never
                  Insert: {
                    "calls": number,"queryid": number,"taken_at"?: string,"total_ms": number
                  }
                  Update: {
                    "calls"?: number,"queryid"?: number,"taken_at"?: string,"total_ms"?: number
                  }
                  Relationships: [
                    
                  ]
                },"speed_samples": {
                  Row: {
                    "at": string,"id": number,"ms": number,"name": string,"source": string,"status": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"id"?: never,"ms": number,"name": string,"source": string,"status"?: number | null
                  }
                  Update: {
                    "at"?: string,"id"?: never,"ms"?: number,"name"?: string,"source"?: string,"status"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"speed_settings": {
                  Row: {
                    "id": boolean,"place_order_share_pct": number,"purge_alert_minutes": number,"repeat_search_pct": number,"report_build_ms": number,"signal_min_samples": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"place_order_share_pct"?: number,"purge_alert_minutes"?: number,"repeat_search_pct"?: number,"report_build_ms"?: number,"signal_min_samples"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"place_order_share_pct"?: number,"purge_alert_minutes"?: number,"repeat_search_pct"?: number,"report_build_ms"?: number,"signal_min_samples"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "speed_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"speed_slow_queries": {
                  Row: {
                    "calls": number,"mean_ms": number,"query": string,"queryid": number | null,"rank": number,"rows": number | null,"total_ms": number,"week": string
                  }
                  ComputedFields: never
                  Insert: {
                    "calls": number,"mean_ms": number,"query": string,"queryid"?: number | null,"rank": number,"rows"?: number | null,"total_ms": number,"week": string
                  }
                  Update: {
                    "calls"?: number,"mean_ms"?: number,"query"?: string,"queryid"?: number | null,"rank"?: number,"rows"?: number | null,"total_ms"?: number,"week"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "speed_slow_queries_week_fkey"
      columns: ["week"]
isOneToOne: false
      referencedRelation: "speed_slow_query_runs"
      referencedColumns: ["week"]
    }
                  ]
                },"speed_slow_query_runs": {
                  Row: {
                    "available": boolean,"note": string | null,"taken_at": string,"week": string
                  }
                  ComputedFields: never
                  Insert: {
                    "available": boolean,"note"?: string | null,"taken_at"?: string,"week": string
                  }
                  Update: {
                    "available"?: boolean,"note"?: string | null,"taken_at"?: string,"week"?: string
                  }
                  Relationships: [
                    
                  ]
                },"speed_targets": {
                  Row: {
                    "goal_ms": number,"key": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "goal_ms": number,"key": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "goal_ms"?: number,"key"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "speed_targets_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"staffing_settings": {
                  Row: {
                    "id": boolean,"min_orders": number,"packer_orders_per_hour": number,"rider_orders_per_hour": number,"updated_at": string,"updated_by": string | null,"weeks": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"min_orders"?: number,"packer_orders_per_hour"?: number,"rider_orders_per_hour"?: number,"updated_at"?: string,"updated_by"?: string | null,"weeks"?: number
                  }
                  Update: {
                    "id"?: boolean,"min_orders"?: number,"packer_orders_per_hour"?: number,"rider_orders_per_hour"?: number,"updated_at"?: string,"updated_by"?: string | null,"weeks"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "staffing_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"standing_checkouts_to_close": {
                  Row: {
                    "closed_at": string | null,"last_error": string | null,"order_id": string,"outcome": string | null,"payment_id": string,"provider": string,"provider_order_id": string | null,"queued_at": string,"tries": number
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"last_error"?: string | null,"order_id": string,"outcome"?: string | null,"payment_id": string,"provider": string,"provider_order_id"?: string | null,"queued_at"?: string,"tries"?: number
                  }
                  Update: {
                    "closed_at"?: string | null,"last_error"?: string | null,"order_id"?: string,"outcome"?: string | null,"payment_id"?: string,"provider"?: string,"provider_order_id"?: string | null,"queued_at"?: string,"tries"?: number
                  }
                  Relationships: [
                    
                  ]
                },"standing_order_days": {
                  Row: {
                    "billed_amount": number | null,"billed_at": string | null,"day_start_at": string | null,"id": string,"items": Json | null,"made_at": string | null,"message_sent_at": string | null,"on_date": string,"order_id": string | null,"problem": string | null,"quoted_amount": number | null,"skipped": boolean,"standing_order_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billed_amount"?: number | null,"billed_at"?: string | null,"day_start_at"?: string | null,"id"?: string,"items"?: Json | null,"made_at"?: string | null,"message_sent_at"?: string | null,"on_date": string,"order_id"?: string | null,"problem"?: string | null,"quoted_amount"?: number | null,"skipped"?: boolean,"standing_order_id": string
                  }
                  Update: {
                    "billed_amount"?: number | null,"billed_at"?: string | null,"day_start_at"?: string | null,"id"?: string,"items"?: Json | null,"made_at"?: string | null,"message_sent_at"?: string | null,"on_date"?: string,"order_id"?: string | null,"problem"?: string | null,"quoted_amount"?: number | null,"skipped"?: boolean,"standing_order_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "standing_order_days_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "standing_order_days_standing_order_id_fkey"
      columns: ["standing_order_id"]
isOneToOne: false
      referencedRelation: "standing_orders"
      referencedColumns: ["id"]
    }
                  ]
                },"standing_order_items": {
                  Row: {
                    "day": number,"product_id": string,"quantity": number,"standing_order_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day": number,"product_id": string,"quantity": number,"standing_order_id": string
                  }
                  Update: {
                    "day"?: number,"product_id"?: string,"quantity"?: number,"standing_order_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "standing_order_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "standing_order_items_standing_order_id_fkey"
      columns: ["standing_order_id"]
isOneToOne: false
      referencedRelation: "standing_orders"
      referencedColumns: ["id"]
    }
                  ]
                },"standing_orders": {
                  Row: {
                    "address_id": string | null,"created_at": string,"days": (number)[],"frequency": string,"id": string,"month_day": number | null,"paused_until": string | null,"payment": string,"same_list": boolean,"starts_on": string,"status": string,"stopped_at": string | null,"store_id": string,"updated_at": string,"user_id": string,"window_from": string,"window_to": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_id"?: string | null,"created_at"?: string,"days"?: (number)[],"frequency": string,"id"?: string,"month_day"?: number | null,"paused_until"?: string | null,"payment": string,"same_list"?: boolean,"starts_on": string,"status"?: string,"stopped_at"?: string | null,"store_id": string,"updated_at"?: string,"user_id": string,"window_from": string,"window_to": string
                  }
                  Update: {
                    "address_id"?: string | null,"created_at"?: string,"days"?: (number)[],"frequency"?: string,"id"?: string,"month_day"?: number | null,"paused_until"?: string | null,"payment"?: string,"same_list"?: boolean,"starts_on"?: string,"status"?: string,"stopped_at"?: string | null,"store_id"?: string,"updated_at"?: string,"user_id"?: string,"window_from"?: string,"window_to"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "standing_orders_address_id_fkey"
      columns: ["address_id"]
isOneToOne: false
      referencedRelation: "addresses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "standing_orders_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "standing_orders_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"standing_settings": {
                  Row: {
                    "changed_at": string | null,"id": boolean,"is_on": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string | null,"id"?: boolean,"is_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "changed_at"?: string | null,"id"?: boolean,"is_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "standing_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_alerts": {
                  Row: {
                    "back_at": string | null,"created_at": string,"product_id": string,"store_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "back_at"?: string | null,"created_at"?: string,"product_id": string,"store_id": string,"user_id": string
                  }
                  Update: {
                    "back_at"?: string | null,"created_at"?: string,"product_id"?: string,"store_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_alerts_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_alerts_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_alerts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_batches": {
                  Row: {
                    "batch_code": string | null,"created_at": string,"expiry_date": string | null,"held": number,"id": string,"origin_batch_id": string | null,"product_id": string,"quantity_left": number,"quantity_received": number,"received_at": string,"reference": string | null,"source_movement_id": string | null,"status": string,"status_at": string | null,"status_by": string | null,"status_reason": string | null,"store_id": string,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_code"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"held"?: number,"id"?: string,"origin_batch_id"?: string | null,"product_id": string,"quantity_left"?: number,"quantity_received"?: number,"received_at"?: string,"reference"?: string | null,"source_movement_id"?: string | null,"status"?: string,"status_at"?: string | null,"status_by"?: string | null,"status_reason"?: string | null,"store_id": string,"unit_cost"?: number | null
                  }
                  Update: {
                    "batch_code"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"held"?: number,"id"?: string,"origin_batch_id"?: string | null,"product_id"?: string,"quantity_left"?: number,"quantity_received"?: number,"received_at"?: string,"reference"?: string | null,"source_movement_id"?: string | null,"status"?: string,"status_at"?: string | null,"status_by"?: string | null,"status_reason"?: string | null,"store_id"?: string,"unit_cost"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_batches_origin_batch_id_fkey"
      columns: ["origin_batch_id"]
isOneToOne: false
      referencedRelation: "stock_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_batches_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_batches_source_movement_id_fkey"
      columns: ["source_movement_id"]
isOneToOne: false
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_batches_status_by_fkey"
      columns: ["status_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_batches_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_level_settings": {
                  Row: {
                    "alerts_on": boolean,"cover_days": number,"default_level": number,"id": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "alerts_on"?: boolean,"cover_days"?: number,"default_level"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "alerts_on"?: boolean,"cover_days"?: number,"default_level"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_level_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_levels": {
                  Row: {
                    "basis": string,"computed_at": string,"cover_days": number,"daily": number | null,"lead_days": number,"leeway": number,"level": number,"override": number | null,"override_at": string | null,"override_by": string | null,"product_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "basis": string,"computed_at"?: string,"cover_days": number,"daily"?: number | null,"lead_days": number,"leeway"?: number,"level": number,"override"?: number | null,"override_at"?: string | null,"override_by"?: string | null,"product_id": string,"store_id": string
                  }
                  Update: {
                    "basis"?: string,"computed_at"?: string,"cover_days"?: number,"daily"?: number | null,"lead_days"?: number,"leeway"?: number,"level"?: number,"override"?: number | null,"override_at"?: string | null,"override_by"?: string | null,"product_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_levels_override_by_fkey"
      columns: ["override_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_levels_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_levels_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_movements": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"id": string,"influx_id": string | null,"kind": string,"made_by_push": number | null,"note": string | null,"product_id": string,"quantity": number,"quantity_after": number,"reference": string | null,"size_product_id": string | null,"size_quantity": number | null,"store_id": string,"ticket_id": string | null,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: string,"influx_id"?: string | null,"kind": string,"made_by_push"?: number | null,"note"?: string | null,"product_id": string,"quantity": number,"quantity_after": number,"reference"?: string | null,"size_product_id"?: string | null,"size_quantity"?: number | null,"store_id": string,"ticket_id"?: string | null,"unit_cost"?: number | null
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"id"?: string,"influx_id"?: string | null,"kind"?: string,"made_by_push"?: number | null,"note"?: string | null,"product_id"?: string,"quantity"?: number,"quantity_after"?: number,"reference"?: string | null,"size_product_id"?: string | null,"size_quantity"?: number | null,"store_id"?: string,"ticket_id"?: string | null,"unit_cost"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_movements_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_outages": {
                  Row: {
                    "ended_at": string | null,"id": number,"product_id": string,"started_at": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ended_at"?: string | null,"id"?: never,"product_id": string,"started_at"?: string,"store_id": string
                  }
                  Update: {
                    "ended_at"?: string | null,"id"?: never,"product_id"?: string,"started_at"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_outages_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_outages_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_transfer_batches": {
                  Row: {
                    "batch_code": string | null,"expiry_date": string | null,"from_batch_id": string | null,"id": string,"line_id": string,"quantity": number,"quantity_left": number,"received_at": string | null,"reference": string | null,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_code"?: string | null,"expiry_date"?: string | null,"from_batch_id"?: string | null,"id"?: string,"line_id": string,"quantity": number,"quantity_left": number,"received_at"?: string | null,"reference"?: string | null,"unit_cost"?: number | null
                  }
                  Update: {
                    "batch_code"?: string | null,"expiry_date"?: string | null,"from_batch_id"?: string | null,"id"?: string,"line_id"?: string,"quantity"?: number,"quantity_left"?: number,"received_at"?: string | null,"reference"?: string | null,"unit_cost"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_transfer_batches_from_batch_id_fkey"
      columns: ["from_batch_id"]
isOneToOne: false
      referencedRelation: "stock_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfer_batches_line_id_fkey"
      columns: ["line_id"]
isOneToOne: false
      referencedRelation: "stock_transfer_lines"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_transfer_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"details": NonNullable<Json>,"id": string,"kind": string,"line_id": string | null,"transfer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: string,"kind": string,"line_id"?: string | null,"transfer_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: string,"kind"?: string,"line_id"?: string | null,"transfer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_transfer_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfer_events_line_id_fkey"
      columns: ["line_id"]
isOneToOne: false
      referencedRelation: "stock_transfer_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfer_events_transfer_id_fkey"
      columns: ["transfer_id"]
isOneToOne: false
      referencedRelation: "stock_transfers"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_transfer_lines": {
                  Row: {
                    "gap": number | null,"gap_outcome": string | null,"gap_reason": string | null,"gap_settled_at": string | null,"gap_settled_by": string | null,"id": string,"out_movement_id": string | null,"product_id": string,"quantity_received": number | null,"quantity_sent": number,"received_at": string | null,"received_by": string | null,"transfer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "gap"?: never,"gap_outcome"?: string | null,"gap_reason"?: string | null,"gap_settled_at"?: string | null,"gap_settled_by"?: string | null,"id"?: string,"out_movement_id"?: string | null,"product_id": string,"quantity_received"?: number | null,"quantity_sent": number,"received_at"?: string | null,"received_by"?: string | null,"transfer_id": string
                  }
                  Update: {
                    "gap"?: never,"gap_outcome"?: string | null,"gap_reason"?: string | null,"gap_settled_at"?: string | null,"gap_settled_by"?: string | null,"id"?: string,"out_movement_id"?: string | null,"product_id"?: string,"quantity_received"?: number | null,"quantity_sent"?: number,"received_at"?: string | null,"received_by"?: string | null,"transfer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_transfer_lines_gap_settled_by_fkey"
      columns: ["gap_settled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfer_lines_out_movement_id_fkey"
      columns: ["out_movement_id"]
isOneToOne: false
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfer_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfer_lines_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfer_lines_transfer_id_fkey"
      columns: ["transfer_id"]
isOneToOne: false
      referencedRelation: "stock_transfers"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_transfers": {
                  Row: {
                    "created_at": string,"from_store_id": string,"id": string,"note": string | null,"received_at": string | null,"received_by": string | null,"sent_at": string,"sent_by": string | null,"status": string,"ticket_id": string | null,"to_store_id": string,"transfer_number": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"from_store_id": string,"id"?: string,"note"?: string | null,"received_at"?: string | null,"received_by"?: string | null,"sent_at"?: string,"sent_by"?: string | null,"status"?: string,"ticket_id"?: string | null,"to_store_id": string,"transfer_number"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"from_store_id"?: string,"id"?: string,"note"?: string | null,"received_at"?: string | null,"received_by"?: string | null,"sent_at"?: string,"sent_by"?: string | null,"status"?: string,"ticket_id"?: string | null,"to_store_id"?: string,"transfer_number"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_transfers_from_store_id_fkey"
      columns: ["from_store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfers_received_by_fkey"
      columns: ["received_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfers_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfers_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_transfers_to_store_id_fkey"
      columns: ["to_store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_busy_log": {
                  Row: {
                    "at": string,"from_state": string,"id": number,"open_orders": number | null,"per_rider_limit": number | null,"reason": string,"riders": number | null,"store_id": string,"to_state": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"from_state": string,"id"?: never,"open_orders"?: number | null,"per_rider_limit"?: number | null,"reason": string,"riders"?: number | null,"store_id": string,"to_state": string
                  }
                  Update: {
                    "at"?: string,"from_state"?: string,"id"?: never,"open_orders"?: number | null,"per_rider_limit"?: number | null,"reason"?: string,"riders"?: number | null,"store_id"?: string,"to_state"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_busy_log_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_busy_now": {
                  Row: {
                    "since": string,"state": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "since"?: string,"state"?: string,"store_id": string
                  }
                  Update: {
                    "since"?: string,"state"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_busy_now_store_id_fkey"
      columns: ["store_id"]
isOneToOne: true
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_cash_handovers": {
                  Row: {
                    "admin_amount": number | null,"admin_answered_at": string | null,"admin_by": string | null,"admin_note": string | null,"amount": number,"id": string,"note": string | null,"recorded_at": string,"recorded_by": string | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_amount"?: number | null,"admin_answered_at"?: string | null,"admin_by"?: string | null,"admin_note"?: string | null,"amount": number,"id"?: string,"note"?: string | null,"recorded_at"?: string,"recorded_by"?: string | null,"store_id": string
                  }
                  Update: {
                    "admin_amount"?: number | null,"admin_answered_at"?: string | null,"admin_by"?: string | null,"admin_note"?: string | null,"amount"?: number,"id"?: string,"note"?: string | null,"recorded_at"?: string,"recorded_by"?: string | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_cash_handovers_admin_by_fkey"
      columns: ["admin_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_cash_handovers_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_cash_handovers_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_category_overrides": {
                  Row: {
                    "category_id": string,"hidden": boolean,"name": string | null,"sort_order": number | null,"store_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"hidden"?: boolean,"name"?: string | null,"sort_order"?: number | null,"store_id": string,"updated_at"?: string
                  }
                  Update: {
                    "category_id"?: string,"hidden"?: boolean,"name"?: string | null,"sort_order"?: number | null,"store_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_category_overrides_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_category_overrides_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_day_closes": {
                  Row: {
                    "closed_as": string,"closed_at": string,"closed_by": string | null,"closed_by_name": string,"day": string,"id": string,"note": string | null,"open_count": number,"open_lines": NonNullable<Json>,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_as": string,"closed_at"?: string,"closed_by"?: string | null,"closed_by_name": string,"day": string,"id"?: string,"note"?: string | null,"open_count": number,"open_lines"?: NonNullable<Json>,"store_id": string
                  }
                  Update: {
                    "closed_as"?: string,"closed_at"?: string,"closed_by"?: string | null,"closed_by_name"?: string,"day"?: string,"id"?: string,"note"?: string | null,"open_count"?: number,"open_lines"?: NonNullable<Json>,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_day_closes_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_day_closes_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_holidays": {
                  Row: {
                    "applied_at": string | null,"created_at": string,"created_by": string | null,"day": string,"note": string | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "applied_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"day": string,"note"?: string | null,"store_id": string
                  }
                  Update: {
                    "applied_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"day"?: string,"note"?: string | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_holidays_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_holidays_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_hours_checked": {
                  Row: {
                    "checked_until": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_until": string,"store_id": string
                  }
                  Update: {
                    "checked_until"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_hours_checked_store_id_fkey"
      columns: ["store_id"]
isOneToOne: true
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_list_customised": {
                  Row: {
                    "customised_at": string,"customised_by": string | null,"reason": string | null,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "customised_at"?: string,"customised_by"?: string | null,"reason"?: string | null,"store_id": string
                  }
                  Update: {
                    "customised_at"?: string,"customised_by"?: string | null,"reason"?: string | null,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_list_customised_customised_by_fkey"
      columns: ["customised_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_list_customised_store_id_fkey"
      columns: ["store_id"]
isOneToOne: true
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_list_decisions": {
                  Row: {
                    "change_id": number,"decided_at": string,"decided_by": string | null,"decision": string,"product_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "change_id": number,"decided_at"?: string,"decided_by"?: string | null,"decision": string,"product_id": string,"store_id": string
                  }
                  Update: {
                    "change_id"?: number,"decided_at"?: string,"decided_by"?: string | null,"decision"?: string,"product_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_list_decisions_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_list_decisions_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_list_decisions_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "store_members_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"store_open_log": {
                  Row: {
                    "actor": string,"at": string,"changed_by": string | null,"from_state": string,"id": number,"note": string | null,"reason": string | null,"store_id": string,"to_state": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor": string,"at"?: string,"changed_by"?: string | null,"from_state": string,"id"?: never,"note"?: string | null,"reason"?: string | null,"store_id": string,"to_state": string
                  }
                  Update: {
                    "actor"?: string,"at"?: string,"changed_by"?: string | null,"from_state"?: string,"id"?: never,"note"?: string | null,"reason"?: string | null,"store_id"?: string,"to_state"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_open_log_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "store_open_log_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"store_ops_settings": {
                  Row: {
                    "cold_wait_min": number,"id": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cold_wait_min"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "cold_wait_min"?: number,"id"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "store_ops_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stores": {
                  Row: {
                    "address": string,"alert_checked_at": string | null,"alert_checked_by": string | null,"assign_radius_m": number,"auto_assign_riders": boolean,"brand_id": string,"closed_at": string | null,"closed_by": string | null,"closed_note": string | null,"closed_reason": string | null,"closes_at": string,"code": string,"confirm_minutes": number,"contact_phone": string | null,"created_at": string,"delivery_fee": number,"delivery_mode": string,"free_delivery_above": number,"fssai_number": string | null,"fssai_valid_to": string | null,"gstin": string | null,"id": string,"invoice_prefix": string | null,"is_demo": boolean,"is_open": boolean,"item_check": boolean,"kind": string,"lat": number,"legal_name": string | null,"lng": number,"location": unknown,"min_order_amount": number,"name": string,"opens_at": string,"order_mode": string,"paused_until": string | null,"price_area": string,"price_area_set_by": string | null,"promise_from_minutes": number,"promised_minutes": number,"service_area": unknown,"service_radius_m": number,"slot_days": number,"slot_lead_days": number,"slots_from_roster": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"alert_checked_at"?: string | null,"alert_checked_by"?: string | null,"assign_radius_m"?: number,"auto_assign_riders"?: boolean,"brand_id"?: string,"closed_at"?: string | null,"closed_by"?: string | null,"closed_note"?: string | null,"closed_reason"?: string | null,"closes_at"?: string,"code": string,"confirm_minutes"?: number,"contact_phone"?: string | null,"created_at"?: string,"delivery_fee"?: number,"delivery_mode"?: string,"free_delivery_above"?: number,"fssai_number"?: string | null,"fssai_valid_to"?: string | null,"gstin"?: string | null,"id"?: string,"invoice_prefix"?: string | null,"is_demo"?: boolean,"is_open"?: boolean,"item_check"?: boolean,"kind"?: string,"lat": number,"legal_name"?: string | null,"lng": number,"location"?: unknown,"min_order_amount"?: number,"name": string,"opens_at"?: string,"order_mode"?: string,"paused_until"?: string | null,"price_area": string,"price_area_set_by"?: string | null,"promise_from_minutes"?: number,"promised_minutes"?: number,"service_area"?: unknown,"service_radius_m"?: number,"slot_days"?: number,"slot_lead_days"?: number,"slots_from_roster"?: boolean
                  }
                  Update: {
                    "address"?: string,"alert_checked_at"?: string | null,"alert_checked_by"?: string | null,"assign_radius_m"?: number,"auto_assign_riders"?: boolean,"brand_id"?: string,"closed_at"?: string | null,"closed_by"?: string | null,"closed_note"?: string | null,"closed_reason"?: string | null,"closes_at"?: string,"code"?: string,"confirm_minutes"?: number,"contact_phone"?: string | null,"created_at"?: string,"delivery_fee"?: number,"delivery_mode"?: string,"free_delivery_above"?: number,"fssai_number"?: string | null,"fssai_valid_to"?: string | null,"gstin"?: string | null,"id"?: string,"invoice_prefix"?: string | null,"is_demo"?: boolean,"is_open"?: boolean,"item_check"?: boolean,"kind"?: string,"lat"?: number,"legal_name"?: string | null,"lng"?: number,"location"?: unknown,"min_order_amount"?: number,"name"?: string,"opens_at"?: string,"order_mode"?: string,"paused_until"?: string | null,"price_area"?: string,"price_area_set_by"?: string | null,"promise_from_minutes"?: number,"promised_minutes"?: number,"service_area"?: unknown,"service_radius_m"?: number,"slot_days"?: number,"slot_lead_days"?: number,"slots_from_roster"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "stores_alert_checked_by_fkey"
      columns: ["alert_checked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stores_price_area_fkey"
      columns: ["price_area"]
isOneToOne: false
      referencedRelation: "price_areas"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "stores_price_area_set_by_fkey"
      columns: ["price_area_set_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "substitution_events_actor_fkey"
      columns: ["actor"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "supplier_claims_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "stock_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_claims_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_claims_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_claims_purchase_order_id_fkey"
      columns: ["purchase_order_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_claims_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_claims_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_price_history": {
                  Row: {
                    "id": number,"previous_price": number | null,"product_id": string,"purchase_order_id": string | null,"recorded_at": string,"supplier_id": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"previous_price"?: number | null,"product_id": string,"purchase_order_id"?: string | null,"recorded_at"?: string,"supplier_id": string,"unit_price": number
                  }
                  Update: {
                    "id"?: never,"previous_price"?: number | null,"product_id"?: string,"purchase_order_id"?: string | null,"recorded_at"?: string,"supplier_id"?: string,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_price_history_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_price_history_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "supplier_products_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_products_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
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
                },"support_actions": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"details": NonNullable<Json>,"id": string,"kind": string,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: string,"kind": string,"ticket_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: string,"kind"?: string,"ticket_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_actions_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_actions_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "support_agents_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"support_approvals": {
                  Row: {
                    "amount": number,"created_at": string,"decided_amount": number | null,"decided_at": string | null,"decided_by": string | null,"decided_note": string | null,"destination": string | null,"details": NonNullable<Json>,"facts": NonNullable<Json>,"id": string,"items": NonNullable<Json>,"kind": string,"note": string | null,"reference": string | null,"requested_by": string,"rules": (string)[],"status": string,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"decided_amount"?: number | null,"decided_at"?: string | null,"decided_by"?: string | null,"decided_note"?: string | null,"destination"?: string | null,"details"?: NonNullable<Json>,"facts": NonNullable<Json>,"id"?: string,"items"?: NonNullable<Json>,"kind"?: string,"note"?: string | null,"reference"?: string | null,"requested_by": string,"rules": (string)[],"status"?: string,"ticket_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"decided_amount"?: number | null,"decided_at"?: string | null,"decided_by"?: string | null,"decided_note"?: string | null,"destination"?: string | null,"details"?: NonNullable<Json>,"facts"?: NonNullable<Json>,"id"?: string,"items"?: NonNullable<Json>,"kind"?: string,"note"?: string | null,"reference"?: string | null,"requested_by"?: string,"rules"?: (string)[],"status"?: string,"ticket_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_approvals_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_approvals_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_approvals_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "support_messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_messages_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"support_order_edits": {
                  Row: {
                    "created_at": string,"decided_at": string | null,"decided_by": string | null,"decided_note": string | null,"id": string,"lines": NonNullable<Json>,"note": string | null,"order_id": string,"order_number": string,"requested_by": string,"status": string,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_note"?: string | null,"id"?: string,"lines": NonNullable<Json>,"note"?: string | null,"order_id": string,"order_number": string,"requested_by": string,"status"?: string,"ticket_id": string
                  }
                  Update: {
                    "created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_note"?: string | null,"id"?: string,"lines"?: NonNullable<Json>,"note"?: string | null,"order_id"?: string,"order_number"?: string,"requested_by"?: string,"status"?: string,"ticket_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_order_edits_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_order_edits_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_order_edits_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"support_playbooks": {
                  Row: {
                    "category": string,"customer_label": string,"item_issue": boolean,"kind": string,"photo_required": boolean,"remedy": NonNullable<Json>,"sort_order": number,"steps": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"customer_label": string,"item_issue"?: boolean,"kind"?: string,"photo_required"?: boolean,"remedy"?: NonNullable<Json>,"sort_order"?: number,"steps": string,"title": string
                  }
                  Update: {
                    "category"?: string,"customer_label"?: string,"item_issue"?: boolean,"kind"?: string,"photo_required"?: boolean,"remedy"?: NonNullable<Json>,"sort_order"?: number,"steps"?: string,"title"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_refunds": {
                  Row: {
                    "amount": number,"approved_by": string | null,"coupon_id": string | null,"created_at": string,"created_by": string,"destination": string,"id": string,"items": NonNullable<Json>,"order_id": string | null,"reference": string | null,"refund_id": string | null,"ticket_id": string,"to_wallet": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"approved_by"?: string | null,"coupon_id"?: string | null,"created_at"?: string,"created_by": string,"destination": string,"id"?: string,"items"?: NonNullable<Json>,"order_id"?: string | null,"reference"?: string | null,"refund_id"?: string | null,"ticket_id": string,"to_wallet"?: number
                  }
                  Update: {
                    "amount"?: number,"approved_by"?: string | null,"coupon_id"?: string | null,"created_at"?: string,"created_by"?: string,"destination"?: string,"id"?: string,"items"?: NonNullable<Json>,"order_id"?: string | null,"reference"?: string | null,"refund_id"?: string | null,"ticket_id"?: string,"to_wallet"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_refunds_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_refunds_coupon_id_fkey"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_refunds_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_refunds_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_refunds_refund_id_fkey"
      columns: ["refund_id"]
isOneToOne: false
      referencedRelation: "refunds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_refunds_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"support_settings": {
                  Row: {
                    "approval_above": number,"approve_full_order": boolean,"complaint_window_hours": number,"first_response_minutes": number,"fresh_complaint_window_hours": number,"fresh_departments": (string)[],"goodwill_limit": number,"id": boolean,"missing_claims": number,"missing_claims_days": number,"refund_settlement_text": string,"repeat_claims": number,"repeat_claims_days": number,"resolution_hours": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_above"?: number,"approve_full_order"?: boolean,"complaint_window_hours"?: number,"first_response_minutes"?: number,"fresh_complaint_window_hours"?: number,"fresh_departments"?: (string)[],"goodwill_limit"?: number,"id"?: boolean,"missing_claims"?: number,"missing_claims_days"?: number,"refund_settlement_text"?: string,"repeat_claims"?: number,"repeat_claims_days"?: number,"resolution_hours"?: number,"updated_at"?: string
                  }
                  Update: {
                    "approval_above"?: number,"approve_full_order"?: boolean,"complaint_window_hours"?: number,"first_response_minutes"?: number,"fresh_complaint_window_hours"?: number,"fresh_departments"?: (string)[],"goodwill_limit"?: number,"id"?: boolean,"missing_claims"?: number,"missing_claims_days"?: number,"refund_settlement_text"?: string,"repeat_claims"?: number,"repeat_claims_days"?: number,"resolution_hours"?: number,"updated_at"?: string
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
                    {
      foreignKeyName: "support_ticket_items_order_item_id_fkey"
      columns: ["order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_ticket_items_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"support_tickets": {
                  Row: {
                    "assignee_id": string | null,"category": string,"created_at": string,"created_by": string | null,"first_response_at": string | null,"first_response_due": string,"id": string,"kind": string,"linked_ticket_id": string | null,"order_id": string | null,"priority": string,"rating": number | null,"rating_note": string | null,"refund_preference": string,"refund_preference_at": string | null,"resolved_at": string | null,"source": string,"status": string,"store_id": string | null,"ticket_number": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignee_id"?: string | null,"category": string,"created_at"?: string,"created_by"?: string | null,"first_response_at"?: string | null,"first_response_due": string,"id"?: string,"kind"?: string,"linked_ticket_id"?: string | null,"order_id"?: string | null,"priority"?: string,"rating"?: number | null,"rating_note"?: string | null,"refund_preference"?: string,"refund_preference_at"?: string | null,"resolved_at"?: string | null,"source"?: string,"status"?: string,"store_id"?: string | null,"ticket_number": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "assignee_id"?: string | null,"category"?: string,"created_at"?: string,"created_by"?: string | null,"first_response_at"?: string | null,"first_response_due"?: string,"id"?: string,"kind"?: string,"linked_ticket_id"?: string | null,"order_id"?: string | null,"priority"?: string,"rating"?: number | null,"rating_note"?: string | null,"refund_preference"?: string,"refund_preference_at"?: string | null,"resolved_at"?: string | null,"source"?: string,"status"?: string,"store_id"?: string | null,"ticket_number"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_tickets_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_category_fkey"
      columns: ["category"]
isOneToOne: false
      referencedRelation: "support_playbooks"
      referencedColumns: ["category"]
    },{
      foreignKeyName: "support_tickets_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_linked_ticket_id_fkey"
      columns: ["linked_ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"tax_invoices": {
                  Row: {
                    "buyer": NonNullable<Json>,"deliver_to": NonNullable<Json>,"fy": string,"id": string,"inter_state": boolean,"invoice_date": string,"invoice_number": string,"issued_at": string,"lines": NonNullable<Json>,"order_id": string,"payments": NonNullable<Json>,"place_of_supply": string | null,"seller": NonNullable<Json>,"seq": number,"store_id": string,"tax_summary": NonNullable<Json>,"totals": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "buyer": NonNullable<Json>,"deliver_to": NonNullable<Json>,"fy": string,"id"?: string,"inter_state": boolean,"invoice_date": string,"invoice_number": string,"issued_at"?: string,"lines": NonNullable<Json>,"order_id": string,"payments"?: NonNullable<Json>,"place_of_supply"?: string | null,"seller": NonNullable<Json>,"seq": number,"store_id": string,"tax_summary": NonNullable<Json>,"totals": NonNullable<Json>
                  }
                  Update: {
                    "buyer"?: NonNullable<Json>,"deliver_to"?: NonNullable<Json>,"fy"?: string,"id"?: string,"inter_state"?: boolean,"invoice_date"?: string,"invoice_number"?: string,"issued_at"?: string,"lines"?: NonNullable<Json>,"order_id"?: string,"payments"?: NonNullable<Json>,"place_of_supply"?: string | null,"seller"?: NonNullable<Json>,"seq"?: number,"store_id"?: string,"tax_summary"?: NonNullable<Json>,"totals"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "tax_invoices_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tax_invoices_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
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
                },"throw_outs": {
                  Row: {
                    "arrived_at": string,"batch_id": string,"days_held": number,"expiry_date": string | null,"id": string,"movement_id": string | null,"note": string | null,"photo_path": string | null,"product_id": string,"quantity": number,"reason": string,"recorded_at": string,"recorded_by": string | null,"store_id": string,"supplier_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "arrived_at": string,"batch_id": string,"days_held": number,"expiry_date"?: string | null,"id"?: string,"movement_id"?: string | null,"note"?: string | null,"photo_path"?: string | null,"product_id": string,"quantity": number,"reason": string,"recorded_at"?: string,"recorded_by"?: string | null,"store_id": string,"supplier_id"?: string | null
                  }
                  Update: {
                    "arrived_at"?: string,"batch_id"?: string,"days_held"?: number,"expiry_date"?: string | null,"id"?: string,"movement_id"?: string | null,"note"?: string | null,"photo_path"?: string | null,"product_id"?: string,"quantity"?: number,"reason"?: string,"recorded_at"?: string,"recorded_by"?: string | null,"store_id"?: string,"supplier_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "throw_outs_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "stock_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "throw_outs_movement_id_fkey"
      columns: ["movement_id"]
isOneToOne: false
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "throw_outs_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "throw_outs_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "throw_outs_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "throw_outs_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"two_day_plans": {
                  Row: {
                    "depart_at": string,"id": string,"made_at": string,"made_by": string | null,"note": string | null,"release_at": string,"released_at": string | null,"released_by": string | null,"slot_end": string,"slot_start": string,"status": string,"store_id": string,"travel": string,"window_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "depart_at": string,"id"?: string,"made_at"?: string,"made_by"?: string | null,"note"?: string | null,"release_at": string,"released_at"?: string | null,"released_by"?: string | null,"slot_end": string,"slot_start": string,"status"?: string,"store_id": string,"travel": string,"window_id": string
                  }
                  Update: {
                    "depart_at"?: string,"id"?: string,"made_at"?: string,"made_by"?: string | null,"note"?: string | null,"release_at"?: string,"released_at"?: string | null,"released_by"?: string | null,"slot_end"?: string,"slot_start"?: string,"status"?: string,"store_id"?: string,"travel"?: string,"window_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "two_day_plans_made_by_fkey"
      columns: ["made_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_plans_released_by_fkey"
      columns: ["released_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_plans_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_plans_window_id_fkey"
      columns: ["window_id"]
isOneToOne: false
      referencedRelation: "delivery_slot_windows"
      referencedColumns: ["id"]
    }
                  ]
                },"two_day_redeliveries": {
                  Row: {
                    "chosen_at": string | null,"chosen_by": string | null,"expires_at": string,"fee": number,"from_end": string | null,"from_start": string | null,"message_id": string | null,"offered_at": string,"order_id": string,"to_end": string | null,"to_start": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "chosen_at"?: string | null,"chosen_by"?: string | null,"expires_at": string,"fee": number,"from_end"?: string | null,"from_start"?: string | null,"message_id"?: string | null,"offered_at"?: string,"order_id": string,"to_end"?: string | null,"to_start"?: string | null
                  }
                  Update: {
                    "chosen_at"?: string | null,"chosen_by"?: string | null,"expires_at"?: string,"fee"?: number,"from_end"?: string | null,"from_start"?: string | null,"message_id"?: string | null,"offered_at"?: string,"order_id"?: string,"to_end"?: string | null,"to_start"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "two_day_redeliveries_chosen_by_fkey"
      columns: ["chosen_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_redeliveries_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"two_day_routes": {
                  Row: {
                    "distance_m": number,"drops": number,"finish_at": string,"id": string,"kg": number,"max_drops": number,"max_kg": number,"plan_id": string,"rider_id": string,"vehicle_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "distance_m"?: number,"drops": number,"finish_at": string,"id"?: string,"kg": number,"max_drops": number,"max_kg": number,"plan_id": string,"rider_id": string,"vehicle_type": string
                  }
                  Update: {
                    "distance_m"?: number,"drops"?: number,"finish_at"?: string,"id"?: string,"kg"?: number,"max_drops"?: number,"max_kg"?: number,"plan_id"?: string,"rider_id"?: string,"vehicle_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "two_day_routes_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "two_day_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_routes_rider_id_fkey"
      columns: ["rider_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"two_day_rules": {
                  Row: {
                    "id": boolean,"redelivery_fee": number,"redelivery_hours": number,"slot_change_on": boolean,"updated_at": string,"updated_by": string | null,"window_min": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"redelivery_fee"?: number,"redelivery_hours"?: number,"slot_change_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"window_min"?: number
                  }
                  Update: {
                    "id"?: boolean,"redelivery_fee"?: number,"redelivery_hours"?: number,"slot_change_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null,"window_min"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "two_day_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"two_day_slot_changes": {
                  Row: {
                    "changed_at": string,"changed_by": string | null,"from_end": string | null,"from_start": string,"order_id": string,"to_end": string | null,"to_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by"?: string | null,"from_end"?: string | null,"from_start": string,"order_id": string,"to_end"?: string | null,"to_start": string
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string | null,"from_end"?: string | null,"from_start"?: string,"order_id"?: string,"to_end"?: string | null,"to_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "two_day_slot_changes_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_slot_changes_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    }
                  ]
                },"two_day_stops": {
                  Row: {
                    "drops": number,"eta": string,"kg": number,"order_id": string,"plan_id": string,"route_id": string,"seq": number
                  }
                  ComputedFields: never
                  Insert: {
                    "drops": number,"eta": string,"kg": number,"order_id": string,"plan_id": string,"route_id": string,"seq": number
                  }
                  Update: {
                    "drops"?: number,"eta"?: string,"kg"?: number,"order_id"?: string,"plan_id"?: string,"route_id"?: string,"seq"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "two_day_stops_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_stops_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "two_day_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_stops_route_id_fkey"
      columns: ["route_id"]
isOneToOne: false
      referencedRelation: "two_day_routes"
      referencedColumns: ["id"]
    }
                  ]
                },"two_day_windows": {
                  Row: {
                    "changed_at": string | null,"order_id": string,"plan_id": string | null,"slot_start": string,"told_at": string,"updated_at": string,"window_from": string,"window_to": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string | null,"order_id": string,"plan_id"?: string | null,"slot_start": string,"told_at"?: string,"updated_at"?: string,"window_from": string,"window_to": string
                  }
                  Update: {
                    "changed_at"?: string | null,"order_id"?: string,"plan_id"?: string | null,"slot_start"?: string,"told_at"?: string,"updated_at"?: string,"window_from"?: string,"window_to"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "two_day_windows_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_day_windows_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "two_day_plans"
      referencedColumns: ["id"]
    }
                  ]
                },"two_step_resets": {
                  Row: {
                    "factors": number,"id": number,"removed_at": string,"removed_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "factors": number,"id"?: never,"removed_at"?: string,"removed_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "factors"?: number,"id"?: never,"removed_at"?: string,"removed_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "two_step_resets_removed_by_fkey"
      columns: ["removed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "two_step_resets_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"veg_home_settings": {
                  Row: {
                    "id": boolean,"no_food_slugs": (string)[],"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"no_food_slugs"?: (string)[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"no_food_slugs"?: (string)[],"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "veg_home_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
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
                    {
      foreignKeyName: "waitlist_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"waitlist_settings": {
                  Row: {
                    "id": boolean,"per_device_day": number,"per_network_day": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"per_device_day"?: number,"per_network_day"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"per_device_day"?: number,"per_network_day"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "waitlist_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"wallet_credit_settings": {
                  Row: {
                    "confirm_above": number,"id": boolean,"max_credit": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "confirm_above"?: number,"id"?: boolean,"max_credit"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "confirm_above"?: number,"id"?: boolean,"max_credit"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallet_credit_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"wallet_settings": {
                  Row: {
                    "id": boolean,"is_on": boolean,"referral_reward": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"is_on"?: boolean,"referral_reward"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "id"?: boolean,"is_on"?: boolean,"referral_reward"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallet_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"wallet_transactions": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"id": string,"kind": string,"note": string | null,"order_id": string | null,"split_refund_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"note"?: string | null,"order_id"?: string | null,"split_refund_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"note"?: string | null,"order_id"?: string | null,"split_refund_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallet_transactions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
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
                },"welcome_refusals": {
                  Row: {
                    "allow_reason": string | null,"allowed_at": string | null,"allowed_by": string | null,"coupon_code": string | null,"home": string | null,"id": number,"kind": string,"order_id": string | null,"other_user_id": string | null,"refused_at": string,"user_id": string,"why": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_reason"?: string | null,"allowed_at"?: string | null,"allowed_by"?: string | null,"coupon_code"?: string | null,"home"?: string | null,"id"?: never,"kind": string,"order_id"?: string | null,"other_user_id"?: string | null,"refused_at"?: string,"user_id": string,"why": string
                  }
                  Update: {
                    "allow_reason"?: string | null,"allowed_at"?: string | null,"allowed_by"?: string | null,"coupon_code"?: string | null,"home"?: string | null,"id"?: never,"kind"?: string,"order_id"?: string | null,"other_user_id"?: string | null,"refused_at"?: string,"user_id"?: string,"why"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "welcome_refusals_allowed_by_fkey"
      columns: ["allowed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "welcome_refusals_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "welcome_refusals_other_user_id_fkey"
      columns: ["other_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "welcome_refusals_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"welcome_rules": {
                  Row: {
                    "home_metres": number,"id": boolean,"per_home_on": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "home_metres"?: number,"id"?: boolean,"per_home_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "home_metres"?: number,"id"?: boolean,"per_home_on"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "welcome_rules_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"whatif_assumptions": {
                  Row: {
                    "key": string,"seed": NonNullable<Json>,"seed_source": string,"sort": number,"source": string,"sure": Json | null,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"seed": NonNullable<Json>,"seed_source": string,"sort": number,"source": string,"sure"?: Json | null,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "key"?: string,"seed"?: NonNullable<Json>,"seed_source"?: string,"sort"?: number,"source"?: string,"sure"?: Json | null,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "whatif_assumptions_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"whatif_runs": {
                  Row: {
                    "recommendation_id": string,"saved_at": string,"saved_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "recommendation_id": string,"saved_at"?: string,"saved_by"?: string | null
                  }
                  Update: {
                    "recommendation_id"?: string,"saved_at"?: string,"saved_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "whatif_runs_recommendation_id_fkey"
      columns: ["recommendation_id"]
isOneToOne: true
      referencedRelation: "ai_recommendations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "whatif_runs_saved_by_fkey"
      columns: ["saved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "store_stock": {
                  Row: {
                    "available": number | null,"listed": boolean | null,"price_override": number | null,"product_id": string | null,"store_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                           "available"?: never,"listed"?: boolean | null,"price_override"?: number | null,"product_id"?: string | null,"store_id"?: string | null
                         }
                        Update: {
                           "available"?: never,"listed"?: boolean | null,"price_override"?: number | null,"product_id"?: string | null,"store_id"?: string | null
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
                }
          }
          Functions: {
            "active_default_list":
{ Args: { "p_section": string }; Returns: {
              "listed": boolean,"price_override": number,"product_id": string
            }[]
                           },
"add_order_lines":
{ Args: { "p_items": Json,"p_order_id": string }; Returns: undefined
                           },
"address_is_new":
{ Args: { "p_lat": number,"p_lng": number }; Returns: boolean
                           },
"admin_account_deletions":
{ Args: { "p_limit"?: number,"p_status"?: string }; Returns: Json
                           },
"admin_account_messages":
{ Args: { "p_from"?: string,"p_store"?: string,"p_to"?: string }; Returns: Json
                           },
"admin_add_bag_purchase":
{ Args: { "p_amount": number,"p_bags": number,"p_bought_on": string,"p_note"?: string }; Returns: Json
                           },
"admin_add_bill_photo":
{ Args: { "p_path": string,"p_po_id": string }; Returns: string
                           },
"admin_add_category":
{ Args: { "p_name": string,"p_parent_id": string }; Returns: string
                           },
"admin_add_person":
{ Args: { "p_actor": string,"p_member_role"?: string,"p_name": string,"p_phone": string,"p_role": Database["public"]['Enums']["user_role"],"p_store_id"?: string }; Returns: string
                           },
"admin_add_product":
{ Args: { "p_category_id": string,"p_description"?: string,"p_lists"?: (string)[],"p_mrp": number,"p_name": string,"p_placement"?: string,"p_price": number,"p_quantity"?: number,"p_store_id": string,"p_store_ids"?: (string)[],"p_tax_rate"?: number,"p_unit_label": string }; Returns: string
                           },
"admin_add_store_member":
{ Args: { "p_phone": string,"p_role"?: string,"p_store_id": string }; Returns: string
                           },
"admin_ai_feature_stats":
{ Args: { "p_days"?: number }; Returns: {
              "accepted": number,"avg_latency_ms": number,"by_provider": Json,"cost_usd": number,"edited": number,"failed": number,"feature": string,"pending": number,"rejected": number,"suggestions": number
            }[]
                           },
"admin_ai_reports":
{ Args: { "p_limit"?: number,"p_status"?: string }; Returns: Json
                           },
"admin_ai_scorecard":
{ Args: { "p_days"?: number }; Returns: {
              "acceptance": number,"accepted_unchanged": number,"ai_ms_median": number,"complaints_per_100": number,"decide_min_median": number,"decided": number,"expired": number,"feature": string,"name": string,"suggestions": number,"task_completion": number
            }[]
                           },
"admin_ai_waiting":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_analytics_alerts":
{ Args: { "p_as_of"?: string }; Returns: Json
                           },
"admin_app_download_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_app_downloads":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"admin_archive_source_link":
{ Args: { "p_archived"?: boolean,"p_label": string }; Returns: Json
                           },
"admin_area_waitlist":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_b2b_auto_prices":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_b2b_backup_line":
{ Args: { "p_offset"?: number,"p_query"?: string,"p_store_id"?: string }; Returns: Json
                           },
"admin_b2b_home":
{ Args: { "p_store"?: string }; Returns: Json
                           },
"admin_b2b_price_hold_decide":
{ Args: { "p_decision": string,"p_id": number,"p_note"?: string,"p_price"?: number }; Returns: Json
                           },
"admin_b2b_prices_run_now":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_b2b_set_price":
{ Args: { "p_price": number,"p_product_id": string,"p_store_id": string }; Returns: Json
                           },
"admin_b2b_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_backup_lines":
{ Args: { "p_section": string }; Returns: Json
                           },
"admin_bag_purchases":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_banned_goods":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_banned_goods_mark":
{ Args: { "p_kind": string,"p_product_id": string,"p_reason": string }; Returns: Json
                           },
"admin_banned_goods_unmark":
{ Args: { "p_kind": string,"p_product_id": string,"p_reason"?: string }; Returns: Json
                           },
"admin_batch_trace":
{ Args: { "p_batch_id": string }; Returns: Json
                           },
"admin_busy_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_cancel_account_deletion":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_cash_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_catalog_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_check_door_mock":
{ Args: { "p_genuine": boolean,"p_note": string,"p_order_id": string }; Returns: Json
                           },
"admin_check_handover":
{ Args: { "p_id": string,"p_note": string }; Returns: undefined
                           },
"admin_check_log":
{ Args: { "p_days"?: number,"p_store_id"?: string,"p_typed_only"?: boolean }; Returns: {
              "at": string,"checked_by_name": string,"code": string,"how": string,"item": string,"order_id": string,"order_number": string,"outcome": string,"quantity": number,"store_code": string,"store_name": string
            }[]
                           },
"admin_clawbacks":
{ Args: { "p_status"?: string }; Returns: Json
                           },
"admin_clear_door_flag":
{ Args: { "p_note": string,"p_order_id": string }; Returns: undefined
                           },
"admin_clear_pricing_override":
{ Args: { "p_key": string,"p_store_id": string }; Returns: Json
                           },
"admin_close_day_board":
{ Args: { "p_day"?: string }; Returns: Json
                           },
"admin_close_day_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_close_store":
{ Args: { "p_note"?: string,"p_reason"?: string,"p_store_id": string }; Returns: string
                           },
"admin_company":
{ Args: { "p_brand"?: string }; Returns: Json
                           },
"admin_company_save":
{ Args: { "p": Json,"p_brand"?: string }; Returns: Json
                           },
"admin_complaint_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_complaints_report":
{ Args: { "p_from"?: string,"p_store_id"?: string,"p_to"?: string }; Returns: Json
                           },
"admin_confirm_store_cash":
{ Args: { "p_amount": number,"p_id": string,"p_note"?: string }; Returns: Json
                           },
"admin_control_room":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_correct_handover":
{ Args: { "p_amount": number,"p_id": string,"p_reason": string }; Returns: Json
                           },
"admin_credit_wallet":
{ Args: { "p_amount": number,"p_confirmed"?: boolean,"p_reason": string,"p_user_id": string }; Returns: number
                           },
"admin_customer":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"admin_customer_sources":
{ Args: { "p_weeks"?: number }; Returns: Json
                           },
"admin_decide_clawback":
{ Args: { "p_id": string,"p_note"?: string,"p_status": string }; Returns: undefined
                           },
"admin_decide_list_change":
{ Args: { "p_product_id": string,"p_store_id": string,"p_take": boolean }; Returns: Json
                           },
"admin_decide_price_group":
{ Args: { "p_decision": string,"p_ids": (number)[],"p_note"?: string,"p_price"?: number }; Returns: Json
                           },
"admin_decide_price_suggestion":
{ Args: { "p_decision": string,"p_id": number,"p_note"?: string,"p_price"?: number,"p_store_id"?: string }; Returns: Json
                           },
"admin_decide_retrip":
{ Args: { "p_approve": boolean,"p_id": string,"p_note"?: string }; Returns: Json
                           },
"admin_default_list_batches":
{ Args: { "p_section": string }; Returns: Json
                           },
"admin_default_lists":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_delete_coupon":
{ Args: { "p_id": string }; Returns: string
                           },
"admin_delivery_estimates":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_delivery_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_demand_forecast":
{ Args: { "p_product_id"?: string,"p_store_id": string }; Returns: Json
                           },
"admin_demo_store_stock":
{ Args: { "p_store_id": string,"p_units"?: number }; Returns: number
                           },
"admin_details_mark_reviewed":
{ Args: { "p_mark_ids": (number)[] }; Returns: number
                           },
"admin_details_to_review":
{ Args: { "p_batch"?: string,"p_brand_id"?: string,"p_field"?: string,"p_limit"?: number,"p_offset"?: number }; Returns: Json
                           },
"admin_dish_matches":
{ Args: { "p_category_slug"?: string,"p_not_words"?: (string)[],"p_store_id"?: string,"p_words": (string)[] }; Returns: Json
                           },
"admin_dish_reviewed":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_dish_save":
{ Args: { "p": Json }; Returns: Json
                           },
"admin_dish_set_active":
{ Args: { "p_active": boolean,"p_id": string }; Returns: undefined
                           },
"admin_dish_settings_set":
{ Args: { "p_festival_days": number,"p_max_to_add": number,"p_min_have": number,"p_recent_days": number }; Returns: Json
                           },
"admin_dishes":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_door_code_override":
{ Args: { "p_note": string,"p_order_id": string }; Returns: Json
                           },
"admin_door_flags":
{ Args: { "p_limit"?: number,"p_open_only"?: boolean }; Returns: Json
                           },
"admin_door_mock_flags":
{ Args: { "p_limit"?: number,"p_open_only"?: boolean }; Returns: Json
                           },
"admin_door_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_dues":
{ Args: { "p_limit"?: number,"p_status"?: string }; Returns: Json
                           },
"admin_erase_account_now":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_expansion_map":
{ Args: { "p_from"?: string,"p_to"?: string }; Returns: Json
                           },
"admin_failed_deliveries":
{ Args: { "p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"admin_failed_refunds":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_family_cart_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_festival_reviewed":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_festival_save":
{ Args: { "p": Json }; Returns: Json
                           },
"admin_festival_set_active":
{ Args: { "p_active": boolean,"p_id": string }; Returns: undefined
                           },
"admin_festivals":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_for_others_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_forecast_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_freeze_rider":
{ Args: { "p_reason": string,"p_rider_id": string }; Returns: Json
                           },
"admin_freshness_report":
{ Args: { "p_from": string,"p_store_id"?: string,"p_supplier_id"?: string,"p_to": string }; Returns: Json
                           },
"admin_freshness_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_guess_marks":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_handle_ai_report":
{ Args: { "p_id": string,"p_note"?: string,"p_status": string }; Returns: undefined
                           },
"admin_handle_sos":
{ Args: { "p_id": string,"p_note"?: string }; Returns: undefined
                           },
"admin_hide_shop_item":
{ Args: { "p_hidden": boolean,"p_product_id": string }; Returns: undefined
                           },
"admin_home_packages":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_home_row_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_import_price_recommendations":
{ Args: { "p_file": string,"p_rows": Json }; Returns: Json
                           },
"admin_instant_refunds":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_link_candidates":
{ Args: { "p_limit"?: number,"p_product_id": string }; Returns: {
              "item_code": string,"linked": (string)[],"name": string,"price": number,"product_id": string,"same_brand": boolean,"similarity": number,"unit_label": string
            }[]
                           },
"admin_link_products":
{ Args: { "p_kind": string,"p_product_id": string,"p_related_id": string,"p_remove"?: boolean }; Returns: undefined
                           },
"admin_load_researched_details":
{ Args: { "p_batch"?: string,"p_brands": Json,"p_kinds": Json,"p_products": Json }; Returns: Json
                           },
"admin_login_codes":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"admin_margin_report":
{ Args: { "p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"admin_mark_pricing_reviewed":
{ Args: { "p_key": string,"p_reviewed"?: boolean,"p_store_id"?: string }; Returns: Json
                           },
"admin_mark_product_requests":
{ Args: { "p_key": string,"p_product_id"?: string,"p_status": string }; Returns: number
                           },
"admin_market_prices":
{ Args: { "p_area": string }; Returns: Json
                           },
"admin_morning":
{ Args: { "p_day"?: string,"p_store_id"?: string }; Returns: Json
                           },
"admin_morning_set_item":
{ Args: { "p_on": boolean,"p_product_id": string }; Returns: undefined
                           },
"admin_morning_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_morning_view":
{ Args: { "p_store_id"?: string }; Returns: Json
                           },
"admin_needs_you_today":
{ Args: { "p_store_id"?: string }; Returns: Json
                           },
"admin_notifier":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_notifier_add_phrase":
{ Args: { "p_body": string,"p_suggestion"?: string,"p_topic": string }; Returns: string
                           },
"admin_notifier_cancel_message":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_notifier_decide":
{ Args: { "p_decision": string,"p_id": string,"p_phrase"?: string,"p_topic"?: Json }; Returns: Json
                           },
"admin_notifier_edit_phrase":
{ Args: { "p_body": string,"p_id": string }; Returns: string
                           },
"admin_notifier_learnt":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_notifier_overview":
{ Args: { "p_from": string,"p_store"?: string,"p_to": string,"p_topic"?: string }; Returns: Json
                           },
"admin_notifier_reach":
{ Args: { "p_category"?: string,"p_section"?: string,"p_store"?: string }; Returns: number
                           },
"admin_notifier_retire_phrase":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_notifier_save_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_notifier_save_topic":
{ Args: { "p": Json,"p_id": string,"p_phrases"?: (string)[],"p_suggestion"?: string }; Returns: string
                           },
"admin_notifier_send_message":
{ Args: { "p": Json }; Returns: string
                           },
"admin_notifier_serving":
{ Args: { "p_store"?: string }; Returns: Json
                           },
"admin_notifier_topic_audience":
{ Args: { "p_audience": string,"p_id": string }; Returns: undefined
                           },
"admin_notifier_topic_status":
{ Args: { "p_id": string,"p_on": boolean }; Returns: undefined
                           },
"admin_notify_area_waitlist":
{ Args: { "p_store_id": string }; Returns: number
                           },
"admin_online_log":
{ Args: { "p_day"?: string,"p_store_id"?: string }; Returns: Json
                           },
"admin_open_store":
{ Args: { "p_store_id": string }; Returns: string
                           },
"admin_open_waitlist":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_open_waitlist_delete":
{ Args: { "p_id": string }; Returns: number
                           },
"admin_open_waitlist_queue":
{ Args: { "p_area": string,"p_business"?: boolean }; Returns: number
                           },
"admin_open_waitlist_remove":
{ Args: { "p_phone": string }; Returns: number
                           },
"admin_opening_soon":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_ops_report_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_order_door":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"admin_order_feedback":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"admin_order_profit":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"admin_order_snapshot":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"admin_order_wait_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_payment_account_add":
{ Args: { "p_brand"?: string,"p_label"?: string,"p_merchant_id": string,"p_mode": string,"p_provider": string,"p_valid_from": string }; Returns: string
                           },
"admin_payment_account_end":
{ Args: { "p_id": string,"p_valid_to": string }; Returns: undefined
                           },
"admin_payment_figures":
{ Args: { "p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"admin_payment_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_people_search":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_query"?: string,"p_role"?: string }; Returns: {
              "created_at": string,"email": string,"full_name": string,"id": string,"last_order_at": string,"orders": number,"phone": string,"role": string,"total_count": number,"wallet_balance": number
            }[]
                           },
"admin_photo_order_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_price_review_export":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_price_sensitivity":
{ Args: { "p_product_id"?: string,"p_store_id": string }; Returns: Json
                           },
"admin_price_suggestion_for":
{ Args: { "p_product_id": string,"p_store_id": string }; Returns: Json
                           },
"admin_price_suggestions":
{ Args: { "p_recommendation_id"?: string,"p_store_id"?: string }; Returns: Json
                           },
"admin_pricing_margins":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_pricing_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_privacy_notice_acks":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"admin_product_legal":
{ Args: { "p_product_id": string }; Returns: Json
                           },
"admin_product_requests":
{ Args: { "p_status"?: string }; Returns: Json
                           },
"admin_purchase_receipts":
{ Args: { "p_po_id": string }; Returns: Json
                           },
"admin_ration_scorecard":
{ Args: { "p_month"?: string,"p_store_id"?: string }; Returns: Json
                           },
"admin_real_figure_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_real_figures":
{ Args: { "p_parts"?: (string)[] }; Returns: Json
                           },
"admin_rebuild_home_packages":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_recall":
{ Args: { "p_recall_id": string }; Returns: Json
                           },
"admin_recall_block":
{ Args: { "p_from": string,"p_influx_id": string,"p_product_id": string,"p_reason": string,"p_to": string }; Returns: string
                           },
"admin_recall_block_rest":
{ Args: { "p_recall_id": string }; Returns: Json
                           },
"admin_recall_deliveries":
{ Args: { "p_product_id": string }; Returns: Json
                           },
"admin_recall_find":
{ Args: { "p_from"?: string,"p_influx_id"?: string,"p_product_id": string,"p_to"?: string }; Returns: Json
                           },
"admin_recall_send":
{ Args: { "p_recall_id": string }; Returns: Json
                           },
"admin_recall_tickets":
{ Args: { "p_recall_id": string }; Returns: Json
                           },
"admin_recalls":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"admin_receive_purchase_order":
{ Args: { "p_bill_reference"?: string,"p_id": string,"p_lines": Json,"p_note"?: string }; Returns: Json
                           },
"admin_refresh_analytics":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_refresh_discover":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_refresh_stock_levels":
{ Args: { "p_store_id"?: string }; Returns: number
                           },
"admin_refund_paid_outside":
{ Args: { "p_note"?: string,"p_reference": string,"p_refund_id": string }; Returns: Json
                           },
"admin_refund_retry":
{ Args: { "p_note"?: string,"p_refund_id": string }; Returns: Json
                           },
"admin_registration_add":
{ Args: { "p_brand"?: string,"p_kind": string,"p_notes"?: string,"p_number": string,"p_valid_from": string,"p_valid_to"?: string }; Returns: string
                           },
"admin_registration_update":
{ Args: { "p_id": string,"p_notes"?: string,"p_number": string,"p_valid_from": string,"p_valid_to": string }; Returns: undefined
                           },
"admin_remove_bag_purchase":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_remove_combo_name":
{ Args: { "p_id": number }; Returns: Json
                           },
"admin_remove_person":
{ Args: { "p_actor": string,"p_user_id": string }; Returns: undefined
                           },
"admin_remove_reviewer_login":
{ Args: { "p_id": string }; Returns: undefined
                           },
"admin_remove_two_step":
{ Args: { "p_user_id": string }; Returns: number
                           },
"admin_reorder_suggestions":
{ Args: { "p_budget"?: number,"p_cover_days"?: number,"p_safety_days"?: number,"p_store_id": string }; Returns: {
              "available": number,"basis": string,"booked": number,"booked_extra": number,"cost": number,"daily_demand": number,"days_in_stock": number,"days_left": number,"forecast_wape": number,"item_code": string,"lead_days": number,"name": string,"on_order": number,"product_id": string,"reason": string,"short_by": number,"suggested": number,"supplier": string,"supplier_id": string,"unit_label": string,"unit_price": number,"within_budget": boolean
            }[]
                           },
"admin_replace_default_list":
{ Args: { "p_from_section"?: string,"p_from_slot"?: string,"p_section": string,"p_slot": string,"p_source": string,"p_store_id"?: string }; Returns: number
                           },
"admin_report_levels":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_request_account_deletion":
{ Args: { "p_phone": string,"p_reason"?: string }; Returns: string
                           },
"admin_restore_default_list_batch":
{ Args: { "p_batch": number,"p_section": string }; Returns: number
                           },
"admin_retrips":
{ Args: { "p_limit"?: number,"p_status"?: string }; Returns: Json
                           },
"admin_review_alert":
{ Args: { "p_key": string,"p_note"?: string }; Returns: undefined
                           },
"admin_reviewer_logins":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_rider_history":
{ Args: { "p_from"?: string,"p_rider_id": string,"p_to"?: string }; Returns: Json
                           },
"admin_rider_pay_rates":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_rider_ratings":
{ Args: { "p_from"?: string,"p_to"?: string }; Returns: Json
                           },
"admin_rider_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_rider_scorecard":
{ Args: { "p_week"?: string }; Returns: Json
                           },
"admin_rider_tab":
{ Args: { "p_from"?: string,"p_rider_id": string,"p_to"?: string }; Returns: Json
                           },
"admin_rider_tab_cancel_entry":
{ Args: { "p_entry_id": string,"p_reason": string }; Returns: Json
                           },
"admin_rider_tab_record":
{ Args: { "p_amount": number,"p_kind": string,"p_method"?: string,"p_note"?: string,"p_paid_on"?: string,"p_rider_id": string }; Returns: Json
                           },
"admin_rider_tabs":
{ Args: Record<PropertyKey, never>; Returns: {
              "balance": number,"bonuses": number,"deductions": number,"earned": number,"has_tab": boolean,"last_delivery_at": string,"last_paid_on": string,"name": string,"paid": number,"pending": number,"pending_count": number,"phone": string,"rider_id": string,"vehicle": string
            }[]
                           },
"admin_rider_work":
{ Args: Record<PropertyKey, never>; Returns: {
              "drops_per_slot": number,"max_kg": number,"name": string,"phone": string,"rider_id": string,"ten_min": boolean,"two_day": boolean,"vehicle": string,"vehicle_type": string
            }[]
                           },
"admin_riderless_orders":
{ Args: Record<PropertyKey, never>; Returns: {
              "alert_after": number,"channel": string,"id": string,"last_try_at": string,"minutes": number,"order_number": string,"status": string,"store_code": string,"store_name": string,"tries": number,"waiting_since": string
            }[]
                           },
"admin_roster":
{ Args: { "p_days"?: number,"p_from": string,"p_store_id": string }; Returns: Json
                           },
"admin_roster_copy_week":
{ Args: { "p_store_id": string,"p_week_start": string,"p_weeks": number }; Returns: number
                           },
"admin_roster_set":
{ Args: { "p_day": string,"p_on": boolean,"p_rider_id": string,"p_window_id": string }; Returns: undefined
                           },
"admin_save_combo_name":
{ Args: { "p_active"?: boolean,"p_category_slugs": (string)[],"p_id": number,"p_name": string,"p_sort_order"?: number }; Returns: Json
                           },
"admin_save_price_area":
{ Args: { "p_code": string,"p_patch": Json }; Returns: undefined
                           },
"admin_save_purchase_order":
{ Args: { "p_expected_at"?: string,"p_id": string,"p_lines": Json,"p_notes"?: string,"p_store_id": string,"p_supplier_id": string }; Returns: string
                           },
"admin_save_reviewer_login":
{ Args: { "p_app": string,"p_code": string,"p_enabled": boolean,"p_id": string,"p_note": string,"p_phone": string }; Returns: string
                           },
"admin_save_source_link":
{ Args: { "p_kind"?: string,"p_label": string,"p_title": string }; Returns: Json
                           },
"admin_save_word":
{ Args: { "p_id"?: string,"p_lang": string,"p_means": string,"p_show_as_name"?: boolean,"p_term": string }; Returns: string
                           },
"admin_search_quality":
{ Args: { "p_days"?: number,"p_section"?: string,"p_store_id"?: string }; Returns: Json
                           },
"admin_search_word_decide":
{ Args: { "p_action": string,"p_id": string,"p_note"?: string,"p_word"?: Json }; Returns: Json
                           },
"admin_search_word_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_search_word_suggestions":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_server_settings_set":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_server_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_set_account_messages_settings":
{ Args: { "p_keep_days": number }; Returns: Json
                           },
"admin_set_ai_waiting_settings":
{ Args: { "p_expire_days": number }; Returns: Json
                           },
"admin_set_auto_deliveries":
{ Args: { "p_on": boolean }; Returns: boolean
                           },
"admin_set_b2b_auto_prices":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_set_b2b_home_settings":
{ Args: { "p": Json }; Returns: Json
                           },
"admin_set_b2b_price_group":
{ Args: { "p_key": string,"p_patch": Json }; Returns: Json
                           },
"admin_set_b2b_profile":
{ Args: { "p": Json,"p_type": string }; Returns: Json
                           },
"admin_set_b2b_settings":
{ Args: { "p": Json }; Returns: Json
                           },
"admin_set_banned_words":
{ Args: { "p_kind": string,"p_words": (string)[] }; Returns: Json
                           },
"admin_set_batch_status":
{ Args: { "p_action": string,"p_batch_id": string,"p_reason"?: string }; Returns: Json
                           },
"admin_set_busy_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_set_cash_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_set_catalog_settings":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_set_claim_status":
{ Args: { "p_credited_amount"?: number,"p_id": string,"p_reference"?: string,"p_status": string }; Returns: undefined
                           },
"admin_set_close_day_settings":
{ Args: { "p_alert_at": string }; Returns: Json
                           },
"admin_set_complaint_settings":
{ Args: { "p_line_per_100": number,"p_min_sold": number }; Returns: Json
                           },
"admin_set_delivery_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_set_door_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_set_for_others_settings":
{ Args: { "p_location_request_hours": number,"p_new_address_m": number,"p_share_hours": number }; Returns: Json
                           },
"admin_set_forecast_settings":
{ Args: { "p": Json }; Returns: Json
                           },
"admin_set_home_hero_day":
{ Args: { "p_action_label": string,"p_action_link": string,"p_kind": string,"p_line": string,"p_tiles": Json,"p_title": string }; Returns: Json
                           },
"admin_set_home_row_settings":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_set_instant_refunds":
{ Args: { "p_settings": Json }; Returns: Json
                           },
"admin_set_leeway":
{ Args: { "p_group_id": string,"p_leeway": number,"p_store_id": string }; Returns: undefined
                           },
"admin_set_loose_kind":
{ Args: { "p_kind": string,"p_leeway": number,"p_sizes": (string)[] }; Returns: undefined
                           },
"admin_set_morning_level":
{ Args: { "p_key": string,"p_level": number }; Returns: Json
                           },
"admin_set_morning_settings":
{ Args: { "p_settings": Json }; Returns: Json
                           },
"admin_set_opening_soon":
{ Args: { "p_areas": (string)[],"p_city": string,"p_on": boolean }; Returns: Json
                           },
"admin_set_ops_report_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_set_order_wait_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_set_photo_order_settings":
{ Args: { "p_retry_minutes": number }; Returns: Json
                           },
"admin_set_photo_verdicts":
{ Args: { "p_rows": Json,"p_source"?: string }; Returns: number
                           },
"admin_set_pricing_settings":
{ Args: { "p_patch": Json }; Returns: undefined
                           },
"admin_set_pricing_value":
{ Args: { "p_key": string,"p_reviewed"?: boolean,"p_source"?: string,"p_store_id"?: string,"p_value": number }; Returns: Json
                           },
"admin_set_purchase_order_status":
{ Args: { "p_id": string,"p_status": string }; Returns: undefined
                           },
"admin_set_real_figure_settings":
{ Args: { "p": Json }; Returns: Json
                           },
"admin_set_reviewer_logins_on":
{ Args: { "p_on": boolean }; Returns: Json
                           },
"admin_set_rider_pay_rates":
{ Args: { "p_rates": Json }; Returns: Json
                           },
"admin_set_rider_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_set_rider_vehicle":
{ Args: { "p_rider_id": string,"p_vehicle": string }; Returns: Json
                           },
"admin_set_rider_work":
{ Args: { "p_rider_id": string,"p_ten_min": boolean,"p_two_day": boolean,"p_vehicle_type": string }; Returns: Json
                           },
"admin_set_scorecard_target":
{ Args: { "p_amber": number,"p_key": string,"p_target": number }; Returns: Json
                           },
"admin_set_search_word_settings":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_set_slots_from_roster":
{ Args: { "p_on": boolean,"p_store_id": string }; Returns: undefined
                           },
"admin_set_staffing_settings":
{ Args: { "p_patch": Json }; Returns: undefined
                           },
"admin_set_standing_on":
{ Args: { "p_on": boolean }; Returns: Json
                           },
"admin_set_stock_level":
{ Args: { "p_level": number,"p_product_id": string,"p_store_id": string }; Returns: undefined
                           },
"admin_set_store_price_area":
{ Args: { "p_code": string,"p_store_id": string }; Returns: string
                           },
"admin_set_two_day_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_set_veg_home_settings":
{ Args: { "p_no_food_slugs": (string)[] }; Returns: Json
                           },
"admin_set_waitlist_limits":
{ Args: { "p_per_device_day": number,"p_per_network_day": number }; Returns: Json
                           },
"admin_set_welcome_rules":
{ Args: { "p_rules": Json }; Returns: Json
                           },
"admin_setting_defaults":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_settings_changes":
{ Args: { "p_before_id"?: number,"p_from"?: string,"p_limit"?: number,"p_setting"?: string,"p_to"?: string }; Returns: Json
                           },
"admin_settings_get":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_settings_set":
{ Args: { "p_settings": Json }; Returns: Json
                           },
"admin_settle_dues":
{ Args: { "p_action": string,"p_dues_id": string,"p_note": string }; Returns: undefined
                           },
"admin_settle_transfer_gap":
{ Args: { "p_line_id": string,"p_outcome": string,"p_reason": string }; Returns: undefined
                           },
"admin_setup_waiting":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_shelf_decide":
{ Args: { "p_decision": string,"p_guide_id": string,"p_note"?: string }; Returns: string
                           },
"admin_shelf_guide":
{ Args: { "p_guide_id"?: string,"p_store_id": string }; Returns: Json
                           },
"admin_shelf_life_reviewed":
{ Args: { "p_category_slug": string }; Returns: undefined
                           },
"admin_shelf_life_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_shelf_life_set":
{ Args: { "p_category_slug": string,"p_days": number }; Returns: undefined
                           },
"admin_shelf_make":
{ Args: { "p_store_id": string }; Returns: string
                           },
"admin_shelf_set_cold":
{ Args: { "p_cold": string,"p_item_key": string }; Returns: undefined
                           },
"admin_shelf_set_list":
{ Args: { "p_guide_id": string,"p_item_key": string,"p_list": string }; Returns: undefined
                           },
"admin_shelf_settings_update":
{ Args: { "p_patch": Json }; Returns: undefined
                           },
"admin_size_add":
{ Args: { "p_group_id": string,"p_label": string,"p_mrp"?: number,"p_price"?: number }; Returns: string
                           },
"admin_size_group_decide":
{ Args: { "p_decision": string,"p_group_id": string }; Returns: undefined
                           },
"admin_size_group_update":
{ Args: { "p_group_id": string,"p_patch": Json }; Returns: undefined
                           },
"admin_size_groups":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_size_make_loose":
{ Args: { "p_loose_kind"?: string,"p_name": string,"p_product_ids": (string)[] }; Returns: string
                           },
"admin_size_move":
{ Args: { "p_group_id": string,"p_product_id": string }; Returns: undefined
                           },
"admin_size_remove":
{ Args: { "p_product_id": string }; Returns: undefined
                           },
"admin_size_settings_set":
{ Args: { "p_few_left_at": number }; Returns: undefined
                           },
"admin_size_starting":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_sizes_fill_starting":
{ Args: { "p_group_id"?: string }; Returns: Json
                           },
"admin_sizes_propose":
{ Args: { "p_max_ms"?: number }; Returns: Json
                           },
"admin_sms_messages":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_sos_alerts":
{ Args: { "p_limit"?: number,"p_open_only"?: boolean }; Returns: Json
                           },
"admin_source_links":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_speed_report":
{ Args: { "p_weeks"?: number }; Returns: Json
                           },
"admin_speed_set":
{ Args: { "p_purge_alert_minutes"?: number,"p_report_build_ms"?: number }; Returns: Json
                           },
"admin_speed_set_signals":
{ Args: { "p_place_order_share_pct"?: number,"p_repeat_search_pct"?: number,"p_signal_min_samples"?: number }; Returns: Json
                           },
"admin_speed_set_target":
{ Args: { "p_goal_ms": number,"p_key": string }; Returns: Json
                           },
"admin_speed_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_speed_signals":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_speed_take_slow_queries":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_standing_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_stock_health":
{ Args: { "p_days"?: number,"p_store_id"?: string }; Returns: Json
                           },
"admin_stock_levels":
{ Args: { "p_limit"?: number,"p_low_only"?: boolean,"p_query"?: string,"p_store_id": string }; Returns: Json
                           },
"admin_stock_line_costs":
{ Args: { "p_ids": (string)[] }; Returns: {
              "id": string,"unit_cost": number
            }[]
                           },
"admin_store_busy_log":
{ Args: { "p_from"?: string,"p_limit"?: number,"p_store_id"?: string,"p_to"?: string }; Returns: {
              "at": string,"from_state": string,"id": number,"open_orders": number,"per_rider_limit": number,"reason": string,"riders": number,"store_code": string,"store_id": string,"store_name": string,"to_state": string
            }[]
                           },
"admin_store_busy_now":
{ Args: Record<PropertyKey, never>; Returns: {
              "open_orders": number,"promise_from": number,"promise_to": number,"reason": string,"riders": number,"since": string,"state": string,"store_code": string,"store_id": string,"store_name": string
            }[]
                           },
"admin_store_fssai":
{ Args: { "p_number": string,"p_store_id": string,"p_valid_to"?: string }; Returns: undefined
                           },
"admin_store_log":
{ Args: { "p_from"?: string,"p_limit"?: number,"p_store_id"?: string,"p_to"?: string }; Returns: {
              "actor": string,"actor_name": string,"at": string,"changed_by": string,"from_state": string,"id": number,"note": string,"reason": string,"store_code": string,"store_id": string,"store_name": string,"to_state": string
            }[]
                           },
"admin_store_ops_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_store_price_area":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"admin_store_scorecard":
{ Args: { "p_store_id"?: string,"p_weeks"?: number }; Returns: Json
                           },
"admin_supplier_scorecard":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"admin_two_day_calendar":
{ Args: { "p_days"?: number,"p_from"?: string,"p_store_id": string }; Returns: Json
                           },
"admin_two_day_plan":
{ Args: { "p_slot_start": string,"p_store_id": string }; Returns: Json
                           },
"admin_two_day_release":
{ Args: { "p_plan_id": string }; Returns: number
                           },
"admin_two_day_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_two_step_people":
{ Args: Record<PropertyKey, never>; Returns: {
              "full_name": string,"has_authenticator": boolean,"is_owner": boolean,"phone": string,"since": string,"user_id": string
            }[]
                           },
"admin_unfreeze_rider":
{ Args: { "p_note"?: string,"p_rider_id": string }; Returns: undefined
                           },
"admin_unmet_demand":
{ Args: { "p_days"?: number,"p_store_id"?: string }; Returns: Json
                           },
"admin_update_account_deletion_settings":
{ Args: { "p_grace_days": number }; Returns: Json
                           },
"admin_update_ai_feature":
{ Args: { "p_key": string,"p_patch": Json }; Returns: undefined
                           },
"admin_update_alert_settings":
{ Args: { "p_patch": Json }; Returns: undefined
                           },
"admin_update_app_download_settings":
{ Args: { "p_link": string,"p_on": boolean }; Returns: Json
                           },
"admin_update_default_list":
{ Args: { "p_action": string,"p_product_ids": (string)[],"p_section": string,"p_slot": string,"p_value"?: number }; Returns: Json
                           },
"admin_update_family_cart_settings":
{ Args: { "p_invite_days": number,"p_max_lines": number,"p_max_members": number }; Returns: Json
                           },
"admin_update_freshness_settings":
{ Args: { "p_near_expiry_days": number,"p_short_life_days": number }; Returns: Json
                           },
"admin_update_login_code_settings":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_update_missing_item_rules":
{ Args: { "p_claims": number,"p_days": number }; Returns: undefined
                           },
"admin_update_payment_settings":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_update_referral_reward":
{ Args: { "p_amount": number }; Returns: Json
                           },
"admin_update_sms_message":
{ Args: { "p_body": string,"p_dlt_template_id": string,"p_kind": string }; Returns: Json
                           },
"admin_update_sms_sender":
{ Args: { "p_sender_id": string }; Returns: Json
                           },
"admin_update_stock_level_settings":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_update_store_ops_settings":
{ Args: { "p_settings": Json }; Returns: Json
                           },
"admin_update_support_rules":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"admin_update_wallet_credit_settings":
{ Args: { "p_confirm_above": number,"p_max_credit": number }; Returns: Json
                           },
"admin_update_wallet_settings":
{ Args: { "p_on": boolean }; Returns: Json
                           },
"admin_usage_report":
{ Args: { "p_channel"?: string,"p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"admin_use_real_figure":
{ Args: { "p_exclude"?: (string)[],"p_key": string,"p_kind": string,"p_only"?: (string)[],"p_value": Json }; Returns: Json
                           },
"admin_veg_home_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_waiting_orders":
{ Args: Record<PropertyKey, never>; Returns: {
              "admins_alerted_at": string,"channel": string,"id": string,"minutes": number,"order_number": string,"stage": string,"status": string,"store_alerted_at": string,"store_code": string,"store_name": string,"store_people": number,"waiting_since": string
            }[]
                           },
"admin_wallet_credit_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_wallet_lookup":
{ Args: { "p_phone": string }; Returns: Json
                           },
"admin_wallet_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_welcome_allow":
{ Args: { "p_id": number,"p_reason": string }; Returns: Json
                           },
"admin_welcome_refusals":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"admin_welcome_rules":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_whatif_delete_runs":
{ Args: { "p_ids": (string)[] }; Returns: number
                           },
"admin_whatif_inputs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_whatif_mark_used":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_whatif_reset_assumptions":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_whatif_run":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_whatif_runs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_whatif_save_run":
{ Args: { "p_id": string }; Returns: Json
                           },
"admin_whatif_set_assumptions":
{ Args: { "p_values": Json }; Returns: Json
                           },
"admin_whatif_set_sure":
{ Args: { "p_sure": Json }; Returns: Json
                           },
"advance_order":
{ Args: { "p_actor": string,"p_note"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"ai_admin_busy_hours":
{ Args: { "p_days"?: number,"p_store_id": string }; Returns: Json
                           },
"ai_admin_context":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ai_admin_duplicate_products":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"ai_admin_expiring":
{ Args: { "p_days"?: number,"p_store_id"?: string }; Returns: Json
                           },
"ai_admin_forecast":
{ Args: { "p_limit"?: number,"p_product"?: string,"p_store_id"?: string }; Returns: Json
                           },
"ai_admin_item_margins":
{ Args: { "p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"ai_admin_low_stock":
{ Args: { "p_below"?: number,"p_limit"?: number,"p_store_id"?: string }; Returns: Json
                           },
"ai_admin_period_figures":
{ Args: { "p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"ai_admin_po_context":
{ Args: { "p_po_number": string }; Returns: Json
                           },
"ai_admin_price_context":
{ Args: { "p_limit"?: number,"p_query"?: string,"p_store_id": string }; Returns: Json
                           },
"ai_admin_price_facts":
{ Args: { "p_limit"?: number,"p_query"?: string,"p_store_id": string }; Returns: Json
                           },
"ai_admin_price_sensitivity":
{ Args: { "p_query"?: string,"p_store_id": string }; Returns: Json
                           },
"ai_admin_product_facts":
{ Args: { "p_query": string }; Returns: Json
                           },
"ai_admin_ratings":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"ai_admin_register_explain":
{ Args: { "p_from": string,"p_product": string,"p_store_id": string,"p_to": string }; Returns: Json
                           },
"ai_admin_register_mismatches":
{ Args: { "p_limit"?: number,"p_store_id"?: string }; Returns: Json
                           },
"ai_admin_require_admin":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"ai_admin_require_support":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"ai_admin_rider_options":
{ Args: { "p_order_number": string }; Returns: Json
                           },
"ai_admin_rider_performance":
{ Args: { "p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"ai_admin_sales":
{ Args: { "p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"ai_admin_scope":
{ Args: { "p_store_id": string }; Returns: (string)[]
                           },
"ai_admin_staffing_rates":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"ai_admin_stock_lost":
{ Args: { "p_from": string,"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"ai_admin_supplier_facts":
{ Args: { "p_query": string }; Returns: Json
                           },
"ai_admin_ticket_id":
{ Args: { "p_ticket_number": string }; Returns: string
                           },
"ai_admin_ticket_queue":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"ai_admin_tickets":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"ai_begin":
{ Args: { "p_feature": string }; Returns: Json
                           },
"ai_begin_checks":
{ Args: { "p_feature": string }; Returns: Json
                           },
"ai_catalog_candidates":
{ Args: { "p_store_id": string,"p_terms": (string)[] }; Returns: Json
                           },
"ai_decide":
{ Args: { "p_applied"?: Json,"p_id": string,"p_note"?: string,"p_status": string }; Returns: undefined
                           },
"ai_decide_final":
{ Args: { "p_applied"?: Json,"p_final": Json,"p_id": string,"p_note"?: string,"p_status": string }; Returns: undefined
                           },
"ai_feature_modes":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ai_feature_modes_for_me":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ai_feature_open":
{ Args: { "p_key": string }; Returns: boolean
                           },
"ai_label_names":
{ Args: { "p_labels": (string)[],"p_names": (string)[],"p_text": string }; Returns: string
                           },
"ai_lens_candidates":
{ Args: { "p_limit"?: number,"p_model": string,"p_store_id": string,"p_vector": (number)[] }; Returns: Json
                           },
"ai_market_price_context":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"ai_notify_context":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ai_ops_pick_line":
{ Args: { "p_order_item_id": string }; Returns: Json
                           },
"ai_photo_request_scope":
{ Args: { "p_request_id": string }; Returns: Json
                           },
"ai_po_context":
{ Args: { "p_id": string }; Returns: Json
                           },
"ai_purge_readings":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"ai_record_recommendation":
{ Args: { "p_attempts"?: Json,"p_cost_usd"?: number,"p_error"?: string,"p_feature": string,"p_input_summary": Json,"p_input_tokens"?: number,"p_latency_ms"?: number,"p_model": string,"p_output": Json,"p_output_tokens"?: number,"p_provider"?: string,"p_service_version": string,"p_status"?: string,"p_subject_id": string,"p_subject_type": string }; Returns: string
                           },
"ai_redact":
{ Args: { "p_text": string }; Returns: string
                           },
"ai_scrub_jsonb":
{ Args: { "p": Json,"p_labels": (string)[],"p_names": (string)[] }; Returns: Json
                           },
"ai_search_word_inputs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ai_search_word_record":
{ Args: { "p_items": Json,"p_service_version": string }; Returns: number
                           },
"ai_search_words_make":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ai_service_role":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"ai_store_candidates":
{ Args: { "p_max_price"?: number,"p_per_term"?: number,"p_store_id": string,"p_terms": (string)[],"p_veg_only"?: boolean }; Returns: Json
                           },
"ai_ticket_context":
{ Args: { "p_ticket_id": string }; Returns: Json
                           },
"ai_ticket_message":
{ Args: { "p_message_id": string }; Returns: Json
                           },
"ai_ticket_names":
{ Args: { "p_ticket_id": string }; Returns: {
              "label": string,"name": string
            }[]
                           },
"ai_ticket_text":
{ Args: { "p_text": string,"p_ticket_id": string }; Returns: string
                           },
"ai_ticket_thread":
{ Args: { "p_ticket_id": string }; Returns: Json
                           },
"ai_ticket_triage_context":
{ Args: { "p_ticket_id": string }; Returns: Json
                           },
"ai_training_candidates":
{ Args: { "p_feature"?: string,"p_limit"?: number,"p_since"?: string }; Returns: Json[]
                           },
"answer_location_request":
{ Args: { "p_area"?: string,"p_city"?: string,"p_floor"?: number,"p_landmark": string,"p_lat": number,"p_lift"?: boolean,"p_line1": string,"p_lng": number,"p_pincode"?: string,"p_share_phone": boolean,"p_state"?: string,"p_token": string }; Returns: Json
                           },
"app_download_link":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"app_status_set":
{ Args: { "p_app": string,"p_latest_version": string,"p_message": string,"p_min_version": string,"p_update_url": string }; Returns: {
              "app": string,
"latest_version": string | null,
"message": string | null,
"min_version": string | null,
"update_url": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "app_status"
        isOneToOne: true
        isSetofReturn: false
      } },
"app_version_parts":
{ Args: { "p_version": string }; Returns: (number)[]
                           },
"append_order_event":
{ Args: { "p_actor"?: string,"p_note"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"apply_failed_delivery":
{ Args: { "p_approval_id": string }; Returns: Json
                           },
"apply_missing_items":
{ Args: { "p_amount": number,"p_approval_id": string }; Returns: Json
                           },
"apply_order_stock_change":
{ Args: { "p_after": Json,"p_before": Json,"p_note": string,"p_ref": string,"p_register": boolean }; Returns: undefined
                           },
"apply_referral_code":
{ Args: { "p_code": string }; Returns: boolean
                           },
"apply_stock_change":
{ Args: { "p_cost"?: number,"p_delta": number,"p_force"?: boolean,"p_kind": string,"p_note": string,"p_product_id": string,"p_ref": string,"p_store_id": string }; Returns: number
                           },
"apply_stock_left":
{ Args: { "p_approval_id": string }; Returns: Json
                           },
"area_waitlist_joined":
{ Args: { "p_lat": number,"p_lng": number }; Returns: boolean
                           },
"area_waitlist_not_reached":
{ Args: { "p_id": string,"p_store_id": string }; Returns: number
                           },
"assign_waiting_orders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"assistant_related":
{ Args: { "p_limit"?: number,"p_product_ids": (string)[],"p_store_id": string }; Returns: {
              "for_product_id": string,"kind": string,"product_id": string,"reason": string
            }[]
                           },
"attach_dues_payment":
{ Args: { "p_amount": number,"p_dues_id": string,"p_provider_order_id": string }; Returns: undefined
                           },
"attach_morning_payment":
{ Args: { "p_amount": number,"p_payment_id": string,"p_provider_order_id": string }; Returns: undefined
                           },
"attach_provider_order":
{ Args: { "p_order_id": string,"p_provider"?: string,"p_provider_order_id": string }; Returns: undefined
                           },
"auto_assign_rider":
{ Args: { "p_order_id": string }; Returns: string
                           },
"available":
{ Args: { "i": Omit<Database["public"]['Tables']["inventory"]['Row'], Database["public"]['Tables']["inventory"]['ComputedFields']> }; Returns: number
                           },
"available_slots":
{ Args: { "p_store_id": string }; Returns: {
              "capacity": number,"level": string,"remaining": number,"slot_end": string,"slot_start": string
            }[]
                           },
"b2b_access":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"b2b_auto_prices_context":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"b2b_auto_prices_ingest":
{ Args: { "p_area": string,"p_key_present": boolean,"p_quotes": Json,"p_run_id": number,"p_sources": Json }; Returns: Json
                           },
"b2b_buy_again":
{ Args: { "p_limit"?: number }; Returns: {
              "image_url": string,"last_ordered_at": string,"last_quantity": number,"name": string,"product_id": string,"times_ordered": number,"unit_label": string
            }[]
                           },
"b2b_delivers_here":
{ Args: { "p_lat": number,"p_lng": number }; Returns: boolean
                           },
"b2b_delivery_times":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"b2b_gstin_check":
{ Args: { "p_store_id": string,"p_user_id": string }; Returns: undefined
                           },
"b2b_place_order":
{ Args: { "p_address_id": string,"p_coupon_code"?: string,"p_customer_note"?: string,"p_deliver_from"?: string,"p_expected_total"?: number,"p_items": Json,"p_payment_method": Database["public"]['Enums']["payment_method"],"p_store_id": string,"p_use_wallet"?: boolean,"p_user_id": string }; Returns: Json
                           },
"b2b_retailers":
{ Args: { "p_lat": number,"p_lng": number }; Returns: {
              "address": string,"code": string,"confirm_minutes": number,"delivery_fee": number,"delivery_mode": string,"distance_m": number,"free_delivery_above": number,"id": string,"is_open": boolean,"min_order_amount": number,"name": string,"order_mode": string
            }[]
                           },
"b2b_standing_change_day":
{ Args: { "p_date": string,"p_for_good": boolean,"p_id": string,"p_items": Json }; Returns: Json
                           },
"b2b_standing_mine":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"b2b_standing_pause":
{ Args: { "p_id": string,"p_until": string }; Returns: Json
                           },
"b2b_standing_save":
{ Args: { "p": Json,"p_id": string }; Returns: Json
                           },
"b2b_standing_skip":
{ Args: { "p_date": string,"p_id": string,"p_skip": boolean }; Returns: Json
                           },
"b2b_standing_stop":
{ Args: { "p_id": string }; Returns: Json
                           },
"banned_goods_check_all":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"banned_goods_check_names":
{ Args: { "p_rows": Json }; Returns: Json
                           },
"basin_free":
{ Args: { "p_group_id": string,"p_store_id": string }; Returns: number
                           },
"basin_leeway":
{ Args: { "p_group_id": string,"p_store_id": string }; Returns: number
                           },
"basket_suggestions":
{ Args: { "p_limit"?: number,"p_product_ids": (string)[],"p_store_id": string }; Returns: {
              "kind": string,"product_id": string,"reason": string
            }[]
                           },
"batch_move":
{ Args: { "p_batch_id": string,"p_movement_id": string,"p_quantity": number }; Returns: undefined
                           },
"because_you_bought":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"bill_photo_request":
{ Args: { "p_bill_path"?: string,"p_items"?: Json,"p_note"?: string,"p_request_id": string,"p_total"?: number }; Returns: string
                           },
"books_check":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"books_company":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"books_file_month":
{ Args: { "p_month": string,"p_note"?: string }; Returns: Json
                           },
"books_filed_month_of":
{ Args: { "p_at": string }; Returns: string
                           },
"books_gst_summary":
{ Args: { "p_exclude"?: (string)[],"p_month": string,"p_only"?: (string)[],"p_store_id"?: string }; Returns: Json
                           },
"books_home_gstin":
{ Args: { "p_at": string }; Returns: string
                           },
"books_home_state":
{ Args: { "p_at": string }; Returns: string
                           },
"books_months":
{ Args: { "p_count"?: number }; Returns: Json
                           },
"books_payments":
{ Args: { "p_exclude"?: (string)[],"p_month": string,"p_only"?: (string)[],"p_store_id"?: string }; Returns: Json
                           },
"books_purchase_lines":
{ Args: { "p_month": string,"p_store_id": string }; Returns: {
              "amount": number,"bill": string,"cgst": number,"gst_rate": number,"hsn_code": string,"igst": number,"item_name": string,"po_number": string,"quantity": number,"receipt_id": string,"received_on": string,"sgst": number,"store_code": string,"supplier": string,"supplier_gstin": string,"tax": number,"taxable_value": number,"unit_price": number
            }[]
                           },
"books_purchases":
{ Args: { "p_month": string,"p_store_id"?: string }; Returns: Json
                           },
"books_reopen_month":
{ Args: { "p_month": string,"p_note": string }; Returns: Json
                           },
"books_rider_pay":
{ Args: { "p_exclude"?: (string)[],"p_month": string,"p_only"?: (string)[],"p_store_id"?: string }; Returns: Json
                           },
"books_sale_lines":
{ Args: { "p_exclude": (string)[],"p_month": string,"p_only": (string)[],"p_store_id": string }; Returns: {
              "b2b": boolean,"buyer_gstin": string,"buyer_name": string,"cgst": number,"delivered_on": string,"gst_rate": number,"hsn_code": string,"igst": number,"item_code": string,"item_name": string,"line_total": number,"order_id": string,"order_number": string,"payment_method": string,"place_of_supply": string,"quantity": number,"seller": string,"seller_gstin": string,"sgst": number,"store_code": string,"store_id": string,"store_name": string,"tax": number,"taxable_value": number,"unit_price": number
            }[]
                           },
"books_sales_register":
{ Args: { "p_exclude"?: (string)[],"p_month": string,"p_only"?: (string)[],"p_store_id"?: string }; Returns: Json
                           },
"books_stock_value":
{ Args: { "p_adjust"?: Json,"p_exclude"?: (string)[],"p_month": string,"p_store_id"?: string }; Returns: Json
                           },
"brands_you_buy":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: Json
                           },
"browse_products":
{ Args: { "p_brand"?: string,"p_category_ids"?: (string)[],"p_limit"?: number,"p_offset"?: number,"p_sort"?: string,"p_store_id": string,"p_veg"?: boolean }; Returns: Json
                           },
"business_statement":
{ Args: { "p_month": string,"p_user_id"?: string }; Returns: Json
                           },
"business_statement_invoices":
{ Args: { "p_month": string,"p_user_id"?: string }; Returns: Json
                           },
"business_statement_months":
{ Args: { "p_user_id"?: string }; Returns: Json
                           },
"can_edit_listing":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"can_see_person":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"can_see_store":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"can_work_store":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"cancel_account_deletion":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"cancel_location_request":
{ Args: { "p_token": string }; Returns: undefined
                           },
"cancel_order":
{ Args: { "p_actor": string,"p_by_customer": boolean,"p_order_id": string,"p_reason": string }; Returns: Json
                           },
"cancel_photo_request":
{ Args: { "p_request_id": string }; Returns: undefined
                           },
"cash_overview":
{ Args: { "p_store_id"?: string }; Returns: Json
                           },
"cash_reconciliation":
{ Args: { "p_day"?: string,"p_store_id"?: string }; Returns: {
              "cash_carried": number,"cash_collected": number,"cash_due": number,"cash_handed_over": number,"orders": number,"rider_id": string,"rider_name": string,"rider_phone": string,"upi_collected": number
            }[]
                           },
"catalog_purge_alert":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"catalog_purge_report":
{ Args: { "p_error"?: string,"p_ids": (number)[],"p_ok": boolean,"p_token"?: boolean }; Returns: number
                           },
"catalog_purge_take":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"categories_if_changed":
{ Args: { "p_etag"?: string,"p_list"?: string,"p_store_id"?: string }; Returns: Json
                           },
"category_code":
{ Args: { "p_category_id": string }; Returns: string
                           },
"channel_of":
{ Args: { "p_kind": string }; Returns: string
                           },
"check_item_code":
{ Args: { "p_code": string,"p_count"?: number,"p_how"?: string,"p_order_id": string }; Returns: Json
                           },
"check_item_cold_bag":
{ Args: { "p_order_item_id": string,"p_packed": boolean }; Returns: Json
                           },
"check_item_expiry":
{ Args: { "p_batch_id"?: string,"p_expiry": string,"p_order_item_id": string,"p_quantity"?: number }; Returns: Json
                           },
"check_item_expiry_clear":
{ Args: { "p_order_item_id": string }; Returns: undefined
                           },
"check_item_pick":
{ Args: { "p_count"?: number,"p_order_item_id": string }; Returns: Json
                           },
"check_items_reset":
{ Args: { "p_order_id": string,"p_order_item_id"?: string }; Returns: undefined
                           },
"claim_due_refunds":
{ Args: { "p_limit"?: number }; Returns: {
              "amount": number,"attempts": number,"order_id": string,"payment_id": string,"provider": string,"provider_order_id": string,"provider_payment_id": string,"refund_id": string,"speed": string
            }[]
                           },
"claim_extra_refunds":
{ Args: { "p_limit"?: number }; Returns: {
              "amount": number,"attempts": number,"id": string,"provider": string,"provider_order_id": string,"provider_payment_id": string
            }[]
                           },
"claim_submitted_extra_refunds":
{ Args: { "p_hours"?: number,"p_limit"?: number }; Returns: {
              "amount": number,"id": string,"provider": string,"provider_order_id": string,"provider_refund_id": string
            }[]
                           },
"claim_submitted_refunds":
{ Args: { "p_hours"?: number,"p_limit"?: number }; Returns: {
              "amount": number,"order_id": string,"payment_id": string,"provider": string,"provider_order_id": string,"provider_payment_id": string,"provider_refund_id": string,"refund_id": string
            }[]
                           },
"clear_product_views":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"close_day_status":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"close_photo_request_fixed":
{ Args: { "p_request_id": string }; Returns: undefined
                           },
"close_store_day":
{ Args: { "p_note"?: string,"p_store_id": string }; Returns: Json
                           },
"combos":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: Json
                           },
"company_details":
{ Args: { "p_brand"?: string }; Returns: Json
                           },
"confirm_dues_payment":
{ Args: { "p_amount": number,"p_provider_order_id": string,"p_provider_payment_id": string,"p_raw"?: Json }; Returns: string
                           },
"confirm_morning_payment":
{ Args: { "p_amount": number,"p_method": Database["public"]['Enums']["payment_method"],"p_provider_order_id": string,"p_provider_payment_id": string,"p_raw"?: Json }; Returns: string
                           },
"confirm_payment":
{ Args: { "p_amount"?: number,"p_method"?: Database["public"]['Enums']["payment_method"],"p_order_id": string,"p_provider"?: string,"p_provider_order_id": string,"p_provider_payment_id": string,"p_raw"?: Json }; Returns: Database["public"]['Enums']["order_status"]
                           },
"console_alert_seen":
{ Args: { "p_id": string }; Returns: undefined
                           },
"console_alerts_open":
{ Args: { "p_store_id"?: string }; Returns: Json
                           },
"console_alerts_to_ring":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"console_order_search":
{ Args: { "p_filters"?: Json,"p_limit"?: number,"p_offset"?: number }; Returns: {
              "cancel_reason": string,"cancelled_at": string,"channel": string,"coupon_code": string,"created_at": string,"customer_id": string,"customer_name": string,"customer_phone": string,"delivered_at": string,"delivery_fee": number,"discount": number,"failed": boolean,"handling_fee": number,"id": string,"items": number,"order_number": string,"payment_method": string,"rider_name": string,"status": string,"store_code": string,"store_id": string,"store_name": string,"subtotal": number,"tip": number,"total": number,"total_count": number,"units": number
            }[]
                           },
"console_record_export":
{ Args: { "p_filters"?: Json,"p_rows": number,"p_what": string }; Returns: undefined
                           },
"cook_tonight":
{ Args: { "p_dish_id": string,"p_people"?: number,"p_store_id"?: string }; Returns: Json
                           },
"cosine_similarity":
{ Args: { "a": (number)[],"b": (number)[] }; Returns: number
                           },
"coupon_by_code":
{ Args: { "p_code": string,"p_pincode"?: string,"p_store_id"?: string }; Returns: Json
                           },
"coupon_public":
{ Args: { "c": Omit<Database["public"]['Tables']["coupons"]['Row'], Database["public"]['Tables']["coupons"]['ComputedFields']> }; Returns: Json
                           },
"coupon_usable":
{ Args: { "c": Omit<Database["public"]['Tables']["coupons"]['Row'], Database["public"]['Tables']["coupons"]['ComputedFields']>,"p_pincode": string,"p_store_id": string,"p_user": string }; Returns: boolean
                           },
"create_household_invite":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"create_location_request":
{ Args: { "p_receiver_name": string }; Returns: Json
                           },
"create_order_share":
{ Args: { "p_order_id": string }; Returns: string
                           },
"create_photo_request":
{ Args: { "p_address_id": string,"p_note"?: string,"p_paths": (string)[],"p_payment_method"?: Database["public"]['Enums']["payment_method"],"p_slot_start"?: string,"p_store_id": string }; Returns: string
                           },
"create_photo_request_draft":
{ Args: { "p_address_id": string,"p_note"?: string,"p_paths": (string)[],"p_payment_method"?: Database["public"]['Enums']["payment_method"],"p_slot_start"?: string,"p_store_id": string }; Returns: string
                           },
"create_store_ticket":
{ Args: { "p_attachments"?: (string)[],"p_body": string,"p_category": string,"p_store_id": string }; Returns: string
                           },
"create_support_ticket":
{ Args: { "p_attachments"?: (string)[],"p_body": string,"p_category": string,"p_items"?: Json,"p_order_id": string,"p_refund_preference"?: string }; Returns: string
                           },
"current_role":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["user_role"]
                           },
"customer_banners":
{ Args: { "p_pincode"?: string,"p_store_id"?: string }; Returns: Json
                           },
"customer_buy_again":
{ Args: { "p_limit"?: number }; Returns: {
              "image_url": string,"last_ordered_at": string,"last_quantity": number,"name": string,"product_id": string,"times_ordered": number,"unit_label": string
            }[]
                           },
"customer_clear_shopping_history":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"customer_complaint_windows":
{ Args: { "p_order_id": string }; Returns: {
              "closes_at": string,"fresh": boolean,"hours": number,"order_item_id": string
            }[]
                           },
"customer_coupons":
{ Args: { "p_pincode"?: string,"p_store_id"?: string }; Returns: Json
                           },
"customer_forget_preferences":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"customer_memory":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"customer_order_rating":
{ Args: { "p_order_id": string }; Returns: number
                           },
"customer_rate_order":
{ Args: { "p_note"?: string,"p_order_id": string,"p_rating": number }; Returns: undefined
                           },
"customer_savings":
{ Args: { "p_period"?: string }; Returns: Json
                           },
"customer_set_pairing":
{ Args: { "p_on"?: boolean,"p_product_id": string,"p_suggest_id": string }; Returns: undefined
                           },
"customer_stock_alert":
{ Args: { "p_on"?: boolean,"p_product_id": string,"p_store_id": string }; Returns: undefined
                           },
"customer_stock_alerts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"customer_summary":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"customer_words_read":
{ Args: { "p_item": string,"p_store_id": string }; Returns: string
                           },
"deals_today":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: Json
                           },
"default_brand_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"default_list_browsable":
{ Args: { "p_section": string }; Returns: undefined
                           },
"default_list_browse":
{ Args: { "p_brand"?: string,"p_category_ids"?: (string)[],"p_limit"?: number,"p_offset"?: number,"p_section": string,"p_sort"?: string,"p_veg"?: boolean }; Returns: Json
                           },
"default_list_categories":
{ Args: { "p_section": string }; Returns: {
              "description": string,"hidden": boolean,"icon": string,"id": string,"image_url": string,"name": string,"own": boolean,"parent_id": string,"ration_name": string,"slug": string,"sort_order": number
            }[]
                           },
"default_list_offer":
{ Args: { "p_section": string }; Returns: {
              "price": number,"product_id": string
            }[]
                           },
"default_list_park":
{ Args: { "p_label": string,"p_product_ids": (string)[],"p_section": string }; Returns: number
                           },
"default_list_park_catalogue_without_photos":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"default_list_park_details_missing":
{ Args: { "p_product_ids"?: (string)[],"p_section"?: string }; Returns: number
                           },
"default_list_park_without_photos":
{ Args: { "p_section"?: string }; Returns: number
                           },
"default_list_prices":
{ Args: { "p_product_ids": (string)[],"p_section": string }; Returns: {
              "price": number,"product_id": string
            }[]
                           },
"default_list_replace":
{ Args: { "p_actor": string,"p_from_section": string,"p_from_slot": string,"p_note": string,"p_section": string,"p_slot": string,"p_source": string,"p_store_id": string }; Returns: number
                           },
"default_list_search":
{ Args: { "p_limit"?: number,"p_query": string,"p_section": string }; Returns: {
              "brand_name": string,"category_id": string,"description": string,"id": string,"images": (string)[],"is_veg": boolean,"mrp": number,"name": string,"orderable": boolean,"price": number,"rank": number,"slug": string,"unit_label": string
            }[]
                           },
"default_list_similar":
{ Args: { "p_limit"?: number,"p_product_id": string,"p_section": string }; Returns: string[]
                           },
"default_list_unpark":
{ Args: { "p_batch": number,"p_product_ids"?: (string)[],"p_section": string }; Returns: number
                           },
"delivery_rating":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"department_code":
{ Args: { "p_category_id": string }; Returns: string
                           },
"dishes_close_to":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: Json
                           },
"dishes_list":
{ Args: { "p_meal"?: string }; Returns: Json
                           },
"dishes_with_product":
{ Args: { "p_limit"?: number,"p_product_id": string }; Returns: Json
                           },
"door_photo_access":
{ Args: { "p_name": string,"p_write": boolean }; Returns: boolean
                           },
"dues_checkout":
{ Args: { "p_dues_id": string,"p_user_id": string }; Returns: Json
                           },
"expire_proposals":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"expire_unpaid_order":
{ Args: { "p_order_id": string }; Returns: boolean
                           },
"expire_unpaid_orders":
{ Args: { "p_minutes"?: number }; Returns: number
                           },
"failed_delivery_reason_label":
{ Args: { "p_reason": string }; Returns: string
                           },
"family_cart":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"family_cart_add":
{ Args: { "p_note"?: string,"p_product_id": string,"p_quantity"?: number }; Returns: Json
                           },
"family_cart_put_back":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"family_cart_remove":
{ Args: { "p_line_id": string }; Returns: Json
                           },
"family_cart_to_cart":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"family_cart_update":
{ Args: { "p_line_id": string,"p_note"?: string,"p_quantity": number }; Returns: Json
                           },
"festival_plan":
{ Args: { "p_festival_id": string,"p_people"?: number,"p_store_id"?: string }; Returns: Json
                           },
"festivals_coming":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"fill_from_default_list":
{ Args: { "p_store_id": string }; Returns: number
                           },
"fill_shop_catalogue":
{ Args: { "p_store_id": string }; Returns: number
                           },
"find_serving_location":
{ Args: { "p_kind": string,"p_lat": number,"p_lng": number }; Returns: {
              "address": string,
"alert_checked_at": string | null,
"alert_checked_by": string | null,
"assign_radius_m": number,
"auto_assign_riders": boolean,
"brand_id": string,
"closed_at": string | null,
"closed_by": string | null,
"closed_note": string | null,
"closed_reason": string | null,
"closes_at": string,
"code": string,
"confirm_minutes": number,
"contact_phone": string | null,
"created_at": string,
"delivery_fee": number,
"delivery_mode": string,
"free_delivery_above": number,
"fssai_number": string | null,
"fssai_valid_to": string | null,
"gstin": string | null,
"id": string,
"invoice_prefix": string | null,
"is_demo": boolean,
"is_open": boolean,
"item_check": boolean,
"kind": string,
"lat": number,
"legal_name": string | null,
"lng": number,
"location": unknown,
"min_order_amount": number,
"name": string,
"opens_at": string,
"order_mode": string,
"paused_until": string | null,
"price_area": string,
"price_area_set_by": string | null,
"promise_from_minutes": number,
"promised_minutes": number,
"service_area": unknown,
"service_radius_m": number,
"slot_days": number,
"slot_lead_days": number,
"slots_from_roster": boolean
            }
                          SetofOptions: {
        from: "*"
        to: "stores"
        isOneToOne: true
        isSetofReturn: false
      } },
"find_serving_store":
{ Args: { "lat": number,"lng": number }; Returns: {
              "address": string,
"alert_checked_at": string | null,
"alert_checked_by": string | null,
"assign_radius_m": number,
"auto_assign_riders": boolean,
"brand_id": string,
"closed_at": string | null,
"closed_by": string | null,
"closed_note": string | null,
"closed_reason": string | null,
"closes_at": string,
"code": string,
"confirm_minutes": number,
"contact_phone": string | null,
"created_at": string,
"delivery_fee": number,
"delivery_mode": string,
"free_delivery_above": number,
"fssai_number": string | null,
"fssai_valid_to": string | null,
"gstin": string | null,
"id": string,
"invoice_prefix": string | null,
"is_demo": boolean,
"is_open": boolean,
"item_check": boolean,
"kind": string,
"lat": number,
"legal_name": string | null,
"lng": number,
"location": unknown,
"min_order_amount": number,
"name": string,
"opens_at": string,
"order_mode": string,
"paused_until": string | null,
"price_area": string,
"price_area_set_by": string | null,
"promise_from_minutes": number,
"promised_minutes": number,
"service_area": unknown,
"service_radius_m": number,
"slot_days": number,
"slot_lead_days": number,
"slots_from_roster": boolean
            }
                          SetofOptions: {
        from: "*"
        to: "stores"
        isOneToOne: true
        isSetofReturn: false
      } },
"forecast_series":
{ Args: { "p_alpha"?: number,"p_dows": (number)[],"p_next_dows": (number)[],"p_values": (number)[] }; Returns: Record<string, unknown>
                           },
"forecast_units":
{ Args: { "p_days": number,"p_forecast": (number)[] }; Returns: number
                           },
"fresh_today":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: Json
                           },
"gstin_valid":
{ Args: { "p_gstin": string }; Returns: boolean
                           },
"home_business":
{ Args: { "p_have"?: string,"p_source": string }; Returns: Json
                           },
"home_personal":
{ Args: { "p_have"?: string,"p_source": string }; Returns: Json
                           },
"home_row_switches":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"home_store":
{ Args: { "p_have"?: string,"p_source": string }; Returns: Json
                           },
"household_invite_preview":
{ Args: { "p_token": string }; Returns: Json
                           },
"how_heard_answer":
{ Args: { "p_answer": string }; Returns: boolean
                           },
"how_heard_ask":
{ Args: { "p_order_id": string }; Returns: boolean
                           },
"immutable_array_to_text":
{ Args: { "arr": (string)[] }; Returns: string
                           },
"in_household":
{ Args: { "p_household": string }; Returns: boolean
                           },
"is_accountant":
{ Args: { "p_uid"?: string }; Returns: boolean
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_gateway":
{ Args: { "p_provider": string }; Returns: boolean
                           },
"is_location_staff":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"is_owner":
{ Args: { "p_uid"?: string }; Returns: boolean
                           },
"is_reviewer":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_store_member":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"is_store_member_of":
{ Args: { "p_store_id": string,"p_user_id": string }; Returns: boolean
                           },
"is_support":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"issue_refund_coupon":
{ Args: { "p_amount": number,"p_order_id": string,"p_reason": string,"p_user_id": string }; Returns: string
                           },
"ist_hour":
{ Args: { "p_at": string }; Returns: string
                           },
"join_area_waitlist":
{ Args: { "p_area"?: string,"p_consent"?: boolean,"p_lat": number,"p_lng": number,"p_pincode"?: string }; Returns: string
                           },
"join_household":
{ Args: { "p_token": string }; Returns: Json
                           },
"join_waitlist":
{ Args: { "p_channel": string,"p_lat"?: number,"p_lng"?: number,"p_pincode"?: string }; Returns: undefined
                           },
"kick_payments_worker":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"kick_two_day_planner":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"km_between":
{ Args: { "p_lat1": number,"p_lat2": number,"p_lng1": number,"p_lng2": number }; Returns: number
                           },
"last_order_to_rate":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"leave_area_waitlist":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"leave_household":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"lens_index_summary":
{ Args: { "p_model": string }; Returns: Json
                           },
"lens_photos_to_index":
{ Args: { "p_all"?: boolean,"p_model": string }; Returns: {
              "image_url": string,"product_id": string
            }[]
                           },
"lens_prune":
{ Args: { "p_model": string }; Returns: number
                           },
"lens_save_fingerprint":
{ Args: { "p_embedding": (number)[],"p_image_url": string,"p_model": string,"p_product_id": string }; Returns: undefined
                           },
"list_line_candidates":
{ Args: { "p_amount": number,"p_base": string,"p_search": string,"p_store_id": string }; Returns: Json
                           },
"list_sync":
{ Args: { "p_product_ids"?: (string)[],"p_section": string,"p_store_ids": (string)[] }; Returns: number
                           },
"list_sync_following":
{ Args: { "p_product_ids": (string)[],"p_section": string }; Returns: number
                           },
"list_sync_set":
{ Args: { "p_on": boolean }; Returns: string
                           },
"local_names":
{ Args: { "p_ids": (string)[],"p_lang": string }; Returns: {
              "name": string,"product_id": string
            }[]
                           },
"location_default_list":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"location_following":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"location_list_changes":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"location_request_by_token":
{ Args: { "p_token": string }; Returns: Json
                           },
"location_serves":
{ Args: { "p_lat": number,"p_lng": number,"p_store": Omit<Database["public"]['Tables']["stores"]['Row'], Database["public"]['Tables']["stores"]['ComputedFields']> }; Returns: boolean
                           },
"log_events":
{ Args: { "p_app": string,"p_events": Json,"p_session": string }; Returns: number
                           },
"log_photo_call":
{ Args: { "p_request_id": string }; Returns: string
                           },
"login_codes_advice":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"login_codes_note":
{ Args: { "p_refused": string,"p_sent": boolean }; Returns: undefined
                           },
"login_codes_usual":
{ Args: { "p_at"?: string }; Returns: number
                           },
"login_codes_verified":
{ Args: { "p_hour": string }; Returns: Record<string, unknown>
                           },
"loose_kind_for":
{ Args: { "p_amount": number,"p_base_unit": string,"p_category_slug": string,"p_name": string }; Returns: string
                           },
"loose_size_of":
{ Args: { "p_product_id": string }; Returns: Record<string, unknown>
                           },
"match_shopping_list":
{ Args: { "p_store_id": string,"p_text": string }; Returns: Json
                           },
"message_add":
{ Args: { "p_body": string,"p_kind": string,"p_order_id"?: string,"p_product_id"?: string,"p_push"?: boolean,"p_store_id"?: string,"p_title": string,"p_user_id": string }; Returns: string
                           },
"monthly_list_smart":
{ Args: { "p_section"?: string,"p_store_id": string }; Returns: Json
                           },
"morning_book":
{ Args: { "p_address_id": string,"p_deliveries": number,"p_expected_total"?: number,"p_items": Json,"p_pattern": (number)[],"p_starts"?: string }; Returns: Json
                           },
"morning_change":
{ Args: { "p_booking_id": string,"p_details": Json,"p_kind": string }; Returns: Json
                           },
"morning_my_bookings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"morning_offer":
{ Args: { "p_address_id"?: string }; Returns: Json
                           },
"morning_payment_checkout":
{ Args: { "p_payment_id": string,"p_user_id": string }; Returns: Json
                           },
"morning_quote":
{ Args: { "p_address_id": string,"p_deliveries": number,"p_items": Json,"p_pattern": (number)[],"p_starts"?: string }; Returns: Json
                           },
"morning_route_input":
{ Args: { "p_day": string }; Returns: Json
                           },
"morning_route_save":
{ Args: { "p_day": string,"p_order_ids": (string)[],"p_store_id": string }; Returns: number
                           },
"morning_skip":
{ Args: { "p_day_id": string }; Returns: Json
                           },
"morning_switch_pattern":
{ Args: { "p_booking_id": string,"p_pattern": (number)[] }; Returns: Json
                           },
"my_account_deletion":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_dues":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_family_addresses":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_family_cart_data":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_location_request":
{ Args: { "p_token": string }; Returns: Json
                           },
"my_messages":
{ Args: { "p_before"?: string,"p_limit"?: number }; Returns: Json
                           },
"my_messages_unread":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"my_order_share":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"my_order_wait":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"my_photo_request":
{ Args: { "p_request_id": string }; Returns: Json
                           },
"my_privacy_notice":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_product_ratings":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"my_product_requests":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"next_item_code":
{ Args: { "p_category_id": string,"p_owner_store_id": string }; Returns: string
                           },
"note_my_arrival":
{ Args: { "p_app"?: string,"p_label"?: string }; Returns: Json
                           },
"notification_business_set":
{ Args: { "p_on": boolean }; Returns: Json
                           },
"notification_prefs_get":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"notification_prefs_set":
{ Args: { "p_offers"?: string,"p_order_updates"?: boolean }; Returns: Json
                           },
"notify_opened":
{ Args: { "p_send_id": string }; Returns: Json
                           },
"notify_phrase_check":
{ Args: { "p_admin"?: boolean,"p_body": string }; Returns: Json
                           },
"notify_sends_delivered":
{ Args: { "p_results": Json }; Returns: number
                           },
"offer_when_stocked":
{ Args: { "p_product_id": string,"p_store_id": string }; Returns: undefined
                           },
"open_payment":
{ Args: { "p_method": Database["public"]['Enums']["payment_method"],"p_order_id": string }; Returns: undefined
                           },
"open_ticket":
{ Args: { "p_attachments": (string)[],"p_body": string,"p_category": string,"p_created_by": string,"p_items": Json,"p_order_id": string,"p_refund_preference": string,"p_source": string,"p_user_id": string }; Returns: string
                           },
"open_waitlist_push_sent":
{ Args: { "p_results": Json }; Returns: number
                           },
"open_waitlist_sms_sent":
{ Args: { "p_results": Json }; Returns: number
                           },
"opening_soon":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"order_again":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_amount_due":
{ Args: { "p_order_id": string }; Returns: number
                           },
"order_bill":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_by_share_token":
{ Args: { "p_token": string }; Returns: Json
                           },
"order_cash_to_collect":
{ Args: { "p_order_id": string }; Returns: number
                           },
"order_change_slot":
{ Args: { "p_order_id": string,"p_slot_start": string }; Returns: Json
                           },
"order_check":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_cold":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_delivery_code":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_delivery_estimate":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_load":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_note_add":
{ Args: { "p_body": string,"p_order_id": string,"p_show_to_rider"?: boolean }; Returns: string
                           },
"order_notes_list":
{ Args: { "p_order_id": string }; Returns: {
              "author_id": string,"author_name": string,"author_role": string,"body": string,"created_at": string,"id": string,"show_to_rider": boolean
            }[]
                           },
"order_photo_access":
{ Args: { "p_name": string,"p_write": boolean }; Returns: boolean
                           },
"order_redeliver":
{ Args: { "p_order_id": string,"p_slot_start": string }; Returns: Json
                           },
"order_retrip_check":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_rider":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_rider_kept_back":
{ Args: { "p_order_id": string }; Returns: boolean
                           },
"order_status_step":
{ Args: { "p_status": Database["public"]['Enums']["order_status"] }; Returns: number
                           },
"order_stock_out":
{ Args: { "p_order_id": string }; Returns: {
              "product_id": string,"quantity": number
            }[]
                           },
"order_stock_rows":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"order_totals_follow_lines":
{ Args: { "p_order_id": string }; Returns: undefined
                           },
"ordering_check":
{ Args: { "p_uid": string }; Returns: undefined
                           },
"ordering_open":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"ordering_open_for":
{ Args: { "p_uid": string }; Returns: boolean
                           },
"ordering_settings_get":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"ordering_settings_set":
{ Args: { "p_open": boolean }; Returns: Json
                           },
"orders_holding_stock":
{ Args: { "p_product_id": string,"p_store_id": string }; Returns: {
              "order_id": string,"order_number": string,"quantity": number,"status": Database["public"]['Enums']["order_status"]
            }[]
                           },
"owner_set_ai_training":
{ Args: { "p_key": string,"p_on": boolean }; Returns: undefined
                           },
"packer_pick_list":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"partner_add_category":
{ Args: { "p_name": string,"p_parent_id": string,"p_store_id": string }; Returns: string
                           },
"partner_add_delivery_partner":
{ Args: { "p_actor": string,"p_name": string,"p_phone": string,"p_store_id": string }; Returns: string
                           },
"partner_add_item":
{ Args: { "p_category_id": string,"p_description"?: string,"p_hsn_code"?: string,"p_is_veg"?: boolean,"p_mrp": number,"p_name": string,"p_price": number,"p_quantity"?: number,"p_store_id": string,"p_tax_rate"?: number,"p_unit_label": string }; Returns: string
                           },
"partner_add_staff":
{ Args: { "p_actor": string,"p_name": string,"p_phone": string,"p_store_id": string }; Returns: string
                           },
"partner_advance_order":
{ Args: { "p_collected_via"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"partner_alert_check_done":
{ Args: { "p_store_id": string }; Returns: undefined
                           },
"partner_apply_default_list":
{ Args: { "p_mode": string,"p_store_id": string }; Returns: Json
                           },
"partner_bulk_update":
{ Args: { "p_action": string,"p_product_ids": (string)[],"p_store_id": string,"p_value"?: number }; Returns: Json
                           },
"partner_clawbacks":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"partner_clear_listing":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"partner_dashboard":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"partner_delete_category":
{ Args: { "p_category_id": string,"p_store_id": string }; Returns: undefined
                           },
"partner_fill_catalogue":
{ Args: { "p_store_id": string }; Returns: number
                           },
"partner_fill_default_list":
{ Args: { "p_store_id": string }; Returns: number
                           },
"partner_import_listing":
{ Args: { "p_rows": Json,"p_store_id": string }; Returns: Json
                           },
"partner_item_unavailable":
{ Args: { "p_found"?: number,"p_order_item_id": string }; Returns: Json
                           },
"partner_move_item":
{ Args: { "p_category_id": string,"p_product_id": string }; Returns: undefined
                           },
"partner_order_contact":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"partner_pause_shop":
{ Args: { "p_minutes"?: number,"p_store_id": string }; Returns: string
                           },
"partner_reject_order":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: undefined
                           },
"partner_remove_delivery_partner":
{ Args: { "p_store_id": string,"p_user_id": string }; Returns: undefined
                           },
"partner_remove_member":
{ Args: { "p_store_id": string,"p_user_id": string }; Returns: undefined
                           },
"partner_resume_shop":
{ Args: { "p_store_id": string }; Returns: undefined
                           },
"partner_review_order":
{ Args: { "p_note"?: string,"p_order_id": string,"p_reductions"?: Json,"p_substitutes"?: Json }; Returns: Database["public"]['Enums']["order_status"]
                           },
"partner_set_category":
{ Args: { "p_category_id": string,"p_hidden"?: boolean,"p_name"?: string,"p_sort_order"?: number,"p_store_id": string }; Returns: undefined
                           },
"partner_set_holiday":
{ Args: { "p_day": string,"p_note"?: string,"p_on": boolean,"p_store_id": string }; Returns: undefined
                           },
"partner_set_listing":
{ Args: { "p_listed"?: boolean,"p_price"?: number,"p_product_id": string,"p_quantity": number,"p_store_id": string }; Returns: undefined
                           },
"partner_shop_extras":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"partner_update_item":
{ Args: { "p_active"?: boolean,"p_description"?: string,"p_mrp": number,"p_name": string,"p_price": number,"p_product_id": string,"p_tax_rate"?: number,"p_unit_label": string }; Returns: undefined
                           },
"partner_update_shop":
{ Args: { "p_settings": Json,"p_store_id": string }; Returns: undefined
                           },
"pay_dues_from_wallet":
{ Args: { "p_dues_id": string }; Returns: Json
                           },
"pay_support_refund":
{ Args: { "p_amount": number,"p_approved_by": string,"p_destination": string,"p_items": Json,"p_reference": string,"p_ticket_id": string }; Returns: string
                           },
"payment_test_mode":
{ Args: { "p_order_id": string }; Returns: boolean
                           },
"pending_list_changes":
{ Args: { "p_store_id": string }; Returns: {
              "at_store": boolean,"change": string,"change_id": number,"changed_at": string,"changed_by": string,"list_listed": boolean,"list_price": number,"on_list": boolean,"product_id": string,"quantity": number,"store_listed": boolean,"store_price": number,"store_waiting": boolean
            }[]
                           },
"people_also_bought":
{ Args: { "p_limit"?: number,"p_product_id": string,"p_store_id": string }; Returns: Json
                           },
"photo_request_detail":
{ Args: { "p_request_id": string }; Returns: Json
                           },
"place_order":
{ Args: { "p_address_id": string,"p_carry_bags"?: boolean,"p_coupon_code"?: string,"p_customer_note"?: string,"p_expected_total"?: number,"p_items": Json,"p_payment_method": Database["public"]['Enums']["payment_method"],"p_slot_start"?: string,"p_store_id": string,"p_tip"?: number,"p_use_wallet"?: boolean,"p_user_id": string }; Returns: Json
                           },
"plan_meals":
{ Args: { "p_dish_ids": (string)[],"p_people"?: number,"p_store_id"?: string }; Returns: Json
                           },
"price_apply":
{ Args: { "p_price": number,"p_product_id": string,"p_section": string,"p_store_id": string }; Returns: Json
                           },
"price_area_for":
{ Args: { "p_lat": number,"p_lng": number }; Returns: string
                           },
"price_area_of":
{ Args: { "p_store_id": string }; Returns: string
                           },
"price_areas_refresh_stores":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"price_change_actor":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"price_cost":
{ Args: { "p_product_id": string,"p_section": string,"p_store_id": string }; Returns: number
                           },
"price_guard_check":
{ Args: { "p_clearing"?: boolean,"p_price": number,"p_product_id": string,"p_section": string,"p_store_id": string,"p_surge"?: boolean }; Returns: undefined
                           },
"price_guard_clamp":
{ Args: { "p_clearing"?: boolean,"p_price": number,"p_product_id": string,"p_section": string,"p_store_id": string,"p_surge"?: boolean }; Returns: Json
                           },
"price_last_change":
{ Args: { "p_product_id": string,"p_section": string,"p_store_id": string }; Returns: string
                           },
"price_now":
{ Args: { "p_product_id": string,"p_section": string,"p_store_id": string }; Returns: number
                           },
"price_suggestion_store":
{ Args: { "p_feature": string,"p_line": Json,"p_rec": string }; Returns: number
                           },
"price_suggestions_parent_sync":
{ Args: { "p_rec": string }; Returns: undefined
                           },
"pricing_fee_rules":
{ Args: { "p_address_id"?: string,"p_store_ids": (string)[] }; Returns: Json
                           },
"privacy_notice_agree":
{ Args: { "p_version": string,"p_via"?: string }; Returns: Json
                           },
"product_details":
{ Args: { "p_product_id": string,"p_store_id": string }; Returns: Json
                           },
"product_freshness":
{ Args: { "p_product_id": string,"p_store_id": string }; Returns: Json
                           },
"product_freshness_days":
{ Args: { "p_product_id": string }; Returns: number
                           },
"product_is_fresh":
{ Args: { "p_product_id": string }; Returns: boolean
                           },
"product_is_staple":
{ Args: { "p_product_id": string }; Returns: boolean
                           },
"product_reviews_public":
{ Args: { "p_limit"?: number,"p_product_id": string }; Returns: {
              "body": string,"created_at": string,"rating": number
            }[]
                           },
"product_short_life":
{ Args: { "p_product_id": string }; Returns: Json
                           },
"promo_reaches":
{ Args: { "p_inactive_days": number,"p_new_only": boolean,"p_pincode": string,"p_pincodes": (string)[],"p_sections": (string)[],"p_skip_order"?: string,"p_store_id": string,"p_store_ids": (string)[],"p_user": string }; Returns: boolean
                           },
"purge_area_waitlist":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_cron_history":
{ Args: { "p_days"?: number }; Returns: number
                           },
"purge_housekeeping":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"purge_housekeeping_base":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"purge_open_waitlist":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"queue_refund":
{ Args: { "p_amount": number,"p_payment_id": string,"p_reason": string }; Returns: string
                           },
"queue_tester_role":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"rate_delivery":
{ Args: { "p_order_id": string,"p_stars": number,"p_tags"?: (string)[] }; Returns: Json
                           },
"rate_last_order":
{ Args: { "p_good": boolean,"p_note"?: string }; Returns: Json
                           },
"rate_product":
{ Args: { "p_order_id": string,"p_product_id": string,"p_rating": number }; Returns: Json
                           },
"rating_open":
{ Args: { "p_delivered": string,"p_rated_at": string }; Returns: boolean
                           },
"rating_shown":
{ Args: { "p_count": number,"p_price": number }; Returns: boolean
                           },
"ration_plan_delete":
{ Args: { "p_section": string }; Returns: undefined
                           },
"ration_plan_save":
{ Args: { "p_budget": number,"p_food"?: string,"p_grain"?: string,"p_items": Json,"p_people": number,"p_section": string }; Returns: undefined
                           },
"ration_plan_suggest":
{ Args: { "p_budget": number,"p_food"?: string,"p_grain"?: string,"p_people": number,"p_store_id": string }; Returns: Json
                           },
"ration_pre_request":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"real_delivered_orders":
{ Args: { "p_since": string }; Returns: {
              "delivered_at": string,"id": string,"store_id": string,"user_id": string
            }[]
                           },
"recently_viewed":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: Json
                           },
"recompute_order_totals":
{ Args: { "p_order_id": string }; Returns: number
                           },
"record_collection":
{ Args: { "p_order_id": string,"p_via": string }; Returns: undefined
                           },
"record_extra_refund_attempt":
{ Args: { "p_error"?: string,"p_id": string,"p_provider_refund_id": string,"p_provider_status": string }; Returns: string
                           },
"record_photo_call":
{ Args: { "p_next_at"?: string,"p_note"?: string,"p_outcome": string,"p_request_id": string }; Returns: Json
                           },
"record_product_view":
{ Args: { "p_slug": string }; Returns: boolean
                           },
"record_refund_attempt":
{ Args: { "p_error"?: string,"p_provider_refund_id": string,"p_provider_status": string,"p_refund_id": string }; Returns: string
                           },
"record_refund_event":
{ Args: { "p_error"?: string,"p_processed": boolean,"p_provider_refund_id": string,"p_refund_id": string }; Returns: undefined
                           },
"record_refund_speed":
{ Args: { "p_refund_id": string,"p_speed": string }; Returns: boolean
                           },
"record_ticket_change":
{ Args: { "p_before": Json,"p_order_id": string,"p_ticket_id": string }; Returns: Json
                           },
"record_unmatched_payment":
{ Args: { "p_amount": number,"p_provider": string,"p_provider_order_id": string,"p_provider_payment_id": string,"p_ref"?: string }; Returns: undefined
                           },
"referral_reward":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"refresh_delivery_estimates":
{ Args: { "p_store_id"?: string }; Returns: number
                           },
"refresh_demand_forecasts":
{ Args: { "p_store_id"?: string }; Returns: number
                           },
"refresh_stock_levels":
{ Args: { "p_store_id"?: string }; Returns: number
                           },
"refund_order_difference":
{ Args: { "p_item": string,"p_kind": string,"p_order_id": string }; Returns: number
                           },
"refund_test_mode":
{ Args: { "p_provider_refund_id": string,"p_refund_id": string }; Returns: boolean
                           },
"refundable_amount":
{ Args: { "p_payment_id": string }; Returns: number
                           },
"release_confirmed_order":
{ Args: { "p_actor": string,"p_note": string,"p_order_id": string }; Returns: Database["public"]['Enums']["order_status"]
                           },
"remove_household_member":
{ Args: { "p_member_id": string }; Returns: Json
                           },
"reply_photo_request":
{ Args: { "p_body": string,"p_request_id": string }; Returns: undefined
                           },
"report_admin_control_room_core":
{ Args: { "p_exclude"?: (string)[],"p_only"?: (string)[] }; Returns: Json
                           },
"report_admin_margin_report_core":
{ Args: { "p_exclude"?: (string)[],"p_from": string,"p_only"?: (string)[],"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"report_admin_reorder_suggestions_core":
{ Args: { "p_budget"?: number,"p_cover_days"?: number,"p_exclude"?: (string)[],"p_only"?: (string)[],"p_safety_days"?: number,"p_store_id": string }; Returns: {
              "available": number,"basis": string,"booked": number,"booked_extra": number,"cost": number,"daily_demand": number,"days_in_stock": number,"days_left": number,"forecast_wape": number,"item_code": string,"lead_days": number,"name": string,"on_order": number,"product_id": string,"reason": string,"short_by": number,"suggested": number,"supplier": string,"supplier_id": string,"unit_label": string,"unit_price": number,"within_budget": boolean
            }[]
                           },
"report_ai_answer":
{ Args: { "p_answer": string,"p_asked"?: string,"p_feature": string,"p_note"?: string,"p_reason": string,"p_recommendation_id"?: string,"p_surface"?: string }; Returns: string
                           },
"report_analytics_alerts_core":
{ Args: { "p_as_of"?: string,"p_exclude"?: (string)[],"p_only"?: (string)[] }; Returns: Json
                           },
"report_complaints_core":
{ Args: { "p_exclude"?: (string)[],"p_from"?: string,"p_only"?: (string)[],"p_store_id"?: string,"p_to"?: string }; Returns: Json
                           },
"report_customer_sources_core":
{ Args: { "p_exclude"?: (string)[],"p_only"?: (string)[],"p_weeks"?: number }; Returns: Json
                           },
"report_delivery_accuracy_core":
{ Args: { "p_as_of"?: string,"p_exclude"?: (string)[],"p_only"?: (string)[],"p_store_id"?: string }; Returns: {
              "checked_orders": number,"mae_minutes": number,"minutes": number,"minutes_p80": number,"orders": number,"store_id": string,"within_5_pct": number
            }[]
                           },
"report_delivery_times_core":
{ Args: { "p_as_of"?: string,"p_days"?: number,"p_exclude"?: (string)[],"p_only"?: (string)[],"p_store_id"?: string }; Returns: {
              "basis": string,"hour": number,"minutes": number,"minutes_p80": number,"orders": number,"store_id": string
            }[]
                           },
"report_demand_forecast_core":
{ Args: { "p_as_of"?: string,"p_exclude"?: (string)[],"p_only"?: (string)[],"p_product_id"?: string,"p_store_id"?: string }; Returns: {
              "accuracy_days": number,"adjusted_days": number,"as_of": string,"bias": number,"calendar": Json,"censored_days": number,"dow_index": (number)[],"error_sd": number,"forecast": (number)[],"history_days": number,"level": number,"mape": number,"method": string,"month_basis": string,"month_factor": number,"next_14": number,"next_7": number,"observed_days": number,"product_id": string,"store_id": string,"units_history": number,"wanted_while_out": number,"wape": number
            }[]
                           },
"report_demand_forecast_report_core":
{ Args: { "p_exclude"?: (string)[],"p_only"?: (string)[],"p_product_id"?: string,"p_store_id": string,"p_stored"?: boolean }; Returns: Json
                           },
"report_demand_history_core":
{ Args: { "p_exclude"?: (string)[],"p_from": string,"p_only"?: (string)[],"p_product_id": string,"p_store_id": string,"p_to": string }; Returns: {
              "adjusted": number,"censored": boolean,"day": string,"out_fraction": number,"product_id": string,"store_id": string,"units": number,"wanted_while_out": number
            }[]
                           },
"report_expansion_map_core":
{ Args: { "p_exclude"?: (string)[],"p_from"?: string,"p_only"?: (string)[],"p_to"?: string }; Returns: Json
                           },
"report_failed_deliveries_core":
{ Args: { "p_exclude"?: (string)[],"p_from": string,"p_only"?: (string)[],"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"report_morning_core":
{ Args: { "p_day"?: string,"p_exclude"?: (string)[],"p_only"?: (string)[],"p_store_id"?: string }; Returns: Json
                           },
"report_online_log_core":
{ Args: { "p_day"?: string,"p_exclude"?: (string)[],"p_only"?: (string)[],"p_store_id"?: string }; Returns: Json
                           },
"report_order_passes":
{ Args: { "p_exclude": (string)[],"p_only": (string)[],"p_order_id": string }; Returns: boolean
                           },
"report_payment_figures_core":
{ Args: { "p_exclude"?: (string)[],"p_from": string,"p_only"?: (string)[],"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"report_pick_failure":
{ Args: { "p_note"?: string,"p_order_item_id": string }; Returns: string
                           },
"report_price_sensitivity_core":
{ Args: { "p_as_of"?: string,"p_days"?: number,"p_exclude"?: (string)[],"p_only"?: (string)[],"p_product_id"?: string,"p_store_id": string }; Returns: {
              "changed_on": string,"confidence": string,"days_after": number,"days_before": number,"elasticity": number,"price_after": number,"price_before": number,"price_change_pct": number,"product_id": string,"store_id": string,"units_after": number,"units_before": number,"units_change_pct": number
            }[]
                           },
"report_ration_scorecard_core":
{ Args: { "p_exclude"?: (string)[],"p_month"?: string,"p_only"?: (string)[],"p_store_id"?: string }; Returns: Json
                           },
"report_real_figures_core":
{ Args: { "p_exclude"?: (string)[],"p_only"?: (string)[],"p_parts"?: (string)[] }; Returns: Json
                           },
"report_rider_scorecard_core":
{ Args: { "p_exclude"?: (string)[],"p_only"?: (string)[],"p_week"?: string }; Returns: Json
                           },
"report_staff_dashboard_core":
{ Args: { "p_exclude"?: (string)[],"p_only"?: (string)[],"p_store_id"?: string }; Returns: Json
                           },
"report_stock_fixes":
{ Args: { "p_adjust": Json,"p_exclude_orders": (string)[],"p_product_id": string,"p_store_id": string,"p_to": string }; Returns: {
              "created_at": string,"movement_id": string,"product_id": string,"quantity": number,"store_id": string
            }[]
                           },
"report_stock_inward_core":
{ Args: { "p_adjust"?: Json,"p_exclude_orders"?: (string)[],"p_from": string,"p_product_id"?: string,"p_store_id"?: string,"p_to": string }; Returns: Database["public"]['CompositeTypes']["stock_register_line"][]
                          SetofOptions: {
        from: "*"
        to: "stock_register_line"
        isOneToOne: false
        isSetofReturn: true
      } },
"report_stock_item_sums":
{ Args: { "p_from": string,"p_product_id": string,"p_store_id": string,"p_to": string }; Returns: {
              "before_from": number,"before_to": number,"last_before_from": string,"product_id": string,"store_id": string
            }[]
                           },
"report_stock_lines_build":
{ Args: { "p_adjust": Json,"p_direction": number,"p_exclude_orders": (string)[],"p_from": string,"p_openings": boolean,"p_product_id": string,"p_store_id": string,"p_to": string }; Returns: {
              "in_period": boolean,"line": Database["public"]['CompositeTypes']["stock_register_line"],"raw_after": number,"raw_quantity": number
            }[]
                           },
"report_stock_lines_core":
{ Args: { "p_adjust"?: Json,"p_exclude_orders"?: (string)[],"p_from": string,"p_product_id"?: string,"p_store_id"?: string,"p_to": string }; Returns: {
              "in_period": boolean,"line": Database["public"]['CompositeTypes']["stock_register_line"],"raw_after": number,"raw_quantity": number
            }[]
                           },
"report_stock_net_core":
{ Args: { "p_adjust"?: Json,"p_exclude_orders"?: (string)[],"p_from": string,"p_product_id"?: string,"p_store_id"?: string,"p_to": string }; Returns: Database["public"]['CompositeTypes']["stock_net_line"][]
                          SetofOptions: {
        from: "*"
        to: "stock_net_line"
        isOneToOne: false
        isSetofReturn: true
      } },
"report_stock_outward_core":
{ Args: { "p_adjust"?: Json,"p_exclude_orders"?: (string)[],"p_from": string,"p_product_id"?: string,"p_store_id"?: string,"p_to": string }; Returns: Database["public"]['CompositeTypes']["stock_register_line"][]
                          SetofOptions: {
        from: "*"
        to: "stock_register_line"
        isOneToOne: false
        isSetofReturn: true
      } },
"report_store_scorecard_core":
{ Args: { "p_exclude"?: (string)[],"p_only"?: (string)[],"p_store_id"?: string,"p_weeks"?: number }; Returns: Json
                           },
"report_usage_core":
{ Args: { "p_channel"?: string,"p_exclude"?: (string)[],"p_from": string,"p_only"?: (string)[],"p_store_id"?: string,"p_to": string }; Returns: Json
                           },
"request_account_deletion":
{ Args: { "p_reason"?: string,"p_source"?: string }; Returns: Json
                           },
"request_product":
{ Args: { "p_store_id"?: string,"p_words": string }; Returns: string
                           },
"require_store_open":
{ Args: { "p_store_id": string }; Returns: undefined
                           },
"require_support":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"resolve_pick_failures":
{ Args: { "p_product_id": string,"p_resolution"?: string,"p_store_id": string }; Returns: number
                           },
"respond_to_proposal":
{ Args: { "p_accept": boolean,"p_order_id": string,"p_payment_method"?: Database["public"]['Enums']["payment_method"] }; Returns: Database["public"]['Enums']["order_status"]
                           },
"reviewer_login_check":
{ Args: { "p_app": string,"p_code": string,"p_phone": string }; Returns: Json
                           },
"reviewer_login_prepare":
{ Args: { "p_login_id": string }; Returns: Json
                           },
"reviewer_login_ready":
{ Args: { "p_login_id": string,"p_user_id": string }; Returns: Json
                           },
"reviewer_login_skips_sms":
{ Args: { "p_phone": string }; Returns: boolean
                           },
"reviewer_user":
{ Args: { "p_uid": string }; Returns: boolean
                           },
"rider_accept_notice":
{ Args: { "p_version": string }; Returns: undefined
                           },
"rider_accept_order":
{ Args: { "p_order_id": string }; Returns: undefined
                           },
"rider_advance_order":
{ Args: { "p_note"?: string,"p_order_id": string,"p_status": Database["public"]['Enums']["order_status"] }; Returns: undefined
                           },
"rider_alert_kind":
{ Args: { "p_order_id": string,"p_rider_id": string }; Returns: string
                           },
"rider_arrived":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"rider_ask_failed_delivery":
{ Args: { "p_calls"?: number,"p_note"?: string,"p_order_id": string }; Returns: Json
                           },
"rider_busy_statuses":
{ Args: Record<PropertyKey, never>; Returns: (Database["public"]['Enums']["order_status"])[]
                           },
"rider_cash_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"rider_cash_today":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"rider_claim_order":
{ Args: { "p_order_id": string }; Returns: undefined
                           },
"rider_complete_delivery":
{ Args: { "p_collected_via"?: string,"p_note"?: string,"p_order_id": string }; Returns: undefined
                           },
"rider_confirm_handover":
{ Args: { "p_amount": number,"p_id": string,"p_note"?: string,"p_store_ok"?: boolean }; Returns: Json
                           },
"rider_customer_refused":
{ Args: { "p_note"?: string,"p_order_id": string }; Returns: Json
                           },
"rider_decline_order":
{ Args: { "p_order_id": string,"p_reason"?: string }; Returns: undefined
                           },
"rider_deliver":
{ Args: { "p_away_reason"?: string,"p_code"?: string,"p_collected_via"?: string,"p_note"?: string,"p_order_id": string }; Returns: Json
                           },
"rider_door_state":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"rider_help":
{ Args: { "p_order_id"?: string }; Returns: Json
                           },
"rider_history":
{ Args: { "p_from"?: string,"p_to"?: string }; Returns: Json
                           },
"rider_log_call":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"rider_log_call_orderer":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"rider_morning_cant_reach":
{ Args: { "p_note"?: string,"p_order_id": string }; Returns: Json
                           },
"rider_morning_door":
{ Args: { "p_order_id": string,"p_photo_path": string }; Returns: Json
                           },
"rider_morning_rounds":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"rider_my_offers":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"rider_my_schedule":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"rider_my_tab":
{ Args: { "p_from"?: string,"p_to"?: string }; Returns: Json
                           },
"rider_next_stop":
{ Args: { "p_order_id"?: string }; Returns: Json
                           },
"rider_order_contacts":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"rider_order_notes":
{ Args: { "p_order_id": string }; Returns: {
              "body": string,"created_at": string
            }[]
                           },
"rider_pool":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"rider_report_problem":
{ Args: { "p_kind": string,"p_note"?: string,"p_order_id": string }; Returns: Json
                           },
"rider_serves_store":
{ Args: { "p_rider_id": string,"p_store_id": string }; Returns: boolean
                           },
"rider_set_online":
{ Args: { "p_lat"?: number,"p_lng"?: number,"p_online": boolean }; Returns: undefined
                           },
"rider_sos":
{ Args: { "p_lat"?: number,"p_lng"?: number,"p_order_id"?: string }; Returns: Json
                           },
"rider_start_morning_round":
{ Args: { "p_day": string,"p_round": number,"p_store_id": string }; Returns: number
                           },
"rider_summary":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"rider_take_morning_round":
{ Args: { "p_day": string,"p_round": number,"p_store_id": string }; Returns: number
                           },
"rider_update_location":
{ Args: { "p_heading"?: number,"p_lat": number,"p_lng": number,"p_mocked"?: boolean }; Returns: undefined
                           },
"run_account_deletions":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_analytics_nightly":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_b2b_auto_prices":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"run_b2b_jobs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_cash_checks":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_catalog_purge":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"run_close_day_checks":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_discover_nightly":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_home_packages":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_morning_jobs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_notifier":
{ Args: { "p_now"?: string }; Returns: Json
                           },
"run_open_waitlist_sms":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_order_wait_checks":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_rider_assign":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_rider_offer_jobs":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_search_words":
{ Args: { "p_force"?: boolean }; Returns: Json
                           },
"run_shelf_guide_weekly":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_speed_signals":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_speed_weekly":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"run_store_ops_jobs":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_two_day_jobs":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"rupees_text":
{ Args: { "p_paise": number }; Returns: string
                           },
"save_business_details":
{ Args: { "p": Json }; Returns: Json
                           },
"save_photo_request_lines":
{ Args: { "p_lines": Json,"p_request_id": string }; Returns: Json
                           },
"schedule_account_deletion_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_analytics_jobs":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_b2b_prices_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_background_jobs":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_cash_checks_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_close_day_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_cron_history_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_delivery_jobs":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_discover_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_home_packages_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_notifier_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_order_wait_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_rider_assign_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_search_words_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_shelf_guide_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_speed_jobs":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_store_ops_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"schedule_waitlist_sms_job":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"search_products":
{ Args: { "p_limit"?: number,"p_query": string,"p_store_id": string }; Returns: {
              "available": number,"brand_name": string,"category_id": string,"description": string,"id": string,"images": (string)[],"is_veg": boolean,"mrp": number,"name": string,"orderable": boolean,"price": number,"rank": number,"slug": string,"unit_label": string
            }[]
                           },
"search_terms":
{ Args: { "p_query": string }; Returns: {
              "raw": string,"weight": number
            }[]
                           },
"section_access":
{ Args: { "p_channel": string,"p_user_id": string }; Returns: boolean
                           },
"section_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "channel": string,"closed_message": string,"has_access": boolean,"invite_only": boolean,"is_enabled": boolean,"name": string,"on_waitlist": boolean,"tagline": string
            }[]
                           },
"send_photo_request":
{ Args: { "p_request_id": string }; Returns: undefined
                           },
"send_photo_request_message":
{ Args: { "p_body": string,"p_request_id": string }; Returns: undefined
                           },
"serving_locations":
{ Args: { "p_lat": number,"p_lng": number }; Returns: {
              "channel": string,"closes_at": string,"code": string,"delivery_fee": number,"distance_m": number,"free_delivery_above": number,"id": string,"is_open": boolean,"kind": string,"min_order_amount": number,"name": string,"opens_at": string,"promised_minutes": number
            }[]
                           },
"serving_store":
{ Args: { "lat": number,"lng": number }; Returns: {
              "closes_at": string,"code": string,"delivery_fee": number,"distance_m": number,"free_delivery_above": number,"id": string,"is_open": boolean,"min_order_amount": number,"name": string,"opens_at": string,"promised_minutes": number
            }[]
                           },
"set_household_payer":
{ Args: { "p_member_id": string }; Returns: Json
                           },
"set_item_bin":
{ Args: { "p_bin": string,"p_product_id": string,"p_store_id": string }; Returns: undefined
                           },
"set_line_amounts":
{ Args: { "p_item_id": string,"p_quantity": number }; Returns: undefined
                           },
"set_notify_config":
{ Args: { "p_functions_url": string,"p_service_role_key": string }; Returns: undefined
                           },
"set_shop_invoice_details":
{ Args: { "p_invoice_prefix": string,"p_legal_name": string,"p_store_id": string }; Returns: Json
                           },
"set_stock_context":
{ Args: { "p_cost"?: number,"p_kind": string,"p_note"?: string,"p_ref"?: string }; Returns: undefined
                           },
"share_track":
{ Args: { "p_token": string }; Returns: Json
                           },
"shelf_cold_guess":
{ Args: { "p_category_slug": string,"p_name": string }; Returns: string
                           },
"shelf_guide_basis":
{ Args: { "p_at": string,"p_store_id": string }; Returns: Record<string, unknown>
                           },
"shelf_guide_core":
{ Args: { "p_at"?: string,"p_store_id": string }; Returns: {
              "category": string,"cold": string,"group_id": string,"heavy": boolean,"item_key": string,"list": string,"name": string,"product_ids": (string)[],"rank": number,"reasons": Json,"score": number,"sizes": (string)[]
            }[]
                           },
"shelf_guide_json":
{ Args: { "p_guide_id": string }; Returns: Json
                           },
"shelf_guide_make":
{ Args: { "p_at"?: string,"p_store_id": string }; Returns: string
                           },
"shelf_order_counts":
{ Args: { "p_status": Database["public"]['Enums']["order_status"] }; Returns: boolean
                           },
"shelf_week_start":
{ Args: { "p_at": string }; Returns: string
                           },
"shelf_weight_grams":
{ Args: { "p_amount": number,"p_label": string,"p_unit": string }; Returns: number
                           },
"shop_invoice_details":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"similar_products":
{ Args: { "p_limit"?: number,"p_product_id": string,"p_store_id": string }; Returns: string[]
                           },
"size_family_name":
{ Args: { "p_name": string }; Returns: string
                           },
"size_key":
{ Args: { "p_unit": string }; Returns: string
                           },
"size_label":
{ Args: { "p_amount": number,"p_unit": string }; Returns: string
                           },
"size_parse":
{ Args: { "p_label": string }; Returns: Record<string, unknown>
                           },
"sms_send_check":
{ Args: { "p_all_per_hour"?: number,"p_per_10min"?: number,"p_per_day"?: number,"p_phone_hash": string,"p_phone_tail": string }; Returns: string
                           },
"speed_log_console":
{ Args: { "p_ms": number,"p_page": string }; Returns: undefined
                           },
"speed_log_server":
{ Args: { "p_fn": string,"p_ms": number,"p_status"?: number }; Returns: undefined
                           },
"spelling_distance":
{ Args: { "a": string,"b": string }; Returns: number
                           },
"spelling_fix":
{ Args: { "p_items": (string)[],"p_store_id": string }; Returns: (string)[]
                           },
"spelling_variants":
{ Args: { "p_depth": number,"p_word": string }; Returns: string[]
                           },
"staff_ack_orders":
{ Args: { "p_order_ids": (string)[] }; Returns: number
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
"staff_cash_handovers":
{ Args: { "p_day": string,"p_rider_id": string,"p_store_id"?: string }; Returns: Json
                           },
"staff_confirm_transfer":
{ Args: { "p_lines": Json,"p_note"?: string,"p_transfer_id": string }; Returns: Json
                           },
"staff_count_stock":
{ Args: { "p_counted": number,"p_force"?: boolean,"p_note"?: string,"p_product_id": string,"p_store_id": string }; Returns: number
                           },
"staff_dashboard":
{ Args: { "p_store_id"?: string }; Returns: Json
                           },
"staff_import_products":
{ Args: { "p_rows": Json,"p_store_id"?: string }; Returns: Json
                           },
"staff_morning_missing":
{ Args: { "p_order_item_id": string,"p_quantity": number }; Returns: Json
                           },
"staff_morning_pick_list":
{ Args: { "p_day": string,"p_store_id": string }; Returns: Json
                           },
"staff_order_acks":
{ Args: { "p_order_ids": (string)[] }; Returns: (string)[]
                           },
"staff_packing_out_of_stock":
{ Args: { "p_order_item_id": string,"p_outcome": string,"p_replacement_product_id"?: string }; Returns: Json
                           },
"staff_record_handover":
{ Args: { "p_amount": number,"p_note"?: string,"p_rider_id": string,"p_store_id": string }; Returns: string
                           },
"staff_record_stock":
{ Args: { "p_arrived_cold"?: boolean,"p_batch_code"?: string,"p_expiry"?: string,"p_force"?: boolean,"p_kind": string,"p_note"?: string,"p_product_id": string,"p_quantity": number,"p_reference"?: string,"p_store_id": string,"p_unit_cost"?: number }; Returns: number
                           },
"staff_record_store_cash":
{ Args: { "p_amount": number,"p_note"?: string,"p_store_id": string }; Returns: string
                           },
"staff_request_retrip":
{ Args: { "p_note"?: string,"p_order_id": string }; Returns: Json
                           },
"staff_send_transfer":
{ Args: { "p_from_store": string,"p_lines": Json,"p_note"?: string,"p_to_store": string }; Returns: string
                           },
"staff_set_role":
{ Args: { "p_role": Database["public"]['Enums']["user_role"],"p_user_id": string }; Returns: undefined
                           },
"staff_set_stock":
{ Args: { "p_price_override"?: number,"p_product_id": string,"p_quantity": number,"p_store_id": string }; Returns: undefined
                           },
"staff_shelf_done":
{ Args: { "p_done"?: boolean,"p_guide_id": string,"p_item_key"?: string,"p_list": string }; Returns: undefined
                           },
"staff_shelf_lists":
{ Args: { "p_store_id": string }; Returns: Json
                           },
"staff_short_pick":
{ Args: { "p_found": number,"p_order_item_id": string }; Returns: Json
                           },
"staff_substitute_item":
{ Args: { "p_agreed_by_call"?: boolean,"p_order_item_id": string,"p_substitute_product_id": string }; Returns: Json
                           },
"staff_throw_out":
{ Args: { "p_batch_id": string,"p_note"?: string,"p_photo_path"?: string,"p_quantity": number,"p_reason": string }; Returns: Json
                           },
"staff_throw_out_batches":
{ Args: { "p_product_id": string,"p_store_id": string }; Returns: Json
                           },
"staff_throw_out_items":
{ Args: { "p_search"?: string,"p_store_id": string }; Returns: Json
                           },
"staff_throw_outs":
{ Args: { "p_limit"?: number,"p_store_id"?: string }; Returns: Json
                           },
"staff_transfer_stock":
{ Args: { "p_from_store": string,"p_note"?: string,"p_product_id": string,"p_quantity": number,"p_to_store": string }; Returns: string
                           },
"staff_transfers":
{ Args: { "p_store_id"?: string,"p_view"?: string }; Returns: Json
                           },
"staff_two_day_sheets":
{ Args: { "p_slot_start": string,"p_store_id": string }; Returns: Json
                           },
"stale_unpaid_orders":
{ Args: { "p_limit"?: number,"p_minutes"?: number }; Returns: {
              "created_at": string,"order_id": string,"payment_started_at": string,"provider": string,"provider_order_id": string
            }[]
                           },
"standing_checkout_closed":
{ Args: { "p_error"?: string,"p_outcome": string,"p_payment_id": string }; Returns: undefined
                           },
"standing_checkouts_to_close":
{ Args: { "p_limit"?: number }; Returns: Json
                           },
"standing_orders_board":
{ Args: { "p_days"?: number,"p_store_id"?: string }; Returns: Json
                           },
"stock_check_priorities":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: {
              "bin": string,"cant_find": number,"corrections": number,"days_since_count": number,"expiring": number,"item_code": string,"moves_7d": number,"name": string,"product_id": string,"quantity": number,"score": number,"unit_label": string
            }[]
                           },
"stock_inward_register":
{ Args: { "p_from": string,"p_product_id"?: string,"p_store_id"?: string,"p_to": string }; Returns: Database["public"]['CompositeTypes']["stock_register_line"][]
                          SetofOptions: {
        from: "*"
        to: "stock_register_line"
        isOneToOne: false
        isSetofReturn: true
      } },
"stock_level_sync":
{ Args: { "p_free": number,"p_level": number,"p_product_id": string,"p_store_id": string }; Returns: undefined
                           },
"stock_net_register":
{ Args: { "p_from": string,"p_product_id"?: string,"p_store_id"?: string,"p_to": string }; Returns: Database["public"]['CompositeTypes']["stock_net_line"][]
                          SetofOptions: {
        from: "*"
        to: "stock_net_line"
        isOneToOne: false
        isSetofReturn: true
      } },
"stock_outward_register":
{ Args: { "p_from": string,"p_product_id"?: string,"p_store_id"?: string,"p_to": string }; Returns: Database["public"]['CompositeTypes']["stock_register_line"][]
                          SetofOptions: {
        from: "*"
        to: "stock_register_line"
        isOneToOne: false
        isSetofReturn: true
      } },
"stock_pool":
{ Args: { "p_product_id": string,"p_store_id": string }; Returns: string
                           },
"stock_register_check":
{ Args: { "p_from": string,"p_store_id": string,"p_to": string }; Returns: undefined
                           },
"stock_register_rows":
{ Args: { "p_from": string,"p_product_id"?: string,"p_store_id"?: string,"p_to": string,"p_view": string }; Returns: Json
                           },
"stop_household_invites":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"stop_order_share":
{ Args: { "p_order_id": string }; Returns: undefined
                           },
"store_busy_states":
{ Args: { "p_ids": (string)[] }; Returns: {
              "id": string,"promise_from": number,"promise_to": number,"retry_minutes": number,"state": string
            }[]
                           },
"store_categories":
{ Args: { "p_all"?: boolean,"p_store_id"?: string }; Returns: {
              "description": string,"hidden": boolean,"icon": string,"id": string,"image_url": string,"name": string,"own": boolean,"parent_id": string,"ration_name": string,"slug": string,"sort_order": number
            }[]
                           },
"store_follows_list":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"store_list_differences":
{ Args: { "p_store_id": string }; Returns: number
                           },
"store_log_hours":
{ Args: { "p_closes": string,"p_manual_open": boolean,"p_opens": string,"p_store_id": string,"p_until": string }; Returns: undefined
                           },
"store_open_states":
{ Args: { "p_ids": (string)[] }; Returns: {
              "closes_at": string,"id": string,"opens_at": string,"reopens_at": string,"state": string
            }[]
                           },
"store_state":
{ Args: { "p_at"?: string,"p_closed_by": string,"p_closes": string,"p_is_open": boolean,"p_opens": string }; Returns: string
                           },
"store_test_mode":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"substitution_options":
{ Args: { "p_order_item_id": string }; Returns: {
              "allowed": boolean,"available": number,"item_code": string,"kind": string,"name": string,"product_id": string,"unit_label": string,"unit_price": number,"why": string
            }[]
                           },
"support_agent_online":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"support_apply_approval":
{ Args: { "p_amount": number,"p_approval_id": string,"p_note": string }; Returns: Json
                           },
"support_auto_assign":
{ Args: { "p_ticket_id": string }; Returns: string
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
"support_file_request":
{ Args: { "p_amount": number,"p_destination": string,"p_details": Json,"p_items": Json,"p_kind": string,"p_note": string,"p_reference": string,"p_ticket_id": string }; Returns: Json
                           },
"support_fill_agent":
{ Args: { "p_user_id": string }; Returns: number
                           },
"support_go_offline":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"support_heartbeat":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"support_link_duplicate":
{ Args: { "p_original": string,"p_ticket_id": string }; Returns: undefined
                           },
"support_log":
{ Args: { "p_details"?: Json,"p_kind": string,"p_ticket_id": string }; Returns: undefined
                           },
"support_log_ticket":
{ Args: { "p_body": string,"p_category": string,"p_order_number": string,"p_phone": string,"p_refund_preference"?: string,"p_source": string }; Returns: string
                           },
"support_open_count":
{ Args: { "p_kind": string,"p_user_id": string }; Returns: number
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
"support_request_failed_delivery":
{ Args: { "p_goods": string,"p_note"?: string,"p_reason": string,"p_ticket_id": string }; Returns: Json
                           },
"support_request_missing_items":
{ Args: { "p_destination": string,"p_items": Json,"p_note"?: string,"p_reference"?: string,"p_ticket_id": string }; Returns: Json
                           },
"support_request_stock_left":
{ Args: { "p_note"?: string,"p_product_id": string,"p_quantity_left": number,"p_ticket_id": string }; Returns: Json
                           },
"support_request_ticket":
{ Args: { "p_kind": string,"p_ticket_id": string }; Returns: {
              "assignee_id": string | null,
"category": string,
"created_at": string,
"created_by": string | null,
"first_response_at": string | null,
"first_response_due": string,
"id": string,
"kind": string,
"linked_ticket_id": string | null,
"order_id": string | null,
"priority": string,
"rating": number | null,
"rating_note": string | null,
"refund_preference": string,
"refund_preference_at": string | null,
"resolved_at": string | null,
"source": string,
"status": string,
"store_id": string | null,
"ticket_number": string,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "support_tickets"
        isOneToOne: true
        isSetofReturn: false
      } },
"support_requeue_stale":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"support_stock_change":
{ Args: { "p_arrived_cold"?: boolean,"p_force"?: boolean,"p_kind": string,"p_note"?: string,"p_product_id": string,"p_quantity": number,"p_reference"?: string,"p_ticket_id": string,"p_to_store"?: string,"p_unit_cost"?: number }; Returns: number
                           },
"support_ticket_reopen_if_free":
{ Args: { "p_ticket_id": string }; Returns: undefined
                           },
"support_update_ticket":
{ Args: { "p_assignee"?: string,"p_category"?: string,"p_priority"?: string,"p_status"?: string,"p_ticket_id": string,"p_unassign"?: boolean }; Returns: undefined
                           },
"sync_payment_refund_status":
{ Args: { "p_payment_id": string }; Returns: undefined
                           },
"tax_invoice":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"ticket_stock_line":
{ Args: { "p_delta": number,"p_kind": string,"p_note": string,"p_product_id": string,"p_ref": string,"p_store_id": string,"p_ticket_id": string }; Returns: string
                           },
"top_up_suggestions":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: Json
                           },
"track_route_points":
{ Args: { "p_order_id"?: string,"p_token"?: string }; Returns: Json
                           },
"tracks_stock":
{ Args: { "p_store_id": string }; Returns: boolean
                           },
"trending":
{ Args: { "p_limit"?: number,"p_store_id": string }; Returns: Json
                           },
"two_day_due_slots":
{ Args: Record<PropertyKey, never>; Returns: {
              "slot_start": string,"store_id": string
            }[]
                           },
"two_day_order":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"two_day_plan_input":
{ Args: { "p_slot_start": string,"p_store_id": string }; Returns: Json
                           },
"two_day_plan_save":
{ Args: { "p_actor"?: string,"p_moving"?: boolean,"p_plan": Json,"p_slot_start": string,"p_store_id": string }; Returns: string
                           },
"two_day_road_map_down":
{ Args: { "p_slot_start": string,"p_store_id": string,"p_why"?: string }; Returns: undefined
                           },
"two_step_name":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"two_step_ok":
{ Args: { "p_uid"?: string }; Returns: boolean
                           },
"unit_amount":
{ Args: { "p_unit": string }; Returns: {
              "amount": number,"base": string
            }[]
                           },
"unit_weight_kg":
{ Args: { "p_unit": string }; Returns: number
                           },
"upcoming_festival":
{ Args: { "p_store_id"?: string }; Returns: Json
                           },
"veg_home_for":
{ Args: { "p_store_id"?: string }; Returns: {
              "mode": string,"no_food": (string)[]
            }[]
                           },
"waitlist_join_open":
{ Args: { "p_area": string,"p_business"?: boolean,"p_business_name"?: string,"p_business_type"?: string,"p_consent": boolean,"p_device": string,"p_lat": number,"p_lng": number,"p_name": string,"p_network": string,"p_phone": string,"p_pincode": string,"p_push_token"?: string,"p_source": string }; Returns: Json
                           },
"wallet_is_on":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"welcome_refusal_note":
{ Args: { "p_address_id": string,"p_coupon_code": string,"p_user_id": string }; Returns: boolean
                           },
"within_store_hours":
{ Args: { "p_at"?: string,"p_closes": string,"p_opens": string }; Returns: boolean
                           }
          }
          Enums: {
            "address_label": "home"|"work"|"other","order_status": "pending_payment"|"awaiting_confirmation"|"awaiting_customer"|"placed"|"accepted"|"packing"|"ready"|"picked_up"|"out_for_delivery"|"delivered"|"cancelled"|"refunded","payment_method": "upi"|"card"|"netbanking"|"wallet"|"cod"|"ration_wallet","payment_status": "created"|"authorized"|"captured"|"failed"|"refunded"|"partially_refunded","user_role": "customer"|"rider"|"store_staff"|"admin"|"partner"|"support"|"accountant"
          }
          CompositeTypes: {
            "stock_net_line": {
                        "store_id": string | null,"store_code": string | null,"store_name": string | null,"product_id": string | null,"item_code": string | null,"product_name": string | null,"unit_label": string | null,"opening": number | null,"inward": number | null,"outward": number | null,"closing": number | null,"held": number | null,"matches": boolean | null
                      },"stock_register_line": {
                        "movement_id": string | null,"created_at": string | null,"store_id": string | null,"store_code": string | null,"store_name": string | null,"product_id": string | null,"item_code": string | null,"product_name": string | null,"unit_label": string | null,"kind": string | null,"quantity": number | null,"recorded_quantity": number | null,"stock_after": number | null,"unit_cost": number | null,"influx_id": string | null,"reference": string | null,"note": string | null,"order_id": string | null,"order_number": string | null,"ticket_id": string | null,"ticket_number": string | null,"supplier": string | null,"po_number": string | null,"bill": string | null,"taken_from": (string)[] | null,"batch_codes": (string)[] | null,"recorded_by": string | null,"raised_by": string | null,"entered_by": string | null,"approved_by": string | null
                      }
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
