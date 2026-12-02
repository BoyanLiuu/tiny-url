import { LinkNotFound } from "@/components/link-gone";
import { SiteHeader } from "@/components/site-header";

export const metadata = { title: "Link not found · tiny-url" };

/**
 * Next's own 404, which answers for an unknown path as well as for an unknown
 * slug. It carries no slug for that reason: at step 5 the redirect handler
 * renders the same page with one.
 */
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <LinkNotFound />
    </>
  );
}
