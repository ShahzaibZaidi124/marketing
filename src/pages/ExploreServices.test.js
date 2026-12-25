// Static review of the customer-facing Explore Services catalog wiring. The project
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
const exploreServicesSource = readFileSync(join(here, "ExploreServices.jsx"), "utf8");
const dataSource = readFileSync(join(here, "..", "data", "services.js"), "utf8");
const appSource = readFileSync(join(here, "..", "App.jsx"), "utf8");
const headerSource = readFileSync(join(here, "..", "components", "Header.jsx"), "utf8");
const marketplaceSource = readFileSync(join(here, "MarketplaceComingSoon.jsx"), "utf8");

test("Explore Services and Marketplace are separate pages", () => {
  assert.equal((appSource.match(/<Route path="\/services" element={<ExploreServices \/>} \/>/g) || []).length, 1);
  assert.equal((appSource.match(/<Route path="\/marketplace" element={<MarketplaceComingSoon \/>} \/>/g) || []).length, 1);
  assert.match(headerSource, /\{ label: "Explore Services", to: "\/services" \}/);
  assert.match(headerSource, /\{ label: "Marketplace", to: "\/marketplace" \}/);
  assert.match(exploreServicesSource, /<h1>Explore Services<\/h1>/);
  assert.match(marketplaceSource, /<h1>Marketplace is coming soon!<\/h1>/);
  assert.match(marketplaceSource, /Discover opportunities, connect with freelancers and bring your digital projects to life\./);
});

test("the services come from the live DB-driven catalog, not a module constant", () => {
  assert.match(exploreServicesSource, /const \{ services, usingReferenceCatalog, catalogError \} = useMarketplace\(\)/);
  assert.match(
    exploreServicesSource,
    /import \{ useMarketplace \} from "\.\.\/context\/MarketplaceContext\.jsx"/,
  );
  // The page never imports the seed/reference data and never queries a table.
  assert.doesNotMatch(exploreServicesSource, /from "\.\.\/data\/services\.js"/);
  assert.doesNotMatch(exploreServicesSource, /from\("services"\)/);
});

test("customer-facing category browsing and filtering are gone", () => {
  assert.doesNotMatch(exploreServicesSource, /serviceCategories/);
  assert.doesNotMatch(exploreServicesSource, /getActiveServiceCategories/);
  assert.doesNotMatch(exploreServicesSource, /selectedCategory|chooseCategory|categories/);
  assert.doesNotMatch(exploreServicesSource, /sellerInput/);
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
    assert.match(exploreServicesSource, new RegExp(`\\b${marker}\\b`), `Explore Services page must keep ${marker}`);
  }
  // A cleared filter set restores the default sort.
  assert.match(exploreServicesSource, /setSortOrder\("recommended"\)/);
});
