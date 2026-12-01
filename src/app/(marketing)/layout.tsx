import { SiteHeader } from "@/components/site-header";

/**
 * The public shell. The dashboard has its own layout with a different header,
 * so neither one branches on the route to decide what to render.
 */
export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
