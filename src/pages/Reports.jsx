import React, { useState, useEffect, useMemo, useContext } from 'react';
import {
  Download,
  Printer,
  Database,
  ArrowDownRight,
  ArrowUpRight,
  Layers,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Calendar,
  DollarSign,
  Award,
  RefreshCw,
  BarChart3,
  PieChart,
  Activity,
  Users,
  Search,
  ShoppingCart,
  Truck,
  PackageCheck,
  Clock,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarController,
  LineController,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Chart, Bar } from 'react-chartjs-2';
import apiClient from '../api/client';
import { AuthContext } from '../context/AuthContext';
import CreatePurchaseOrderModal from '../components/CreatePurchaseOrderModal';
import * as XLSX from 'xlsx';
import './Reports.css';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarController,
  LineController,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

const ZONE_NAMES = {
  'ZONE-HIGH-VAL': 'Khu Nhặt Hàng Nhanh (Giá Trị Cao)',
  'ZONE-LARGE-APPLIANCE': 'Khu Luân Chuyển Vừa (Cỡ Lớn)',
  'ZONE-ACCESSORIES': 'Khu Mật Độ Cao (Linh Kiện)',
  'ZONE-ESD-TEMP': 'Phòng Chống Tĩnh Điện ESD',
};

const fmtVND = (n) =>
  new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(Number(n) || 0);

