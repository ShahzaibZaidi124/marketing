import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { serviceDetailsByCategory, serviceListings } from "../data/services.js";
import { SALE_END_MS, SALE_START_MS, getSalePricing } from "../lib/saleCountdown.js";

const here = dirname(fileURLToPath(import.meta.url));
const homeSource = readFileSync(join(here, "Home.jsx"), "utf8");
const cardSource = readFileSync(join(here, "..", "components", "ServiceCard.jsx"), "utf8");
const detailSource = readFileSync(join(here, "ServiceDetails.jsx"), "utf8");
const appSource = readFileSync(join(here, "..", "App.jsx"), "utf8");

test("homepage keeps four default featured services and links to the full catalog", () => {
  assert.match(homeSource, /if \(!searchTerm\) return services\.slice\(0, 4\)/);
  assert.match(homeSource, /to="\/services">Explore Services/);
});

test("each homepage service card links its preview, title, and View Service control to its detail route", () => {
  assert.equal((cardSource.match(/to=\{`\/services\/\$\{service\.id\}`\}/g) || []).length, 3);
});

test("all eight official services retain their own Basic, Standard, and Premium packages", () => {
  assert.equal(Object.keys(serviceDetailsByCategory).length, 8);
  assert.equal(serviceListings.length, 8);

  for (const service of serviceListings) {
    assert.ok(serviceDetailsByCategory[service.id], `missing details for ${service.id}`);
    assert.deepEqual(service.packages.map(({ name }) => name), ["Basic", "Standard", "Premium"]);
    assert.equal(new Set(service.packages.map(({ id }) => id)).size, 3);
    assert.ok(service.packages.every(({ price, features }) => Number.isFinite(price) && features.length > 0));
  }
});

test("all 24 package prices discount by 20% only during the sale and preserve monthly billing", () => {
  for (const service of serviceListings) {
    for (const packageOption of service.packages) {
      const before = getSalePricing(packageOption.price, SALE_START_MS - 1);
      const during = getSalePricing(packageOption.price, SALE_START_MS);
      const after = getSalePricing(packageOption.price, SALE_END_MS);

      assert.equal(before.price, packageOption.price);
      assert.equal(during.price, Math.round(packageOption.price * 0.8 * 100) / 100);
      assert.equal(during.discountActive, true);
      assert.equal(after.price, packageOption.price);
      assert.equal(after.discountActive, false);
    }
  }

  const digitalMarketing = serviceListings.find(({ category }) => category === "Digital Marketing");
  assert.equal(digitalMarketing.billingPeriod, "monthly");
  assert.ok(digitalMarketing.packages.every(({ billingPeriod }) => billingPeriod === "monthly"));
});

test("package order links carry the matching service and package IDs, before the details sections", () => {
  const introPosition = detailSource.indexOf("Compare the Basic, Standard and Premium packages on the service page, then order the one that fits your project.");
  const packagesPosition = detailSource.indexOf('id="packages"');
  const aboutPosition = detailSource.indexOf("service-about-section");
  const teamPosition = detailSource.indexOf("seller-profile-section");

  assert.ok(introPosition >= 0 && introPosition < packagesPosition);
  assert.ok(packagesPosition < aboutPosition && aboutPosition < teamPosition);
  assert.match(detailSource, /to=\{`\/services\/\$\{serviceId\}\/order\?package=\$\{packageOption\.id\}`\}/);
  assert.match(detailSource, /to=\{`\/services\/\$\{service\.id\}\/order\?package=\$\{selectedPackage\.id\}`\}/);
  assert.match(appSource, /<Route path="\/services\/:id\/order" element={<ServiceOrder \/>} \/>/);
  assert.match(detailSource, /to="\/messages">[\s\S]*?Message NexTech/);
});
