import { Suspense } from "react";

import { AppHeader, AppHeaderChrome } from "@/components/app-header";

/**
 * The dashboard's own shell. The design replaces the marketing header here
 * with tabs and the account, so the two headers live in two layouts rather
 * than one header branching on the route.
 */
export default function DashboardLayout({
  children,
}: LayoutProps<"/dashboard">) {
  return (
    <>
      <Suspense fallback={<AppHeaderChrome pathname={null} />}>
        <AppHeader />
      </Suspense>
      {children}
    </>
  );
}
