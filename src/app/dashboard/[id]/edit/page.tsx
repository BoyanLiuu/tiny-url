import { Suspense } from "react";

import { EditLinkView } from "@/components/edit-link-view";

export const metadata = { title: "Link settings · tiny-url" };

/**
 * One link's settings. The design serves this and the create screen from the
 * same screen with a different title; here they are two routes over shared
 * parts, because the field sets differ — no alias, and a live switch.
 *
 * Awaiting `params` is a runtime read, so it sits inside a boundary **with a
 * fallback**. Everything inside one is left out of the prerendered shell, so a
 * boundary without a fallback ships a page with a hole in it — which has now
 * caught three routes here.
 */
export default function EditLinkPage({ params }: PageProps<"/dashboard/[id]">) {
  return (
    <Suspense fallback={<EditLoading />}>
      <EditBody params={params} />
    </Suspense>
  );
}

const EditLoading = () => (
  <main className="container-page py-2xl">
    <p role="status" className="text-sm text-muted">
      Loading this link
    </p>
  </main>
);

const EditBody = async ({
  params,
}: {
  params: PageProps<"/dashboard/[id]">["params"];
}) => {
  const { id } = await params;
  return <EditLinkView id={id} />;
};
