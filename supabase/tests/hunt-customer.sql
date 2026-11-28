-- The customer bug hunt (0133). Run after the migrations (CI: the last step of the database job).

-- 1. The business section is called "Business" (the seeded "B2B" renamed).
do $$
begin
  if (select name from public.sections where channel = 'b2b') is distinct from 'Business' then
    raise exception 'b2b section should be named Business, is %', (select name from public.sections where channel = 'b2b');
  end if;
end $$;
