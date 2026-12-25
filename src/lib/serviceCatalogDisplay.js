import { getSupabaseClient } from "./supabase.js";
import { nexTechAvatar, serviceDetailsByCategory, serviceListings } from "../data/services.js";

// NexTech — database-driven catalog display layer.
//
// public.services / public.service_packages are the source of truth customers
// order against. This module reads the live ACTIVE rows (through the existing
// "authenticated can view active services / packages" RLS policies) and enriches
// them with the presentational metadata that is not stored in the database
// (category label, imagery, gallery, long-form detail copy), which lives in
// src/data/services.js.
//
// The DB row wins for anything a customer can act on — name, description, price,
// delivery days, revisions, support level, features and billing period. The
// static file is only used for display-only extras and as a fallback when a row
// has no matching reference entry.

// Keyed by service id; the static file uses the same ids as the database rows.
const referenceByServiceId = new Map(serviceListings.map((service) => [service.id, service]));

export const catalogNotConfiguredMessage =
  "The service catalog is not set up yet. Apply its migration and try again.";

// 42703 / PGRST204 are a missing column on an existing table; 42P01 / PGRST205
// are a missing table. Any of them means the catalog migration is not applied.
export function isMissingCatalogError(error) {
  return ["42703", "PGRST204", "42P01", "PGRST205"].includes(error?.code ?? "");
}

export function getCatalogServicesErrorMessage(error) {
  if (isMissingCatalogError(error)) return catalogNotConfiguredMessage;
  if (typeof error?.message === "string" && error.message) return error.message;
  return "The service catalog could not be loaded. Please try again.";
}

export function formatBillingPeriod(billingPeriod) {
  return billingPeriod === "monthly" ? "Monthly" : "One-time";
}

function readNumber(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function readFeatures(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim() !== "") : [];
}

function bySortOrder(a, b) {
  const orderA = readNumber(a?.sort_order, 0);
  const orderB = readNumber(b?.sort_order, 0);
  if (orderA !== orderB) return orderA - orderB;
  return String(a?.name ?? "").localeCompare(String(b?.name ?? ""));
}

// One database package row -> the package shape the UI components already expect.
function toDisplayPackage(row) {
  return {
    id: typeof row?.id === "string" ? row.id : "",
    name: typeof row?.name === "string" ? row.name : "",
    price: readNumber(row?.price),
    currency: typeof row?.currency === "string" ? row.currency : "PKR",
    deliveryDays: readNumber(row?.delivery_days, 0),
    revisions: readNumber(row?.revisions, 0),
    supportLevel: typeof row?.support_level === "string" ? row.support_level : "Standard",
    billingPeriod: row?.billing_period === "monthly" ? "monthly" : "one_time",
    summary: typeof row?.description === "string" ? row.description : "",
    features: readFeatures(row?.features),
  };
}

// Pure merge of the live rows with the static reference metadata. Exported for
// testing: it performs no I/O and never invents data that is not in either input.
export function mergeCatalogServices(services, packages) {
  const packagesByService = new Map();
  for (const row of Array.isArray(packages) ? packages : []) {
    const key = typeof row?.service_id === "string" ? row.service_id : "";
    if (!key) continue;
    if (!packagesByService.has(key)) packagesByService.set(key, []);
    packagesByService.get(key).push(row);
  }

  return (Array.isArray(services) ? services : []).map((service) => {
    const id = typeof service?.id === "string" ? service.id : "";
    const reference = referenceByServiceId.get(id);
    const servicePackages = (packagesByService.get(id) || [])
      .slice()
      .sort(bySortOrder)
      .map(toDisplayPackage);
    const basicPackage = servicePackages[0];

    return {
      id,
      categoryId: id,
      category: reference?.category ?? service?.name ?? "",
      title: typeof service?.name === "string" && service.name ? service.name : (reference?.title ?? ""),
      description: typeof service?.description === "string" && service.description
        ? service.description
        : (reference?.description ?? ""),
      seller: "NexTech",
      sellerInitials: "NT",
      sellerImage: reference?.sellerImage ?? nexTechAvatar,
      price: readNumber(service?.base_price, basicPackage?.price ?? null),
      deliveryDays: basicPackage?.deliveryDays ?? null,
      billingPeriod: service?.billing_period === "monthly" ? "monthly" : "one_time",
      recommendedOrder: readNumber(service?.sort_order, 0),
      createdAt: typeof service?.created_at === "string" ? service.created_at : null,
      tags: Array.isArray(reference?.tags) ? reference.tags : [],
      image: reference?.image ?? null,
      previewBrand: reference?.previewBrand ?? "nextech",
      previewHeadline: reference?.previewHeadline ?? "",
      details: serviceDetailsByCategory[id],
      packages: servicePackages,
    };
  });
}

// Read the live, active catalog. The browser sends no ids or filters: RLS limits
// an ordinary customer to active services and their active packages.
export async function getCatalogServices() {
  const supabase = getSupabaseClient();

  const { data: services, error: servicesError } = await supabase
    .from("services")
    .select("id, name, description, base_price, currency, billing_period, sort_order, created_at")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (servicesError) throw servicesError;

  const { data: packages, error: packagesError } = await supabase
    .from("service_packages")
    .select("service_id, id, name, description, price, currency, billing_period, delivery_days, revisions, support_level, features, sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (packagesError) throw packagesError;

  return mergeCatalogServices(services, packages);
}
