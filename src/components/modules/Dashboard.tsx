import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { searchRead, searchCount, readGroup, getSum } from '../../services/odoo';
import {
  TrendingUp, ShoppingCart, Package,
  IndianRupee, Users, RefreshCw, ArrowUpRight,
  Clock, CheckCircle2, AlertCircle, Activity,
  Zap, CreditCard, FileText, BarChart2
} from 'lucide-react';
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';

const fmt = (raw: unknown) => {
  const n = Number(raw) || 0;
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(1)}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`;
  if (n >= 1e3) return `₹${(n / 1e3).toFixed(1)}K`;
  return `₹${n.toFixed(0)}`;
};

interface KpiProps {
  title: string;
  value: string;
  sub: string;
  icon: React.ElementType;
  gradient: string;
  isDark: boolean;
}

function KpiCard({ title, value, sub, icon: Icon, gradient, isDark }: KpiProps) {
  return (
    <div className="card p-5 flex items-start justify-between hover:shadow-xl transition-all duration-300">
      <div>
        <p className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>{title}</p>
        <p className={`text-2xl font-black mt-1.5 ${isDark ? 'text-white' : 'text-gray-900'}`}>{value}</p>
        <p className={`text-xs mt-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>{sub}</p>
      </div>
      <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[var(--glass-soft)] border border-[var(--glass-line)] opacity-80" data-tone={gradient ? 'quiet' : ''}>
        <Icon size={18} strokeWidth={1.6} />
      </div>
    </div>
  );
}

const MONTH_LABELS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const PIE_COLORS = ['#e8d47a','#3d5af1','#06b6d4','#10b981','#f59e0b'];

const STATE_MAP: Record<string, { label: string; cls: string }> = {
  draft:      { label: 'Draft',     cls: 'badge-gray' },
  sent:       { label: 'Sent',      cls: 'badge-violet' },
  sale:       { label: 'Confirmed', cls: 'badge-green' },
  done:       { label: 'Done',      cls: 'badge-green' },
  cancel:     { label: 'Cancelled', cls: 'badge-red' },
};

