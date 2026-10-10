import { createClient } from '@supabase/supabase-js';

// Read from env so the browser client points at the same Supabase as the server.
// NEXT_PUBLIC_* are baked into the bundle at build time.
//
// There is deliberately NO fallback. The production URL used to sit here as one,
// which published our infrastructure endpoint to anyone who could read the repo —
// and, worse, meant a build with no env would quietly read and write LIVE data
// while looking like a harmless local run. With no fallback, createClient throws
// "supabaseUrl is required" and the misconfiguration is impossible to miss.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

