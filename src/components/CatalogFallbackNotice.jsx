export default function CatalogFallbackNotice({ error }) {
  return (
    <p className="catalog-fallback-note" role="status">
      The live catalog could not be verified ({error}). Showing official NexTech reference details; package availability is checked before an order is submitted.
    </p>
  );
}
