import type { ReactNode } from "react";
import { createPageMetadata } from "../seo";

export const metadata = createPageMetadata(
  "Planos do Versus CRM | CRM e site para corretores",
  "Compare os planos do Versus CRM para corretores e imobiliárias: site imobiliário, gestão de imóveis e organização de leads.",
  "/planos",
);

export default function PlanosLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return <>{children}</>;
}
