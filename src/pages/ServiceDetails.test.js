import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { serviceDetailsByCategory, serviceListings } from "../data/services.js";

const here = dirname(fileURLToPath(import.meta.url));
const homeSource = readFileSync(join(here, "Home.jsx"), "utf8");
const cardSource = readFileSync(join(here, "..", "components", "ServiceCard.jsx"), "utf8");
const detailSource = readFileSync(join(here, "ServiceDetails.jsx"), "utf8");
const appSource = readFileSync(join(here, "..", "App.jsx"), "utf8");

test("homepage keeps four default featured services and links to the full catalog", () => {
  assert.match(homeSource, /if \(!searchTerm\) return services\.slice\(0, 4\)/);
  assert.match(homeSource, /to="\/services">Explore all services/);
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
