"use client";

import { useEffect } from "react";

type PublicPlan = {
  code: string;
  name: string;
  monthly_price: number;
  user_limit: number;
  property_limit: number;
  active: boolean;
};

const SUPABASE_URL = "https://xmwkakimyifmspzoziji.supabase.co";
const SUPABASE_KEY = "sb_publishable_Ulvr8RljdGaSS1dqlBijkg_vIC4wT4C";
const formatPrice = (value: number) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

export default function LivePlanPrices() {
  useEffect(() => {
    let cancelled = false;
    fetch(`${SUPABASE_URL}/rest/v1/crm_plans?select=code,name,monthly_price,user_limit,property_limit,active&active=eq.true&code=in.(start,essencial,pro,imobiliaria)`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      cache: "no-store",
    }).then(async response => {
      if (!response.ok) throw new Error("Não foi possível carregar os planos.");
      return response.json() as Promise<PublicPlan[]>;
    }).then(plans => {
      if (cancelled) return;
      const byCode = new Map(plans.map(plan => [plan.code, plan] as const));
      document.querySelectorAll<HTMLElement>("#planos .plan-card[data-plan-code]").forEach(card => {
        const plan = byCode.get(card.dataset.planCode || "");
        if (!plan) { card.dataset.planUnavailable = "true"; card.hidden = true; return; }
        delete card.dataset.planUnavailable;
        const heading = card.querySelector("h3");
        if (heading) heading.textContent = plan.name;
        const price = card.querySelector(".plan-price");
        if (price) {
          const textNode = Array.from(price.childNodes).find(node => node.nodeType === Node.TEXT_NODE);
          if (textNode) textNode.textContent = `R$ ${formatPrice(Number(plan.monthly_price))} `;
        }
        const limits = card.querySelectorAll<HTMLElement>(".plan-meta > span");
        const userText = limits[0] && Array.from(limits[0].childNodes).find(node => node.nodeType === Node.TEXT_NODE);
        if (userText) userText.textContent = plan.user_limit === 1 ? "1 usuário" : `Até ${plan.user_limit} usuários`;
        const propertyText = limits[1] && Array.from(limits[1].childNodes).find(node => node.nodeType === Node.TEXT_NODE);
        if (propertyText) propertyText.textContent = `Até ${plan.property_limit} imóveis`;
      });
    }).catch(() => {
      // Keep the static cards visible if the public plans endpoint is temporarily unavailable.
    });
    return () => { cancelled = true; };
  }, []);

  return null;
}
