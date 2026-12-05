"use client";

import { buildCategoryTree, categoryIcon, categoryPath, descendantIds, vegHiddenLine, type CategoryNode } from "@ration/api";
import { useInfiniteQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

import { CategoryTile } from "@/components/catalog/CategoryTile";
import { ProductGrid } from "@/components/catalog/ProductCard";
import { StoreGate } from "@/components/catalog/StoreGate";
import { BackToTop, RequestIt } from "@/components/home/ending";
import { FilterBar, type FilterValue } from "@/components/product/FilterSheet";
import { categoryGroups, sortLabel, toBrowseOptions } from "@/components/product/filters";
import { balancedGrid, Empty, Spinner } from "@/components/ui";
import { catalogApi, queryKeys } from "@/lib/api";
import { useCategories } from "@/lib/categories";
import { word } from "@ration/shared/src/words";

function Breadcrumbs({ path }: { path: CategoryNode[] }) {
  return (
    <nav aria-label={word("common.breadcrumb")} className="text-caption text-muted">
      <Link href="/" className="hover:text-primary-ink">{word("common.home")}</Link>
      {path.map((n, i) => (
        <span key={n.id}>
          {" / "}
          {i === path.length - 1 ? <span className="text-ink">{n.name}</span> : <Link href={`/category/${n.slug}`} className="hover:text-primary-ink">{n.name}</Link>}
        </span>
      ))}
    </nav>
  );
}

/** A category: subcategory rail on the left ("All" first), products on the right. */
function ShelfBrowser({ storeId, tree, category, selected }: { storeId: string; tree: CategoryNode[]; category: CategoryNode; selected: CategoryNode | null }) {
  const router = useRouter();
  const ids = useMemo(() => (selected ? [selected.id] : descendantIds(category)), [selected, category]);
  // Sort and filter, kept while moving between sections of the category. ?brand= (the product
  // page's "Brands in ...") starts with that brand.
  const brandParam = useSearchParams().get("brand");
  const [filters, setFilters] = useState<FilterValue>(() => (brandParam ? { brand: [brandParam] } : ({} as FilterValue)));
  const options = useMemo(() => toBrowseOptions(filters), [filters]);
  // Page by page as the customer scrolls: the whole category, however long.
  const products = useInfiniteQuery({
    queryKey: [...queryKeys.products(storeId, `shelves:${ids.join(",")}`), options],
    queryFn: ({ pageParam }) => catalogApi.browse(storeId, ids, options, pageParam, 40),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  });
  const list = useMemo(() => (products.data?.pages ?? []).flatMap((p) => p.products), [products.data]);
  const first = products.data?.pages[0];
  // The brands and veg filter come from the unfiltered category, so a choice never hides the others.
  const [base, setBase] = useState<{ ids: string; brands: { name: string; count: number }[]; hasVeg: boolean } | null>(null);
  const idsKey = ids.join(",");
  useEffect(() => {
    if (!first || options.brand || options.veg != null) return;
    const t = setTimeout(() => setBase({ ids: idsKey, brands: first.brands, hasVeg: first.hasVeg }), 0);
    return () => clearTimeout(t);
  }, [first, idsKey, options.brand, options.veg]);
  const facets = base?.ids === idsKey ? base : first ? { brands: first.brands, hasVeg: first.hasVeg } : { brands: [], hasVeg: false };
  const groups = useMemo(() => categoryGroups(facets.brands, facets.hasVeg), [facets.brands, facets.hasVeg]);
  // The next page loads when the end of the list comes into view.
  const end = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = products;
  useEffect(() => {
    const el = end.current;
    if (!el || !hasNextPage) return;
    const seen = new IntersectionObserver((e) => { if (e[0]?.isIntersecting && !isFetchingNextPage) void fetchNextPage(); }, { rootMargin: "600px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const shelves = [{ id: "all", slug: null, name: `All ${category.name}`, image_url: category.image_url }, ...category.children.map((c) => ({ id: c.id, slug: c.slug, name: c.name, image_url: c.image_url }))];
  const icon = categoryIcon(tree, category.slug);
  const active = selected?.slug ?? null;

  return (
    <div className="mt-4 flex gap-3 sm:gap-6">
      <aside className="w-20 shrink-0 sm:w-52" aria-label={word("category.sections", { name: category.name })}>
        <ul className="sticky top-56 max-h-[calc(100vh-15rem)] space-y-1 overflow-y-auto pb-6 xl:top-40 xl:max-h-[calc(100vh-11rem)]">
          {shelves.map((s) => {
            const on = s.slug === active;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => router.replace(s.slug ? `/category/${category.slug}?sub=${s.slug}` : `/category/${category.slug}`, { scroll: false })}
                  aria-current={on ? "true" : undefined}
                  className={`flex w-full cursor-pointer flex-col items-center gap-1 rounded-xl border-l-4 px-1 py-2 text-center text-small leading-tight sm:flex-row sm:gap-3 sm:px-2 sm:text-left sm:text-label ${on ? "border-primary-ink bg-mint font-bold text-primary-ink" : "border-transparent hover:bg-sunken"}`}
                >
                  <span className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-mint sm:h-10 sm:w-10">
                    {s.image_url ? <Image src={s.image_url} alt="" fill sizes="48px" className="object-cover" unoptimized /> : <span className="text-xl" aria-hidden>{icon}</span>}
                  </span>
                  <span className="line-clamp-2">{s.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <div className="min-w-0 flex-1">
        <h2 className="mb-2 text-section font-extrabold">{selected ? selected.name : word("category.all", { name: category.name })}{first ? <span className="ml-2 text-caption font-normal text-muted">{first.total}{word("common.item")}{first.total === 1 ? "" : word("common.s")}</span> : null}</h2>
        <FilterBar groups={groups} value={filters} onChange={setFilters} sortLabel={sortLabel(groups, filters)} />
        {/* veg build (0180): say so when the customer's vegetarian home hid items here. */}
        {first?.vegHidden ? <p className="mb-2 text-caption text-muted">{vegHiddenLine(first.vegHidden)}</p> : null}
        {products.isLoading ? <div className="py-20 text-center"><Spinner /></div> : list.length ? <ProductGrid products={list} side /> : options.veg != null || options.brand ? <Empty title={word("common.nothingMatchesTheseFilters")} body={word("category.removeAFilterAbove")} /> : <Empty title={word("category.nothingStockedHereYet")} body={word("category.tryAnotherSectionOr")} />}
        <div ref={end} aria-hidden />
        {isFetchingNextPage ? <div className="py-6 text-center"><Spinner /></div> : hasNextPage ? <div className="py-4 text-center"><button type="button" className="cursor-pointer rounded-xl border-[1.5px] border-primary-ink px-4 py-2 text-label font-bold text-primary-ink hover:bg-mint" onClick={() => void fetchNextPage()}>{word("category.showMore")}</button></div> : null}
      </div>
    </div>
  );
}

function CategoryListing({ storeId, slug }: { storeId: string; slug: string }) {
  const params = useSearchParams();
  const categories = useCategories();
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const path = useMemo(() => categoryPath(tree, slug), [tree, slug]);

  if (categories.isLoading) return <div className="py-20 text-center"><Spinner /></div>;
  const node = path[path.length - 1];
  if (!node) return <Empty title={word("category.categoryNotFound")} action={word("common.backToHome")} href="/" />;

  // Department: its categories as tiles.
  if (node.depth === 0) {
    return (
      <div className="py-6">
        <Breadcrumbs path={path} />
        <h1 className="mt-2 text-display font-black">{node.name}</h1>
        {/* A phone: photo tiles three across. A tablet or laptop: each shelf with its photo, name and
            sections, in even columns across the frame (as All categories). */}
        <div className="mt-5 grid grid-cols-3 gap-3 sm:hidden">
          {node.children.map((c) => <CategoryTile key={c.id} node={c} icon={categoryIcon(tree, c.slug)} />)}
        </div>
        <div className={`mt-[var(--section-gap)] hidden gap-x-6 gap-y-8 sm:grid ${balancedGrid(node.children.length)}`}>
          {node.children.map((c) => (
            <div key={c.id} className="flex gap-4">
              <div className="w-24 shrink-0"><CategoryTile node={c} icon={categoryIcon(tree, c.slug)} label="" /></div>
              <div className="min-w-0">
                <Link href={`/category/${c.slug}`} className="text-body font-bold hover:text-primary-ink">{c.name}</Link>
                <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted">
                  {c.children.map((s) => <li key={s.id}><Link href={`/category/${c.slug}?sub=${s.slug}`} className="hover:text-primary-ink">{s.name}</Link></li>)}
                </ul>
              </div>
            </div>
          ))}
        </div>
        <BackToTop />
        <RequestIt />
      </div>
    );
  }

  // A subcategory opens its category with that section selected; ?sub= picks a section too.
  const category = node.depth >= 2 ? path[1] : node;
  const subSlug = node.depth >= 2 ? node.slug : params.get("sub");
  const selected = category.children.find((c) => c.slug === subSlug) ?? null;
  return (
    <div className="py-6">
      <Breadcrumbs path={selected ? [...path.slice(0, 2), selected] : path.slice(0, 2)} />
      <h1 className="mt-2 text-display font-black">{category.name}</h1>
      {category.description ? <p className="mt-1 text-caption text-muted">{category.description}</p> : null}
      <ShelfBrowser storeId={storeId} tree={tree} category={category} selected={selected} />
      <BackToTop />
      <RequestIt />
    </div>
  );
}

export function CategoryClient() {
  const { slug } = useParams<{ slug: string }>();
  return (
    <StoreGate explore>
      {(storeId) => (
        <Suspense fallback={<div className="py-20 text-center"><Spinner /></div>}>
          <CategoryListing storeId={storeId} slug={slug} />
        </Suspense>
      )}
    </StoreGate>
  );
}
