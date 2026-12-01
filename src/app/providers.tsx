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
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
};
