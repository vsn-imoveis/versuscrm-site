"use client";

import { useEffect, useState } from "react";
import WhatsAppLead from "../../components/WhatsAppLead";
import styles from "./Planos.module.css";

const features = ["Site imobiliário personalizado", "Cadastro inteligente de imóveis", "Gestão de imóveis", "CRM de clientes e leads", "Contato pelo WhatsApp", "SEO Pages"];
type Plan = { id:string; code:string; name:string; description:string|null; monthly_price:number; user_limit:number; property_limit:number; photo_limit:number; active:boolean; display_order:number };
const money = (value:number) => new Intl.NumberFormat("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
const teamLabel = (users:number) => users <= 1 ? "Somente proprietário" : users === 2 ? "Proprietário + 1 corretor" : `Até ${users-1} corretores`;
const personalPlanCodes = new Set(["start", "essencial", "pro"]);
const businessPlanOrder = ["imobiliaria", "imobiliaria-pro"];


export default function PlanosPage() {
  const [audience, setAudience] = useState<"personal" | "business">("personal");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetch("/api/public/plans", { cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error("Não foi possível carregar os planos.");
      return response.json() as Promise<Plan[]>;
    }).then(data => { if (!cancelled) setPlans(data); })
      .catch(() => { if (!cancelled) setPlansError("Não foi possível carregar os planos agora. Tente novamente em instantes."); })
      .finally(() => { if (!cancelled) setLoadingPlans(false); });
    return () => { cancelled = true; };
  }, []);
  const visiblePlans = plans
    .filter(plan => plan.code !== "imobiliaria-essencial" && (audience === "business" ? !personalPlanCodes.has(plan.code) : personalPlanCodes.has(plan.code)))
    .sort((a, b) => audience === "business"
      ? businessPlanOrder.indexOf(a.code) - businessPlanOrder.indexOf(b.code)
      : a.display_order - b.display_order);
  return <main className={styles.page}>
    <header className={styles.header}>
      <a href="/" aria-label="Versus CRM - página inicial"><img src="/site/img/versus-logo.png" alt="Versus CRM" /></a>
      <nav><a href="/">Início</a><a href="/funcionalidades">Funcionalidades</a><a className={styles.active} href="/planos">Planos</a></nav>
      <a className={styles.headerCta} href="/#contato">Falar com a equipe</a>
    </header>
    <section className={styles.hero}>
      <span className={styles.eyebrow}>SITE IMOBILIÁRIO + CRM</span>
      <h1>O próximo passo da sua operação começa aqui.</h1>
      <p>Escolha o plano ideal para o seu momento. Todos incluem as principais ferramentas para apresentar seus imóveis e organizar seus contatos.</p>
      <div className={styles.switch} role="tablist" aria-label="Tipo de operação">
        <button type="button" role="tab" aria-selected={audience === "personal"} className={audience === "personal" ? styles.selected : ""} onClick={() => setAudience("personal")}>Corretor (Pessoal)</button>
        <button type="button" role="tab" aria-selected={audience === "business"} className={audience === "business" ? styles.selected : ""} onClick={() => setAudience("business")}>Imobiliária (Business)</button>
      </div>
    </section>
    <section className={audience === "business" ? styles.grid + " " + styles.businessGrid : styles.grid} aria-live="polite">
      {loadingPlans ? <p>Carregando planos...</p> : plansError ? <p role="alert">{plansError}</p> : <>
        {visiblePlans.length === 0 && audience === "personal" ? <p>Nenhum plano disponível nesta categoria no momento.</p> : visiblePlans.map(plan => <article className={["pro","imobiliaria"].includes(plan.code) ? styles.card + " " + styles.featured : styles.card} key={plan.id}>
          {["pro","imobiliaria"].includes(plan.code) && <span className={styles.popular}>MAIS ESCOLHIDO</span>}
          <div className={styles.topline}><span className={styles.symbol}>{plan.name === "Start" ? "◉" : plan.name === "Essencial" ? "◎" : "▥"}</span><div><h2>{plan.name}</h2><p>{plan.description || "Plano Versus CRM."}</p></div></div>
          <div className={styles.price}><span>R$</span> {money(Number(plan.monthly_price))}<small>/mês</small></div>
          <div className={styles.features}>{features.map(feature => <div className={styles.feature} key={feature}><span>✓</span>{feature}</div>)}</div>
          <div className={styles.limits}><div><span>♙</span>{teamLabel(plan.user_limit)}</div><div><span>⌂</span>{`Até ${plan.property_limit} imóveis`}</div><small>Venda, locação e lançamento contam no mesmo limite.</small></div>
          <a className={styles.cta} href={`/contratar?plano=${encodeURIComponent(plan.code)}`}>Contratar este plano</a>
        </article>)}
        {audience === "business" && <article className={styles.card + " " + styles.customCard} data-custom-plan-card>
          <span className={styles.popular}>FLEXÍVEL</span>
          <div className={styles.topline}><span className={styles.symbol}>✦</span><div><h2>Plano personalizado</h2><p>Escolha os limites de usuários e imóveis da sua imobiliária.</p></div></div>
          <div className={styles.price}>Sob consulta</div>
          <div className={styles.features}>{features.map(feature => <div className={styles.feature} key={feature}><span>✓</span>{feature}</div>)}</div>
          <div className={styles.customFields}>
            <label>Usuários<input type="number" min={1} step={1} required inputMode="numeric" data-custom-users placeholder="Ex.: 20" /></label>
            <label>Imóveis<input type="number" min={1} step={1} required inputMode="numeric" data-custom-properties placeholder="Ex.: 1.500" /></label>
          </div>
          <p className={styles.customNote}>Nossa equipe prepara uma proposta conforme os limites escolhidos.</p>
          <a className={styles.cta} href="#contato" data-custom-plan="true">Solicitar proposta</a>
        </article>}
      </>}
    </section>
    <section className={styles.included}>
      <div className={styles.includedHead}><span className={styles.eyebrow}>EM TODOS OS PLANOS</span><h2>O essencial para divulgar e organizar sua operação.</h2><p>Seu site e sua gestão comercial trabalhando juntos, em uma única plataforma.</p></div>
      <div className={styles.includedGrid}>
        <article><span>01</span><h3>Site com sua identidade</h3><p>Apresente sua marca, seus imóveis e seus canais de contato em um site próprio.</p></article>
        <article><span>02</span><h3>Imóveis organizados</h3><p>Cadastre e gerencie imóveis de venda, locação e lançamento dentro do limite do plano.</p></article>
        <article><span>03</span><h3>Leads centralizados</h3><p>Receba solicitações do site e acompanhe os contatos no painel do CRM.</p></article>
        <article><span>04</span><h3>Mais presença nas buscas</h3><p>Conte com a estrutura de SEO Pages disponível na plataforma.</p></article>
      </div>
    </section>
    <section className={styles.faq}>
      <h2>Como funciona o limite de imóveis?</h2><p>O limite é compartilhado entre imóveis de venda, locação e lançamento. Por exemplo: no plano Start, os cinco imóveis podem estar distribuídos entre essas modalidades.</p>
      <div className={styles.note}><strong>Precisa de uma configuração diferente?</strong><span>Converse com nossa equipe para conhecer a plataforma e avaliar o plano adequado à sua operação.</span><a href="/#contato">Solicitar apresentação ↗</a></div>
    </section>
    <footer className={styles.footer}><a href="/"><img src="/site/img/versus-logo.png" alt="Versus CRM" /></a><span>© 2026 Versus CRM. Todos os direitos reservados.</span><a href="/#contato">Fale com a equipe</a></footer>
    <WhatsAppLead />
  </main>;
}
