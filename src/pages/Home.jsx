import { useMemo, useState } from "react";
import {
  ArrowRight,
  BriefcaseBusiness,
  Code2,
  Search,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import ServiceCard from "../components/ServiceCard.jsx";
import CatalogFallbackNotice from "../components/CatalogFallbackNotice.jsx";
import SaleCountdown from "../components/SaleCountdown.jsx";
import { useMarketplace } from "../context/MarketplaceContext.jsx";

const steps = [
  { number: "01", title: "Explore services", description: "Search the NexTech catalog and find the service that fits your project.", Icon: Search },
  { number: "02", title: "Choose a package", description: "Compare Basic, Standard and Premium packages for each service.", Icon: Code2 },
  { number: "03", title: "Place an order", description: "Order the package you need and start your project with NexTech.", Icon: BriefcaseBusiness },
];

export default function Home() {
  const { services, usingReferenceCatalog, catalogError } = useMarketplace();
  const [submittedQuery, setSubmittedQuery] = useState("");

  const filteredServices = useMemo(() => {
    const searchTerm = submittedQuery.trim().toLowerCase();
    if (!searchTerm) return services.slice(0, 4);
    return services.filter((service) =>
      `${service.title} ${service.category} ${service.description} ${(service.tags || []).join(" ")}`
        .toLowerCase()
        .includes(searchTerm),
    );
  }, [services, submittedQuery]);

  return (
    <main className="market-home">
      <section className="market-section nextech-intro-section" aria-labelledby="nextech-brand-heading">
        <div className="nextech-intro">
          <h1 className="nextech-brand-heading" id="nextech-brand-heading">
            <img className="brand-logo" src="/images/nextech-logo.png" alt="NexTech" />
          </h1>
          <form className="service-search homepage-service-search" role="search" onSubmit={(event) => event.preventDefault()}>
            <Search size={19} aria-hidden="true" />
            <input
              type="text"
              aria-label="Search services"
              placeholder="Search for a service..."
              value={submittedQuery}
              onChange={(event) => setSubmittedQuery(event.target.value)}
            />
            {submittedQuery && (
              <button
                className="explore-search-clear"
                type="button"
                aria-label="Clear service search"
                onClick={() => setSubmittedQuery("")}
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </form>
          <h2 className="nextech-intro-heading" id="nextech-intro-heading">Welcome to NexTech</h2>
          <p className="nextech-intro-text">NexTech is a digital freelance services marketplace designed to connect customers with professional digital solutions. It aims to make it easier for businesses, creators, and individuals to find services that help bring their ideas to life.</p>
        </div>
      </section>

      <section className="market-section nextech-sale-card" aria-labelledby="nextech-sale-description-heading">
        <h2 id="nextech-sale-description-heading">
          🎉 NEW YEAR SALE – <span className="nextech-sale-highlight">20% OFF!</span>
        </h2>
        <p className="nextech-sale-description-copy">
          Celebrate the New Year with exclusive savings on all NexTech digital services.
        </p>
        <p className="nextech-sale-services">💻 Websites | Apps | Design | Marketing</p>
        <p className="nextech-sale-description-copy">
          Turn your ideas into reality at a special price!
        </p>
        <p className="nextech-sale-dates">📅 27 December – 2 January</p>
        <SaleCountdown variant="sale-card" />
        <p className="nextech-sale-closing">Start 2027 with NexTech!</p>
        <img
          className="nextech-sale-card-image"
          src="/images/nextech-new-year-sale.png"
          alt="NexTech New Year Sale 2027 — 20% OFF"
        />
      </section>

      <section className="market-section featured-section" id="services">
        <div className="featured-heading">
          <div><span className="market-eyebrow">Find your development partner</span><h2>Featured services</h2></div>
        </div>
        {usingReferenceCatalog && <CatalogFallbackNotice error={catalogError} />}
        {submittedQuery && (
          <div className="search-results-note" aria-live="polite">
            <span>Showing results for <strong>“{submittedQuery}”</strong></span>
            <button type="button" onClick={() => setSubmittedQuery("")}>Clear search</button>
          </div>
        )}
        {filteredServices.length > 0 ? (
          <div className="service-cards">
            {filteredServices.map((service) => <ServiceCard key={service.id} service={service} />)}
          </div>
        ) : (
          <div className="service-empty-state">
            <span className="category-icon"><Search size={21} /></span>
            <h3>No services found</h3>
            <p>Try a broader search, or browse all featured services.</p>
            <button className="market-button market-button-outline" type="button" onClick={() => setSubmittedQuery("")}>Show all services</button>
          </div>
        )}
        <div className="centered-link"><Link className="market-button market-button-outline" to="/services">Explore all services <ArrowRight size={15} /></Link></div>
      </section>

      <section className="market-section how-section" id="how-it-works">
        <div className="how-heading"><span className="market-eyebrow">Simple from first search to first hello</span><h2>How NexTech works</h2><p>A better way to find the people who can bring your website idea to life.</p></div>
        <div className="how-steps">
          {steps.map(({ number, title, description, Icon }, index) => (
            <article className="how-step" key={number}>
              <div className="how-step-top"><span className="how-step-icon"><Icon size={21} /></span><span className="how-step-number">{number}</span></div>
              <h3>{title}</h3>
              <p>{description}</p>
              {index < steps.length - 1 && <span className="how-step-connector" aria-hidden="true"><ArrowRight size={16} /></span>}
            </article>
          ))}
        </div>
        <div className="how-cta"><Link to="/contact" className="market-text-link">Have a question? Talk to us <ArrowRight size={15} /></Link></div>
      </section>
    </main>
  );
}
