-- 0133: the customer bug hunt (build "hunt-customer", 29 Nov 2026), after the layout build.
--
-- 1. The website's section switch shows the names set in the Console again (sections.name), like the
--    app. The seeded name of the business section was "B2B"; the approved screens call it
--    "Business". Renamed here only while it still has the seeded name, so a name the owner set in
--    the Console is kept.

update public.sections set name = 'Business' where channel = 'b2b' and name = 'B2B';
