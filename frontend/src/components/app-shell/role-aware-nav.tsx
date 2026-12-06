"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useWorkspaceViewportMode } from "@/components/app-shell/workspace-responsive";
import { useWorkspaceManager } from "@/components/app-shell/workspace-manager";
import {
  getWorkspaceBasePath,
  listWorkspaceTabsForNavItem,
  shouldShowWorkspaceNavSubmenu,
} from "@/components/app-shell/workspace-manager-store";
import {
  createEmptySidebarFavorites,
  createEmptySidebarTree,
  readSidebarFavorites,
  readSidebarTree,
  subscribeSidebarTree,
  toggleTreeId,
  writeSidebarFavorites,
  writeSidebarTree,
} from "@/components/app-shell/sidebar-tree";
import { INTEGRATION_ORDER_HREF } from "@/components/integration/migration-layouts";
import { useSession } from "@/components/providers/session-provider";

type NavItem = {
  href: string;
  label: string;
  hint: string;
  requiredPermissions?: string[];
  permissionMatch?: "all" | "any";
};

type NavSection = {
  title: string;
  items: NavItem[];
};

const navSections: NavSection[] = [
  {
    title: "Geral",
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        hint: "Visão inicial",
      },
    ],
  },
  {
    title: "Cadastros",
    items: [
      {
        href: "/customers",
        label: "Clientes",
        hint: "Cadastro e medidas",
        requiredPermissions: ["customers.read"],
      },
      {
        href: "/stock/suppliers",
        label: "Fornecedores",
        hint: "Quem entrega e em quanto tempo",
        requiredPermissions: ["stock.read"],
      },
      {
        href: "/body-parts",
        label: "Partes do Corpo",
        hint: "Master data de medidas",
        requiredPermissions: ["measurements.read"],
      },
      {
        href: "/measurement-units",
        label: "Unidades de Medida",
        hint: "Unidades padrão",
        requiredPermissions: ["measurements.read"],
      },
      {
        href: "/products",
        label: "Produtos",
        hint: "Calça, saia, vestido, terno",
        requiredPermissions: ["service_orders.read"],
      },
      {
        href: "/services",
        label: "Serviços",
        hint: "Bainha, ajuste, barra",
        requiredPermissions: ["service_orders.read"],
      },
      {
        href: "/prices",
        label: "Preços",
        hint: "Produto + serviço, preço e tempo",
        requiredPermissions: ["service_orders.read"],
      },
      {
        href: "/minute-rates",
        label: "Valor por Minuto",
        hint: "R$/min da empresa p/ precificar por tempo",
        requiredPermissions: ["service_orders.read"],
      },
    ],
  },
  {
    title: "Administração",
    items: [
      {
        href: "/admin/tenants",
        label: "Contas",
        hint: "Quem assina o ANEXSYS",
        requiredPermissions: ["tenants.read"],
      },
      {
        href: "/admin/companies",
        label: "Empresas",
        hint: "CNPJ da Conta; troque no contexto",
        requiredPermissions: ["companies.read"],
      },
      {
        href: "/admin/branches",
        label: "Filiais",
        hint: "Ligadas à Empresa ativa",
        requiredPermissions: ["branches.read"],
      },
      {
        href: "/admin/access",
        label: "Usuários e Acessos",
        hint: "Perfis e permissões",
        requiredPermissions: ["users.read", "roles.read", "permissions.read"],
        permissionMatch: "all",
      },
      {
        href: "/admin/work-groups",
        label: "Grupos de trabalho",
        hint: "Quem trabalha junto. Não muda a permissão",
        requiredPermissions: ["users.read"],
      },
    ],
  },
  {
    title: "Configurações",
    items: [
      {
        href: "/settings/payments",
        label: "Pagamentos",
        hint: "Operadoras e credenciais por empresa",
        requiredPermissions: ["finance.read"],
      },
      {
        href: "/settings/messaging",
        label: "Mensageria",
        hint: "E-mail, WhatsApp e SMS",
        requiredPermissions: ["email.write", "whatsapp.write"],
        permissionMatch: "any",
      },
      {
        href: "/settings/privacy",
        label: "Privacidade",
        hint: "Aviso, termo e prazo do link",
        requiredPermissions: ["privacy.read"],
      },
      {
        href: "/settings/privacy/requests",
        label: "Pedidos do titular",
        hint: "Acesso, correção e exclusão",
        requiredPermissions: ["privacy.read"],
      },
      {
        href: "/settings/privacy/activities",
        label: "Tratamento de dados",
        hint: "O que a Conta trata e por quê",
        requiredPermissions: ["privacy.read"],
      },
      {
        href: "/settings/privacy/incidents",
        label: "Incidentes",
        hint: "O que fazer se houver vazamento",
        requiredPermissions: ["privacy.read"],
      },
      {
        href: "/settings/privacy/training",
        label: "Treinamento",
        hint: "Uma página por papel",
        requiredPermissions: ["privacy.read"],
      },
    ],
  },
  {
    title: "Operações",
    items: [
      {
        href: "/service-orders",
        label: "Ordens de serviço",
        hint: "Gestão operacional de ordens",
        requiredPermissions: ["service_orders.read"],
      },
      {
        href: "/whatsapp-notices",
        label: "Avisos",
        hint: "Fila e falhas das mensagens ao cliente",
        requiredPermissions: ["whatsapp.read"],
      },
      {
        href: "/pick-bag",
        label: "Pegar sacola",
        hint: "Esteira manual: pegar, terminar e refação",
        requiredPermissions: ["production_orders.read", "service_orders.read"],
        permissionMatch: "any",
      },
      {
        href: "/quality",
        label: "Controle de qualidade",
        hint: "Revisa peça a peça e gera OP de refação",
        requiredPermissions: ["quality.read"],
      },
      {
        href: "/floor-collaborators",
        label: "Colaboradores",
        hint: "Perfil, diária e média de peças",
        requiredPermissions: ["floor_schedule.write"],
      },
      {
        href: "/floor-schedule",
        label: "Grade de planejamento",
        hint: "Período com os colaboradores de cada dia",
        requiredPermissions: ["floor_schedule.write"],
      },
      {
        href: "/floor-today",
        label: "Escala de hoje",
        hint: "Confirmados, identificados e ativos",
        requiredPermissions: ["service_orders.read"],
      },
    ],
  },
  {
    title: "Fiscal",
    items: [
      { href: "/fiscal/settings", label: "Configuração Fiscal", hint: "Empresa, filial e parâmetros da NFS-e", requiredPermissions: ["fiscal.admin"] },
      { href: "/fiscal/certificates", label: "Certificados Digitais", hint: "Certificado A1 e ambiente da filial", requiredPermissions: ["fiscal.admin"] },
      { href: "/fiscal/batch", label: "Emissão em Lote", hint: "Uma nota por OS ou consolidada por cliente", requiredPermissions: ["fiscal.write"] },
      { href: "/fiscal/history", label: "Histórico Fiscal", hint: "Notas, XML e PDF", requiredPermissions: ["fiscal.read"] },
      { href: "/fiscal/cancellations", label: "Cancelamento Fiscal", hint: "Cancela a nota já emitida", requiredPermissions: ["fiscal.write"] },
      { href: "/fiscal/pending", label: "Pendências Fiscais", hint: "Erros para corrigir e reprocessar", requiredPermissions: ["fiscal.read"] },
      { href: "/fiscal/audit", label: "Auditoria Fiscal", hint: "Quem emitiu, cancelou e alterou", requiredPermissions: ["fiscal.audit"] },
      { href: "/fiscal/efd", label: "EFD Contribuições", hint: "Origem das contribuições, sem arquivo ainda", requiredPermissions: ["fiscal.read"] },
      { href: "/fiscal/ecd", label: "ECD", hint: "Origem da escrituração contábil", requiredPermissions: ["fiscal.read"] },
      { href: "/fiscal/ecf", label: "ECF", hint: "Origem da escrituração fiscal", requiredPermissions: ["fiscal.read"] },
    ],
  },
  {
    title: "Integração",
    items: [
      {
        href: INTEGRATION_ORDER_HREF,
        label: "Importar Registros",
        hint: "Escolhe o layout, baixa a planilha e importa",
        requiredPermissions: ["users.write"],
      },
    ],
  },
];

