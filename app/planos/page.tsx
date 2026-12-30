import type { Metadata } from "next";
import PlanosClient from "./PlanosClient";
import { createPageMetadata } from "../seo";

export const metadata: Metadata = createPageMetadata(
  "Planos de CRM imobiliário | Versus CRM",
  "Compare os planos do Versus CRM para corretores e imobiliárias. Tenha site imobiliário próprio, gestão de imóveis e organização de leads em uma única plataforma.",
  "/planos",
);

export default function PlanosPage() {
  return <PlanosClient />;
}
