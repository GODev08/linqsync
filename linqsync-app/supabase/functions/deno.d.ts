/** Ambient types for Supabase Edge Functions (Deno runtime). */

declare const Deno: {
  env: {
    get(key: string): string | undefined;
  };
};

declare module 'https://deno.land/std@0.168.0/http/server.ts' {
  export function serve(
    handler: (req: Request) => Response | Promise<Response>,
  ): void;
}

declare module 'https://esm.sh/@supabase/supabase-js@2' {
  export function createClient(
    url: string,
    key: string,
    options?: Record<string, unknown>,
  ): import('@supabase/supabase-js').SupabaseClient;
}

declare module 'https://esm.sh/stripe@14?target=deno' {
  const Stripe: any;
  export default Stripe;
  export namespace Stripe {
    type Subscription = any;
    type Invoice = any;
    type Transfer = any;
    type Event = any;
    namespace Subscription {
      type Status = string;
    }
  }
}
