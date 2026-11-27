-- 0117 Photos offline (photosoffline build, 27 Nov 2026).
--
-- The website showed an empty basket instead of a photo for 332 old-catalogue products: their links
-- were on thumb.wikimedia.org, which browsers (and the website's image server, whose allowed hosts
-- never had it) do not load. The same file is on upload.wikimedia.org under the same path, which
-- loads. Existing databases get those links rewritten here; the catalogue files and the seed were
-- rewritten too, and the photo tools never write thumb.wikimedia.org again (scripts/photos/lib.mjs).
--
-- The lasting fix is that every catalogue photo becomes a copy in the system's own product-images
-- storage (the test system's photos command and every start, ration-test photos.mjs); a photo that
-- cannot be copied is taken off its product, which then has no photo and is parked by 0103's
-- products_photo_removed (never shown, 0108). This migration only moves the links to the address
-- that works, so nothing is lost before the copy runs.
--
-- Replaced or altered here: nothing existing is replaced. New: core.wikimedia_upload_link(text) and
-- core.fix_wikimedia_photo_links(); rows of public.products (images) and public.categories
-- (image_url) whose links are on thumb.wikimedia.org (only those links change; order is kept).

-- A thumb.wikimedia.org link as the same path on upload.wikimedia.org; any other link as it is.
create or replace function core.wikimedia_upload_link(p_url text)
returns text language sql immutable as $$
  select regexp_replace(p_url, '^https?://thumb\.wikimedia\.org/', 'https://upload.wikimedia.org/');
$$;

-- Rewrites every product photo and category cover on thumb.wikimedia.org; returns how many rows
-- changed. Products keep the order of their photos; their photo stays a photo, so nothing is parked.
create or replace function core.fix_wikimedia_photo_links()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_products integer;
  v_categories integer;
begin
  update public.products p
     set images = array(select core.wikimedia_upload_link(u.x) from unnest(p.images) with ordinality u(x, o) order by u.o)
   where exists (select 1 from unnest(p.images) x where x ~ '^https?://thumb\.wikimedia\.org/');
  get diagnostics v_products = row_count;
  update public.categories
     set image_url = core.wikimedia_upload_link(image_url)
   where image_url ~ '^https?://thumb\.wikimedia\.org/';
  get diagnostics v_categories = row_count;
  return v_products + v_categories;
end;
$$;

revoke execute on function core.wikimedia_upload_link(text) from public, anon, authenticated, service_role;
revoke execute on function core.fix_wikimedia_photo_links() from public, anon, authenticated, service_role;

select core.fix_wikimedia_photo_links();
