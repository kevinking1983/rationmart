// Completeness check 4 (point 208): the features that had no test when the check was first run
// (5 Dec 2026, testsets build), for the owner (the build's report). Nothing new may join these lists:
// a new public function or Console page needs its test. When a test comes for one of these, take it off
// (the check fails until it is taken off, so the lists only shrink). Point 213 (a browser journey for
// every built flow) is the planned way to clear the pages.
// journeys build (point 213): its journeys (tests/e2e/console-money, console-b2b, console-ops) took off /ai,
// /inventory/b2b-prices, /morning, /notifications, /ops/standing, /partner/dashboard, /partner/standing,
// /people/[id], /reports/scorecard, /reports/what-if, /settings/business-home, /stock/checks, /stock/transfers
// and /waitlist.
// recall build (0195): its tests took off stock_pool (supabase/tests/recall.sql) and /stock/batches (scripts/recall.test.mjs).

/** Public functions no test names, by the migration that made them. */
export const UNTESTED_FUNCTIONS = {
  "0001": ["immutable_array_to_text"],
  "0004": ["apply_referral_code"],
  "0007": ["rider_busy_statuses"],
  "0008": ["set_notify_config"],
  "0011": ["kick_payments_worker", "order_status_step", "sync_payment_refund_status"],
  "0013": ["channel_of", "section_access"],
  "0015": ["open_payment", "partner_reject_order"],
  "0017": ["open_ticket", "require_support", "support_link_duplicate", "support_log"],
  "0020": ["queue_tester_role"],
  "0021": ["orders_holding_stock"],
  "0029": ["can_edit_listing"],
  "0030": ["admin_order_snapshot", "admin_setting_defaults", "apply_order_stock_change", "order_stock_rows"],
  "0031": ["category_code", "department_code", "next_item_code"],
  "0034": ["record_ticket_change", "support_ticket_reopen_if_free"],
  "0035": ["tracks_stock"],
  "0036": ["batch_move"],
  "0041": ["ration_plan_delete"],
  "0043": ["default_list_replace", "fill_from_default_list"],
  "0051": ["app_version_parts"],
  "0052": ["failed_delivery_reason_label", "stock_register_check", "support_request_ticket"],
  "0055": ["ai_admin_require_admin", "ai_admin_require_support", "ai_admin_scope"],
  "0057": ["ai_label_names", "ai_ticket_text"],
  "0066": ["store_log_hours"],
  "0067": ["two_step_ok"],
  "0068": ["admin_rider_work", "admin_two_day_release", "kick_two_day_planner", "two_day_due_slots"],
  "0069": ["list_sync", "list_sync_following", "list_sync_set", "offer_when_stocked"],
  "0070": ["issue_refund_coupon", "product_is_fresh"],
  "0072": ["admin_set_loose_kind", "admin_size_groups", "admin_size_settings_set", "admin_size_starting", "basin_free", "basin_leeway", "loose_size_of", "size_family_name"],
  "0075": ["admin_payment_account_end", "admin_registration_update", "books_filed_month_of", "books_home_gstin", "books_home_state", "books_purchase_lines"],
  "0078": ["admin_pricing_settings", "km_between", "price_apply", "price_area_for", "price_area_of", "price_areas_refresh_stores", "price_change_actor", "price_cost", "price_last_change", "price_suggestion_store", "price_suggestions_parent_sync"],
  "0079": ["shelf_order_counts"],
  "0084": ["admin_catalog_settings", "rating_open"],
  "0085": ["rider_accept_notice"],
  "0086": ["admin_order_wait_rules"],
  "0087": ["admin_payment_settings", "coupon_public", "coupon_usable", "login_codes_advice", "login_codes_note", "login_codes_usual", "login_codes_verified", "promo_reaches", "refresh_stock_levels", "stock_level_sync"],
  "0088": ["admin_store_ops_settings", "check_items_reset"],
  "0098": ["default_list_browsable"],
  "0104": ["spelling_variants"],
  "0116": ["admin_opening_soon", "refund_test_mode", "reviewer_user"],
  "0118": ["admin_remove_combo_name", "home_row_switches"],
  "0119": ["admin_festival_reviewed", "admin_festival_set_active", "admin_festivals"],
  "0121": ["admin_photo_order_settings"],
  "0130": ["check_item_expiry_clear"],
  "0144": ["admin_morning_settings", "door_photo_access", "morning_route_input", "morning_route_save"],
  "0155": ["is_store_member_of", "shop_invoice_details"],
};

/** Console pages no journey visits and no test names (the page, or a component or lib file it shows). */
export const UNTESTED_PAGES = [
  "/ai/reports", "/ai/scorecard", "/assistant", "/buying/claims", "/buying/orders", /* reports build: "/buying/scorecard" now tested (scripts/ration-reports.test.mjs) */
  "/buying/suggestions", "/buying/suppliers", "/company", "/control-room", "/coupons", "/dishes", "/festivals",
  "/inventory", "/inventory/throw-out", "/ops/morning", "/ops/morning/pick-list", "/ops/packing",
  "/ops/photo-orders", "/ops/shelves", "/ops/two-day/calendar", "/orders/checks", "/orders/failed",
  "/partner/alert-check", "/partner/categories", "/partner/clawbacks", "/partner/delivery", "/partner/hours",
  "/partner/listing", "/partner", "/partner/photo-orders", "/partner/settings", "/partner/stock", "/partner/team",
  "/people/deletions", "/people", "/people/wallet", "/pricing", "/products/leeway", "/products/links",
  "/products/requests", "/products/review", "/products/sizes", "/reports/alerts", "/reports/ask",
  "/reports/forecast", "/reports/login-codes", "/reports/payments", "/reports/stock-health", "/reports/unmet-demand",
  "/reports/usage", "/riders", "/riders/roster", "/store-support/[id]",
  "/store-support/new", "/store-support", "/stores/clawbacks", /* reports build: "/stores" now named (scripts/ration-reports.test.mjs) */ "/support/agents", "/support/approvals",
  "/support/new",
  // rv-customer review (5 Dec 2026): counted as tested only because a test reads a part other pages share too
  // (lib/csv.ts's CSV writer; the rider-report and browse components); no test reads or visits these pages.
  "/inventory/default-lists", "/inventory/registers", "/products/import", "/reports/freshness", "/riders/rules", "/sections",
  "/stores/log",
];
