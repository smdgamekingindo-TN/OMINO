import { OminoLoader } from "@/components/OminoLoader";
import { Suspense } from "react";
import { Storefront } from "@/components/Storefront";

export default function Home() {
  return (
    <Suspense fallback={<OminoLoader />}>
      <Storefront />
    </Suspense>
  );
}
