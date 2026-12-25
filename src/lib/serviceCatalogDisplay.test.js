import assert from "node:assert/strict";
import test from "node:test";
import { formatBillingPeriod, mergeCatalogServices } from "./serviceCatalogDisplay.js";

const serviceRow = {
  id: "website-development",
  name: "Website Development",
  description: "A polished, responsive website.",
  base_price: "5000.00",
  currency: "PKR",
  billing_period: "one_time",
  sort_order: 1,
};

const packageRows = [
  {
    service_id: "website-development",
    id: "website-development-standard",
    name: "Standard",
    description: "More room for your pages.",
    price: "12000.00",
    currency: "PKR",
    billing_period: "one_time",
    delivery_days: 5,
    revisions: 2,
    support_level: "Priority",
    features: ["Up to 7 responsive pages", "On-page SEO setup"],
    sort_order: 2,
  },
  {
    service_id: "website-development",
    id: "website-development-basic",
    name: "Basic",
    description: "A focused first step.",
    price: "5000.00",
    currency: "PKR",
    billing_period: "one_time",
    delivery_days: 3,
    revisions: 1,
    support_level: "Standard",
    features: ["Up to 3 responsive pages"],
    sort_order: 1,
  },
];

test("merges live rows with reference metadata and orders packages by sort_order", () => {
  const [service] = mergeCatalogServices([serviceRow], packageRows);

  assert.equal(service.id, "website-development");
  assert.equal(service.seller, "NexTech");
  assert.equal(service.sellerInitials, "NT");
  assert.equal(service.billingPeriod, "one_time");
  assert.equal(service.price, 5000);

  assert.deepEqual(service.packages.map((item) => item.name), ["Basic", "Standard"]);
  assert.deepEqual(service.packages[1].features, ["Up to 7 responsive pages", "On-page SEO setup"]);
  assert.equal(service.packages[1].deliveryDays, 5);
  assert.equal(service.packages[1].supportLevel, "Priority");
  assert.equal(service.details.detailTitle.includes("website"), true);
});

test("keeps the database values that a customer can act on", () => {
  const [service] = mergeCatalogServices(
    [{ ...serviceRow, name: "Renamed service", description: "Live description." }],
    [],
  );

  assert.equal(service.title, "Renamed service");
  assert.equal(service.description, "Live description.");
  assert.equal(service.category, "Website Development");
});

test("renders an unrecognised service without inventing a category or image", () => {
  const [service] = mergeCatalogServices(
    [{ id: "brand-new", name: "Brand New", description: "", base_price: null, currency: "PKR", billing_period: null, sort_order: 9 }],
    [],
  );

  assert.equal(service.id, "brand-new");
  assert.equal(service.category, "Brand New");
  assert.equal(service.price, null);
  assert.equal(service.image, null);
  assert.deepEqual(service.packages, []);
  assert.equal(service.details, undefined);
});

test("treats non-array input as empty and only accepts the reviewed monthly period", () => {
  assert.deepEqual(mergeCatalogServices(null, undefined), []);

  const [service] = mergeCatalogServices([{ ...serviceRow, billing_period: "monthly" }], []);
  assert.equal(service.billingPeriod, "monthly");

  const [other] = mergeCatalogServices([{ ...serviceRow, billing_period: "yearly" }], []);
  assert.equal(other.billingPeriod, "one_time");

  assert.equal(formatBillingPeriod("monthly"), "Monthly");
  assert.equal(formatBillingPeriod("one_time"), "One-time");
});
