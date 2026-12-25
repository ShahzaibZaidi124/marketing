import assert from "node:assert/strict";
import test from "node:test";
import {
  duplicatePackageNameError,
  duplicateServiceNameError,
  filterAdminServices,
  formatFeatures,
  getDeleteServiceErrorMessage,
  getSaveServiceErrorMessage,
  normalizeAdminServiceCatalog,
  normalizeAdminServicePackages,
  packagesForService,
  parseFeatures,
  validatePackageDraft,
  validateServiceDraft,
} from "./adminServiceCatalog.js";

test("normalizes the admin service catalog and packages into UI shapes", () => {
  const [service] = normalizeAdminServiceCatalog([
    {
      id: "website-development",
      name: "Website Development",
      description: "Responsive websites.",
      base_price: "5000.00",
      currency: "PKR",
      is_active: true,
      billing_period: "one_time",
      sort_order: 1,
      package_count: "3",
      created_at: "2026-12-23T00:00:00Z",
    },
  ]);

  assert.equal(service.price, 5000);
  assert.equal(service.active, true);
  assert.equal(service.billingPeriod, "one_time");
  assert.equal(service.packageCount, 3);

  const [servicePackage] = normalizeAdminServicePackages([
    {
      service_id: "website-development",
      service_name: "Website Development",
      id: "website-development-basic",
      name: "Basic",
      description: "A focused first step.",
      price: "5000.00",
      currency: "PKR",
      is_active: true,
      delivery_days: 3,
      revisions: 1,
      support_level: "Standard",
      features: ["Up to 3 responsive pages"],
      billing_period: "one_time",
      sort_order: 1,
    },
  ]);

  assert.equal(servicePackage.deliveryDays, 3);
  assert.equal(servicePackage.revisions, 1);
  assert.deepEqual(servicePackage.features, ["Up to 3 responsive pages"]);
  assert.equal(servicePackage.billingPeriod, "one_time");
});

test("normalizers tolerate junk instead of producing undefined", () => {
  assert.deepEqual(normalizeAdminServiceCatalog(null), []);
  assert.deepEqual(normalizeAdminServicePackages(undefined), []);

  const [service] = normalizeAdminServiceCatalog([{}]);
  assert.equal(service.id, "");
  assert.equal(service.price, null);
  assert.equal(service.active, false);
  assert.equal(service.packageCount, 0);
});

test("filters services by name/description and active status", () => {
  const services = [
    { id: "a", name: "Website Development", description: "Sites", active: true },
    { id: "b", name: "Video Editing", description: "Footage", active: false },
  ];

  assert.deepEqual(filterAdminServices(services, { status: "active" }).map((s) => s.id), ["a"]);
  assert.deepEqual(filterAdminServices(services, { status: "inactive" }).map((s) => s.id), ["b"]);
  assert.deepEqual(filterAdminServices(services, { query: "video" }).map((s) => s.id), ["b"]);
  assert.deepEqual(packagesForService([{ serviceId: "a" }, { serviceId: "b" }], "a"), [{ serviceId: "a" }]);
});

test("detects duplicate service and package names case-insensitively", () => {
  const services = [{ id: "website-development", name: "Website Development" }];
  assert.equal(duplicateServiceNameError(services, { name: " website development ", id: "other" }), "A service with that name already exists.");
  assert.equal(duplicateServiceNameError(services, { name: "Website Development", id: "website-development" }), "");

  const packages = [{ serviceId: "website-development", id: "website-development-basic", name: "Basic" }];
  assert.equal(
    duplicatePackageNameError(packages, { serviceId: "website-development", id: "x", name: "basic" }),
    "A package with that name already exists on this service.",
  );
  assert.equal(duplicatePackageNameError(packages, { serviceId: "other-service", id: "x", name: "Basic" }), "");
});

test("parses and formats the feature list", () => {
  assert.deepEqual(parseFeatures("One\n  Two  \n\nThree"), ["One", "Two", "Three"]);
  assert.equal(formatFeatures(["One", "Two"]), "One\nTwo");
  assert.deepEqual(parseFeatures(null), []);
});

test("validates service drafts", () => {
  assert.equal(validateServiceDraft({ name: "", price: 0 }).error, "Enter a service name.");
  assert.equal(validateServiceDraft({ name: "SEO", price: -1 }).error, "Enter a price of zero or more.");
  assert.equal(validateServiceDraft({ name: "SEO", price: 100, billingPeriod: "yearly" }).error, "Choose one-time or monthly billing.");

  const ok = validateServiceDraft({ name: " SEO Services ", description: " Grow ", price: "5000", billingPeriod: "monthly" });
  assert.equal(ok.error, "");
  assert.equal(ok.name, "SEO Services");
  assert.equal(ok.price, 5000);
  assert.equal(ok.billingPeriod, "monthly");
});

test("validates package drafts including revisions and delivery bounds", () => {
  const base = { name: "Basic", price: 5000, deliveryDays: 3, revisions: 1, supportLevel: "Standard", billingPeriod: "one_time", features: ["A"] };

  assert.equal(validatePackageDraft({ ...base, revisions: 4 }).error, "Revisions must be a whole number from 0 to 3.");
  assert.equal(validatePackageDraft({ ...base, deliveryDays: -1 }).error, "Delivery days must be a whole number from 0 to 365.");
  assert.equal(validatePackageDraft({ ...base, supportLevel: "Gold" }).error, "Choose a valid support level.");

  const ok = validatePackageDraft({ ...base, features: "not-an-array" });
  assert.equal(ok.error, "");
  assert.deepEqual(ok.features, []);
});

test("maps backend errors to friendly messages", () => {
  assert.equal(
    getSaveServiceErrorMessage({ code: "23505" }),
    "A service with that name already exists.",
  );
  assert.equal(
    getSaveServiceErrorMessage({ code: "PGRST202" }),
    "Service management is not set up yet. Apply the NexTech service management migration, then try again.",
  );
  assert.equal(
    getDeleteServiceErrorMessage({ code: "23503", message: "This service still has 3 package(s). Delete its packages before deleting the service." }),
    "This service still has 3 package(s). Delete its packages before deleting the service.",
  );
});
