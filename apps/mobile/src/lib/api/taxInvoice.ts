import { createTaxInvoiceApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/**
 * b2bbill build (0155): the GST tax invoice of a delivered B2B order. The app asks for a link that works for
 * 5 minutes and opens it in the phone's browser; nothing is kept by the app (the phone rule).
 */
export const taxInvoiceApi = createTaxInvoiceApi(supabase);
