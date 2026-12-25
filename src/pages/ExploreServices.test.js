// Static review of the customer-facing Explore page catalog wiring. The project
// has no DOM test runner installed, so — like the migration review tests under
// supabase/tests — these tests pin the source-level guarantees that matter:
//
//   * the services come from the live DB-driven catalog (MarketplaceContext),
//     never from a hardcoded array;
//   * customer-facing category browsing and filtering are gone;
//   * existing search / sort / price / delivery behaviour is preserved.
//
// Run: node --test src/pages/ExploreServices.test.js
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const exploreSource = readFileSync(join(here, "ExploreServices.jsx"), "utf8");
const dataSource = readFileSync(join(here, "..", "data", "services.js"), "utf8");

test("the services come from the live DB-driven catalog, not a module constant", () => {
  assert.match(exploreSource, /const \{ services, usingReferenceCatalog, catalogError \} = useMarketplace\(\)/);
  assert.match(
    exploreSource,
    /import \{ useMarketplace \} from "\.\.\/context\/MarketplaceContext\.jsx"/,
  );
  // The page never imports the seed/reference data and never queries a table.
  assert.doesNotMatch(exploreSource, /from "\.\.\/data\/services\.js"/);
  assert.doesNotMatch(exploreSource, /from\("services"\)/);
});

test("customer-facing category browsing and filtering are gone", () => {
  assert.doesNotMatch(exploreSource, /serviceCategories/);
  assert.doesNotMatch(exploreSource, /getActiveServiceCategories/);
  assert.doesNotMatch(exploreSource, /selectedCategory|chooseCategory|categories/);
  assert.doesNotMatch(exploreSource, /sellerInput/);
  // ...and the constant must not exist anywhere any more.
  assert.doesNotMatch(dataSource, /export const serviceCategories\b/);
});

test("the seed/reference data keeps the exports the app still relies on", () => {
  assert.match(dataSource, /export const serviceListings =/);
  assert.match(dataSource, /export const servicePackages =/);
  assert.match(dataSource, /export const serviceDetailsByCategory =/);
});

test("existing search, sort and price/delivery filtering is preserved", () => {
  for (const marker of [
    "searchTerm",
    "sortOrder",
    "minPrice",
    "maxPrice",
    "deliveryLimit",
    "filteredServices",
    "clearFilters",
    "hasActiveFilters",
  ]) {
    assert.match(exploreSource, new RegExp(`\\b${marker}\\b`), `Explore page must keep ${marker}`);
  }
  // A cleared filter set restores the default sort.
  assert.match(exploreSource, /setSortOrder\("recommended"\)/);
});
