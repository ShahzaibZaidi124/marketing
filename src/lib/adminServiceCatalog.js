import { getSupabaseClient } from "./supabase.js";

// NexTech — admin service/package management client.
//
// Every read and write is a public.has_admin_access()-gated SECURITY DEFINER RPC
// (migrations 20261223140000 / 20261223150000). The browser never sends a role,
// an owner flag or a table write: authorization is decided entirely on the
// server, and the ids of newly created rows are derived server-side.

export const adminServiceCatalogNotConfiguredMessage =
  "Service management is not set up yet. Apply the NexTech service management migration, then try again.";

export const maximumServiceNameLength = 120;
export const maximumServiceDescriptionLength = 500;
export const maximumPackageNameLength = 120;
export const maximumPackageDescriptionLength = 500;
export const maximumFeatureCount = 20;
export const maximumFeatureLength = 200;
export const maximumDeliveryDays = 365;
export const maximumRevisions = 3;

export const supportLevels = ["Standard", "Priority", "Highest-priority"];
export const billingPeriods = ["one_time", "monthly"];

// PostgREST reports a missing function as PGRST202 (and a missing table as
// PGRST205); Postgres reports the same conditions as 42883 / 42P01. Any of them
// means the service management backend is not in place.
export function isMissingAdminServiceCatalogError(error) {
  return ["PGRST202", "PGRST205", "42883", "42P01"].includes(error?.code ?? "");
}

function unauthorizedMessage() {
  return "Only the NexTech owner and approved admins can manage services.";
}

export function getAdminServiceCatalogErrorMessage(error) {
  if (isMissingAdminServiceCatalogError(error)) return adminServiceCatalogNotConfiguredMessage;
  if (error?.code === "42501") return unauthorizedMessage();
  if (typeof error?.message === "string" && error.message) return error.message;
  return "The service catalog could not be loaded. Please try again.";
}

export function getSaveServiceErrorMessage(error) {
  if (isMissingAdminServiceCatalogError(error)) return adminServiceCatalogNotConfiguredMessage;
  if (error?.code === "42501") return unauthorizedMessage();
  if (error?.code === "23505") return "A service with that name already exists.";
  if (error?.code === "22023") {
    return typeof error?.message === "string" && error.message
      ? error.message
      : "That service could not be saved. Check the details and try again.";
  }
  if (typeof error?.message === "string" && error.message) return error.message;
  return "That service could not be saved. Please try again.";
}

export function getDeleteServiceErrorMessage(error) {
  if (isMissingAdminServiceCatalogError(error)) return adminServiceCatalogNotConfiguredMessage;
  if (error?.code === "42501") return unauthorizedMessage();
  if (error?.code === "23503") {
    return typeof error?.message === "string" && error.message
      ? error.message
      : "This service still has packages. Delete its packages before deleting the service.";
  }
  if (typeof error?.message === "string" && error.message) return error.message;
  return "This service could not be deleted. Please try again.";
}

export function getSavePackageErrorMessage(error) {
  if (isMissingAdminServiceCatalogError(error)) return adminServiceCatalogNotConfiguredMessage;
  if (error?.code === "42501") return unauthorizedMessage();
  if (error?.code === "23505") return "A package with that name already exists on this service.";
  if (error?.code === "22023") {
    return typeof error?.message === "string" && error.message
      ? error.message
      : "That package could not be saved. Check the details and try again.";
  }
  if (typeof error?.message === "string" && error.message) return error.message;
  return "That package could not be saved. Please try again.";
}

export function getDeletePackageErrorMessage(error) {
  if (isMissingAdminServiceCatalogError(error)) return adminServiceCatalogNotConfiguredMessage;
  if (error?.code === "42501") return unauthorizedMessage();
  if (typeof error?.message === "string" && error.message) return error.message;
  return "This package could not be deleted. Please try again.";
}

function readCount(value) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === "string" && /^[0-9]+$/.test(value)) return Number(value);
  return 0;
}

function readNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

