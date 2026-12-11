import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables. Check your .env file.');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // Default 5s: steal orphaned locks (StrictMode). Avoid very long waits.
    lockAcquireTimeout: 5000,
    // Single-tab SPA: skip navigator.locks to avoid cross-call deadlocks with auth callbacks
    lock: async <R>(_name: string, _acquireTimeout: number, fn: () => Promise<R>) => fn(),
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});
