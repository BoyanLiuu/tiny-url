"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

/**
 * The query cache for the whole client app. Created in state rather than at
 * module scope so each render tree owns one — a module-level client is shared
 * between requests on the server, which leaks one user's data into another's.
 */
export const Providers = ({ children }: { children: React.ReactNode }) => {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // The dashboard's data changes only when this user changes it, so
            // refetching on every window focus buys nothing and makes the
            // mock's latency visible for no reason.
            refetchOnWindowFocus: false,
            staleTime: 30_000,

            /*
             * A 4xx IS NOT RETRIED, which mattered the moment the seam became
             * real HTTP at steps 6 and 7.
             *
             * TanStack's default is three retries with backoff, and it cannot
             * tell a 500 from a 404 — so a signed-out dashboard sent four
             * 401s before showing anything, a link that is not yours sent
             * four 404s, and both took seconds to say so. None of those
             * answers change on a second ask: the server is telling us about
             * the request, not about its own health.
             *
             * 5xx and a dropped connection still get the default, because
             * those are the ones that come good on their own.
             */
            retry: (failureCount, error) => {
              const status = (error as { status?: number }).status;
              if (status !== undefined && status >= 400 && status < 500) {
                return false;
              }
              return failureCount < 3;
            },
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
};
