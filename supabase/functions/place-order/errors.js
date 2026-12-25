// PostgREST reports an unknown table as PGRST205; Postgres reports it as 42P01.
// A missing column on an existing table is 42703 (select) or PGRST204 (insert);
// all of them mean the catalog/orders migration has not been applied yet.
export function isMissingRelationError(error) {
  return error?.code === "PGRST205"
    || error?.code === "42P01"
    || error?.code === "42703"
    || error?.code === "PGRST204";
}