// The catalog RPC returns snake_case columns. The shape is normalized so a
// missing or renamed field renders as an empty value instead of "undefined", and
// so any unexpected extra field is dropped before it reaches the UI.
export function normalizeAdminServiceCatalog(payload) {
  if (!Array.isArray(payload)) return [];

  return payload.map((row) => ({
    id: typeof row?.id === "string" ? row.id : "",
    name: typeof row?.name === "string" ? row.name : "",
    description: typeof row?.description === "string" ? row.description : "",
    price: readNumber(row?.base_price),
    currency: typeof row?.currency === "string" ? row.currency : "PKR",
    active: row?.is_active === true,
    billingPeriod: row?.billing_period === "monthly" ? "monthly" : "one_time",
    sortOrder: readCount(row?.sort_order),
    packageCount: readCount(row?.package_count),
    createdAt: row?.created_at ?? null,
  }));
}

export function normalizeAdminService(row) {
  const [service] = normalizeAdminServiceCatalog(row ? [row] : []);
  return service ?? null;
}

export function normalizeAdminServicePackages(payload) {
  if (!Array.isArray(payload)) return [];

  return payload.map((row) => ({
    serviceId: typeof row?.service_id === "string" ? row.service_id : "",
    serviceName: typeof row?.service_name === "string" ? row.service_name : "",
    id: typeof row?.id === "string" ? row.id : "",
    name: typeof row?.name === "string" ? row.name : "",
    description: typeof row?.description === "string" ? row.description : "",
    price: readNumber(row?.price),
    currency: typeof row?.currency === "string" ? row.currency : "PKR",
    active: row?.is_active === true,
    deliveryDays: readCount(row?.delivery_days),
    revisions: readCount(row?.revisions),
    supportLevel: typeof row?.support_level === "string" ? row.support_level : "Standard",
    features: Array.isArray(row?.features) ? row.features.filter((item) => typeof item === "string") : [],
    billingPeriod: row?.billing_period === "monthly" ? "monthly" : "one_time",
    sortOrder: readCount(row?.sort_order),
  }));
}

export function normalizeAdminServicePackage(row) {
  const [servicePackage] = normalizeAdminServicePackages(row ? [row] : []);
  return servicePackage ?? null;
}

// Filters packages down to one service's own packages (the loaded directory is
// flat across every service).
export function packagesForService(packages, serviceId) {
  const list = Array.isArray(packages) ? packages : [];
  if (!serviceId) return list;
  return list.filter((servicePackage) => servicePackage?.serviceId === serviceId);
}

export function filterAdminServices(services, { query, status } = {}) {
  const list = Array.isArray(services) ? services : [];
  const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
  const normalizedStatus = status === "active" || status === "inactive" ? status : "all";

  return list.filter((service) => {
    const matchesStatus = normalizedStatus === "all"
      || (normalizedStatus === "active" ? service?.active === true : service?.active === false);
    const matchesSearch = !needle || [service?.name, service?.description]
      .some((value) => String(value || "").toLowerCase().includes(needle));
    return matchesStatus && matchesSearch;
  });
}

// Case-insensitive, trimmed comparison against services already loaded. The
// server check is the real guard; this only fails fast in the form.
export function duplicateServiceNameError(services, { name, id } = {}) {
  const trimmed = typeof name === "string" ? name.trim().toLowerCase() : "";
  if (!trimmed) return "";
  const taken = (Array.isArray(services) ? services : []).some((service) =>
    service?.id !== id && String(service?.name || "").trim().toLowerCase() === trimmed);
  return taken ? "A service with that name already exists." : "";
}

export function duplicatePackageNameError(packages, { name, id, serviceId } = {}) {
  const trimmed = typeof name === "string" ? name.trim().toLowerCase() : "";
  if (!trimmed) return "";
  const taken = (Array.isArray(packages) ? packages : []).some((servicePackage) =>
    servicePackage?.serviceId === serviceId
    && servicePackage?.id !== id
    && String(servicePackage?.name || "").trim().toLowerCase() === trimmed);
  return taken ? "A package with that name already exists on this service." : "";
}

export function formatFeatures(features) {
  return Array.isArray(features) ? features.filter((item) => typeof item === "string").join("\n") : "";
}

