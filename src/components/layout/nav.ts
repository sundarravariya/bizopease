import { useEffect, useMemo, useState, type ElementType } from 'react';
import { Flag,
  LayoutDashboard, ScanLine, ShieldCheck, RefreshCcw, Printer, PackageSearch, Layers, AlertTriangle, Activity, TrendingUp,
  TrendingDown, Upload, Settings2, CreditCard, Receipt, PlusCircle, BookOpen, Building2, UserCheck, Truck, BarChart2, DollarSign,
  RotateCcw, ShoppingCart, Package, ClipboardList, FileText, Warehouse, Contact2, Users, ListChecks, CalendarDays,
  Briefcase, Wrench, Settings, Brain, PieChart, GitPullRequest, Tag, Sparkles, Store, ShoppingBag,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { searchRead } from '../../services/odoo';

// One navigation for the whole app: desktop top bar, phone "More" drawer and search all read it.
// Screens that exist twice (Flipkart workspace vs native Business OS workspace) are one entry: `alt` is used
// when the workspace has the native module instead of flipkart_os, so every workspace sees one version.

type Mod = string | string[];
export interface NavLeaf { id: string; label: string; icon: ElementType; path: string; module?: Mod; alt?: { path: string; module: Mod }; hint?: string }
export interface NavSection { label?: string; items: NavLeaf[] }
export interface NavArea { id: string; label: string; icon: ElementType; path?: string; sections: NavSection[] }

const FK = 'flipkart_os';
const MONEY_NATIVE = 'biz_money';
const OS_NATIVE = 'biz_os';

export const AREAS: NavArea[] = [
  { id: 'home', label: 'Today', icon: LayoutDashboard, path: '/dashboard', sections: [] },
  {
    id: 'catalog', label: 'Catalog', icon: Package, sections: [
      { items: [
        { id: 'catalog', label: 'Products', icon: Layers, path: '/catalog', module: FK, hint: 'Every product, and where it is listed' },
        { id: 'new-listing', label: 'New listing', icon: PlusCircle, path: '/catalog/new', module: FK, hint: 'From your photos, or from an Amazon or Flipkart link' },
        { id: 'listing-defaults', label: 'Fixed listing details', icon: Settings2, path: '/catalog/defaults', module: FK, hint: 'Shipping, package, tax and maker details, once per account' },
      ] },
    ],
  },
  {
    id: 'flipkart', label: 'Flipkart', icon: Store, sections: [
      { label: 'Every day', items: [
        { id: 'scan', label: 'Scan & See', icon: ScanLine, path: '/flipkart/scan', module: FK, hint: 'Scan an AWB to see what to pack' },
        { id: 'claims', label: 'SPF claims', icon: ShieldCheck, path: '/flipkart/claims', module: FK },
        { id: 'returns', label: 'Returns', icon: RefreshCcw, path: '/flipkart/returns', module: FK },
        { id: 'follow-ups', label: 'Follow-ups', icon: Flag, path: '/flipkart/follow-ups', module: FK, hint: 'Returns not received and claims without a decision' },
        { id: 'labels', label: 'Shipping labels', icon: Printer, path: '/flipkart/labels', module: FK },
        { id: 'daily-orders', label: 'Daily orders', icon: ClipboardList, path: '/flipkart/scanner', module: FK },
        { id: 'consignments', label: 'Consignments', icon: PackageSearch, path: '/flipkart/consignments', module: FK },
      ] },
      { label: 'Listings and stock', items: [
        { id: 'keywords', label: 'Keyword research', icon: TrendingUp, path: '/flipkart/keywords', module: FK, hint: 'What shoppers search on Flipkart, week by week' },
        { id: 'listings', label: 'Listings', icon: Layers, path: '/flipkart/listings', module: FK },
        { id: 'price-watch', label: 'Price changes', icon: Tag, path: '/flipkart/price-watch', module: FK, hint: 'Prices Flipkart changed and coupons that take your share' },
        { id: 'unmapped', label: 'Unmapped FSNs', icon: AlertTriangle, path: '/flipkart/unmapped-fsns', module: FK },
        { id: 'fbf-stock', label: 'FBF live stock', icon: Activity, path: '/flipkart/fbf-stock', module: FK },
        { id: 'fbf', label: 'FBF replenishment', icon: TrendingUp, path: '/flipkart/fbf', module: FK },
      ] },
      { label: 'Reports and setup', items: [
        { id: 'settlement-tracker', label: 'Settlement tracker', icon: TrendingDown, path: '/flipkart/settlement-tracker', module: FK },
        { id: 'upload', label: 'Upload center', icon: Upload, path: '/flipkart/upload', module: FK, hint: 'Manual Excel imports (Flipkart Sync does this daily)' },
        { id: 'fk-setup', label: 'Setup and master data', icon: Settings2, path: '/flipkart/setup', module: FK },
      ] },
    ],
  },
  {
    id: 'meesho', label: 'Meesho', icon: ShoppingBag, sections: [
      { items: [
        { id: 'meesho-missing', label: 'Missing on Meesho', icon: PlusCircle, path: '/meesho/missing', module: FK, hint: 'Flipkart products to list there' },
        { id: 'meesho-review', label: 'To review', icon: ListChecks, path: '/meesho/review', module: FK, hint: 'Written for Meesho, waiting for your check' },
        { id: 'meesho-ready', label: 'Ready for Meesho', icon: Upload, path: '/meesho/ready', module: FK, hint: 'Approved; Listing Copilot fills these' },
        { id: 'meesho-listed', label: 'On Meesho', icon: Store, path: '/meesho/listed', module: FK },
        { id: 'meesho-rules', label: 'Accounts and rules', icon: Settings2, path: '/meesho/rules', module: FK, hint: 'Prices, titles, brands and maker details' },
      ] },
    ],
  },
  {
    id: 'money', label: 'Money', icon: CreditCard, sections: [
      { label: 'Cash and settlements', items: [
        { id: 'money', label: 'Money manager', icon: CreditCard, path: '/settlements/studio', module: FK, alt: { path: '/biz/money', module: MONEY_NATIVE } },
        { id: 'expenses', label: 'Expenses', icon: Receipt, path: '/settlements/expenses', module: FK, alt: { path: '/biz/expenses', module: MONEY_NATIVE } },
        { id: 'create-entry', label: 'Create entry', icon: PlusCircle, path: '/flipkart/create-entry', module: FK, alt: { path: '/biz/ledger', module: MONEY_NATIVE } },
        { id: 'ledger', label: 'Unified ledger', icon: BookOpen, path: '/flipkart/ledger', module: FK, alt: { path: '/biz/ledger', module: OS_NATIVE } },
        { id: 'vendors-settle', label: 'Bill vendors', icon: Building2, path: '/settlements/vendors', module: FK, alt: { path: '/biz/settlements/vendors', module: MONEY_NATIVE } },
        { id: 'associates', label: 'Money associates', icon: UserCheck, path: '/settlements/associates', module: FK, alt: { path: '/biz/settlements/associates', module: MONEY_NATIVE } },
        { id: 'agents', label: 'Carrying agents', icon: Truck, path: '/settlements/agents', module: FK, alt: { path: '/biz/settlements/agents', module: MONEY_NATIVE } },
      ] },
      { label: 'Sales and stock value', items: [
        { id: 'sales-dash', label: 'Sales dashboard', icon: BarChart2, path: '/flipkart/sales-dashboard', module: FK, alt: { path: '/biz/sales-dashboard', module: OS_NATIVE } },
        { id: 'sales-reports', label: 'Sales reports', icon: PieChart, path: '/flipkart/sales-reports', module: FK },
        { id: 'valuation', label: 'Stock valuation', icon: DollarSign, path: '/flipkart/valuation', module: FK, alt: { path: '/biz/valuation', module: OS_NATIVE } },
        { id: 'deadstock', label: 'Dead stock', icon: AlertTriangle, path: '/flipkart/deadstock', module: FK, alt: { path: '/biz/deadstock', module: OS_NATIVE } },
        { id: 'supplier', label: 'Supplier reorders', icon: RotateCcw, path: '/flipkart/supplier', module: FK, alt: { path: '/biz/supplier', module: OS_NATIVE } },
        { id: 'quick-sale', label: 'Quick sale', icon: ShoppingCart, path: '/flipkart/quick-sale', module: FK, alt: { path: '/biz/quick-sale', module: OS_NATIVE } },
      ] },
      { label: 'Accounting', items: [
        { id: 'invoices', label: 'Customer invoices', icon: Receipt, path: '/accounting/invoices', module: 'account' },
        { id: 'bills', label: 'Vendor bills', icon: CreditCard, path: '/accounting/bills', module: 'account' },
        { id: 'journal', label: 'Journal entries', icon: BookOpen, path: '/accounting/journal', module: 'account' },
        { id: 'reports', label: 'Financial reports', icon: PieChart, path: '/accounting/reports', module: 'account' },
      ] },
    ],
  },
  {
    id: 'stock', label: 'Stock', icon: Warehouse, sections: [
      { label: 'Inventory', items: [
        { id: 'products', label: 'Products', icon: Package, path: '/inventory/products', module: 'stock' },
        { id: 'stock-report', label: 'Stock levels', icon: BarChart2, path: '/inventory/stock', module: 'stock' },
        { id: 'transfers', label: 'Transfers', icon: RefreshCcw, path: '/inventory/transfers', module: 'stock' },
        { id: 'reordering', label: 'Reordering rules', icon: TrendingUp, path: '/inventory/reordering', module: 'stock' },
      ] },
      { label: 'Buying', items: [
        { id: 'po', label: 'Purchase orders', icon: ClipboardList, path: '/purchase/orders', module: 'purchase' },
        { id: 'rfq', label: 'Requests for quote', icon: FileText, path: '/purchase/rfq', module: 'purchase' },
        { id: 'vendors', label: 'Vendors', icon: Building2, path: '/purchase/vendors', module: 'purchase' },
        { id: 'price-list', label: 'Vendor price list', icon: DollarSign, path: '/purchase/price-list', module: 'purchase' },
      ] },
    ],
  },
  {
    id: 'sales', label: 'Sales', icon: ShoppingCart, sections: [
      { label: 'Orders', items: [
        { id: 'sales-orders', label: 'Sales orders', icon: ClipboardList, path: '/sales/orders', module: 'sale_management' },
        { id: 'quotations', label: 'Quotations', icon: FileText, path: '/sales/quotations', module: 'sale_management' },
        { id: 'customers', label: 'Customers', icon: Contact2, path: '/sales/customers', module: 'sale_management' },
      ] },
      { label: 'CRM', items: [
        { id: 'pipeline', label: 'Pipeline', icon: GitPullRequest, path: '/crm/pipeline', module: 'crm' },
        { id: 'leads', label: 'Leads', icon: Users, path: '/crm/leads', module: 'crm' },
      ] },
      { label: 'B2B', items: [
        { id: 'b2b-orders', label: 'B2B orders', icon: ClipboardList, path: '/b2b/orders', module: 'b2b_os' },
        { id: 'b2b-customers', label: 'B2B customers', icon: Users, path: '/b2b/customers', module: 'b2b_os' },
        { id: 'b2b-invoices', label: 'B2B invoices', icon: Receipt, path: '/b2b/invoices', module: 'b2b_os' },
        { id: 'b2b-stock', label: 'Stock availability', icon: Package, path: '/b2b/stock', module: 'b2b_os' },
        { id: 'b2b-ledger', label: 'Partner ledger', icon: BookOpen, path: '/b2b/ledger', module: 'b2b_os' },
      ] },
    ],
  },
  {
    id: 'team', label: 'Team', icon: Briefcase, sections: [
      { items: [
        { id: 'tasks', label: 'Tasks', icon: ListChecks, path: '/tasks', module: [FK, 'biz_tasks'] },
        { id: 'employees', label: 'Employees', icon: UserCheck, path: '/hr/employees', module: 'hr' },
        { id: 'attendance', label: 'Attendance', icon: CalendarDays, path: '/hr/attendance', module: 'robifel_hr' },
        { id: 'kiosk', label: 'Attendance kiosk', icon: ScanLine, path: '/hr/kiosk', module: 'robifel_hr' },
      ] },
    ],
  },
  {
    id: 'settings', label: 'Settings', icon: Settings, sections: [
      { items: [
        { id: 'general', label: 'General', icon: Wrench, path: '/settings/general' },
        { id: 'users', label: 'Users and permissions', icon: ShieldCheck, path: '/settings/users' },
        { id: 'technical', label: 'Technical', icon: Settings, path: '/settings/technical' },
        { id: 'ai-settings', label: 'AI keys and models', icon: Sparkles, path: '/settings/ai', module: FK, hint: 'Google, Groq or another AI, and which one does each job' },
        { id: 'ai', label: 'AI assistant', icon: Brain, path: '/ai' },
        { id: 'profile', label: 'My profile', icon: UserCheck, path: '/settings/profile' },
      ] },
    ],
  },
];

// Staff see the floor: their tasks, attendance and the Flipkart packing screens.
const EMPLOYEE_AREAS: NavArea[] = [
  { id: 'home', label: 'Tasks', icon: ListChecks, path: '/tasks', sections: [] },
  { id: 'flipkart', label: 'Flipkart', icon: Store, sections: [{ items: [
    { id: 'scan', label: 'Scan & See', icon: ScanLine, path: '/flipkart/scan', module: FK },
    { id: 'claims', label: 'SPF claims', icon: ShieldCheck, path: '/flipkart/claims', module: FK },
    { id: 'returns', label: 'Returns', icon: RefreshCcw, path: '/flipkart/returns', module: FK },
    { id: 'consignments', label: 'Consignments', icon: PackageSearch, path: '/flipkart/consignments', module: FK },
    { id: 'daily-orders', label: 'Daily orders', icon: ClipboardList, path: '/flipkart/scanner', module: FK },
  ] }] },
  { id: 'team', label: 'Me', icon: UserCheck, sections: [{ items: [
    { id: 'attendance', label: 'My attendance', icon: CalendarDays, path: '/hr/attendance' },
    { id: 'profile', label: 'My profile', icon: UserCheck, path: '/settings/profile' },
  ] }] },
];

let installedCache: { db: string; mods: Set<string> } | null = null;

/** The one item a page belongs to: the longest address that contains it, so /catalog/new does not also light up /catalog. */
export function hereIn(items: { path: string }[], pathname: string) {
  return items.map(i => i.path).filter(p => pathname === p || pathname.startsWith(p + '/')).sort((a, b) => b.length - a.length)[0];
}

/** The navigation for this user and workspace: module-gated, merged, workspace-prefixed paths. */
export function useNav() {
  const { user } = useAuth();
  const db = user?.db || 'robifel';
  const [installed, setInstalled] = useState<Set<string> | null>(installedCache?.db === db ? installedCache.mods : null);
  useEffect(() => {
    if (!user?.uid || (installedCache && installedCache.db === db)) return;
    searchRead<{ name: string }>('ir.module.module', { domain: [['state', '=', 'installed']], fields: ['name'], limit: 0 })
      .then(m => { const mods = new Set((m || []).map(x => x.name)); installedCache = { db, mods }; setInstalled(mods); })
      .catch(() => setInstalled(null));
  }, [user?.uid, db]);

  return useMemo(() => {
    const has = (mod?: Mod) => !mod || !installed || (Array.isArray(mod) ? mod.some(m => installed.has(m)) : installed.has(mod));
    const prefix = (p: string) => `/${db}${p}`;
    const base = user?.is_admin ? AREAS : EMPLOYEE_AREAS;
    const areas = base.map(a => ({
      ...a,
      path: a.path ? prefix(a.path) : undefined,
      sections: a.sections.map(s => ({
        ...s,
        items: s.items.flatMap(it => {
          if (has(it.module)) return [{ ...it, path: prefix(it.path) }];
          if (it.alt && installed && has(it.alt.module)) return [{ ...it, path: prefix(it.alt.path) }];
          return [];
        }),
      })).filter(s => s.items.length),
    })).filter(a => a.path || a.sections.length);
    const all = areas.flatMap(a => a.sections.flatMap(s => s.items.map(it => ({ ...it, area: a.label }))));
    return { areas, all, prefix };
  }, [installed, db, user?.is_admin]);
}