const fmtCompactVND = (n) => {
  const val = Number(n) || 0;
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    const num = new Intl.NumberFormat('vi-VN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(abs / 1_000_000_000);
    return `${sign}${num} tỷ ₫`;
  }
  if (abs >= 1_000_000) {
    const num = new Intl.NumberFormat('vi-VN', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(abs / 1_000_000);
    return `${sign}${num} tr ₫`;
  }
  return fmtVND(val);
};

const formatUnit = (u) => {
  if (!u) return 'món';
  const low = String(u).trim().toLowerCase();
  if (low === 'pcs' || low === 'piece' || low === 'pieces' || low === 'unit') return 'Chiếc';
  return u;
};

const formatCreatedBy = (raw) => {
  const val = (raw || '').trim();
  if (!val) return 'Quản trị viên';
  const lower = val.toLowerCase();
  if (lower === 'system') return 'Hệ thống tự động';
  if (lower === 'seed') return 'Dữ liệu khởi tạo';
  if (lower === 'procurement') return 'Bộ phận thu mua';
  if (lower === 'order-saga') return 'Hệ thống đơn hàng';
  return val;
};

const formatMonthShort = (ym) => {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-');
  return `T${m}/${y.slice(-2)}`;
};

const formatMonthLong = (ym) => {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-');
  return `Tháng ${m}/${y}`;
};

const calcDeltaPct = (current, previous) => {
  if (!previous || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
};

const Reports = () => {
  const { hasPermission, user } = useContext(AuthContext);
  const canOrdersRead = hasPermission('orders:read');
  const canProcurementRead = hasPermission('procurement:read');
  const canProcurementCreate = hasPermission('procurement:create');
  const canExport = hasPermission('reports:export');

  // Theme observer so Chart.js updates cleanly on Light/Dark switch
  const [isDark, setIsDark] = useState(
    () => document.documentElement.getAttribute('data-theme') === 'dark',
  );
  useEffect(() => {
    const obs = new MutationObserver(() => {
      setIsDark(document.documentElement.getAttribute('data-theme') === 'dark');
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  const [reportData, setReportData] = useState(null);
  const [productsList, setProductsList] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [locations, setLocations] = useState([]);
  const [orders, setOrders] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Period controls: 'ALL' | 'LAST_6M' | 'LAST_3M' | 'YYYY-MM'
  const [periodMode, setPeriodMode] = useState('ALL');
  const [selectedMonth, setSelectedMonth] = useState('');

  // SKU diagnostic table controls
  const [skuTab, setSkuTab] = useState('TOP'); // 'TOP' | 'SLOW' | 'LOW_STOCK'
  const [topSortBy, setTopSortBy] = useState('REVENUE'); // 'REVENUE' | 'QTY'
  const [abcFilter, setAbcFilter] = useState('ALL'); // 'ALL' | 'A' | 'B' | 'C'
  const [skuSearch, setSkuSearch] = useState('');

  // Shelf capacity filter
  const [shelfStatusFilter, setShelfStatusFilter] = useState('ALL'); // 'ALL' | 'FULL' | 'WARN' | 'FREE'

  // Quick Replenishment PO Modal state
  const [showPOModal, setShowPOModal] = useState(false);
  const [poTargetProduct, setPoTargetProduct] = useState(null);
  const [poTargetQty, setPoTargetQty] = useState(10);
  const [poTargetNotes, setPoTargetNotes] = useState('');

  const fetchAllReportData = async (isManualRefresh = false) => {
    try {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);

      const coreRequests = [
        apiClient.get('/reports/summary'),
        apiClient.get('/inventory/products?limit=1000'),
        apiClient.get('/transactions?limit=100000'),
        apiClient.get('/inventory/locations'),
        canOrdersRead ? apiClient.get('/orders').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
        canProcurementRead
          ? apiClient.get('/procurement/purchase-orders').catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] }),
      ];

      const [summaryRes, prodRes, txRes, locationsRes, ordersRes, poRes] = await Promise.all(coreRequests);

      setReportData(summaryRes.data);
      const pList = prodRes.data?.data || [];
      setProductsList(pList);

      const tList = Array.isArray(txRes.data)
        ? txRes.data
        : txRes.data && Array.isArray(txRes.data.data)
        ? txRes.data.data
        : [];
      setTransactions(tList);

      setLocations(Array.isArray(locationsRes.data) ? locationsRes.data : []);
      setOrders(Array.isArray(ordersRes.data) ? ordersRes.data : ordersRes.data?.data || []);
      setPurchaseOrders(Array.isArray(poRes.data) ? poRes.data : poRes.data?.data || []);
    } catch (error) {
      console.error('Failed to fetch detailed report data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAllReportData(false);
  }, []);

  const productsMap = useMemo(() => {
    const map = {};
    productsList.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [productsList]);

  // All available months with transactions (sorted newest -> oldest)
  const availableMonths = useMemo(() => {
    const set = new Set();
    transactions.forEach((t) => {
      if (t.createdAt) {
        const d = new Date(t.createdAt);
        if (!Number.isNaN(d.getTime())) {
          set.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
        }
      }
    });
    return Array.from(set).sort().reverse();
  }, [transactions]);

  // Helper to get transaction unit price safely
  const getTxUnitPrice = (t) => {
    const txPrice = Number(t.unitPrice);
    if (Number.isFinite(txPrice) && txPrice > 0) return txPrice;
    const p = productsMap[t.productId];
    return p ? parseFloat(p.price) || 0 : 0;
  };

  // Monthly aggregated series (chronological oldest -> newest)
  const monthlySeries = useMemo(() => {
    const map = {};
    transactions.forEach((t) => {
      if (!t.createdAt) return;
      const d = new Date(t.createdAt);
      if (Number.isNaN(d.getTime())) return;
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!map[ym]) {
        map[ym] = {
          ym,
          inboundQty: 0,
          outboundQty: 0,
          inboundValue: 0,
          outboundValue: 0,
          txCount: 0,
        };
      }
      const qty = Math.abs(Number(t.quantity) || 0);
      const val = qty * getTxUnitPrice(t);
      map[ym].txCount += 1;
      if (t.type === 'INBOUND') {
        map[ym].inboundQty += qty;
        map[ym].inboundValue += val;
      } else if (t.type === 'OUTBOUND') {
        map[ym].outboundQty += qty;
        map[ym].outboundValue += val;
      }
    });
    return Object.values(map).sort((a, b) => a.ym.localeCompare(b.ym));
  }, [transactions, productsMap]);

  // Active & Previous comparison month sets based on periodMode
  const { activeMonthSet, prevMonthSet, periodLabel, periodMonthsCount } = useMemo(() => {
    const chrono = [...availableMonths].reverse(); // oldest -> newest
    if (periodMode === 'MONTH' && selectedMonth) {
      const idx = chrono.indexOf(selectedMonth);
      const prevYm = idx > 0 ? chrono[idx - 1] : null;
      return {
        activeMonthSet: new Set([selectedMonth]),
        prevMonthSet: prevYm ? new Set([prevYm]) : new Set(),
        periodLabel: formatMonthLong(selectedMonth),
        periodMonthsCount: 1,
      };
    }
    if (periodMode === 'LAST_6M') {
      const active = chrono.slice(-6);
      const prev = chrono.slice(-12, -6);
      return {
        activeMonthSet: new Set(active),
        prevMonthSet: new Set(prev),
        periodLabel:
          active.length > 1
            ? `6 tháng gần nhất (${formatMonthShort(active[0])} – ${formatMonthShort(active[active.length - 1])})`
            : '6 tháng gần nhất',
        periodMonthsCount: Math.max(1, active.length),
      };
    }
    if (periodMode === 'LAST_3M') {
      const active = chrono.slice(-3);
      const prev = chrono.slice(-6, -3);
      return {
        activeMonthSet: new Set(active),
        prevMonthSet: new Set(prev),
        periodLabel:
          active.length > 1
            ? `3 tháng gần nhất (${formatMonthShort(active[0])} – ${formatMonthShort(active[active.length - 1])})`
            : '3 tháng gần nhất',
        periodMonthsCount: Math.max(1, active.length),
      };
    }
    // ALL
    return {
      activeMonthSet: null,
      prevMonthSet: new Set(),
      periodLabel:
        chrono.length > 1
          ? `Toàn kỳ (${formatMonthShort(chrono[0])} – ${formatMonthShort(chrono[chrono.length - 1])})`
          : 'Toàn bộ lịch sử',
      periodMonthsCount: Math.max(1, chrono.length),
    };
  }, [periodMode, selectedMonth, availableMonths]);

  // Filter transactions for active & comparison periods
  const { filteredTx, prevPeriodTx } = useMemo(() => {
    if (!activeMonthSet) {
      return { filteredTx: transactions, prevPeriodTx: [] };
    }
    const curr = [];
    const prev = [];
    transactions.forEach((t) => {
      if (!t.createdAt) return;
      const d = new Date(t.createdAt);
      if (Number.isNaN(d.getTime())) return;
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (activeMonthSet.has(ym)) curr.push(t);
      else if (prevMonthSet.has(ym)) prev.push(t);
    });
    return { filteredTx: curr, prevPeriodTx: prev };
  }, [transactions, activeMonthSet, prevMonthSet]);

  // Compute Core Period KPIs
  const periodMetrics = useMemo(() => {
    const summarize = (list) => {
      let inboundQty = 0;
      let outboundQty = 0;
      let inboundValue = 0;
      let outboundRevenue = 0;
      let inboundCount = 0;
      let outboundCount = 0;
      let transferCount = 0;
      let adjustmentCount = 0;

      list.forEach((t) => {
        const qty = Math.abs(Number(t.quantity) || 0);
        const val = qty * getTxUnitPrice(t);
        if (t.type === 'INBOUND') {
          inboundQty += qty;
          inboundValue += val;
          inboundCount += 1;
        } else if (t.type === 'OUTBOUND') {
          outboundQty += qty;
          outboundRevenue += val;
          outboundCount += 1;
        } else if (t.type === 'TRANSFER') {
          transferCount += 1;
        } else if (t.type === 'ADJUSTMENT') {
          adjustmentCount += 1;
        }
      });

      return {
        inboundQty,
        outboundQty,
        inboundValue,
        outboundRevenue,
        inboundCount,
        outboundCount,
        transferCount,
        adjustmentCount,
        totalTx: list.length,
      };
    };

    const curr = summarize(filteredTx);
    const prev = prevPeriodTx.length > 0 ? summarize(prevPeriodTx) : null;

    const totalStockQty = reportData?.totalStockQuantity || 0;
    const totalStockValue = reportData?.totalInventoryValue || 0;

    // Turnover rate (Outbound Value / Current Inventory Value) & Estimated Days on Hand (DOH)
    const turnoverRate = totalStockValue > 0 ? curr.outboundRevenue / totalStockValue : 0;
    const periodDays = periodMonthsCount * 30;
    const dailyOutboundQty = curr.outboundQty / Math.max(1, periodDays);
    const daysOnHand = dailyOutboundQty > 0 ? Math.round(totalStockQty / dailyOutboundQty) : null;
    const netFlowQty = curr.inboundQty - curr.outboundQty;
    const outInRatio = curr.inboundQty > 0 ? Math.round((curr.outboundQty / curr.inboundQty) * 100) : null;

    return {
      ...curr,
      outboundDelta: prev ? calcDeltaPct(curr.outboundRevenue, prev.outboundRevenue) : null,
      inboundDelta: prev ? calcDeltaPct(curr.inboundValue, prev.inboundValue) : null,
      avgMonthlyOutbound: curr.outboundRevenue / periodMonthsCount,
      avgMonthlyInbound: curr.inboundValue / periodMonthsCount,
      turnoverRate,
      daysOnHand,
      netFlowQty,
      outInRatio,
    };
  }, [filteredTx, prevPeriodTx, reportData, periodMonthsCount, productsMap]);

  // ABC Analysis (Pareto 80/20) + SKU Performance
  const abcAnalysis = useMemo(() => {
    const outMap = {};
    filteredTx.forEach((t) => {
      if (t.type === 'OUTBOUND' && t.productId) {
        const qty = Math.abs(Number(t.quantity) || 0);
        const rev = qty * getTxUnitPrice(t);
        if (!outMap[t.productId]) {
          outMap[t.productId] = { qty: 0, revenue: 0, count: 0 };
        }
        outMap[t.productId].qty += qty;
        outMap[t.productId].revenue += rev;
        outMap[t.productId].count += 1;
      }
    });

    const enriched = productsList.map((p) => {
      const meta = outMap[p.id] || { qty: 0, revenue: 0, count: 0 };
      const unitPrice = parseFloat(p.price) || 0;
      const stockQty = Number(p.quantity) || 0;
      return {
        ...p,
        unitPrice,
        stockQty,
        stockValue: stockQty * unitPrice,
        outboundQty: meta.qty,
        outboundRevenue: meta.revenue,
        txCount: meta.count,
      };
    });

    const sortedByRev = [...enriched].sort((a, b) => b.outboundRevenue - a.outboundRevenue);
    const totalRevenue = sortedByRev.reduce((s, p) => s + p.outboundRevenue, 0);

    let cumulative = 0;
    const withAbc = sortedByRev.map((p) => {
      const sharePct = totalRevenue > 0 ? (p.outboundRevenue / totalRevenue) * 100 : 0;
      const prevCumPct = totalRevenue > 0 ? (cumulative / totalRevenue) * 100 : 100;
      cumulative += p.outboundRevenue;
      const cumPct = totalRevenue > 0 ? (cumulative / totalRevenue) * 100 : 0;

      let abcClass = 'C';
      if (p.outboundRevenue > 0) {
        if (prevCumPct < 80) abcClass = 'A';
        else if (prevCumPct < 95) abcClass = 'B';
        else abcClass = 'C';
      }

      return {
        ...p,
        sharePct,
        cumPct,
        abcClass,
      };
    });

    const summary = {
      A: { count: 0, revenue: 0, share: 0 },
      B: { count: 0, revenue: 0, share: 0 },
      C: { count: 0, revenue: 0, share: 0 },
    };

    withAbc.forEach((p) => {
      summary[p.abcClass].count += 1;
      summary[p.abcClass].revenue += p.outboundRevenue;
    });

    ['A', 'B', 'C'].forEach((cls) => {
      summary[cls].share = totalRevenue > 0 ? (summary[cls].revenue / totalRevenue) * 100 : 0;
    });

    // Slow-moving / Dead Stock: products holding inventory with 0 outbound, ABC Class C, or velocity <= 25% of average
    const activeItems = withAbc.filter((p) => p.outboundQty > 0);
    const avgOutboundQty =
      activeItems.length > 0
        ? activeItems.reduce((s, p) => s + p.outboundQty, 0) / activeItems.length
        : 0;
    const slowThreshold = Math.max(1, Math.floor(avgOutboundQty * 0.25));

    const slowMovingItems = withAbc
      .filter((p) => p.stockQty > 0 && (p.outboundQty === 0 || p.abcClass === 'C' || p.outboundQty <= slowThreshold))
      .sort((a, b) => {
        if (a.outboundQty === 0 && b.outboundQty > 0) return -1;
        if (b.outboundQty === 0 && a.outboundQty > 0) return 1;
        return b.stockValue - a.stockValue;
      });

    const slowTotalValue = slowMovingItems.reduce((s, p) => s + p.stockValue, 0);

    return {
      allSkus: withAbc,
      totalRevenue,
      summary,
      paretoTop: withAbc.filter((p) => p.outboundRevenue > 0).slice(0, 12),
      slowMovingItems,
      slowTotalValue,
      slowThreshold,
    };
  }, [productsList, filteredTx, productsMap]);

  // Category Breakdown: Inventory Value vs Outbound Revenue
  const categoryComparison = useMemo(() => {
    const map = {};
    abcAnalysis.allSkus.forEach((p) => {
      const cat = p.category || 'Khác';
      if (!map[cat]) {
        map[cat] = { category: cat, stockValue: 0, outboundRevenue: 0, skuCount: 0 };
      }
      map[cat].stockValue += p.stockValue;
      map[cat].outboundRevenue += p.outboundRevenue;
      map[cat].skuCount += 1;
    });
    return Object.values(map)
      .sort((a, b) => Math.max(b.outboundRevenue, b.stockValue) - Math.max(a.outboundRevenue, a.stockValue))
      .slice(0, 8);
  }, [abcAnalysis.allSkus]);

  // Zone & Rack Capacity Analytics
  const rackAnalytics = useMemo(() => {
    const getZone = (zoneType, prefixes) => {
      const locs = locations.filter(
        (l) => l.zone === zoneType || prefixes.some((pf) => String(l.code || '').startsWith(pf)),
      );
      const used = locs.reduce((s, l) => s + (l.items?.reduce((acc, it) => acc + (it.quantity || 0), 0) || 0), 0);
      const max = locs.reduce((s, l) => s + (l.maxCapacity || 60), 0);
      const rate = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
      return { count: locs.length, used, max, rate };
    };

    const zoneA = getZone('ZONE-HIGH-VAL', ['A']);
    const zoneB = getZone('ZONE-LARGE-APPLIANCE', ['B']);
    const zoneCD = getZone('ZONE-ACCESSORIES', ['C', 'D']);

    const totalUsed = zoneA.used + zoneB.used + zoneCD.used;
    const totalMax = zoneA.max + zoneB.max + zoneCD.max;
    const overallFillRate = totalMax > 0 ? Math.min(100, Math.round((totalUsed / totalMax) * 100)) : 0;
    const unallocated = Math.max(0, (reportData?.totalStockQuantity || 0) - totalUsed);

    const enrichedLocs = locations.map((loc) => {
      const currentQty = loc.items?.reduce((s, it) => s + (it.quantity || 0), 0) || 0;
      const maxCap = loc.maxCapacity || 60;
      const rate = maxCap > 0 ? Math.round((currentQty / maxCap) * 100) : 0;
      const status = rate >= 90 ? 'FULL' : rate >= 50 ? 'WARN' : 'FREE';
      return { ...loc, currentQty, maxCap, rate, status };
    });

    const fullCount = enrichedLocs.filter((l) => l.status === 'FULL').length;
    const warnCount = enrichedLocs.filter((l) => l.status === 'WARN').length;
    const freeCount = enrichedLocs.filter((l) => l.status === 'FREE').length;

    return {
      zoneA,
      zoneB,
      zoneCD,
      totalUsed,
      totalMax,
      overallFillRate,
      unallocated,
      enrichedLocs,
      fullCount,
      warnCount,
      freeCount,
    };
  }, [locations, reportData]);

  // Operational Flow (Orders Cửa 02 & Purchase Orders Cửa 01)
  const opsMetrics = useMemo(() => {
    const ordTotal = orders.length;
    const ordDispatched = orders.filter((o) => o.status === 'DISPATCHED');
    const ordReady = orders.filter((o) => ['ALLOCATED', 'PICKING', 'PACKED', 'PENDING'].includes(o.status));
    const ordIssue = orders.filter((o) => ['OUT_OF_STOCK', 'CANCELLED'].includes(o.status));
    const ordDispatchedVal = ordDispatched.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
    const ordFulfillRate = ordTotal > 0 ? Math.round((ordDispatched.length / ordTotal) * 100) : 0;

    const poTotal = purchaseOrders.length;
    const poReceived = purchaseOrders.filter((p) => p.status === 'RECEIVED');
    const poInProgress = purchaseOrders.filter((p) => ['APPROVED', 'ORDERED'].includes(p.status));
    const poOther = purchaseOrders.filter((p) => ['DRAFT', 'CANCELLED'].includes(p.status));
    const poReceivedVal = poReceived.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
    const poReceiveRate = poTotal > 0 ? Math.round((poReceived.length / poTotal) * 100) : 0;

    return {
      ordTotal,
      ordDispatched: ordDispatched.length,
      ordReady: ordReady.length,
      ordIssue: ordIssue.length,
      ordDispatchedVal,
      ordFulfillRate,
      poTotal,
      poReceived: poReceived.length,
      poInProgress: poInProgress.length,
      poOther: poOther.length,
      poReceivedVal,
      poReceiveRate,
    };
  }, [orders, purchaseOrders]);

  // Staff Activity Breakdown
  const staffProductivity = useMemo(() => {
    const map = {};
    filteredTx.forEach((t) => {
      const actor = formatCreatedBy(t.createdBy);
      if (!map[actor]) {
        map[actor] = { name: actor, txCount: 0, inbound: 0, outbound: 0, itemsHandled: 0 };
      }
      const qty = Math.abs(Number(t.quantity) || 0);
      map[actor].txCount += 1;
      map[actor].itemsHandled += qty;
      if (t.type === 'INBOUND') map[actor].inbound += 1;
      if (t.type === 'OUTBOUND') map[actor].outbound += 1;
    });
    const list = Object.values(map).sort((a, b) => b.txCount - a.txCount);
    const maxTx = list[0]?.txCount || 1;
    return { list: list.slice(0, 6), totalActors: list.length, maxTx };
  }, [filteredTx]);

  // Chart Display Slice for Monthly Trend
  const trendChartMonths = useMemo(() => {
    if (periodMode === 'LAST_6M') return monthlySeries.slice(-6);
    if (periodMode === 'LAST_3M') return monthlySeries.slice(-6); // show 6M context for visual trend
    if (periodMode === 'MONTH' && selectedMonth) {
      const idx = monthlySeries.findIndex((m) => m.ym === selectedMonth);
      if (idx >= 0) {
        const start = Math.max(0, idx - 5);
        const end = Math.min(monthlySeries.length, start + 8);
        return monthlySeries.slice(start, end);
      }
    }
    return monthlySeries.slice(-12);
  }, [monthlySeries, periodMode, selectedMonth]);

  // Chart.js theme colors
  const chartTextColor = isDark ? '#e2e8f0' : '#0f172a';
  const chartMutedColor = isDark ? '#94a3b8' : '#475569';
  const chartGridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)';

  // Chart 1: Monthly Combo Bar + Line
  const monthlyComboData = useMemo(() => {
    const labels = trendChartMonths.map((m) => formatMonthShort(m.ym));
    return {
      labels,
      datasets: [
        {
          type: 'bar',
          label: 'Số lượng Nhập kho',
          data: trendChartMonths.map((m) => m.inboundQty),
          backgroundColor: trendChartMonths.map((m) =>
            periodMode === 'MONTH' && m.ym !== selectedMonth
              ? 'rgba(16, 185, 129, 0.28)'
              : 'rgba(16, 185, 129, 0.78)',
          ),
          borderRadius: 6,
          maxBarThickness: 28,
          yAxisID: 'y',
          order: 2,
        },
        {
          type: 'bar',
          label: 'Số lượng Xuất kho',
          data: trendChartMonths.map((m) => m.outboundQty),
          backgroundColor: trendChartMonths.map((m) =>
            periodMode === 'MONTH' && m.ym !== selectedMonth
              ? 'rgba(37, 99, 235, 0.28)'
              : 'rgba(37, 99, 235, 0.85)',
          ),
          borderRadius: 6,
          maxBarThickness: 28,
          yAxisID: 'y',
          order: 2,
        },
        {
          type: 'line',
          label: 'Doanh số Xuất (tỷ VNĐ)',
          data: trendChartMonths.map((m) => Number((m.outboundValue / 1_000_000_000).toFixed(2))),
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.15)',
          borderWidth: 3,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#f59e0b',
          tension: 0.35,
          fill: false,
          yAxisID: 'y1',
          order: 1,
        },
      ],
    };
  }, [trendChartMonths, periodMode, selectedMonth]);

  const monthlyComboOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: chartTextColor, usePointStyle: true, padding: 16, font: { size: 12, weight: '600' } },
        },
        tooltip: {
          backgroundColor: isDark ? '#0f172a' : '#1e293b',
          titleColor: '#f8fafc',
          bodyColor: '#e2e8f0',
          padding: 12,
          cornerRadius: 10,
          callbacks: {
            label: (ctx) => {
              if (ctx.dataset.yAxisID === 'y1') {
                return ` ${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(2).replace('.', ',')} tỷ ₫`;
              }
              return ` ${ctx.dataset.label}: ${Number(ctx.parsed.y || 0).toLocaleString('vi-VN')} món`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: chartMutedColor, font: { size: 11, weight: '600' } },
        },
        y: {
          type: 'linear',
          position: 'left',
          beginAtZero: true,
          grid: { color: chartGridColor },
          ticks: {
            color: chartMutedColor,
            font: { size: 11 },
            callback: (v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v),
          },
          title: { display: true, text: 'Số lượng (món)', color: chartMutedColor, font: { size: 11, weight: '600' } },
        },
        y1: {
          type: 'linear',
          position: 'right',
          beginAtZero: true,
          grid: { drawOnChartArea: false },
          ticks: {
            color: '#d97706',
            font: { size: 11, weight: '600' },
            callback: (v) => `${v} tỷ`,
          },
          title: { display: true, text: 'Doanh số (tỷ ₫)', color: '#d97706', font: { size: 11, weight: '600' } },
        },
      },
    }),
    [chartTextColor, chartMutedColor, chartGridColor, isDark],
  );

  // Chart 2: ABC Pareto Combo Chart
  const paretoChartData = useMemo(() => {
    const items = abcAnalysis.paretoTop;
    return {
      labels: items.map((p) => (p.sku?.length > 14 ? `${p.sku.slice(0, 13)}…` : p.sku || p.name.slice(0, 12))),
      datasets: [
        {
          type: 'bar',
          label: 'Doanh số (tỷ VNĐ)',
          data: items.map((p) => Number((p.outboundRevenue / 1_000_000_000).toFixed(2))),
          backgroundColor: items.map((p) =>
            p.abcClass === 'A'
              ? 'rgba(16, 185, 129, 0.85)'
              : p.abcClass === 'B'
              ? 'rgba(245, 158, 11, 0.85)'
              : 'rgba(100, 116, 139, 0.7)',
          ),
          borderRadius: 6,
          maxBarThickness: 26,
          yAxisID: 'y',
          order: 2,
        },
        {
          type: 'line',
          label: 'Tích lũy Pareto (%)',
          data: items.map((p) => Number(p.cumPct.toFixed(1))),
          borderColor: '#ef4444',
          backgroundColor: 'rgba(239, 68, 68, 0.12)',
          borderWidth: 2.5,
          pointRadius: 3.5,
          pointBackgroundColor: '#ef4444',
          tension: 0.25,
          yAxisID: 'y1',
          order: 1,
        },
      ],
    };
  }, [abcAnalysis.paretoTop]);

  const paretoChartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: chartTextColor, usePointStyle: true, padding: 12, font: { size: 11, weight: '600' } },
        },
        tooltip: {
          backgroundColor: isDark ? '#0f172a' : '#1e293b',
          callbacks: {
            title: (items) => {
              const idx = items[0]?.dataIndex;
              const prod = abcAnalysis.paretoTop[idx];
              return prod ? `[Nhóm ${prod.abcClass}] ${prod.name}` : '';
            },
            label: (ctx) => {
              if (ctx.dataset.yAxisID === 'y1') return ` Tích lũy: ${ctx.parsed.y}%`;
              const prod = abcAnalysis.paretoTop[ctx.dataIndex];
              return ` Doanh số: ${fmtVND(prod?.outboundRevenue || 0)}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: chartMutedColor, font: { size: 10 }, maxRotation: 35, minRotation: 0 },
        },
        y: {
          beginAtZero: true,
          grid: { color: chartGridColor },
          ticks: { color: chartMutedColor, font: { size: 10 }, callback: (v) => `${v} tỷ` },
        },
        y1: {
          position: 'right',
          min: 0,
          max: 100,
          grid: { drawOnChartArea: false },
          ticks: { color: '#ef4444', font: { size: 10, weight: '600' }, callback: (v) => `${v}%` },
        },
      },
    }),
    [chartTextColor, chartMutedColor, chartGridColor, isDark, abcAnalysis.paretoTop],
  );

  // Chart 3: Category Inventory Value vs Outbound Revenue (Horizontal Bar)
  const categoryChartData = useMemo(() => {
    return {
      labels: categoryComparison.map((c) => c.category),
      datasets: [
        {
          label: 'Doanh số xuất trong kỳ (tỷ ₫)',
          data: categoryComparison.map((c) => Number((c.outboundRevenue / 1_000_000_000).toFixed(2))),
          backgroundColor: 'rgba(37, 99, 235, 0.85)',
          borderRadius: 5,
          barThickness: 12,
        },
        {
          label: 'Giá trị tồn kho hiện tại (tỷ ₫)',
          data: categoryComparison.map((c) => Number((c.stockValue / 1_000_000_000).toFixed(2))),
          backgroundColor: 'rgba(139, 92, 246, 0.78)',
          borderRadius: 5,
          barThickness: 12,
        },
      ],
    };
  }, [categoryComparison]);

  const categoryChartOptions = useMemo(
    () => ({
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: chartTextColor, usePointStyle: true, padding: 12, font: { size: 11, weight: '600' } },
        },
        tooltip: {
          backgroundColor: isDark ? '#0f172a' : '#1e293b',
          callbacks: {
            label: (ctx) => {
              const cat = categoryComparison[ctx.dataIndex];
              const raw = ctx.datasetIndex === 0 ? cat?.outboundRevenue : cat?.stockValue;
              return ` ${ctx.dataset.label.replace(' (tỷ ₫)', '')}: ${fmtVND(raw || 0)}`;
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: chartGridColor },
          ticks: { color: chartMutedColor, font: { size: 10 }, callback: (v) => `${v} tỷ` },
        },
        y: {
          grid: { display: false },
          ticks: { color: chartTextColor, font: { size: 11, weight: '600' } },
        },
      },
    }),
    [chartTextColor, chartMutedColor, chartGridColor, isDark, categoryComparison],
  );

  // Filtered rows for SKU Diagnostic Tabs
  const topSkuRows = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return abcAnalysis.allSkus
      .filter((p) => p.outboundQty > 0)
      .filter((p) => abcFilter === 'ALL' || p.abcClass === abcFilter)
      .filter(
        (p) =>
          !q ||
          p.name?.toLowerCase().includes(q) ||
          p.sku?.toLowerCase().includes(q) ||
          p.category?.toLowerCase().includes(q),
      )
      .sort((a, b) =>
        topSortBy === 'QTY' ? b.outboundQty - a.outboundQty : b.outboundRevenue - a.outboundRevenue,
      )
      .slice(0, 15);
  }, [abcAnalysis.allSkus, abcFilter, skuSearch, topSortBy]);

  const slowSkuRows = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return abcAnalysis.slowMovingItems
      .filter(
        (p) =>
          !q ||
          p.name?.toLowerCase().includes(q) ||
          p.sku?.toLowerCase().includes(q) ||
          p.category?.toLowerCase().includes(q),
      )
      .slice(0, 20);
  }, [abcAnalysis.slowMovingItems, skuSearch]);

  const lowStockRows = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return (reportData?.lowStockItems || [])
      .filter(
        (p) =>
          !q ||
          p.name?.toLowerCase().includes(q) ||
          p.sku?.toLowerCase().includes(q) ||
          p.category?.toLowerCase().includes(q),
      )
      .sort((a, b) => (a.quantity || 0) - (b.quantity || 0));
  }, [reportData, skuSearch]);

  const lowStockTotals = useMemo(() => {
    return lowStockRows.reduce(
      (acc, p) => {
        const minVal = p.minStockLevel ?? 20;
        const need = Math.max(0, minVal - (p.quantity || 0));
        const cost = need * (parseFloat(p.price) || 0);
        acc.totalNeed += need;
        acc.totalCost += cost;
        return acc;
      },
      { totalNeed: 0, totalCost: 0 },
    );
  }, [lowStockRows]);

  const filteredShelves = useMemo(() => {
    if (shelfStatusFilter === 'ALL') return rackAnalytics.enrichedLocs;
    return rackAnalytics.enrichedLocs.filter((l) => l.status === shelfStatusFilter);
  }, [rackAnalytics.enrichedLocs, shelfStatusFilter]);

  const handleOpenReplenishPO = (prod) => {
    const minVal = prod.minStockLevel ?? 20;
    const needQty = Math.max(1, minVal - (prod.quantity || 0));
    setPoTargetProduct(prod);
    setPoTargetQty(needQty);
    setPoTargetNotes(`Đặt nhập bổ sung từ Báo cáo tồn kho dưới ngưỡng an toàn — ${prod.name} (${prod.sku})`);
    setShowPOModal(true);
  };

  // 6-Sheet Multi-Tab Excel Export
  const exportMultiSheetExcel = () => {
    const wb = XLSX.utils.book_new();
    const safeTag = periodMode === 'MONTH' && selectedMonth ? selectedMonth : periodMode;

    // Sheet 1: Tong_Quan_KPI
    const s1 = XLSX.utils.json_to_sheet([
      { 'Chỉ Số Báo Cáo': 'Thời gian xuất báo cáo', 'Giá Trị': new Date().toLocaleString('vi-VN') },
      { 'Chỉ Số Báo Cáo': 'Người lập báo cáo', 'Giá Trị': user?.fullname || 'Quản trị viên' },
      { 'Chỉ Số Báo Cáo': 'Kỳ thống kê', 'Giá Trị': periodLabel },
      { 'Chỉ Số Báo Cáo': 'Doanh số xuất kho trong kỳ', 'Giá Trị': fmtVND(periodMetrics.outboundRevenue) },
      { 'Chỉ Số Báo Cáo': 'Tổng lượng xuất kho', 'Giá Trị': `${periodMetrics.outboundQty.toLocaleString('vi-VN')} món` },
      { 'Chỉ Số Báo Cáo': 'Tổng giá trị nhập kho trong kỳ', 'Giá Trị': fmtVND(periodMetrics.inboundValue) },
      { 'Chỉ Số Báo Cáo': 'Tổng lượng nhập kho', 'Giá Trị': `${periodMetrics.inboundQty.toLocaleString('vi-VN')} món` },
      { 'Chỉ Số Báo Cáo': 'Chênh lệch Nhập - Xuất (Net Flow)', 'Giá Trị': `${periodMetrics.netFlowQty >= 0 ? '+' : ''}${periodMetrics.netFlowQty.toLocaleString('vi-VN')} món` },
      { 'Chỉ Số Báo Cáo': 'Tổng giá trị tồn kho hiện tại', 'Giá Trị': fmtVND(reportData?.totalInventoryValue) },
      { 'Chỉ Số Báo Cáo': 'Tổng tồn kho hiện tại', 'Giá Trị': `${(reportData?.totalStockQuantity || 0).toLocaleString('vi-VN')} món / ${reportData?.totalProducts || 0} SKU` },
      { 'Chỉ Số Báo Cáo': 'Vòng quay tồn kho (Turnover)', 'Giá Trị': `${periodMetrics.turnoverRate.toFixed(2)}x` },
      { 'Chỉ Số Báo Cáo': 'Số ngày lưu kho ước tính (DOH)', 'Giá Trị': periodMetrics.daysOnHand === null ? 'Chưa xác định' : periodMetrics.daysOnHand > 365 ? '> 365 ngày' : `${periodMetrics.daysOnHand} ngày` },
      { 'Chỉ Số Báo Cáo': 'Tỷ lệ lấp đầy kệ kho tổng thể', 'Giá Trị': `${rackAnalytics.overallFillRate}% (${rackAnalytics.totalUsed}/${rackAnalytics.totalMax} chỗ)` },
      { 'Chỉ Số Báo Cáo': 'Sản phẩm dưới ngưỡng an toàn', 'Giá Trị': `${reportData?.lowStock || 0} mặt hàng` },
    ]);
    s1['!cols'] = [{ wch: 42 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, s1, 'Tong_Quan_KPI');

    // Sheet 2: Xu_Huong_Theo_Thang
    const s2Rows = monthlySeries.map((m) => ({
      'Tháng': formatMonthLong(m.ym),
      'Lượt Giao Dịch': m.txCount,
      'SL Nhập (món)': m.inboundQty,
      'Giá Trị Nhập (VNĐ)': Math.round(m.inboundValue),
      'SL Xuất (món)': m.outboundQty,
      'Doanh Số Xuất (VNĐ)': Math.round(m.outboundValue),
      'Chênh Lệch Nhập-Xuất': m.inboundQty - m.outboundQty,
    }));
    const s2 = XLSX.utils.json_to_sheet(s2Rows.length ? s2Rows : [{ 'Thông báo': 'Chưa có dữ liệu' }]);
    s2['!cols'] = [{ wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 22 }, { wch: 16 }, { wch: 22 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, s2, 'Xu_Huong_Theo_Thang');

    // Sheet 3: Phan_Tich_ABC
    const s3Rows = abcAnalysis.allSkus.map((p, idx) => ({
      'STT': idx + 1,
      'Nhóm ABC': `Nhóm ${p.abcClass}`,
      'Mã SKU': p.sku,
      'Tên Sản Phẩm': p.name,
      'Danh Mục': p.category || 'Khác',
      'SL Xuất Trong Kỳ': p.outboundQty,
      'Doanh Số Xuất (VNĐ)': Math.round(p.outboundRevenue),
      'Tỷ Trọng DS (%)': `${p.sharePct.toFixed(2)}%`,
      'Tích Lũy Pareto (%)': `${p.cumPct.toFixed(2)}%`,
      'Tồn Hiện Tại': p.stockQty,
    }));
    const s3 = XLSX.utils.json_to_sheet(s3Rows.length ? s3Rows : [{ 'Thông báo': 'Chưa có dữ liệu' }]);
    s3['!cols'] = [{ wch: 6 }, { wch: 12 }, { wch: 20 }, { wch: 42 }, { wch: 22 }, { wch: 16 }, { wch: 22 }, { wch: 15 }, { wch: 18 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, s3, 'Phan_Tich_ABC');

    // Sheet 4: Hang_Ton_Dong
    const s4Rows = abcAnalysis.slowMovingItems.map((p, idx) => ({
      'STT': idx + 1,
      'Mã SKU': p.sku,
      'Tên Sản Phẩm': p.name,
      'Danh Mục': p.category || 'Khác',
      'Tồn Hiện Tại': p.stockQty,
      'SL Xuất Trong Kỳ': p.outboundQty,
      'Vốn Tồn Đọng (VNĐ)': Math.round(p.stockValue),
      'Phân Loại': p.outboundQty === 0 ? 'Không phát sinh xuất' : 'Luân chuyển chậm',
    }));
    const s4 = XLSX.utils.json_to_sheet(s4Rows.length ? s4Rows : [{ 'Thông báo': 'Không có hàng tồn đọng' }]);
    s4['!cols'] = [{ wch: 6 }, { wch: 20 }, { wch: 42 }, { wch: 22 }, { wch: 15 }, { wch: 16 }, { wch: 22 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, s4, 'Hang_Ton_Dong');

    // Sheet 5: Can_Nhap_Bo_Sung
    const s5Rows = lowStockRows.map((p, idx) => {
      const curQty = p.quantity || 0;
      const minVal = p.minStockLevel ?? 20;
      const needVal = Math.max(0, minVal - curQty);
      const unitPrice = parseFloat(p.price) || 0;
      return {
        'STT': idx + 1,
        'Mã SKU': p.sku,
        'Tên Sản Phẩm': p.name,
        'Danh Mục': p.category || 'Điện tử',
        'Tồn Hiện Tại': curQty,
        'Ngưỡng An Toàn': minVal,
        'Cần Nhập Thêm': needVal,
        'Đơn Giá (VNĐ)': Math.round(unitPrice),
        'Chi Phí Dự Kiến (VNĐ)': Math.round(needVal * unitPrice),
      };
    });
    const s5 = XLSX.utils.json_to_sheet(s5Rows.length ? s5Rows : [{ 'Thông báo': 'Tất cả sản phẩm đạt ngưỡng an toàn' }]);
    s5['!cols'] = [{ wch: 6 }, { wch: 20 }, { wch: 42 }, { wch: 22 }, { wch: 15 }, { wch: 16 }, { wch: 15 }, { wch: 18 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, s5, 'Can_Nhap_Bo_Sung');

    // Sheet 6: Suc_Chua_Tang_Kho
    const s6Rows = rackAnalytics.enrichedLocs.map((loc, idx) => ({
      'STT': idx + 1,
      'Mã Tầng': loc.code,
      'Kệ': loc.aisle || loc.rack || '-',
      'Phân Khu': ZONE_NAMES[loc.zone] || loc.zone,
      'Đang Lưu Trữ': loc.currentQty,
      'Sức Chứa Tối Đa': loc.maxCap,
      'Tỷ Lệ Lấp Đầy (%)': `${loc.rate}%`,
      'Trạng Thái': loc.status === 'FULL' ? 'Đầy kệ' : loc.status === 'WARN' ? 'Sắp đầy' : 'Còn trống',
    }));
    const s6 = XLSX.utils.json_to_sheet(s6Rows.length ? s6Rows : [{ 'Thông báo': 'Chưa có dữ liệu tầng kệ' }]);
    s6['!cols'] = [{ wch: 6 }, { wch: 12 }, { wch: 14 }, { wch: 32 }, { wch: 15 }, { wch: 16 }, { wch: 18 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, s6, 'Suc_Chua_Tang_Kho');

    XLSX.writeFile(wb, `Bao_Cao_Hieu_Suat_Kho_${safeTag}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (loading) {
    return (
      <div style={{ padding: '4rem 2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <RefreshCw size={28} style={{ margin: '0 auto 0.75rem', animation: 'spin 1s linear infinite' }} />
        <div>Đang tổng hợp dữ liệu phân tích & hiệu suất kho hàng...</div>
      </div>
    );
  }

  return (
    <div className="rep-page animate-slide-up">
      {/* OFFICIAL PRINT-ONLY HEADER */}
      <div className="rep-print-only" style={{ marginBottom: '1.25rem', borderBottom: '2px solid #0f172a', paddingBottom: '0.85rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1rem', letterSpacing: '0.04em' }}>HỆ THỐNG QUẢN LÝ KHO HÀNG — WMS PRO</div>
            <div style={{ fontSize: '0.82rem', color: '#475569' }}>Báo cáo Phân tích Hiệu suất & Hoạt động Kho hàng</div>
          </div>
          <div style={{ textAlign: 'right', fontSize: '0.82rem', color: '#475569' }}>
            <div>Kỳ thống kê: <strong>{periodLabel}</strong></div>
            <div>Ngày xuất báo cáo: {new Date().toLocaleString('vi-VN')}</div>
          </div>
        </div>
      </div>

      {/* HEADER & EXPORT ACTIONS */}
      <div className="rep-header">
        <div>
          <h1 className="text-title" style={{ margin: 0 }}>Báo Cáo & Phân Tích Hoạt Động Kho</h1>
          <p className="text-subtitle" style={{ fontSize: '0.9rem', marginTop: '0.3rem', marginBottom: 0 }}>
            Đánh giá hiệu suất nhập – xuất, phân loại ABC (Pareto 80/20), vòng quay tồn kho, năng suất nhân sự & sức chứa kệ.
          </p>
        </div>

        <div className="rep-header-actions rep-no-print">
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => fetchAllReportData(true)}
            disabled={refreshing}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', padding: '0.55rem 0.9rem' }}
          >
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
            Làm mới
          </button>

          <button
            type="button"
            className="btn btn-outline"
            onClick={() => window.print()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', padding: '0.55rem 0.95rem' }}
          >
            <Printer size={16} />
            In / Lưu PDF
          </button>

          {canExport && (
            <button
              type="button"
              onClick={exportMultiSheetExcel}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', background: 'var(--success)', padding: '0.55rem 1.05rem' }}
            >
              <Download size={16} />
              Xuất Excel (6 Sheet)
            </button>
          )}
        </div>
      </div>

      {/* SMART PERIOD FILTER BAR */}
      <div className="glass-card rep-period-bar rep-no-print">
        <div className="rep-preset-group">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginRight: '0.25rem', whiteSpace: 'nowrap' }}>
            <Calendar size={16} color="var(--accent-primary)" /> Kỳ phân tích:
          </span>
          <button
            type="button"
            className={`rep-preset-btn ${periodMode === 'ALL' ? 'active' : ''}`}
            onClick={(e) => {
              setPeriodMode('ALL');
              setSelectedMonth('');
              e.currentTarget.blur();
            }}
          >
            Toàn kỳ
          </button>
          <button
            type="button"
            className={`rep-preset-btn ${periodMode === 'LAST_6M' ? 'active' : ''}`}
            onClick={(e) => {
              setPeriodMode('LAST_6M');
              setSelectedMonth('');
              e.currentTarget.blur();
            }}
          >
            6 tháng gần nhất
          </button>
          <button
            type="button"
            className={`rep-preset-btn ${periodMode === 'LAST_3M' ? 'active' : ''}`}
            onClick={(e) => {
              setPeriodMode('LAST_3M');
              setSelectedMonth('');
              e.currentTarget.blur();
            }}
          >
            3 tháng gần nhất
          </button>

          <div className={`rep-month-picker ${periodMode === 'MONTH' && selectedMonth ? 'active' : ''}`}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Theo tháng:</span>
            <select
              aria-label="Chọn tháng thống kê"
              value={periodMode === 'MONTH' ? selectedMonth : ''}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  setPeriodMode('ALL');
                  setSelectedMonth('');
                } else {
                  setPeriodMode('MONTH');
                  setSelectedMonth(val);
                }
              }}
            >
              <option value="">-- Chọn tháng --</option>
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLong(ym)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          Đang xem: <strong style={{ color: 'var(--text-primary)' }}>{periodLabel}</strong> ·{' '}
          <strong style={{ color: 'var(--accent-primary)' }}>{filteredTx.length.toLocaleString('vi-VN')}</strong> giao dịch
        </div>
      </div>

      {/* SECTION 1: 6 EXECUTIVE BI KPI CARDS */}
      <div className="rep-kpi-grid">
        {/* KPI 1: Outbound Revenue */}
        <div className="glass-card rep-kpi-card">
          <div className="rep-kpi-top">
            <div>
              <div className="rep-kpi-label">Doanh Số Xuất Kho</div>
              <div className="rep-kpi-value" style={{ color: 'var(--accent-primary)', marginTop: '0.35rem' }} title={fmtVND(periodMetrics.outboundRevenue)}>
                {fmtCompactVND(periodMetrics.outboundRevenue)}
              </div>
            </div>
            <div className="rep-kpi-icon" style={{ background: 'var(--accent-light)', color: 'var(--accent-primary)' }}>
              <DollarSign size={20} />
            </div>
          </div>
          <div className="rep-kpi-footer">
            <span>{periodMetrics.outboundQty.toLocaleString('vi-VN')} món ({periodMetrics.outboundCount.toLocaleString('vi-VN')} lượt)</span>
            {periodMetrics.outboundDelta !== null ? (
              <span className={`rep-delta-pill ${periodMetrics.outboundDelta >= 0 ? 'up' : 'down'}`}>
                {periodMetrics.outboundDelta >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                {periodMetrics.outboundDelta >= 0 ? '+' : ''}
                {periodMetrics.outboundDelta.toFixed(1)}% vs kỳ trước
              </span>
            ) : (
              <span className="rep-delta-pill neutral">TB {fmtCompactVND(periodMetrics.avgMonthlyOutbound)}/tháng</span>
            )}
          </div>
        </div>

        {/* KPI 2: Inbound Value */}
        <div className="glass-card rep-kpi-card">
          <div className="rep-kpi-top">
            <div>
              <div className="rep-kpi-label">Tổng Giá Trị Nhập Kho</div>
              <div className="rep-kpi-value" style={{ color: 'var(--success)', marginTop: '0.35rem' }} title={fmtVND(periodMetrics.inboundValue)}>
                {fmtCompactVND(periodMetrics.inboundValue)}
              </div>
            </div>
            <div className="rep-kpi-icon" style={{ background: 'var(--success-light)', color: 'var(--success)' }}>
              <ArrowDownRight size={20} />
            </div>
          </div>
          <div className="rep-kpi-footer">
            <span>{periodMetrics.inboundQty.toLocaleString('vi-VN')} món ({periodMetrics.inboundCount.toLocaleString('vi-VN')} lượt)</span>
            {periodMetrics.inboundDelta !== null ? (
              <span className={`rep-delta-pill ${periodMetrics.inboundDelta >= 0 ? 'up' : 'down'}`}>
                {periodMetrics.inboundDelta >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                {periodMetrics.inboundDelta >= 0 ? '+' : ''}
                {periodMetrics.inboundDelta.toFixed(1)}% vs kỳ trước
              </span>
            ) : (
              <span className="rep-delta-pill neutral">TB {fmtCompactVND(periodMetrics.avgMonthlyInbound)}/tháng</span>
            )}
          </div>
        </div>

        {/* KPI 3: Current Inventory Value */}
        <div className="glass-card rep-kpi-card">
          <div className="rep-kpi-top">
            <div>
              <div className="rep-kpi-label">Giá Trị Tồn Kho Hiện Tại</div>
              <div className="rep-kpi-value" style={{ marginTop: '0.35rem' }} title={fmtVND(reportData?.totalInventoryValue)}>
                {fmtCompactVND(reportData?.totalInventoryValue)}
              </div>
            </div>
            <div className="rep-kpi-icon" style={{ background: 'rgba(139, 92, 246, 0.14)', color: '#8b5cf6' }}>
              <Database size={20} />
            </div>
          </div>
          <div className="rep-kpi-footer">
            <span>{(reportData?.totalStockQuantity || 0).toLocaleString('vi-VN')} món · {reportData?.totalProducts || 0} SKU</span>
            <span className="rep-delta-pill neutral">{fmtVND(reportData?.totalInventoryValue)}</span>
          </div>
        </div>

        {/* KPI 4: Inventory Turnover & DOH */}
        <div className="glass-card rep-kpi-card">
          <div className="rep-kpi-top">
            <div>
              <div className="rep-kpi-label">Vòng Quay Tồn Kho</div>
              <div className="rep-kpi-value" style={{ color: '#0284c7', marginTop: '0.35rem' }}>
                {periodMetrics.turnoverRate.toFixed(2).replace('.', ',')}x
              </div>
            </div>
            <div className="rep-kpi-icon" style={{ background: 'rgba(2, 132, 199, 0.14)', color: '#0284c7' }}>
              <Activity size={20} />
            </div>
          </div>
          <div className="rep-kpi-footer">
            <span>
              Lưu kho TB (DOH):{' '}
              <strong
                style={{ color: 'var(--text-primary)' }}
                title={
                  periodMetrics.daysOnHand !== null && periodMetrics.daysOnHand > 365
                    ? `Ước tính ~${periodMetrics.daysOnHand.toLocaleString('vi-VN')} ngày theo tốc độ xuất của kỳ đang chọn`
                    : undefined
                }
              >
                {periodMetrics.daysOnHand === null
                  ? 'Chưa phát sinh xuất'
                  : periodMetrics.daysOnHand > 365
                  ? '> 365 ngày'
                  : `~${periodMetrics.daysOnHand.toLocaleString('vi-VN')} ngày`}
              </strong>
            </span>
            <span className={`rep-delta-pill ${periodMetrics.turnoverRate >= 1 ? 'up' : 'neutral'}`}>
              {periodMetrics.turnoverRate >= 2 ? 'Quay vòng nhanh' : periodMetrics.turnoverRate >= 0.5 ? 'Ổn định' : 'Chậm'}
            </span>
          </div>
        </div>

        {/* KPI 5: Net Flow */}
        <div className="glass-card rep-kpi-card">
          <div className="rep-kpi-top">
            <div>
              <div className="rep-kpi-label">Chênh Lệch Nhập – Xuất</div>
              <div
                className="rep-kpi-value"
                style={{ color: periodMetrics.netFlowQty >= 0 ? 'var(--success)' : 'var(--warning)', marginTop: '0.35rem' }}
              >
                {periodMetrics.netFlowQty >= 0 ? '+' : ''}
                {periodMetrics.netFlowQty.toLocaleString('vi-VN')}{' '}
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>món</span>
              </div>
            </div>
            <div className="rep-kpi-icon" style={{ background: 'var(--warning-light)', color: 'var(--warning)' }}>
              <ArrowUpRight size={20} />
            </div>
          </div>
          <div className="rep-kpi-footer">
            <span>
              Tỷ lệ Xuất / Nhập:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {periodMetrics.outInRatio !== null ? `${periodMetrics.outInRatio}%` : '—'}
              </strong>
            </span>
            <span className="rep-delta-pill neutral">
              {periodMetrics.netFlowQty >= 0 ? 'Tích lũy kho' : 'Xả tồn mạnh'}
            </span>
          </div>
        </div>

        {/* KPI 6: Stock Health & Rack Utilization */}
        <div className="glass-card rep-kpi-card">
          <div className="rep-kpi-top">
            <div>
              <div className="rep-kpi-label">Cảnh Báo & Lấp Đầy Kệ</div>
              <div className="rep-kpi-value" style={{ color: (reportData?.lowStock || 0) > 0 ? 'var(--danger)' : 'var(--success)', marginTop: '0.35rem' }}>
                {reportData?.lowStock || 0}{' '}
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>SKU thiếu</span>
              </div>
            </div>
            <div className="rep-kpi-icon" style={{ background: 'var(--danger-light)', color: 'var(--danger)' }}>
              <AlertTriangle size={20} />
            </div>
          </div>
          <div className="rep-kpi-footer">
            <span>Lấp đầy {rackAnalytics.enrichedLocs.length} tầng kệ: <strong style={{ color: 'var(--text-primary)' }}>{rackAnalytics.overallFillRate}%</strong></span>
            <span className={`rep-delta-pill ${rackAnalytics.fullCount > 0 ? 'down' : 'up'}`}>
              {rackAnalytics.fullCount > 0 ? `${rackAnalytics.fullCount} tầng đầy` : 'Không gian thoáng'}
            </span>
          </div>
        </div>
      </div>

      {/* SECTION 2A: MONTHLY TREND COMBO CHART */}
      <div className="glass-card rep-card">
        <div className="rep-card-head">
          <div>
            <h2 className="rep-card-title">
              <BarChart3 size={20} color="var(--accent-primary)" />
              Xu Hướng Nhập – Xuất & Doanh Số Theo Tháng
            </h2>
            <div className="rep-card-sub">
              Đối chiếu lưu lượng hàng Nhập vào (Cửa 01), Xuất ra (Cửa 02) và Doanh số xuất kho thực tế qua từng tháng.
            </div>
          </div>
          <span className="badge badge-primary" style={{ whiteSpace: 'nowrap' }}>
            {trendChartMonths.length} tháng hiển thị
          </span>
        </div>

        <div className="rep-chart-box">
          {trendChartMonths.length > 0 ? (
            <Chart type="bar" data={monthlyComboData} options={monthlyComboOptions} />
          ) : (
            <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
              Chưa có dữ liệu biến động theo tháng.
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2B: ABC PARETO 80/20 + CATEGORY VALUE COMPARISON */}
      <div className="rep-charts-2col">
        {/* Left: ABC Pareto */}
        <div className="glass-card rep-card">
          <div className="rep-card-head">
            <div>
              <h2 className="rep-card-title">
                <PieChart size={20} color="var(--success)" />
                Phân Tích ABC (Quy Tắc Pareto 80/20)
              </h2>
              <div className="rep-card-sub">
                Xếp hạng SKU đóng góp doanh số xuất kho trong kỳ để ưu tiên vị trí kệ & dự trữ an toàn.
              </div>
            </div>
          </div>

          <div className="rep-abc-strip">
            <div className="rep-abc-pill">
              <div className="rep-abc-pill-head">
                <span className="rep-abc-badge A">Nhóm A</span>
                <span style={{ color: 'var(--success)' }}>{abcAnalysis.summary.A.share.toFixed(1)}% DS</span>
              </div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {abcAnalysis.summary.A.count} SKU chủ lực
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                {fmtCompactVND(abcAnalysis.summary.A.revenue)}
              </div>
            </div>

            <div className="rep-abc-pill">
              <div className="rep-abc-pill-head">
                <span className="rep-abc-badge B">Nhóm B</span>
                <span style={{ color: 'var(--warning)' }}>{abcAnalysis.summary.B.share.toFixed(1)}% DS</span>
              </div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {abcAnalysis.summary.B.count} SKU trung bình
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                {fmtCompactVND(abcAnalysis.summary.B.revenue)}
              </div>
            </div>

            <div className="rep-abc-pill">
              <div className="rep-abc-pill-head">
                <span className="rep-abc-badge C">Nhóm C</span>
                <span style={{ color: 'var(--text-secondary)' }}>{abcAnalysis.summary.C.share.toFixed(1)}% DS</span>
              </div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {abcAnalysis.summary.C.count} SKU phụ / chậm
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                {fmtCompactVND(abcAnalysis.summary.C.revenue)}
              </div>
            </div>
          </div>

          <div className="rep-chart-box-sm">
            {abcAnalysis.paretoTop.length > 0 ? (
              <Chart type="bar" data={paretoChartData} options={paretoChartOptions} />
            ) : (
              <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                Chưa phát sinh giao dịch xuất kho trong kỳ để lập biểu đồ Pareto.
              </div>
            )}
          </div>
        </div>

        {/* Right: Category Inventory vs Outbound Revenue */}
        <div className="glass-card rep-card">
          <div className="rep-card-head">
            <div>
              <h2 className="rep-card-title">
                <SlidersHorizontal size={20} color="#8b5cf6" />
                Tồn Kho vs Doanh Số Theo Danh Mục
              </h2>
              <div className="rep-card-sub">
                So sánh vốn đang nằm trên kệ với doanh số xuất kho thực tế của từng nhóm ngành hàng.
              </div>
            </div>
          </div>

          <div className="rep-chart-box" style={{ height: '355px' }}>
            {categoryComparison.length > 0 ? (
              <Bar data={categoryChartData} options={categoryChartOptions} />
            ) : (
              <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
                Chưa có dữ liệu phân bổ danh mục.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 3: SKU PERFORMANCE DIAGNOSTICS (TABBED CARD) */}
      <div className="glass-card rep-card">
        <div className="rep-card-head">
          <div>
            <h2 className="rep-card-title">
              <Award size={20} color="var(--accent-primary)" />
              Chẩn Đoán Hiệu Suất & Sức Khỏe Sản Phẩm (SKU)
            </h2>
            <div className="rep-card-sub">
              Chuyển nhanh giữa nhóm bán chạy (ABC), hàng tồn đọng chậm luân chuyển và danh sách cần nhập bổ sung.
            </div>
          </div>

          <div className="rep-tabs rep-no-print">
            <button
              type="button"
              className={`rep-tab-btn ${skuTab === 'TOP' ? 'active' : ''}`}
              onClick={() => setSkuTab('TOP')}
            >
              <TrendingUp size={15} />
              Top Bán Chạy & ABC
              <span className="rep-tab-count">{abcAnalysis.allSkus.filter((p) => p.outboundQty > 0).length}</span>
            </button>
            <button
              type="button"
              className={`rep-tab-btn ${skuTab === 'SLOW' ? 'active' : ''}`}
              onClick={() => setSkuTab('SLOW')}
            >
              <Clock size={15} />
              Hàng Tồn Đọng / Chậm
              <span className="rep-tab-count">{abcAnalysis.slowMovingItems.length}</span>
            </button>
            <button
              type="button"
              className={`rep-tab-btn ${skuTab === 'LOW_STOCK' ? 'active' : ''}`}
              onClick={() => setSkuTab('LOW_STOCK')}
            >
              <AlertTriangle size={15} />
              Cần Nhập Bổ Sung
              <span className="rep-tab-count">{reportData?.lowStock || 0}</span>
            </button>
          </div>
        </div>

        {/* Sub-toolbar: Search + tab-specific controls */}
        <div className="rep-sub-toolbar rep-no-print">
          <div className="rep-search-mini">
            <Search size={15} color="var(--text-secondary)" />
            <input
              type="text"
              placeholder="Lọc nhanh theo tên sản phẩm, SKU, danh mục..."
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
            />
          </div>

          {skuTab === 'TOP' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                {['ALL', 'A', 'B', 'C'].map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    className={`rep-preset-btn ${abcFilter === cls ? 'active' : ''}`}
                    style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }}
                    onClick={() => setAbcFilter(cls)}
                  >
                    {cls === 'ALL' ? 'Tất cả ABC' : `Nhóm ${cls}`}
                  </button>
                ))}
              </div>
              <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                <button
                  type="button"
                  className={`rep-preset-btn ${topSortBy === 'REVENUE' ? 'active' : ''}`}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }}
                  onClick={() => setTopSortBy('REVENUE')}
                >
                  Xếp theo Doanh số
                </button>
                <button
                  type="button"
                  className={`rep-preset-btn ${topSortBy === 'QTY' ? 'active' : ''}`}
                  style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }}
                  onClick={() => setTopSortBy('QTY')}
                >
                  Xếp theo SL Xuất
                </button>
              </div>
            </div>
          )}

          {skuTab === 'SLOW' && (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Tổng vốn đang tồn đọng ở nhóm chậm/không xuất:{' '}
              <strong style={{ color: 'var(--warning)' }}>{fmtVND(abcAnalysis.slowTotalValue)}</strong>
            </div>
          )}

          {skuTab === 'LOW_STOCK' && (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Tổng chi phí nhập bổ sung dự kiến:{' '}
              <strong style={{ color: 'var(--danger)' }}>{fmtVND(lowStockTotals.totalCost)}</strong> ({lowStockTotals.totalNeed.toLocaleString('vi-VN')} món)
            </div>
          )}
        </div>

        {/* TAB 1: TOP SELLING & ABC */}
        {skuTab === 'TOP' && (
          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ width: '48px', textAlign: 'center' }}>STT</th>
                  <th>SẢN PHẨM / SKU</th>
                  <th style={{ textAlign: 'center', width: '95px' }}>NHÓM ABC</th>
                  <th style={{ textAlign: 'center' }}>ĐÃ XUẤT</th>
                  <th style={{ textAlign: 'right' }}>DOANH SỐ (VNĐ)</th>
                  <th style={{ width: '175px' }}>TỶ TRỌNG DOANH SỐ</th>
                  <th style={{ textAlign: 'center' }}>TỒN HIỆN TẠI</th>
                </tr>
              </thead>
              <tbody>
                {topSkuRows.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                      Không tìm thấy sản phẩm có phát sinh xuất kho phù hợp trong kỳ này.
                    </td>
                  </tr>
                ) : (
                  topSkuRows.map((p, idx) => (
                    <tr key={p.id}>
                      <td style={{ textAlign: 'center', fontWeight: 700, color: idx < 3 ? 'var(--accent-primary)' : 'var(--text-secondary)' }}>
                        {idx === 0 ? '🥇 1' : idx === 1 ? '🥈 2' : idx === 2 ? '🥉 3' : idx + 1}
                      </td>
                      <td>
                        <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>{p.name}</strong>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                          SKU: {p.sku} · {p.category || 'Khác'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={`rep-abc-badge ${p.abcClass}`}>Nhóm {p.abcClass}</span>
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {p.outboundQty.toLocaleString('vi-VN')} {formatUnit(p.unit)}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-primary)', whiteSpace: 'nowrap' }}>
                        {fmtVND(p.outboundRevenue)}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <div className="rep-bar-track" style={{ flex: 1 }}>
                            <div
                              className="rep-bar-fill"
                              style={{
                                width: `${Math.min(100, Math.max(3, p.sharePct * 3))}%`,
                                background:
                                  p.abcClass === 'A'
                                    ? 'var(--success)'
                                    : p.abcClass === 'B'
                                    ? 'var(--warning)'
                                    : 'var(--accent-primary)',
                              }}
                            />
                          </div>
                          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-primary)', width: '42px', textAlign: 'right' }}>
                            {p.sharePct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 600, whiteSpace: 'nowrap', color: p.stockQty < (p.minStockLevel ?? 20) ? 'var(--danger)' : 'var(--text-primary)' }}>
                        {p.stockQty.toLocaleString('vi-VN')} {formatUnit(p.unit)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: SLOW-MOVING / DEAD STOCK */}
        {skuTab === 'SLOW' && (
          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ width: '48px', textAlign: 'center' }}>STT</th>
                  <th>SẢN PHẨM / SKU</th>
                  <th>DANH MỤC</th>
                  <th style={{ textAlign: 'center' }}>TỒN HIỆN TẠI</th>
                  <th style={{ textAlign: 'center' }}>XUẤT TRONG KỲ</th>
                  <th style={{ textAlign: 'right' }}>VỐN TỒN ĐỌNG (VNĐ)</th>
                  <th style={{ textAlign: 'center' }}>ĐÁNH GIÁ</th>
                </tr>
              </thead>
              <tbody>
                {slowSkuRows.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--success)', fontWeight: 600 }}>
                      Tất cả các mặt hàng có tồn kho đều đang luân chuyển tốt trong kỳ này!
                    </td>
                  </tr>
                ) : (
                  slowSkuRows.map((p, idx) => (
                    <tr key={p.id}>
                      <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-secondary)' }}>{idx + 1}</td>
                      <td>
                        <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>{p.name}</strong>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>SKU: {p.sku}</div>
                      </td>
                      <td>
                        <span className="badge badge-primary" style={{ fontSize: '0.74rem' }}>{p.category || 'Khác'}</span>
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {p.stockQty.toLocaleString('vi-VN')} {formatUnit(p.unit)}
                      </td>
                      <td style={{ textAlign: 'center', color: p.outboundQty === 0 ? 'var(--danger)' : 'var(--warning)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {p.outboundQty.toLocaleString('vi-VN')} {formatUnit(p.unit)}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--warning)', whiteSpace: 'nowrap' }}>
                        {fmtVND(p.stockValue)}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span
                          className="badge"
                          style={{
                            background: p.outboundQty === 0 ? 'var(--danger-light)' : 'var(--warning-light)',
                            color: p.outboundQty === 0 ? 'var(--danger)' : 'var(--warning)',
                            fontWeight: 700,
                            fontSize: '0.75rem',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {p.outboundQty === 0 ? 'Không phát sinh xuất' : 'Luân chuyển chậm'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: LOW STOCK / NEED REPLENISHMENT */}
        {skuTab === 'LOW_STOCK' && (
          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th style={{ width: '48px', textAlign: 'center' }}>STT</th>
                  <th>SẢN PHẨM / SKU</th>
                  <th>DANH MỤC</th>
                  <th style={{ textAlign: 'center' }}>TỒN HIỆN TẠI</th>
                  <th style={{ textAlign: 'center' }}>NGƯỠNG AN TOÀN</th>
                  <th style={{ textAlign: 'center' }}>CẦN NHẬP THÊM</th>
                  <th style={{ textAlign: 'right' }}>CHI PHÍ DỰ KIẾN</th>
                  {canProcurementCreate && <th className="rep-no-print" style={{ textAlign: 'center' }}>THAO TÁC</th>}
                </tr>
              </thead>
              <tbody>
                {lowStockRows.length === 0 ? (
                  <tr>
                    <td colSpan={canProcurementCreate ? 8 : 7} style={{ textAlign: 'center', padding: '2rem', color: 'var(--success)', fontWeight: 600 }}>
                      Tất cả sản phẩm đều đang đạt ngưỡng tồn kho an toàn!
                    </td>
                  </tr>
                ) : (
                  <>
                    {lowStockRows.map((p, idx) => {
                      const curQty = p.quantity || 0;
                      const minVal = p.minStockLevel ?? 20;
                      const needVal = Math.max(0, minVal - curQty);
                      const unitPrice = parseFloat(p.price) || 0;
                      const estCost = needVal * unitPrice;
                      const unitText = formatUnit(p.unit);

                      return (
                        <tr key={p.id}>
                          <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-secondary)' }}>{idx + 1}</td>
                          <td>
                            <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>{p.name}</strong>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>SKU: {p.sku}</div>
                          </td>
                          <td>
                            <span className="badge badge-primary" style={{ fontSize: '0.74rem' }}>{p.category || 'Điện tử'}</span>
                          </td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            <span className="badge" style={{ background: 'var(--danger-light)', color: 'var(--danger)', fontWeight: 700, fontSize: '0.78rem' }}>
                              {curQty} {unitText}
                            </span>
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 600, whiteSpace: 'nowrap' }}>
                            {minVal} {unitText}
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 700, color: 'var(--warning)', whiteSpace: 'nowrap' }}>
                            +{needVal} {unitText}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-primary)', whiteSpace: 'nowrap' }}>
                            {fmtVND(estCost)}
                          </td>
                          {canProcurementCreate && (
                            <td className="rep-no-print" style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{
                                  padding: '0.32rem 0.7rem',
                                  fontSize: '0.76rem',
                                  borderColor: 'var(--accent-primary)',
                                  color: 'var(--accent-primary)',
                                  whiteSpace: 'nowrap',
                                }}
                                onClick={() => handleOpenReplenishPO(p)}
                              >
                                <ShoppingCart size={13} /> Đặt bổ sung
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    <tr style={{ background: 'var(--bg-primary)', fontWeight: 800 }}>
                      <td colSpan="5" style={{ textAlign: 'right', color: 'var(--text-primary)' }}>
                        Tổng dự trù nhập bổ sung ({lowStockRows.length} mặt hàng):
                      </td>
                      <td style={{ textAlign: 'center', color: 'var(--warning)', whiteSpace: 'nowrap' }}>
                        +{lowStockTotals.totalNeed.toLocaleString('vi-VN')} món
                      </td>
                      <td style={{ textAlign: 'right', color: 'var(--danger)', whiteSpace: 'nowrap' }}>
                        {fmtVND(lowStockTotals.totalCost)}
                      </td>
                      {canProcurementCreate && <td className="rep-no-print" />}
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* SECTION 4A: OPERATIONAL PERFORMANCE & STAFF PRODUCTIVITY */}
      <div className="rep-charts-2col">
        {/* Left: Operational Flow Efficiency (Cửa 01 & Cửa 02 & Transaction Mix) */}
        <div className="glass-card rep-card">
          <div className="rep-card-head">
            <div>
              <h2 className="rep-card-title">
                <Truck size={20} color="var(--accent-primary)" />
                Hiệu Suất Vận Hành Cửa Nhập / Xuất
              </h2>
              <div className="rep-card-sub">
                Tỷ lệ hoàn tất đơn hàng (Cửa 02), tiến độ nhận hàng NCC (Cửa 01) và cơ cấu giao dịch trong kỳ.
              </div>
            </div>
          </div>

          {canOrdersRead && (
            <div className="rep-ops-block">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <PackageCheck size={16} color="var(--accent-primary)" /> Luồng Đơn Hàng — CỬA 02 - OUT ({opsMetrics.ordTotal} đơn)
                </span>
                <span style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--success)' }}>
                  Hoàn tất {opsMetrics.ordFulfillRate}%
                </span>
              </div>
              <div className="rep-stacked-bar">
                {opsMetrics.ordTotal > 0 && (
                  <>
                    <div style={{ width: `${(opsMetrics.ordDispatched / opsMetrics.ordTotal) * 100}%`, background: '#10b981' }} />
                    <div style={{ width: `${(opsMetrics.ordReady / opsMetrics.ordTotal) * 100}%`, background: '#3b82f6' }} />
                    <div style={{ width: `${(opsMetrics.ordIssue / opsMetrics.ordTotal) * 100}%`, background: '#ef4444' }} />
                  </>
                )}
              </div>
              <div className="rep-legend-row">
                <span><span className="rep-legend-dot" style={{ background: '#10b981' }} />Đã xuất kho: <b>{opsMetrics.ordDispatched}</b> ({fmtCompactVND(opsMetrics.ordDispatchedVal)})</span>
                <span><span className="rep-legend-dot" style={{ background: '#3b82f6' }} />Chờ xuất: <b>{opsMetrics.ordReady}</b></span>
                <span><span className="rep-legend-dot" style={{ background: '#ef4444' }} />Hết hàng / Hủy: <b>{opsMetrics.ordIssue}</b></span>
              </div>
            </div>
          )}

          {canProcurementRead && (
            <div className="rep-ops-block">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <ShoppingCart size={16} color="var(--success)" /> Luồng Thu Mua NCC — CỬA 01 - IN ({opsMetrics.poTotal} đơn PO)
                </span>
                <span style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--success)' }}>
                  Đã nhận {opsMetrics.poReceiveRate}%
                </span>
              </div>
              <div className="rep-stacked-bar">
                {opsMetrics.poTotal > 0 && (
                  <>
                    <div style={{ width: `${(opsMetrics.poReceived / opsMetrics.poTotal) * 100}%`, background: '#10b981' }} />
                    <div style={{ width: `${(opsMetrics.poInProgress / opsMetrics.poTotal) * 100}%`, background: '#f59e0b' }} />
                    <div style={{ width: `${(opsMetrics.poOther / opsMetrics.poTotal) * 100}%`, background: '#94a3b8' }} />
                  </>
                )}
              </div>
              <div className="rep-legend-row">
                <span><span className="rep-legend-dot" style={{ background: '#10b981' }} />Đã nhập kho: <b>{opsMetrics.poReceived}</b> ({fmtCompactVND(opsMetrics.poReceivedVal)})</span>
                <span><span className="rep-legend-dot" style={{ background: '#f59e0b' }} />Đang giao / Duyệt: <b>{opsMetrics.poInProgress}</b></span>
                <span><span className="rep-legend-dot" style={{ background: '#94a3b8' }} />Bản thảo / Hủy: <b>{opsMetrics.poOther}</b></span>
              </div>
            </div>
          )}

          <div className="rep-ops-block">
            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)', marginBottom: '0.55rem' }}>
              Cơ Cấu Nghiệp Vụ Giao Dịch Trong Kỳ ({periodMetrics.totalTx.toLocaleString('vi-VN')} lượt)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '0.5rem', textAlign: 'center' }}>
              <div style={{ padding: '0.5rem', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Nhập kho</div>
                <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--success)' }}>{periodMetrics.inboundCount.toLocaleString('vi-VN')}</div>
              </div>
              <div style={{ padding: '0.5rem', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Xuất kho</div>
                <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--accent-primary)' }}>{periodMetrics.outboundCount.toLocaleString('vi-VN')}</div>
              </div>
              <div style={{ padding: '0.5rem', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Chuyển kệ</div>
                <div style={{ fontWeight: 800, fontSize: '1rem', color: '#8b5cf6' }}>{periodMetrics.transferCount.toLocaleString('vi-VN')}</div>
              </div>
              <div style={{ padding: '0.5rem', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Kiểm kê</div>
                <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--warning)' }}>{periodMetrics.adjustmentCount.toLocaleString('vi-VN')}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Staff Productivity */}
        <div className="glass-card rep-card">
          <div className="rep-card-head">
            <div>
              <h2 className="rep-card-title">
                <Users size={20} color="#8b5cf6" />
                Năng Suất Xử Lý Theo Nhân Sự Kho
              </h2>
              <div className="rep-card-sub">
                Top nhân sự / tài khoản có khối lượng thao tác giao dịch cao nhất trong kỳ ({staffProductivity.totalActors} tài khoản).
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {staffProductivity.list.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                Chưa có giao dịch ghi nhận nhân sự trong kỳ này.
              </div>
            ) : (
              staffProductivity.list.map((st, idx) => {
                const pct = Math.max(6, Math.round((st.txCount / staffProductivity.maxTx) * 100));
                return (
                  <div key={st.name} className="rep-staff-row">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                        #{idx + 1} · {st.name}
                      </span>
                      <span style={{ fontWeight: 800, fontSize: '0.84rem', color: 'var(--accent-primary)', whiteSpace: 'nowrap' }}>
                        {st.txCount.toLocaleString('vi-VN')} lượt
                      </span>
                    </div>
                    <div className="rep-bar-track">
                      <div
                        className="rep-bar-fill"
                        style={{
                          width: `${pct}%`,
                          background: idx === 0 ? 'var(--accent-primary)' : idx === 1 ? '#8b5cf6' : 'var(--success)',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      <span>Nhập: {st.inbound.toLocaleString('vi-VN')} · Xuất: {st.outbound.toLocaleString('vi-VN')}</span>
                      <span>Tổng xử lý: <strong style={{ color: 'var(--text-primary)' }}>{st.itemsHandled.toLocaleString('vi-VN')} món</strong></span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* SECTION 4B: 3-ZONE CAPACITY SUMMARY + SHELF TABLE */}
      <div className="glass-card rep-card" style={{ marginBottom: 0 }}>
        <div className="rep-card-head">
          <div>
            <h2 className="rep-card-title">
              <Layers size={20} color="var(--accent-primary)" />
              Công Suất & Cân Bằng Không Gian Kho ({locations.length} Tầng Kệ)
            </h2>
            <div className="rep-card-sub">
              Theo dõi mức lấp đầy theo 3 phân khu chức năng và phát hiện nhanh các tầng kệ sắp đầy hoặc quá tải.
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {rackAnalytics.unallocated > 0 && (
              <span className="badge" style={{ background: 'var(--warning-light)', color: 'var(--warning)', fontWeight: 700 }}>
                Chờ xếp kệ: {rackAnalytics.unallocated.toLocaleString('vi-VN')} món
              </span>
            )}
            <div className="rep-preset-group rep-no-print">
              <button
                type="button"
                className={`rep-preset-btn ${shelfStatusFilter === 'ALL' ? 'active' : ''}`}
                style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }}
                onClick={() => setShelfStatusFilter('ALL')}
              >
                Tất cả ({locations.length})
              </button>
              <button
                type="button"
                className={`rep-preset-btn ${shelfStatusFilter === 'FULL' ? 'active' : ''}`}
                style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }}
                onClick={() => setShelfStatusFilter('FULL')}
              >
                Đầy kệ ({rackAnalytics.fullCount})
              </button>
              <button
                type="button"
                className={`rep-preset-btn ${shelfStatusFilter === 'WARN' ? 'active' : ''}`}
                style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }}
                onClick={() => setShelfStatusFilter('WARN')}
              >
                Sắp đầy ({rackAnalytics.warnCount})
              </button>
              <button
                type="button"
                className={`rep-preset-btn ${shelfStatusFilter === 'FREE' ? 'active' : ''}`}
                style={{ padding: '0.3rem 0.65rem', fontSize: '0.78rem' }}
                onClick={() => setShelfStatusFilter('FREE')}
              >
                Còn trống ({rackAnalytics.freeCount})
              </button>
            </div>
          </div>
        </div>

        {/* 3 Zone Summary Cards */}
        <div className="rep-zone-grid">
          {[
            { title: 'Khu Nhặt Hàng Nhanh (Kệ A1–A2)', meta: rackAnalytics.zoneA, color: '#10b981' },
            { title: 'Khu Luân Chuyển Vừa (Kệ B1–B2)', meta: rackAnalytics.zoneB, color: '#3b82f6' },
            { title: 'Khu Mật Độ Cao (Kệ C & D)', meta: rackAnalytics.zoneCD, color: '#8b5cf6' },
          ].map((z) => (
            <div key={z.title} className="rep-zone-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                <span style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--text-primary)' }}>{z.title}</span>
                <span style={{ fontWeight: 800, fontSize: '0.86rem', color: z.color }}>{z.meta.rate}%</span>
              </div>
              <div className="rep-bar-track" style={{ marginBottom: '0.45rem' }}>
                <div className="rep-bar-fill" style={{ width: `${z.meta.rate}%`, background: z.color }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                <span>{z.meta.count} tầng · Đã lưu {z.meta.used.toLocaleString('vi-VN')} món</span>
                <span>Trống {Math.max(0, z.meta.max - z.meta.used).toLocaleString('vi-VN')} chỗ</span>
              </div>
            </div>
          ))}
        </div>

        <div className="table-container" style={{ overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th style={{ width: '50px', textAlign: 'center' }}>STT</th>
                <th>MÃ TẦNG KHO</th>
                <th>TÊN KỆ</th>
                <th>PHÂN KHU KHO</th>
                <th style={{ textAlign: 'center' }}>SỨC CHỨA TỐI ĐA</th>
                <th style={{ textAlign: 'center' }}>ĐANG LƯU TRỮ</th>
                <th style={{ textAlign: 'center', width: '185px' }}>TỶ LỆ LẤP ĐẦY (%)</th>
                <th style={{ textAlign: 'center' }}>TRẠNG THÁI</th>
              </tr>
            </thead>
            <tbody>
              {filteredShelves.length === 0 ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                    Không có tầng kho nào thuộc trạng thái đang chọn.
                  </td>
                </tr>
              ) : (
                filteredShelves.map((loc, idx) => {
                  const statusBg =
                    loc.status === 'FULL'
                      ? 'var(--danger-light)'
                      : loc.status === 'WARN'
                      ? 'var(--warning-light)'
                      : 'var(--success-light)';
                  const statusColor =
                    loc.status === 'FULL'
                      ? 'var(--danger)'
                      : loc.status === 'WARN'
                      ? 'var(--warning)'
                      : 'var(--success)';
                  const statusText =
                    loc.status === 'FULL' ? 'Đầy kệ' : loc.status === 'WARN' ? 'Sắp đầy' : 'Còn trống';

                  return (
                    <tr key={loc.id}>
                      <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-secondary)' }}>{idx + 1}</td>
                      <td style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Tầng {loc.code}</td>
                      <td style={{ fontWeight: 600 }}>{loc.aisle || loc.rack || 'Kệ A'}</td>
                      <td>
                        <span className="badge badge-primary" style={{ fontSize: '0.74rem' }}>
                          {ZONE_NAMES[loc.zone] || loc.zone}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 600 }}>{loc.maxCap} món</td>
                      <td style={{ textAlign: 'center', fontWeight: 700 }}>{loc.currentQty} món</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div className="rep-bar-track" style={{ flex: 1 }}>
                            <div
                              className="rep-bar-fill"
                              style={{ width: `${Math.min(100, loc.rate)}%`, background: statusColor }}
                            />
                          </div>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: statusColor, width: '38px', textAlign: 'right' }}>
                            {loc.rate}%
                          </span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className="badge" style={{ background: statusBg, color: statusColor, fontWeight: 700, fontSize: '0.76rem' }}>
                          {statusText}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* PRINT-ONLY SIGNATURE FOOTER */}
      <div className="rep-print-only" style={{ marginTop: '2rem', paddingTop: '1rem', borderTop: '1px solid #cbd5e1' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', textAlign: 'center', gap: '1.5rem' }}>
          <div>
            <div style={{ fontWeight: 700 }}>Người lập báo cáo</div>
            <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '2.5rem' }}>(Ký, ghi rõ họ tên)</div>
            <div style={{ fontWeight: 600 }}>{user?.fullname || 'Quản trị viên'}</div>
          </div>
          <div>
            <div style={{ fontWeight: 700 }}>Thủ kho trưởng</div>
            <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '2.5rem' }}>(Ký, ghi rõ họ tên)</div>
            <div style={{ fontWeight: 600 }}>___________________</div>
          </div>
          <div>
            <div style={{ fontWeight: 700 }}>Quản trị viên duyệt</div>
            <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '2.5rem' }}>(Ký, đóng dấu)</div>
            <div style={{ fontWeight: 600 }}>___________________</div>
          </div>
        </div>
      </div>

      {/* SHARED CREATE PO MODAL FOR QUICK REPLENISHMENT */}
      <CreatePurchaseOrderModal
        isOpen={showPOModal}
        onClose={() => setShowPOModal(false)}
        title="Đặt Bổ Sung Hàng Dưới Ngưỡng An Toàn"
        subtitle="Lập đơn đặt hàng chính hãng từ nhà cung cấp chuyển về CỬA 01 - IN"
        submitLabel="Tạo đơn đặt hàng bổ sung"
        availableProducts={productsList}
        initialProduct={poTargetProduct}
        initialProductId={poTargetProduct?.id || ''}
        initialQuantity={poTargetQty}
        initialNotes={poTargetNotes}
        onSuccess={() => {
          setShowPOModal(false);
          fetchAllReportData(true);
        }}
      />
    </div>
  );
};

export default Reports;