export function parseFeatures(text) {
  if (typeof text !== "string") return [];
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function validateName(value, maximumLength, label) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return { value: "", error: `Enter a ${label} name.` };
  if (Array.from(trimmed).length > maximumLength) {
    return { value: "", error: `${label} names must be ${maximumLength} characters or fewer.` };
  }
  if (!/[a-z0-9]/i.test(trimmed)) {
    return { value: "", error: `A ${label} name must contain at least one letter or number.` };
  }
  return { value: trimmed, error: "" };
}

export function validateServiceDraft({ name, description = "", price, billingPeriod = "one_time" } = {}) {
  const nameResult = validateName(name, maximumServiceNameLength, "service");
  if (nameResult.error) return { name: "", description: "", price: null, billingPeriod, error: nameResult.error };

  const trimmedDescription = typeof description === "string" ? description.trim() : "";
  if (Array.from(trimmedDescription).length > maximumServiceDescriptionLength) {
    return {
      name: nameResult.value, description: "", price: null, billingPeriod,
      error: `Service descriptions must be ${maximumServiceDescriptionLength} characters or fewer.`,
    };
  }

  const numericPrice = readNumber(price);
  if (numericPrice === null || numericPrice < 0) {
    return { name: nameResult.value, description: trimmedDescription, price: null, billingPeriod, error: "Enter a price of zero or more." };
  }

  if (!billingPeriods.includes(billingPeriod)) {
    return { name: nameResult.value, description: trimmedDescription, price: numericPrice, billingPeriod, error: "Choose one-time or monthly billing." };
  }

  return { name: nameResult.value, description: trimmedDescription, price: numericPrice, billingPeriod, error: "" };
}

export function validatePackageDraft({
  name,
  description = "",
  price,
  deliveryDays = 0,
  revisions = 0,
  supportLevel = "Standard",
  billingPeriod = "one_time",
  features = [],
} = {}) {
  const base = { name: "", description: "", price: null, deliveryDays: 0, revisions: 0, supportLevel, billingPeriod, features: [] };

  const nameResult = validateName(name, maximumPackageNameLength, "package");
  if (nameResult.error) return { ...base, error: nameResult.error };

  const trimmedDescription = typeof description === "string" ? description.trim() : "";
  if (Array.from(trimmedDescription).length > maximumPackageDescriptionLength) {
    return { ...base, name: nameResult.value, error: `Package descriptions must be ${maximumPackageDescriptionLength} characters or fewer.` };
  }

  const numericPrice = readNumber(price);
  if (numericPrice === null || numericPrice < 0) {
    return { ...base, name: nameResult.value, description: trimmedDescription, error: "Enter a price of zero or more." };
  }

  const numericDays = readNumber(deliveryDays);
  if (numericDays === null || !Number.isInteger(numericDays) || numericDays < 0 || numericDays > maximumDeliveryDays) {
    return { ...base, name: nameResult.value, description: trimmedDescription, price: numericPrice, error: `Delivery days must be a whole number from 0 to ${maximumDeliveryDays}.` };
  }

  const numericRevisions = readNumber(revisions);
  if (numericRevisions === null || !Number.isInteger(numericRevisions) || numericRevisions < 0 || numericRevisions > maximumRevisions) {
    return { ...base, name: nameResult.value, description: trimmedDescription, price: numericPrice, deliveryDays: numericDays, error: `Revisions must be a whole number from 0 to ${maximumRevisions}.` };
  }

  if (!supportLevels.includes(supportLevel)) {
    return { ...base, name: nameResult.value, description: trimmedDescription, price: numericPrice, deliveryDays: numericDays, revisions: numericRevisions, error: "Choose a valid support level." };
  }

  if (!billingPeriods.includes(billingPeriod)) {
    return { ...base, name: nameResult.value, description: trimmedDescription, price: numericPrice, deliveryDays: numericDays, revisions: numericRevisions, supportLevel, error: "Choose one-time or monthly billing." };
  }

  const list = Array.isArray(features) ? features.map((item) => String(item).trim()).filter(Boolean) : [];
  if (list.length > maximumFeatureCount) {
    return { ...base, name: nameResult.value, description: trimmedDescription, price: numericPrice, deliveryDays: numericDays, revisions: numericRevisions, supportLevel, billingPeriod, error: `List up to ${maximumFeatureCount} features.` };
  }
  if (list.some((item) => Array.from(item).length > maximumFeatureLength)) {
    return { ...base, name: nameResult.value, description: trimmedDescription, price: numericPrice, deliveryDays: numericDays, revisions: numericRevisions, supportLevel, billingPeriod, error: `Each feature must be ${maximumFeatureLength} characters or fewer.` };
  }

  return {
    name: nameResult.value,
    description: trimmedDescription,
    price: numericPrice,
    deliveryDays: numericDays,
    revisions: numericRevisions,
    supportLevel,
    billingPeriod,
    features: list,
    error: "",
  };
}

