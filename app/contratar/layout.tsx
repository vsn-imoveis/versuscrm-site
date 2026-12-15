import type { Metadata } from "next";
import { SITE_URL } from "../seo";

export const metadata: Metadata = {
  title: "Contratar Versus CRM",
  description: "Finalize a contratação do seu plano Versus CRM.",
  alternates: { canonical: `${SITE_URL}/contratar` },
  robots: { index: false, follow: true },
};
