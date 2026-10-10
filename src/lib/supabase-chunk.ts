/**
 * Run a Supabase `.in(...)` lookup in batches.
 *
 * PostgREST puts every value of an `.in()` filter into the request URL. Past
 * roughly 3,100 characters the proxy in front of it answers 502 before the query
 * is ever parsed — about 220 phone numbers. A single `.in()` over an agent's whole
 * customer book crossed that line, and because the error was discarded the caller
 * saw an empty result instead of a failure: two agents were shown "no conversations
 * yet" while owning 236 and 262 customers each.
 *
 * So batching is not an optimisation here, it is the difference between a correct
 * answer and a quietly wrong one. 120 per request matches the batch size already
 * used for the conversation lookup and leaves generous headroom.
 *
 * The error is returned rather than swallowed. A caller that genuinely does not
 * care can ignore it, but it has to decide that on purpose.
 */
export const IN_CHUNK = 120;

type ChunkResult<T> = { data: T[] | null; error: { message: string } | null };

export async function selectInChunks<T>(
  values: readonly string[],
  run: (chunk: string[]) => PromiseLike<ChunkResult<T>>,
  size: number = IN_CHUNK,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let i = 0; i < values.length; i += size) {
    const { data, error } = await run(values.slice(i, i + size) as string[]);
    // Stop at the first failure and hand back what the caller asked for: a partial
    // list that looks complete is the exact shape of the bug this exists to prevent.
    if (error) return { data: out, error };
    if (data) out.push(...data);
  }
  return { data: out, error: null };
}

/**
 * PostgREST caps a plain `select` at 1,000 rows and says so only in the
 * Content-Range header, which the JS client does not surface. The query looks
 * like it succeeded and the 1,001st row simply does not exist as far as the
 * caller is concerned.
 *
 * That is how the MegaChat campaign dashboard came to read 0 conversations on a
 * day with 26 inbound messages: the campaign pool owns 1,632 customers, the owner
 * lookup returned the first 1,000, and the customer who actually wrote in that day
 * sat outside them. Same failure shape as the `.in()` limit above — a truncated
 * answer that looks like a complete one.
 *
 * Pass a runner that applies `.range(from, to)`; this keeps asking until a page
 * comes back short.
 */
export const PAGE_SIZE = 1000;

export async function selectAllPages<T>(
  run: (from: number, to: number) => PromiseLike<ChunkResult<T>>,
  size: number = PAGE_SIZE,
  maxPages = 50,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const from = page * size;
    const { data, error } = await run(from, from + size - 1);
    if (error) return { data: out, error };
    const rows = data || [];
    out.push(...rows);
    if (rows.length < size) return { data: out, error: null };
  }
  // Hitting the page ceiling means the table outgrew this helper rather than that
  // the data ended. Say so instead of returning a silently short list.
  return { data: out, error: { message: `selectAllPages stopped at ${maxPages} pages (${out.length} rows)` } };
}
