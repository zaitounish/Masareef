/** @param {string} value */
export function postgresConnection(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Database connection URL is invalid.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  // A URL sslmode can replace node-postgres's explicit TLS configuration.
  for (const name of ["ssl", "sslmode", "sslrootcert", "sslcert", "sslkey"])
    url.searchParams.delete(name);
  const certificate = process.env.SUPABASE_CA_CERT?.replace(/\\n/g, "\n");
  return {
    connectionString: url.toString(),
    ssl: local
      ? false
      : { rejectUnauthorized: true, ...(certificate && { ca: certificate }) },
    connectionTimeoutMillis: 10_000,
  };
}