export default function Dashboard() {
  const { isDark } = useTheme();
  const { user } = useAuth();
  // App routes are nested under /:workspace — prefix quick-action links so they resolve.
  const { workspace } = useParams();
  const ws = workspace || user?.db || 'robifel';

  const [kpis, setKpis] = useState({ sales: 0, purchase: 0, invoices: 0, products: 0, revenue: 0, receivable: 0 });
  const [attendanceStats, setAttendanceStats] = useState({ present: 0, absent: 0 });
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [monthlyData, setMonthlyData] = useState<{ month: string; revenue: number; orders: number }[]>([]);
  const [categoryData, setCategoryData] = useState<{ name: string; value: number; color: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<'week' | 'month' | 'year'>('month');

  const gridColor = isDark ? '#2a3250' : '#e5e7eb';
  const textColor = isDark ? '#5a6a8a' : '#9ca3af';

  useEffect(() => {
    loadAll();
  }, [period]); // eslint-disable-line react-hooks/exhaustive-deps

  // Inclusive start date (YYYY-MM-DD) for the selected period.
  function periodStart(): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    if (period === 'week') {
      const d = new Date(now); d.setDate(d.getDate() - 6);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
    if (period === 'year') return `${now.getFullYear()}-01-01`;
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`; // month
  }

  async function loadAll() {
    setLoading(true);
    try {
      await Promise.all([loadKpis(), loadRecentOrders(), loadCharts(), loadAttendanceStats()]);
    } finally {
      setLoading(false);
    }
  }

  async function loadAttendanceStats() {
    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    try {
      const [present, absent] = await Promise.all([
        searchCount('robifel.attendance.day', [['date', '=', todayStr], ['status', '=', 'present']]),
        searchCount('robifel.attendance.day', [['date', '=', todayStr], ['status', '=', 'absent']]),
      ]);
      setAttendanceStats({ present: present || 0, absent: absent || 0 });
    } catch {
      setAttendanceStats({ present: 0, absent: 0 });
    }
  }

  async function loadKpis() {
    const start = periodStart();

    const [sales, purchase, invoices, products, revenue, receivable] = await Promise.allSettled([
      searchCount('sale.order', [['state', 'in', ['sale', 'done']]]),
      searchCount('purchase.order', [['state', 'in', ['purchase', 'done']]]),
      searchCount('account.move', [['move_type', '=', 'out_invoice'], ['state', '=', 'posted']]),
      searchCount('product.template', [['active', '=', true]]),
      getSum('sale.order', [['state', 'in', ['sale', 'done']], ['date_order', '>=', start]], 'amount_total'),
      getSum('account.move', [['move_type', '=', 'out_invoice'], ['payment_state', 'not in', ['paid', 'in_payment']], ['state', '=', 'posted']], 'amount_residual'),
    ]);

    setKpis({
      sales:      sales.status === 'fulfilled' ? sales.value : 0,
      purchase:   purchase.status === 'fulfilled' ? purchase.value : 0,
      invoices:   invoices.status === 'fulfilled' ? invoices.value : 0,
      products:   products.status === 'fulfilled' ? products.value : 0,
      revenue:    revenue.status === 'fulfilled' ? revenue.value : 0,
      receivable: receivable.status === 'fulfilled' ? receivable.value : 0,
    });
  }

  async function loadRecentOrders() {
    try {
      const orders = await searchRead<any>('sale.order', {
        domain: [],
        fields: ['name', 'partner_id', 'amount_total', 'state', 'date_order'],
        limit: 8,
        order: 'date_order desc',
      });
      setRecentOrders(Array.isArray(orders) ? orders : []);
    } catch {
      setRecentOrders([]);
    }
  }

  async function loadCharts() {
    const start = periodStart();
    // Week/month → daily buckets; year → monthly buckets.
    const gran: 'day' | 'month' = period === 'year' ? 'month' : 'day';

    // ── Revenue chart (independent of the category query below) ──────────────
    try {
      const rows = await readGroup<any>('sale.order', {
        domain: [['state', 'in', ['sale', 'done']], ['date_order', '>=', start]],
        fields: ['amount_total:sum'],
        groupby: [`date_order:${gran}`],
        orderby: `date_order:${gran} asc`,
      });

      const chartData = (rows || []).map((row: any) => {
        const raw = row[`date_order:${gran}`] || '';
        let label = String(raw).slice(0, 6);
        if (gran === 'month') {
          const idx = MONTH_LABELS.findIndex(m => String(raw).toLowerCase().includes(m.toLowerCase()));
          label = idx >= 0 ? MONTH_LABELS[idx] : String(raw).slice(0, 3);
        } else {
          // "DD Mon YYYY" → "DD Mon"
          const parts = String(raw).split(' ');
          label = parts.length >= 2 ? `${parts[0]} ${parts[1]}` : String(raw).slice(0, 6);
        }
        return {
          month: label,
          revenue: Math.round(row.amount_total || 0),
          orders: row.__count || 0,
        };
      });
      setMonthlyData(chartData);
    } catch {
      setMonthlyData([]);
    }

    // ── Product categories (separate so a failure here can't blank the chart) ─
    try {
      const catGroup = await readGroup<any>('product.template', {
        domain: [['active', '=', true]],
        fields: ['categ_id'],
        groupby: ['categ_id'],
      });
      const sorted = (catGroup || []).slice().sort((a: any, b: any) => (b.__count || 0) - (a.__count || 0)).slice(0, 5);
      const total = sorted.reduce((s: number, r: any) => s + (r.__count || 0), 0) || 1;
      setCategoryData(
        sorted.map((r: any, i: number) => ({
          name: Array.isArray(r.categ_id) ? r.categ_id[1] : (r.categ_id || 'Other'),
          value: Math.round(((r.__count || 0) / total) * 100),
          color: PIE_COLORS[i % PIE_COLORS.length],
        }))
      );
    } catch {
      setCategoryData([]);
    }
  }

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    return (
      <div className={`rounded-xl border px-3 py-2.5 shadow-2xl text-xs ${isDark ? 'bg-[#1e2440] border-[#2a3250] text-white' : 'bg-white border-gray-200 text-gray-900'}`}>
        <p className="font-bold mb-1">{label}</p>
        {payload.map((p: any) => (
          <p key={p.name} style={{ color: p.color }}>
            {p.name}: {p.name === 'Revenue' ? fmt(p.value) : p.value}
          </p>
        ))}
      </div>
    );
  };

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className={`text-2xl font-black ${isDark ? 'text-white' : 'text-gray-900'}`}>
            {new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
          </h1>
          <p className={`text-sm mt-1 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-500'}`}>
            Sales, orders and stock across your accounts
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className={`flex rounded-xl border p-1 ${isDark ? 'border-[#2a3250] bg-[#1e2440]' : 'border-gray-200 bg-gray-50'}`}>
            {(['week', 'month', 'year'] as const).map(p => (
              <button key={p} onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all ${period === p ? 'bg-[#e8d47a] text-white shadow-md' : isDark ? 'text-[#6a7a9a] hover:text-white' : 'text-gray-500 hover:text-gray-900'}`}>
                {p}
              </button>
            ))}
          </div>
          <button onClick={loadAll} disabled={loading}
            className="btn-secondary text-xs px-3 py-2">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard title={`Revenue This ${period === 'week' ? 'Week' : period === 'year' ? 'Year' : 'Month'}`} value={loading ? '...' : fmt(kpis.revenue)}
          sub="Confirmed sales" icon={IndianRupee}
          gradient="bg-[#e8d47a]" isDark={isDark} />
        <KpiCard title="Sales Orders" value={loading ? '...' : kpis.sales.toString()}
          sub="Confirmed & done" icon={ShoppingCart}
          gradient="bg-[#24968c]" isDark={isDark} />
        <KpiCard title="Products" value={loading ? '...' : kpis.products.toString()}
          sub="Active in catalog" icon={Package}
          gradient="bg-gradient-to-br from-[#10b981] to-[#059669]" isDark={isDark} />
        <KpiCard title="Receivables" value={loading ? '...' : fmt(kpis.receivable)}
          sub="Outstanding invoices" icon={CreditCard}
          gradient="bg-gradient-to-br from-[#f59e0b] to-[#ef4444]" isDark={isDark} />
      </div>

      {/* Attendance Today */}
      {(attendanceStats.present > 0 || attendanceStats.absent > 0) && (
        <div className="grid grid-cols-2 gap-4">
          <KpiCard title="Present Today" value={loading ? '...' : attendanceStats.present.toString()}
            sub="Employees checked in" icon={Users}
            gradient="bg-gradient-to-br from-emerald-500 to-teal-600" isDark={isDark} />
          <KpiCard title="Absent Today" value={loading ? '...' : attendanceStats.absent.toString()}
            sub="Marked absent today" icon={Users}
            gradient="bg-gradient-to-br from-rose-500 to-pink-600" isDark={isDark} />
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Revenue Area Chart */}
        <div className="card p-5 xl:col-span-2">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className={`font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>Revenue Overview</h3>
              <p className={`text-xs mt-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>{period === 'week' ? 'Daily sales revenue — last 7 days' : period === 'year' ? 'Monthly sales revenue — current year' : 'Daily sales revenue — current month'}</p>
            </div>
            <div className="flex gap-4 text-xs">
              <span className="flex items-center gap-1.5"><span className="w-3 h-1 rounded-full bg-[#e8d47a]" /><span className={isDark ? 'text-[#6a7a9a]' : 'text-gray-400'}>Revenue</span></span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-1 rounded-full bg-[#06b6d4]" /><span className={isDark ? 'text-[#6a7a9a]' : 'text-gray-400'}>Orders</span></span>
            </div>
          </div>
          {monthlyData.length === 0 && !loading ? (
            <div className="h-[220px] flex flex-col items-center justify-center gap-2">
              <BarChart2 size={36} className="text-[#2a3250]" />
              <p className={`text-sm ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>No sales data yet for this year</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={monthlyData}>
                <defs>
                  <linearGradient id="colRev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#e8d47a" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#e8d47a" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="colOrd" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: textColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: textColor }} axisLine={false} tickLine={false} tickFormatter={v => fmt(v)} />
                <Tooltip content={<CustomTooltip />} />
                <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#e8d47a" strokeWidth={2.5} fill="url(#colRev)" dot={false} />
                <Area type="monotone" dataKey="orders" name="Orders" stroke="#06b6d4" strokeWidth={2.5} fill="url(#colOrd)" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Category Donut */}
        <div className="card p-5">
          <div className="mb-4">
            <h3 className={`font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>Products by Category</h3>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>Top 5 categories</p>
          </div>
          {categoryData.length === 0 ? (
            <div className="h-[160px] flex items-center justify-center">
              <p className={`text-xs ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>No data</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={160}>
              <PieChart>
                <Pie data={categoryData} cx="50%" cy="50%" innerRadius={45} outerRadius={70} dataKey="value" paddingAngle={3}>
                  {categoryData.map((_, i) => <Cell key={i} fill={categoryData[i].color} />)}
                </Pie>
                <Tooltip formatter={(v) => `${v}%`}
                  contentStyle={{ background: isDark ? '#1e2440' : '#fff', border: isDark ? '1px solid #2a3250' : '1px solid #e5e7eb', borderRadius: 12, fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
          <div className="space-y-2 mt-2">
            {categoryData.map(cat => (
              <div key={cat.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: cat.color }} />
                  <span className={`truncate max-w-[130px] ${isDark ? 'text-[#8897b5]' : 'text-gray-600'}`}>{cat.name}</span>
                </span>
                <span className={`font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>{cat.value}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Recent Orders */}
        <div className="card xl:col-span-2 overflow-hidden">
          <div className={`flex items-center justify-between px-5 py-4 border-b ${isDark ? 'border-[#2a3250]' : 'border-gray-100'}`}>
            <div>
              <h3 className={`font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>Recent Orders</h3>
              <p className={`text-xs mt-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>Latest sales activity from Odoo</p>
            </div>
            <button onClick={loadRecentOrders} className="btn-secondary text-xs px-3 py-1.5">Refresh</button>
          </div>
          <div className="overflow-x-auto">
            {recentOrders.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 gap-2">
                <ShoppingCart size={32} className="text-[#2a3250]" />
                <p className={`text-sm ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>
                  {loading ? 'Loading orders...' : 'No orders found'}
                </p>
              </div>
            ) : (
              <table className="data-table w-full">
                <thead>
                  <tr>
                    <th>Order #</th>
                    <th>Customer</th>
                    <th className="text-right">Amount</th>
                    <th className="text-center">Status</th>
                    <th className="text-right">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map(order => (
                    <tr key={order.id}>
                      <td className="font-semibold text-[#e8d47a] font-mono text-xs">{order.name}</td>
                      <td className={`font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>
                        {Array.isArray(order.partner_id) ? order.partner_id[1] : order.partner_id || '—'}
                      </td>
                      <td className={`text-right font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>
                        ₹{(order.amount_total || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </td>
                      <td className="text-center">
                        <span className={STATE_MAP[order.state]?.cls || 'badge-gray'}>
                          {STATE_MAP[order.state]?.label || order.state}
                        </span>
                      </td>
                      <td className={`text-right text-xs ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>
                        {order.date_order ? new Date(order.date_order).toLocaleDateString('en-IN') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Quick stats + actions */}
        <div className="space-y-4">
          <div className="card p-4">
            <h3 className={`font-bold text-sm mb-3 ${isDark ? 'text-white' : 'text-gray-900'}`}>Quick Stats</h3>
            <div className="space-y-3">
              {[
                { label: 'Open Purchases', value: loading ? '...' : kpis.purchase.toString(), icon: Package, color: 'text-[#e8d47a]' },
                { label: 'Posted Invoices', value: loading ? '...' : kpis.invoices.toString(), icon: FileText, color: 'text-green-400' },
                { label: 'Total Products', value: loading ? '...' : kpis.products.toString(), icon: Package, color: 'text-blue-400' },
              ].map(s => (
                <div key={s.label} className={`flex items-center justify-between py-2 border-b last:border-0 ${isDark ? 'border-[#2a3250]' : 'border-gray-100'}`}>
                  <div className="flex items-center gap-2">
                    <s.icon size={14} className={s.color} />
                    <span className={`text-xs ${isDark ? 'text-[#8897b5]' : 'text-gray-600'}`}>{s.label}</span>
                  </div>
                  <span className={`text-sm font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>{s.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card p-4">
            <h3 className={`font-bold text-sm mb-3 ${isDark ? 'text-white' : 'text-gray-900'}`}>Quick Actions</h3>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'New Order', icon: ShoppingCart, color: '#e8d47a', path: '/sales/orders' },
                { label: 'FBF Report', icon: Zap, color: '#06b6d4', path: '/flipkart/fbf' },
                { label: 'New Invoice', icon: FileText, color: '#f59e0b', path: '/accounting/invoices' },
                { label: 'Dead Stock', icon: TrendingUp, color: '#10b981', path: '/flipkart/deadstock' },
              ].map(a => (
                <Link key={a.label} to={`/${ws}${a.path}`}
                  className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border text-xs font-medium transition-all hover:scale-[1.02] ${isDark ? 'border-[#2a3250] hover:border-[#e8d47a]/50 hover:bg-[#e8d47a]/5 text-gray-300' : 'border-gray-200 hover:border-violet-300 hover:bg-violet-50 text-gray-600'}`}>
                  <a.icon size={18} style={{ color: a.color }} />
                  {a.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