export async function getAdminServiceCatalog() {
  const { data, error } = await getSupabaseClient().rpc("admin_service_catalog");
  if (error) throw error;
  return normalizeAdminServiceCatalog(data);
}

export async function getAdminServicePackagesDirectory() {
  const { data, error } = await getSupabaseClient().rpc("admin_service_packages_directory");
  if (error) throw error;
  return normalizeAdminServicePackages(data);
}

export async function createService(draft = {}) {
  const { name, description, price, billingPeriod, error: validationError } = validateServiceDraft(draft);
  if (validationError) throw new Error(validationError);

  const { data, error } = await getSupabaseClient().rpc("create_service", {
    p_name: name,
    p_description: description,
    p_base_price: price,
    p_billing_period: billingPeriod,
    p_is_active: draft.active !== false,
  });
  if (error) throw error;
  return normalizeAdminService(data);
}

export async function updateService({ id, name, description = "", price, billingPeriod = "one_time", active = true } = {}) {
  if (!id) throw new Error("A service id is required to update a service.");
  const { name: safeName, description: safeDescription, price: safePrice, billingPeriod: safeBilling, error: validationError } = validateServiceDraft({ name, description, price, billingPeriod });
  if (validationError) throw new Error(validationError);

  const { data, error } = await getSupabaseClient().rpc("update_service", {
    p_id: id,
    p_name: safeName,
    p_description: safeDescription,
    p_base_price: safePrice,
    p_billing_period: safeBilling,
    p_is_active: active !== false,
  });
  if (error) throw error;
  return normalizeAdminService(data);
}

export async function deleteService(id) {
  if (!id) throw new Error("A service id is required to delete a service.");
  const { data, error } = await getSupabaseClient().rpc("delete_service", { p_id: id });
  if (error) throw error;
  return data;
}

export async function createServicePackage(draft = {}) {
  if (!draft.serviceId) throw new Error("A service is required before adding a package.");
  const value = validatePackageDraft(draft);
  if (value.error) throw new Error(value.error);

  const { data, error } = await getSupabaseClient().rpc("create_service_package", {
    p_service_id: draft.serviceId,
    p_name: value.name,
    p_description: value.description,
    p_price: value.price,
    p_delivery_days: value.deliveryDays,
    p_revisions: value.revisions,
    p_support_level: value.supportLevel,
    p_features: value.features,
    p_billing_period: value.billingPeriod,
    p_is_active: draft.active !== false,
  });
  if (error) throw error;
  return normalizeAdminServicePackage(data);
}

export async function updateServicePackage(draft = {}) {
  if (!draft.serviceId || !draft.id) throw new Error("A service and a package are required to update a package.");
  const value = validatePackageDraft(draft);
  if (value.error) throw new Error(value.error);

  const { data, error } = await getSupabaseClient().rpc("update_service_package", {
    p_service_id: draft.serviceId,
    p_id: draft.id,
    p_name: value.name,
    p_description: value.description,
    p_price: value.price,
    p_delivery_days: value.deliveryDays,
    p_revisions: value.revisions,
    p_support_level: value.supportLevel,
    p_features: value.features,
    p_billing_period: value.billingPeriod,
    p_is_active: draft.active !== false,
  });
  if (error) throw error;
  return normalizeAdminServicePackage(data);
}

export async function deleteServicePackage({ serviceId, id } = {}) {
  if (!serviceId || !id) throw new Error("A service and a package are required to delete a package.");
  const { data, error } = await getSupabaseClient().rpc("delete_service_package", {
    p_service_id: serviceId,
    p_id: id,
  });
  if (error) throw error;
  return data;
}
