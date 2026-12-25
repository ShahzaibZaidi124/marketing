import { getSalePricing } from "../_shared/salePricing.js";

function validPrice(value) {
  if (value === null || value === undefined || value === "") return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function validCurrency(value) {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value);
}

// Anything other than the reviewed 'monthly' is treated as 'one_time', matching
// the catalog CHECK constraint and the Edge Function's order snapshot.
function normalizePeriod(value) {
  return value === "monthly" ? "monthly" : "one_time";
}

export function resolveOrderCatalogSelection({
  service,
  packageId,
  servicePackage,
  activePackageExists = false,
  nowMs = Date.now(),
}) {
  if (!service || service.is_active !== true) {
    return { value: null, status: 404, error: "This service is not currently available for orders." };
  }

  let packageName = null;
  let selectedPrice = service.base_price;
  let currency = service.currency;

  if (packageId) {
    if (!servicePackage
      || servicePackage.is_active !== true
      || servicePackage.service_id !== service.id) {
      return { value: null, status: 404, error: "This package is not available for the selected service." };
    }
    if (normalizePeriod(servicePackage.billing_period) !== normalizePeriod(service.billing_period)) {
      return { value: null, status: 409, error: "The selected package's billing period does not match its service." };
    }
    packageName = servicePackage.name;
    selectedPrice = servicePackage.price;
    currency = servicePackage.currency;
  } else if (activePackageExists) {
    return { value: null, status: 400, error: "Choose an available package before placing this order." };
  }

  const price = validPrice(selectedPrice);
  if (price === null || !validCurrency(currency)) {
    return { value: null, status: 400, error: "A valid price and currency are not available for this selection." };
  }

  const finalPrice = packageId ? getSalePricing(price, nowMs).price : price;
  return { value: { packageName, price: finalPrice, currency }, status: 200, error: "" };
}
