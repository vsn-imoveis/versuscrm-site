import type { MetadataRoute } from "next";
import { SITE_URL } from "./seo";

const pages = [
  "",
  "/site-imobiliario-para-corretores",
  "/crm-imobiliario",
  "/funcionalidades",
  "/para-corretores",
  "/planos",
  "/sobre",
];

export default function sitemap(): MetadataRoute.Sitemap {
  return pages.map((path, index) => ({
    url: path ? `${SITE_URL}${path}` : `${SITE_URL}/`,
    changeFrequency: index === 0 ? "weekly" : "monthly",
    priority: index === 0 ? 1 : 0.8,
  }));
}
