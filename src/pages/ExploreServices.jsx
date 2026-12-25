import { useMemo, useState } from "react";
import { ArrowRight, ListFilter, Search, X } from "lucide-react";
import MarketplaceServiceCard from "../components/MarketplaceServiceCard.jsx";
import CatalogFallbackNotice from "../components/CatalogFallbackNotice.jsx";
import { useMarketplace } from "../context/MarketplaceContext.jsx";

const sortOptions = [
  { value: "recommended", label: "Recommended" },
  { value: "price-low", label: "Price: Low to High" },
  { value: "price-high", label: "Price: High to Low" },
  { value: "newest", label: "Newest" },
];

const deliveryOptions = [
  { value: "", label: "Any delivery time" },
  { value: "3", label: "Up to 3 days" },
  { value: "7", label: "Up to 7 days" },
  { value: "14", label: "Up to 14 days" },
];

export default function ExploreServices() {
  const { services, usingReferenceCatalog, catalogError } = useMarketplace();
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [deliveryLimit, setDeliveryLimit] = useState("");
  const [sortOrder, setSortOrder] = useState("recommended");

  const filteredServices = useMemo(() => {
    const min = minPrice === "" ? 0 : Number(minPrice);
    const max = maxPrice === "" ? Infinity : Number(maxPrice);

    return services
      .filter((service) => {
        const matchesTitle = !searchTerm || service.title.toLowerCase().includes(searchTerm);
        const matchesPrice = typeof service.price === "number" && service.price >= min && service.price <= max;
        const matchesDelivery = !deliveryLimit || service.deliveryDays <= Number(deliveryLimit);
        return matchesTitle && matchesPrice && matchesDelivery;
      })
      .sort((first, second) => {
        if (sortOrder === "price-low") return first.price - second.price;
        if (sortOrder === "price-high") return second.price - first.price;
        if (sortOrder === "newest") return (Date.parse(second.createdAt) || 0) - (Date.parse(first.createdAt) || 0);
        return first.recommendedOrder - second.recommendedOrder;
      });
  }, [services, deliveryLimit, maxPrice, minPrice, searchTerm, sortOrder]);

  function searchServices(event) {
    event.preventDefault();
    setSearchTerm(searchInput.trim().toLowerCase());
  }

  function clearFilters() {
    setSearchInput("");
    setSearchTerm("");
    setMinPrice("");
    setMaxPrice("");
    setDeliveryLimit("");
    setSortOrder("recommended");
  }

  const hasActiveFilters = Boolean(searchTerm || minPrice || maxPrice || deliveryLimit);

  return (
    <main className="explore-page">
      <section className="explore-page-intro">
        <div className="market-section explore-intro-inner">
          <span className="market-eyebrow">EXPLORE NEXTECH SERVICES</span>
          <h1>Explore Services</h1>
          <p>Browse the official NexTech services and choose the package that fits your project.</p>
          <form className="explore-search" onSubmit={searchServices} role="search">
            <Search size={19} aria-hidden="true" />
            <input
              aria-label="Search services by title"
              placeholder="Search services by title..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
            {searchInput && (
              <button className="explore-search-clear" type="button" aria-label="Clear search text" onClick={() => { setSearchInput(""); setSearchTerm(""); }}>
                <X size={16} />
              </button>
            )}
            <button className="market-button market-button-primary" type="submit">Search <ArrowRight size={16} /></button>
          </form>
        </div>
      </section>

      <div className="market-section explore-layout">
        <aside className="explore-filters" aria-label="Service filters">
          <div className="filter-heading"><h2><ListFilter size={17} /> Filters</h2><button type="button" onClick={clearFilters}>Clear all</button></div>

          <fieldset className="filter-group">
            <legend>Price range (PKR)</legend>
            <div className="price-inputs">
              <label><span>Min</span><input aria-label="Minimum price in PKR" type="number" min="0" step="1000" placeholder="0" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} /></label>
              <span className="price-separator">–</span>
              <label><span>Max</span><input aria-label="Maximum price in PKR" type="number" min="0" step="1000" placeholder="Any" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} /></label>
            </div>
          </fieldset>

          <fieldset className="filter-group">
            <legend>Delivery time</legend>
            <select aria-label="Filter by delivery time" value={deliveryLimit} onChange={(event) => setDeliveryLimit(event.target.value)}>
              {deliveryOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </select>
          </fieldset>
        </aside>

        <section className="explore-results" aria-label="NexTech services">
          <div className="explore-results-heading">
            <div><h2>Available services</h2><p>{filteredServices.length} {filteredServices.length === 1 ? "service" : "services"}</p></div>
            <label className="sort-control"><span>Sort by</span><select aria-label="Sort services" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}>{sortOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
          </div>

          {usingReferenceCatalog && <CatalogFallbackNotice error={catalogError} />}
          {filteredServices.length > 0 ? (
            <div className="browse-service-grid">
              {filteredServices.map((service) => <MarketplaceServiceCard service={service} key={service.id} />)}
            </div>
          ) : (
            <div className="explore-empty-state">
              <span className="category-icon"><Search size={20} /></span>
              <h3>No matching services</h3>
              <p>Try adjusting your search or clearing one or more filters.</p>
              {hasActiveFilters && <button className="market-button market-button-outline" type="button" onClick={clearFilters}>Clear all filters</button>}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
