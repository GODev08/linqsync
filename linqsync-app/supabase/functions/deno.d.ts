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
  export type SupabaseClient = import('@supabase/supabase-js').SupabaseClient;
  export function createClient(
    url: string,
    key: string,
    options?: Record<string, unknown>,
  ): import('@supabase/supabase-js').SupabaseClient;
}

declare module 'https://esm.sh/stripe@14?target=deno' {
  // Value (constructor), instance type and type namespace share one name, as
  // in the real stripe package, so `Stripe`, `stripe: Stripe` and
  // `Stripe.Checkout.Session` all resolve.
  const Stripe: any;
  type Stripe = any;
  namespace Stripe {
    type Subscription = any;
    type Invoice = any;
    type Transfer = any;
    type Event = any;
    type PaymentIntent = any;
    namespace Subscription {
      type Status = string;
    }
    namespace Checkout {
      type Session = any;
    }
  }
  export default Stripe;
}
