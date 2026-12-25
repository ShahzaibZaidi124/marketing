import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getCatalogServices, getCatalogServicesErrorMessage } from "../lib/serviceCatalogDisplay.js";

// NexTech — marketplace state shared across the customer-facing pages.
//
// The service catalog is database-driven (B1): the same public.services /
// public.service_packages rows customers order against are what the browse,
// detail and dashboard screens render. There are no seller-created listings and
// no per-browser "published" services any more — every listing is an official
// NexTech service maintained by the Owner/Admin in the dashboard.
//
// The shortlist and recently-viewed lists stay client-side (per browser session)
// and are joined to the live catalog by id.

const MarketplaceContext = createContext(null);

export function MarketplaceProvider({ children }) {
  const [services, setServices] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [savedServiceIds, setSavedServiceIds] = useState([]);
  const [recentlyViewedServiceIds, setRecentlyViewedServiceIds] = useState([]);
  const [customerProfile, setCustomerProfile] = useState({
    displayName: "Customer",
    username: "",
    email: "",
    country: "",
    city: "",
    description: "",
    interests: "",
  });

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    setCatalogError("");

    getCatalogServices()
      .then((data) => {
        if (!active) return;
        setServices(data);
        setCatalogError("");
      })
      .catch((error) => {
        if (!active) return;
        setServices([]);
        setCatalogError(getCatalogServicesErrorMessage(error));
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });

    return () => { active = false; };
  }, [catalogAttempt]);

  const reloadCatalog = useCallback(() => setCatalogAttempt((current) => current + 1), []);
  const getService = useCallback((id) => services.find((service) => service.id === id), [services]);

  const toggleSavedService = useCallback((id) => {
    if (!id) return;
    setSavedServiceIds((current) => current.includes(id)
      ? current.filter((serviceId) => serviceId !== id)
      : [...current, id]);
  }, []);
  const removeSavedService = useCallback((id) => {
    setSavedServiceIds((current) => current.filter((serviceId) => serviceId !== id));
  }, []);
  const recordRecentlyViewed = useCallback((id) => {
    if (!id) return;
    setRecentlyViewedServiceIds((current) => [id, ...current.filter((serviceId) => serviceId !== id)].slice(0, 6));
  }, []);
  const updateCustomerProfile = useCallback((profile) => {
    setCustomerProfile((current) => ({ ...current, ...profile }));
  }, []);

  const value = useMemo(() => ({
    services,
    catalogLoading,
    catalogError,
    reloadCatalog,
    getService,
    savedServiceIds,
    toggleSavedService,
    removeSavedService,
    recentlyViewedServiceIds,
    recordRecentlyViewed,
    customerProfile,
    updateCustomerProfile,
  }), [
    services,
    catalogLoading,
    catalogError,
    reloadCatalog,
    getService,
    savedServiceIds,
    toggleSavedService,
    removeSavedService,
    recentlyViewedServiceIds,
    recordRecentlyViewed,
    customerProfile,
    updateCustomerProfile,
  ]);

  return <MarketplaceContext.Provider value={value}>{children}</MarketplaceContext.Provider>;
}

export function useMarketplace() {
  const context = useContext(MarketplaceContext);
  if (!context) throw new Error("useMarketplace must be used within a MarketplaceProvider.");
  return context;
}
