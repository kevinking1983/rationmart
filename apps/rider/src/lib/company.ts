import { createCompanyApi } from "@ration/api";
import { COMPANY, type Company } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";

const companyApi = createCompanyApi(supabase);

/** Company details from the database (Console 1 > Company), showing the built-in values until (or unless) they load. */
export const useCompany = (): Company =>
  useQuery({ queryKey: ["company"], queryFn: () => companyApi.get(), staleTime: 24 * 60 * 60 * 1000, placeholderData: COMPANY }).data ?? COMPANY;
