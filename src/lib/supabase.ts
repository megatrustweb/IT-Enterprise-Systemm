import { createClient } from '@supabase/supabase-js';

// Read from env so the browser client points at the same Supabase as the
// server (self-hosted https://sb.appsanad.com). NEXT_PUBLIC_* are baked in at
// build time. Fallbacks keep local dev working if env is missing.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://sb.appsanad.com';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