function TreeChevron({ expanded }: Readonly<{ expanded: boolean }>) {
  return (
    <span aria-hidden="true" className={`nav-tree-chevron${expanded ? " nav-tree-chevron--expanded" : ""}`}>
      ▸
    </span>
  );
}

function navShortMonogram(label: string): string {
  const words = label
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2 || wordsCount(label) === 1);
  if (words.length >= 2) {
    return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
  }
  return label.trim().slice(0, 2).toUpperCase();
}

function wordsCount(label: string): number {
  return label.trim().split(/\s+/).filter(Boolean).length;
}

export function RoleAwareNav({
  onNavigate,
  collapsed = false,
}: Readonly<{ onNavigate?: () => void; collapsed?: boolean }>) {
  const { session, hasAnyPermission, apiJson } = useSession();
  const [stockEnabled, setStockEnabled] = useState(false);
  const [financeEnabled, setFinanceEnabled] = useState(false);
  useEffect(() => {
    if (!session) return;
    let alive = true;
    void apiJson<{ enabled: boolean }>("/stock/module")
      .then((row) => { if (alive) setStockEnabled(row.enabled === true); })
      .catch(() => { if (alive) setStockEnabled(false); });
    void apiJson<{ enabled: boolean }>("/finance/module")
      .then((row) => { if (alive) setFinanceEnabled(row.enabled === true); })
      .catch(() => { if (alive) setFinanceEnabled(false); });
    const onChange = (event: Event) => setStockEnabled((event as CustomEvent<boolean>).detail === true);
    const onFinance = (event: Event) => setFinanceEnabled((event as CustomEvent<boolean>).detail === true);
    window.addEventListener("anexsys-stock-module", onChange);
    window.addEventListener("anexsys-finance-module", onFinance);
    return () => {
      alive = false;
      window.removeEventListener("anexsys-stock-module", onChange);
      window.removeEventListener("anexsys-finance-module", onFinance);
    };
  }, [apiJson, session]);
  const { currentTab, tabs, activateWorkspace, closeWorkspace, isHome, openWorkspaceFromMenu } = useWorkspaceManager();
  const { isMobile } = useWorkspaceViewportMode();
  const userId = session?.user?.id ?? null;
  const tree = useSyncExternalStore(subscribeSidebarTree, readSidebarTree, createEmptySidebarTree);
  const favorites = useSyncExternalStore(
    subscribeSidebarTree,
    () => readSidebarFavorites(userId),
    createEmptySidebarFavorites,
  );
  const hasAllPermissions = (permissions: string[]) => permissions.every((permission) => hasAnyPermission(permission));

  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) =>
        item.requiredPermissions
          ? item.permissionMatch === "all"
            ? hasAllPermissions(item.requiredPermissions)
            : hasAnyPermission(...item.requiredPermissions)
          : true,
      ),
    }))
    .filter((section) => section.items.length > 0);
  if (hasAnyPermission("stock.write") || hasAnyPermission("finance.master")) {
    visibleSections.find((section) => section.title === "Configurações")?.items.push({
      href: "/settings/modules",
      label: "Módulos",
      hint: "Liga estoque e financeiro",
      requiredPermissions: hasAnyPermission("finance.master") ? ["finance.master"] : ["stock.write"],
    });
  }
  if (financeEnabled && hasAnyPermission("finance.read")) {
    const financeItems: NavItem[] = [
      { href: "/finance/payables", label: "Contas a pagar", hint: "Pedido, contrato e despesa", requiredPermissions: ["finance.read"] },
      { href: "/finance/receivables", label: "Contas a receber", hint: "Título com o número da OS", requiredPermissions: ["finance.read"] },
      { href: "/finance/contracts", label: "Contrato de compras", hint: "Despesa recorrente e parcelas", requiredPermissions: ["finance.read"] },
      { href: "/finance/treasury", label: "Tesouraria", hint: "Entradas, saídas e conciliação", requiredPermissions: ["finance.read"] },
      { href: "/finance/bank-reconciliation", label: "Conciliação de Conta corrente", hint: "Extrato Febraban do Itaú", requiredPermissions: ["finance.read"] },
      { href: "/finance/card-reconciliation", label: "Conciliação de Cartão de crédito", hint: "NSU, autorização e centavos", requiredPermissions: ["finance.read"] },
    ];
    if (hasAnyPermission("finance.master")) {
      financeItems.push(
        { href: "/finance/groups", label: "Grupos de receitas e despesas", hint: "Conta de resultado, fluxo e retenção", requiredPermissions: ["finance.master"] },
        { href: "/finance/expense-types", label: "Tipos de despesa", hint: "Valor fixo ou variável", requiredPermissions: ["finance.master"] },
        { href: "/finance/chart", label: "Plano de contas", hint: "Modelo de 4 dígitos por empresa", requiredPermissions: ["finance.master"] },
        { href: "/finance/banks", label: "Contas correntes", hint: "Conta do banco para liquidar", requiredPermissions: ["finance.master"] },
        { href: "/finance/partners", label: "Vínculo contábil", hint: "Conta e grupo do cliente ou fornecedor", requiredPermissions: ["finance.master"] },
      );
    }
    visibleSections.push({ title: "Financeiro", items: financeItems });
  }
  if (stockEnabled && hasAnyPermission("stock.read")) {
    visibleSections.push({
      title: "Estoque",
      items: [
        { href: "/stock/materials", label: "Materiais", hint: "Peças de reposição da conta", requiredPermissions: ["stock.read"] },
        { href: "/stock/balances", label: "Estoque da filial", hint: "Saldo, mínimo e média informada", requiredPermissions: ["stock.read"] },
        { href: "/stock/replenishment", label: "Ressuprimento", hint: "Sugestão quando chega no ponto de compra", requiredPermissions: ["stock.read"] },
        { href: "/stock/purchases", label: "Compras", hint: "Pedido, WhatsApp e recebimento", requiredPermissions: ["stock.read"] },
      ],
    });
  }

  const visibleByHref = new Map<string, NavItem>();
  for (const section of visibleSections) {
    for (const item of section.items) {
      visibleByHref.set(item.href, item);
    }
  }

  const favoriteItems = favorites
    .map((href) => visibleByHref.get(href))
    .filter((item): item is NavItem => Boolean(item));

  const sectionsWithFavorites: Array<NavSection & { isFavorites?: boolean }> =
    favoriteItems.length > 0
      ? [{ title: "Favoritos", items: favoriteItems, isFavorites: true }, ...visibleSections]
      : visibleSections;

  const toggleFavorite = (href: string) => {
    writeSidebarFavorites(userId, toggleTreeId(favorites, href));
  };

  const toggleSection = (title: string, lockedOpen: boolean) => {
    if (lockedOpen && !tree.collapsedSections.includes(title)) {
      return;
    }
    writeSidebarTree({
      ...tree,
      collapsedSections: toggleTreeId(tree.collapsedSections, title),
    });
  };

  return (
    <nav className={`nav-tree${collapsed ? " nav-tree--rail" : ""}`}>
      {collapsed
        ? visibleSections.map((section) => (
            <div className="nav-rail__section" key={section.title}>
              {section.items.map((item) => {
                const relatedTabs = listWorkspaceTabsForNavItem(tabs, item.href);
                const active =
                  item.href === "/dashboard"
                    ? isHome
                    : currentTab
                      ? getWorkspaceBasePath(currentTab.pathname) === item.href
                      : false;
                return (
                  <button
                    key={item.href}
                    className={`nav-rail__btn${active ? " nav-rail__btn--active" : ""}`}
                    onClick={() => {
                      openWorkspaceFromMenu(item.href, item.label);
                      onNavigate?.();
                    }}
                    title={`${item.label} — ${item.hint}`}
                    type="button"
                  >
                    <span className="nav-rail__monogram">{navShortMonogram(item.label)}</span>
                    {relatedTabs.length > 0 ? (
                      <span className="nav-rail__badge">{relatedTabs.length}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))
        : sectionsWithFavorites.map((section) => {
        const hasOpenSubmenu = section.items.some(
          (item) => !isMobile && shouldShowWorkspaceNavSubmenu(tabs, item.href),
        );
        const sectionExpanded = hasOpenSubmenu || !tree.collapsedSections.includes(section.title);
        return (
          <div
            className={`nav-tree__section${section.isFavorites ? " nav-tree__section--favorites" : ""}`}
            key={section.title}
          >
            <button
              aria-expanded={sectionExpanded}
              className="sidebar__section-title"
              onClick={() => toggleSection(section.title, hasOpenSubmenu)}
              type="button"
            >
              <TreeChevron expanded={sectionExpanded} />
              <span>{section.isFavorites ? `★ ${section.title}` : section.title}</span>
            </button>
            {sectionExpanded ? (
              <ul className="nav-list">
                {section.items.map((item) => {
                  const relatedTabs = listWorkspaceTabsForNavItem(tabs, item.href);
                  const hasSubmenu = !isMobile && shouldShowWorkspaceNavSubmenu(tabs, item.href);
                  const isFavorite = favorites.includes(item.href);
                  const active = item.href === "/dashboard"
                    ? isHome
                    : currentTab
                      ? getWorkspaceBasePath(currentTab.pathname) === item.href
                      : false;
                  return (
                    <li key={`${section.title}-${item.href}`}>
                      <div className={`nav-link${active ? " nav-link--active" : ""}`}>
                        {hasSubmenu ? (
                          <span className="nav-tree-toggle">
                            <TreeChevron expanded />
                          </span>
                        ) : (
                          <span className="nav-tree-toggle nav-tree-toggle--spacer" />
                        )}
                        <button
                          className="nav-link__main"
                          onClick={() => {
                            openWorkspaceFromMenu(item.href, item.label);
                            onNavigate?.();
                          }}
                          type="button"
                        >
                          <span>{item.label}</span>
                          {section.isFavorites ? null : <span className="nav-hint">{item.hint}</span>}
                        </button>
                        <button
                          aria-label={
                            isFavorite
                              ? `Remover ${item.label} dos favoritos`
                              : `Favoritar ${item.label}`
                          }
                          aria-pressed={isFavorite}
                          className={`nav-link__star${isFavorite ? " nav-link__star--active" : ""}`}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            toggleFavorite(item.href);
                          }}
                          title={isFavorite ? "Remover dos favoritos" : "Fixar nos favoritos"}
                          type="button"
                        >
                          {isFavorite ? "★" : "☆"}
                        </button>
                      </div>
                      {hasSubmenu ? (
                        <ul aria-label={`Abas abertas de ${item.label}`} className="nav-sublist">
                          {relatedTabs.map((tab) => {
                            const subActive = tab.id === currentTab?.id;
                            return (
                              <li
                                className={`nav-subitem${subActive ? " nav-subitem--active" : ""}`}
                                key={tab.id}
                              >
                                <button
                                  className="nav-sublink"
                                  onClick={() => {
                                    activateWorkspace(tab.id);
                                    onNavigate?.();
                                  }}
                                  title={tab.subtitle ? `${tab.label} · ${tab.subtitle}` : tab.label}
                                  type="button"
                                >
                                  <span>{tab.label}</span>
                                  {tab.subtitle ? <small>{tab.subtitle}</small> : null}
                                </button>
                                <button
                                  aria-label={`Fechar ${tab.label}`}
                                  className="nav-sublink__close"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    closeWorkspace(tab.id);
                                  }}
                                  type="button"
                                >
                                  ×
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
