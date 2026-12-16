import React, { useState, useEffect, useContext, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/client';
import { AuthContext } from '../context/AuthContext';
import CreatePurchaseOrderModal from '../components/CreatePurchaseOrderModal';
import {
  Package,
  AlertTriangle,
  ArrowLeftRight,
  Database,
  TrendingUp,
  PieChart,
  Layers,
  Plus,
  RefreshCw,
  ArrowRight,
  ArrowDownToLine,
  Truck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Clock,
  CheckCircle2,
  Repeat,
  ClipboardList,
  BarChart3,
  Activity,
} from 'lucide-react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Bar, Line, Doughnut } from 'react-chartjs-2';
import './Dashboard.css';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

const fmtVND = (n) =>
  new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(n || 0);

const fmtCompactVND = (n) => {
  const val = Number(n) || 0;
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2).replace('.', ',')} tỷ ₫`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace('.', ',')} tr ₫`;
  return fmtVND(val);
};

const formatUnitVi = (u) => {
  const low = String(u || '').trim().toLowerCase();
  if (!low || low === 'pcs' || low === 'piece' || low === 'pieces' || low === 'unit') return 'Chiếc';
  return u;
};

const formatLocationVi = (loc) => {
  if (!loc || loc === 'DEFAULT_WAREHOUSE') return 'Hàng chờ phân kệ';
  return `Kệ ${loc}`;
};

const fmtRelativeTime = (isoStr) => {
  if (!isoStr) return '';
  const diffSec = Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000);
  if (diffSec < 60) return 'Vừa xong';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  const days = Math.floor(diffSec / 86400);
  if (days <= 7) return `${days} ngày trước`;
  return new Date(isoStr).toLocaleDateString('vi-VN');
};

const ORDER_STATUS_META = {
  PENDING: { label: 'Chờ xử lý', color: '#d97706', bg: 'rgba(217, 119, 6, 0.14)' },
  ALLOCATED: { label: 'Chờ xuất kho', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' },
  PICKING: { label: 'Chờ xuất kho', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' },
  PACKED: { label: 'Chờ xuất kho', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' },
  DISPATCHED: { label: 'Đã xuất kho', color: '#059669', bg: 'rgba(5, 150, 105, 0.14)' },
  OUT_OF_STOCK: { label: 'Hết hàng', color: '#dc2626', bg: 'rgba(220, 38, 38, 0.14)' },
  CANCELLED: { label: 'Đã hủy', color: '#64748b', bg: 'rgba(100, 116, 139, 0.14)' },
};

const PO_STATUS_META = {
  DRAFT: { label: 'Bản thảo', color: '#d97706', bg: 'rgba(217, 119, 6, 0.14)' },
  APPROVED: { label: 'Chờ giao Cửa 01', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)' },
  ORDERED: { label: 'Đang vận chuyển', color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.14)' },
  RECEIVED: { label: 'Đã nhập kho', color: '#059669', bg: 'rgba(5, 150, 105, 0.14)' },
  CANCELLED: { label: 'Đã hủy', color: '#dc2626', bg: 'rgba(220, 38, 38, 0.14)' },
};

const Dashboard = () => {
  const navigate = useNavigate();
  const { hasPermission } = useContext(AuthContext);

  const canProcurementRead = hasPermission('procurement:read');
  const canProcurementCreate = hasPermission('procurement:create');
  const canOrdersRead = hasPermission('orders:read');
  const canOrdersCreate = hasPermission('orders:create');
  const canTxRead = hasPermission('transactions:read');
  const canForecastRead = hasPermission('forecast:read');
  const canSystemRead = hasPermission('system:read');
  const canInventoryRead = hasPermission('products:read') || hasPermission('stock:read');
  const canLocationsRead = hasPermission('locations:read') || hasPermission('locations:allocate');

  // Theme tracking so Chart.js canvas colors stay sharp in both Light & Dark modes
  const [isDark, setIsDark] = useState(
    () => document.documentElement.getAttribute('data-theme') === 'dark',
  );
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.getAttribute('data-theme') === 'dark');
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  // Core data states
  const [reportData, setReportData] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [forecastTrends, setForecastTrends] = useState(null);
  const [locations, setLocations] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [orders, setOrders] = useState([]);
  const [recentTxs, setRecentTxs] = useState([]);
  const [systemHealth, setSystemHealth] = useState(null);

  // Loading & UI controls
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  const [trendDays, setTrendDays] = useState(30);
  const userPickedTrendRef = useRef(false);
  const [forecastDays, setForecastDays] = useState(7);
  const [txCardMode, setTxCardMode] = useState('auto'); // 'auto' | 'month' | 'all'
  const [compareChartTab, setCompareChartTab] = useState('category'); // 'category' | 'io'

  // Modals
  const [showLowStockModal, setShowLowStockModal] = useState(false);
  const [showCreatePOModal, setShowCreatePOModal] = useState(false);
  const [inboundProduct, setInboundProduct] = useState(null);
  const [inboundNeedQty, setInboundNeedQty] = useState(10);
  const [inboundNotes, setInboundNotes] = useState('');

  const fetchReport = useCallback(async () => {
    try {
      const response = await apiClient.get('/reports/summary');
      setReportData(response.data);
    } catch (error) {
      console.error('Failed to fetch dashboard summary:', error);
    }
  }, []);

  const fetchAnalytics = useCallback(async (days = trendDays) => {
    try {
      setAnalyticsLoading(true);
      const response = await apiClient.get('/reports/analytics', { params: { trendDays: days } });
      const data = response.data;
      setAnalytics(data);

      // Auto-expand to 90 days on initial load if recent 30 days has almost no points
      if (!userPickedTrendRef.current && days === 30) {
        const nonZeroCount = (data?.transactionTrend || []).filter(
          (t) => (t.inbound || 0) > 0 || (t.outbound || 0) > 0,
        ).length;
        if (nonZeroCount < 3) {
          userPickedTrendRef.current = true;
          setTrendDays(90);
        }
      }
    } catch (error) {
      console.error('Failed to fetch analytics:', error);
    } finally {
      setAnalyticsLoading(false);
    }
  }, [trendDays]);

  const fetchLocations = useCallback(async () => {
    try {
      const res = await apiClient.get('/inventory/locations');
      setLocations(res.data || []);
    } catch (err) {
      console.error('Failed to fetch locations:', err);
    }
  }, []);

  const fetchForecastTrends = useCallback(async (days = forecastDays) => {
    if (!canForecastRead) return;
    try {
      setForecastLoading(true);
      const response = await apiClient.get('/reports/forecast-trends', {
        params: { topN: 5, days },
        timeout: 25000,
      });
      setForecastTrends(response.data);
    } catch (error) {
      if (error?.code !== 'ERR_CANCELED') {
        console.error('Failed to fetch forecast trends:', error);
      }
    } finally {
      setForecastLoading(false);
    }
  }, [canForecastRead, forecastDays]);

  const fetchOperationalWidgets = useCallback(async () => {
    const tasks = [];
    if (canProcurementRead) {
      tasks.push(
        apiClient
          .get('/procurement/purchase-orders')
          .then((r) => setPurchaseOrders(Array.isArray(r.data) ? r.data : []))
          .catch(() => {}),
      );
    }
    if (canOrdersRead) {
      tasks.push(
        apiClient
          .get('/orders', { params: { limit: 50 } })
          .then((r) => setOrders(Array.isArray(r.data) ? r.data : r.data?.data || []))
          .catch(() => {}),
      );
    }
    if (canTxRead) {
      tasks.push(
        apiClient
          .get('/transactions', { params: { limit: 6 } })
          .then((r) => setRecentTxs(r.data?.data || []))
          .catch(() => {}),
      );
    }
    if (canSystemRead) {
      tasks.push(
        apiClient
          .get('/system/health')
          .then((r) => setSystemHealth(r.data))
          .catch(() => {}),
      );
    }
    await Promise.allSettled(tasks);
  }, [canProcurementRead, canOrdersRead, canTxRead, canSystemRead]);

  // Initial Dashboard boot
  useEffect(() => {
    let active = true;
    const boot = async () => {
      setLoading(true);
      await Promise.allSettled([
        fetchReport(),
        fetchLocations(),
        fetchOperationalWidgets(),
      ]);
      if (active) {
        setLastUpdated(new Date());
        setLoading(false);
      }
    };
    boot();
    return () => {
      active = false;
    };
  }, [fetchReport, fetchLocations, fetchOperationalWidgets]);

  useEffect(() => {
    fetchAnalytics(trendDays);
  }, [trendDays, fetchAnalytics]);

  useEffect(() => {
    fetchForecastTrends(forecastDays);
  }, [forecastDays, fetchForecastTrends]);

  // Lock body scroll when low-stock modal is open
  useEffect(() => {
    if (showLowStockModal || showCreatePOModal) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'auto';
    }
    return () => {
      document.body.style.overflow = 'auto';
    };
  }, [showLowStockModal, showCreatePOModal]);

  const handleRefreshAll = async () => {
    setRefreshing(true);
    await Promise.allSettled([
      fetchReport(),
      fetchAnalytics(trendDays),
      fetchLocations(),
      fetchForecastTrends(forecastDays),
      fetchOperationalWidgets(),
    ]);
    setLastUpdated(new Date());
    setRefreshing(false);
  };

  const handleOpenInboundModal = (p = null) => {
    if (p) {
      const minVal = p.minStockLevel ?? 10;
      const curQty = p.quantity || 0;
      const needVal = Math.max(1, minVal - curQty);
      setInboundProduct(p);
      setInboundNeedQty(needVal);
      setInboundNotes(`Nhập bổ sung tồn kho an toàn cho sản phẩm ${p.name} (SKU: ${p.sku})`);
    } else {
      setInboundProduct(null);
      setInboundNeedQty(10);
      setInboundNotes('');
    }
    setShowCreatePOModal(true);
  };

  // Zone capacity helper
  const getZoneMetricByZoneType = (zoneType, rackCodes) => {
    const locs = locations.filter(
      (l) => l.zone === zoneType || (rackCodes && rackCodes.some((prefix) => l.code.startsWith(prefix))),
    );
    if (locs.length === 0) return { count: 0, used: 0, max: 0, rate: 0 };
    const used = locs.reduce(
      (sum, l) => sum + (l.items?.reduce((s, it) => s + (it.quantity || 0), 0) || 0),
      0,
    );
    const max = locs.reduce((sum, l) => sum + (l.maxCapacity || 60), 0);
    const rate = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
    return { count: locs.length, used, max, rate };
  };

  const zoneHighVal = getZoneMetricByZoneType('ZONE-HIGH-VAL', ['A']);
  const zoneLargeAppliance = getZoneMetricByZoneType('ZONE-LARGE-APPLIANCE', ['B']);
  const zoneAccessories = getZoneMetricByZoneType('ZONE-ACCESSORIES', ['C', 'D']);

  const onRackTotal = zoneHighVal.used + zoneLargeAppliance.used + zoneAccessories.used;
  const totalRackCapacity = zoneHighVal.max + zoneLargeAppliance.max + zoneAccessories.max;
  const overallFillRate =
    totalRackCapacity > 0 ? Math.min(100, Math.round((onRackTotal / totalRackCapacity) * 100)) : 0;
  const unallocatedTotal = Math.max(0, (reportData?.totalStockQuantity || 0) - onRackTotal);

  // Inbound (Cửa 01) & Outbound (Cửa 02) summaries
  const approvedPOs = purchaseOrders.filter((po) => po.status === 'APPROVED' || po.status === 'DRAFT');
  const orderedPOs = purchaseOrders.filter((po) => po.status === 'ORDERED');
  const receivedPOs = purchaseOrders.filter((po) => po.status === 'RECEIVED');
  const pendingInboundPOs = [...approvedPOs, ...orderedPOs];
  const pendingInboundValue = pendingInboundPOs.reduce(
    (sum, po) => sum + (Number(po.totalAmount) || 0),
    0,
  );

  const allocatedOrders = orders.filter((o) => o.status === 'ALLOCATED' || o.status === 'PENDING');
  const packingOrders = orders.filter((o) => o.status === 'PICKING' || o.status === 'PACKED');
  const dispatchedOrders = orders.filter((o) => o.status === 'DISPATCHED');
  const activeOutboundOrders = [...allocatedOrders, ...packingOrders];
  const activeOutboundValue = activeOutboundOrders.reduce(
    (sum, o) => sum + (Number(o.totalAmount) || 0),
    0,
  );

  // KPI Card #4 smart mode
  const monthlyTxCount = reportData?.monthlyTransactionsCount ?? 0;
  const allTimeTxCount =
    reportData?.totalTransactions ??
    (reportData ? (reportData.totalImports || 0) + (reportData.totalExports || 0) : 0);
  const resolvedTxMode =
    txCardMode === 'auto' ? (monthlyTxCount > 0 ? 'month' : 'all') : txCardMode;

  // Urgent Top 5 lowest stock products
  const urgentLowStockItems = [...(reportData?.lowStockItems || [])]
    .sort((a, b) => (a.quantity || 0) - (b.quantity || 0))
    .slice(0, 5);

  // Chart.js theme-safe colors
  const chartTextColor = isDark ? '#e2e8f0' : '#0f172a';
  const chartMutedColor = isDark ? '#94a3b8' : '#475569';
  const chartGridColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.07)';

  // 1. Trend Line Chart
  const trendData = analytics?.transactionTrend
    ? {
        labels: analytics.transactionTrend.map((t) => {
          const parts = String(t.date || '').split('-');
          return parts.length === 3 ? `${parts[2]}/${parts[1]}` : t.date;
        }),
        datasets: [
          {
            label: 'Nhập kho (Cửa 01)',
            data: analytics.transactionTrend.map((t) => t.inbound),
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.16)',
            tension: 0.35,
            fill: true,
            pointRadius: trendDays > 30 ? 0 : 3,
            pointHoverRadius: 5,
            borderWidth: 2.2,
          },
          {
            label: 'Xuất kho (Cửa 02)',
            data: analytics.transactionTrend.map((t) => t.outbound),
            borderColor: '#f97316',
            backgroundColor: 'rgba(249, 115, 22, 0.14)',
            tension: 0.35,
            fill: true,
            pointRadius: trendDays > 30 ? 0 : 3,
            pointHoverRadius: 5,
            borderWidth: 2.2,
          },
        ],
      }
    : null;

  const trendOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: { color: chartTextColor, usePointStyle: true, boxWidth: 8, font: { size: 12 } },
      },
      tooltip: {
        backgroundColor: isDark ? '#0f172a' : '#1e293b',
        titleColor: '#f8fafc',
        bodyColor: '#e2e8f0',
        padding: 10,
        cornerRadius: 8,
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        grid: { color: chartGridColor },
        ticks: { color: chartMutedColor, font: { size: 11 } },
      },
      x: {
        grid: { display: false },
        ticks: {
          color: chartMutedColor,
          maxTicksLimit: trendDays > 30 ? 10 : 8,
          font: { size: 11 },
        },
      },
    },
  };

  // 2. Stock Status Doughnut
  const healthyCount = analytics?.stockStatus?.healthy || 0;
  const lowCount = analytics?.stockStatus?.low || 0;
  const overCount = analytics?.stockStatus?.over || 0;
  const unstockedCount = analytics?.stockStatus?.unstocked || 0;
  const stockedStatusSkus = healthyCount + lowCount + overCount;
  const totalStatusSkus = stockedStatusSkus + unstockedCount;
  const healthyPct = stockedStatusSkus > 0 ? Math.round((healthyCount / stockedStatusSkus) * 100) : 0;

  const stockStatusData = analytics
    ? {
        labels: unstockedCount > 0 ? ['An toàn', 'Cần nhập thêm', 'Dư thừa', 'Chưa nhập kho'] : ['An toàn', 'Cần nhập thêm', 'Dư thừa'],
        datasets: [
          {
            data: unstockedCount > 0 ? [healthyCount, lowCount, overCount, unstockedCount] : [healthyCount, lowCount, overCount],
            backgroundColor: unstockedCount > 0 ? ['#10b981', '#f59e0b', '#6366f1', '#94a3b8'] : ['#10b981', '#f59e0b', '#6366f1'],
            borderColor: isDark ? '#101c44' : '#ffffff',
            borderWidth: 3,
            hoverOffset: 6,
          },
        ],
      }
    : null;

  const stockStatusOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '68%',
    plugins: {
      legend: {
        position: 'bottom',
        labels: { color: chartTextColor, usePointStyle: true, padding: 14, font: { size: 12 } },
      },
    },
  };

  // 3. AI Demand Forecast Area Chart
  const hasForecast =
    forecastTrends &&
    Array.isArray(forecastTrends.aggregatedTrend) &&
    forecastTrends.aggregatedTrend.length > 0;

  const forecastChartData = hasForecast
    ? {
        labels: forecastTrends.aggregatedTrend.map((d) => {
          const parts = String(d.date || '').split('-');
          return parts.length === 3 ? `${parts[2]}/${parts[1]}` : d.date;
        }),
        datasets: [
          {
            label: 'Nhu cầu dự báo AI (món/ngày)',
            data: forecastTrends.aggregatedTrend.map((d) => Number(d.predictedQuantity) || 0),
            borderColor: '#6366f1',
            backgroundColor: 'rgba(99, 102, 241, 0.18)',
            tension: 0.35,
            fill: true,
            pointRadius: forecastDays > 14 ? 2 : 4,
            pointBackgroundColor: '#6366f1',
            borderWidth: 2.4,
          },
        ],
      }
    : null;

  const forecastChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: { color: chartTextColor, usePointStyle: true, boxWidth: 8, font: { size: 12 } },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        grid: { color: chartGridColor },
        ticks: { color: chartMutedColor, font: { size: 11 } },
      },
      x: {
        grid: { display: false },
        ticks: {
          color: chartMutedColor,
          maxTicksLimit: 8,
          font: { size: 11 },
        },
      },
    },
  };

  // 4A. Category Inventory Value Breakdown (Horizontal Bar)
  const sortedCategories = [...(analytics?.categoryBreakdown || [])]
    .sort((a, b) => (b.totalValue || 0) - (a.totalValue || 0))
    .slice(0, 7);

  const categoryChartData =
    sortedCategories.length > 0
      ? {
          labels: sortedCategories.map((c) => c.category || 'Khác'),
          datasets: [
            {
              label: 'Giá trị tồn kho (Tỷ VNĐ)',
              data: sortedCategories.map((c) => Number(((c.totalValue || 0) / 1_000_000_000).toFixed(2))),
              backgroundColor: [
                'rgba(37, 99, 235, 0.82)',
                'rgba(99, 102, 241, 0.82)',
                'rgba(16, 185, 129, 0.82)',
                'rgba(14, 165, 233, 0.82)',
                'rgba(245, 158, 11, 0.82)',
                'rgba(139, 92, 246, 0.82)',
                'rgba(236, 72, 153, 0.82)',
              ],
              borderRadius: 6,
              barThickness: 18,
            },
          ],
        }
      : null;

  const categoryChartOptions = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const cat = sortedCategories[ctx.dataIndex];
            return `${fmtCompactVND(cat?.totalValue)} (${cat?.totalQty || 0} món · ${cat?.count || 0} SKU)`;
          },
        },
      },
    },
    scales: {
      x: {
        beginAtZero: true,
        grid: { color: chartGridColor },
        ticks: {
          color: chartMutedColor,
          font: { size: 11 },
          callback: (val) => `${val} tỷ`,
        },
      },
      y: {
        grid: { display: false },
        ticks: { color: chartTextColor, font: { size: 11, weight: 600 } },
      },
    },
  };

  // 4B. Classic Total Inbound vs Outbound Bar Chart
  const ioCompareData = reportData
    ? {
        labels: ['Tổng Nhập Kho (Cửa 01)', 'Tổng Xuất Kho (Cửa 02)'],
        datasets: [
          {
            label: 'Tổng sản lượng (Món)',
            data: [reportData.totalImports || 0, reportData.totalExports || 0],
            backgroundColor: ['rgba(16, 185, 129, 0.8)', 'rgba(249, 115, 22, 0.8)'],
            borderColor: ['#10b981', '#f97316'],
            borderWidth: 1.5,
            borderRadius: 10,
            maxBarThickness: 72,
          },
        ],
      }
    : null;

  const ioCompareOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
    },
    scales: {
      y: {
        beginAtZero: true,
        grid: { color: chartGridColor },
        ticks: { color: chartMutedColor, font: { size: 11 } },
      },
      x: {
        grid: { display: false },
        ticks: { color: chartTextColor, font: { size: 12, weight: 600 } },
      },
    },
  };

  // Skeleton Loader
  if (loading) {
    return (
      <div className="dashboard-shell animate-slide-up">
        <div className="dash-skeleton" style={{ height: '108px' }} />
        <div className="dash-kpi-grid">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="dash-skeleton" style={{ height: '142px' }} />
          ))}
        </div>
        <div className="dash-docks-grid">
          <div className="dash-skeleton" style={{ height: '190px' }} />
          <div className="dash-skeleton" style={{ height: '190px' }} />
        </div>
        <div className="dash-skeleton" style={{ height: '175px' }} />
      </div>
    );
  }

  const healthSummary = systemHealth?.summary;
  const allServicesHealthy = healthSummary ? healthSummary.down === 0 : true;

  return (
    <div className="dashboard-shell animate-slide-up">
      {/* ============ 1. HERO COMMAND CENTER HEADER ============ */}
      <div className="dash-hero">
        <div className="dash-hero-left">
          <div className="dash-status-row">
            {canSystemRead && healthSummary && (
              <button
                type="button"
                className={`dash-health-pill ${allServicesHealthy ? '' : 'degraded'}`}
                onClick={() => navigate('/system-health')}
                title="Xem chi tiết trạng thái các dịch vụ hệ thống"
              >
                <span className="dash-pulse-dot" />
                <span>
                  Hệ thống: {healthSummary.up}/{healthSummary.total} Dịch vụ{' '}
                  {allServicesHealthy ? 'hoạt động' : 'cần kiểm tra'}
                </span>
              </button>
            )}
            {lastUpdated && (
              <span className="dash-updated-pill">
                <Clock size={12} />
                Cập nhật lúc {lastUpdated.toLocaleTimeString('vi-VN')}
              </span>
            )}
          </div>

          <h1 className="text-title" style={{ margin: 0, fontSize: 'clamp(1.4rem, 2.2vw, 1.85rem)' }}>
            Trung Tâm Điều Hành Kho Hàng
          </h1>
          <p className="text-subtitle" style={{ fontSize: '0.88rem', marginTop: '0.3rem', marginBottom: 0 }}>
            Tổng quan tồn kho, điều phối 2 cổng Nhập/Xuất, không gian lưu trữ và dự báo nhu cầu AI thời gian thực.
          </p>
        </div>

        <div className="dash-quick-actions">
          {canProcurementCreate && (
            <button
              type="button"
              className="btn btn-primary dash-quick-btn"
              onClick={() => handleOpenInboundModal(null)}
            >
              <ShoppingBag size={16} />
              <span>Đặt hàng NCC</span>
            </button>
          )}
          {canOrdersCreate && (
            <button
              type="button"
              className="btn btn-outline dash-quick-btn"
              onClick={() => navigate('/orders')}
              style={{ background: 'var(--bg-secondary)' }}
            >
              <ShoppingCart size={16} color="var(--accent-primary)" />
              <span>Đơn xuất kho</span>
            </button>
          )}
          {canLocationsRead && (
            <button
              type="button"
              className="btn btn-outline dash-quick-btn"
              onClick={() => navigate('/warehouse-map?unallocated=1')}
              style={{ background: 'var(--bg-secondary)' }}
            >
              <Layers size={16} color="#d97706" />
              <span>Xếp kệ hàng chờ</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline dash-quick-btn"
            onClick={handleRefreshAll}
            disabled={refreshing}
            style={{ background: 'var(--bg-secondary)' }}
            title="Làm mới toàn bộ số liệu trang chủ"
          >
            <RefreshCw size={15} className={refreshing ? 'dash-spin' : ''} />
            <span>{refreshing ? 'Đang tải...' : 'Làm mới'}</span>
          </button>
        </div>
      </div>

      {/* ============ 2. 4 INTERACTIVE EXECUTIVE KPI CARDS ============ */}
      {reportData && (
        <div className="dash-kpi-grid">
          {/* CARD 1: TOTAL SKUs + VALUATION */}
          <div
            className={`dash-kpi-card ${canInventoryRead ? 'clickable' : ''}`}
            onClick={() => canInventoryRead && navigate('/inventory')}
            title={
              reportData.totalInventoryValue
                ? `Tổng giá trị kho: ${fmtVND(reportData.totalInventoryValue)}`
                : undefined
            }
          >
            <div className="dash-kpi-top">
              <div>
                <h3 className="dash-kpi-label">Tổng Danh Mục Sản Phẩm</h3>
                <div className="dash-kpi-value">
                  <span>{reportData.totalProducts || 0}</span>
                  <span className="dash-kpi-unit">SKU</span>
                </div>
              </div>
              <div className="dash-kpi-icon" style={{ background: 'var(--accent-light)', color: 'var(--accent-primary)' }}>
                <Package size={26} />
              </div>
            </div>
            <div className="dash-kpi-footer">
              <span>
                Giá trị kho:{' '}
                <strong style={{ color: 'var(--accent-primary)' }}>
                  {fmtCompactVND(reportData.totalInventoryValue)}
                </strong>
              </span>
              {canInventoryRead && <ArrowRight size={14} color="var(--text-secondary)" />}
            </div>
          </div>

          {/* CARD 2: PHYSICAL STOCK + RACK vs UNALLOCATED SPLIT */}
          <div
            className={`dash-kpi-card ${canLocationsRead ? 'clickable' : ''}`}
            onClick={() => canLocationsRead && navigate('/warehouse-map')}
          >
            <div className="dash-kpi-top">
              <div>
                <h3 className="dash-kpi-label">Tổng Tồn Kho Vật Lý</h3>
                <div className="dash-kpi-value">
                  <span>{(reportData.totalStockQuantity || 0).toLocaleString('vi-VN')}</span>
                  <span className="dash-kpi-unit">món</span>
                </div>
              </div>
              <div className="dash-kpi-icon" style={{ background: 'rgba(99, 102, 241, 0.14)', color: '#6366f1' }}>
                <Database size={26} />
              </div>
            </div>
            <div className="dash-kpi-footer">
              <span>
                Trên kệ: <strong style={{ color: 'var(--text-primary)' }}>{onRackTotal.toLocaleString('vi-VN')}</strong>
                {' · '}
                Chờ kệ:{' '}
                <strong style={{ color: unallocatedTotal > 0 ? 'var(--warning)' : 'var(--success)' }}>
                  {unallocatedTotal.toLocaleString('vi-VN')}
                </strong>
              </span>
              {canLocationsRead && <ArrowRight size={14} color="var(--text-secondary)" />}
            </div>
          </div>

          {/* CARD 3: LOW STOCK REORDER NEEDED */}
          <div
            className={`dash-kpi-card clickable ${(reportData.lowStock || 0) > 0 ? 'alert-accent' : ''}`}
            onClick={() => setShowLowStockModal(true)}
            title="Nhấp để xem danh sách mặt hàng cần nhập thêm"
          >
            <div className="dash-kpi-top">
              <div>
                <h3 className="dash-kpi-label">Mặt Hàng Cần Nhập Thêm</h3>
                <div className="dash-kpi-value" style={{ color: 'var(--warning)' }}>
                  <span>{reportData.lowStock || 0}</span>
                  <span className="dash-kpi-unit">mặt hàng</span>
                </div>
              </div>
              <div className="dash-kpi-icon" style={{ background: 'var(--warning-light)', color: 'var(--warning)' }}>
                <AlertTriangle size={26} />
              </div>
            </div>
            <div className="dash-kpi-footer">
              <span>
                {canProcurementRead ? (
                  <>
                    PO đang chờ về:{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>{pendingInboundPOs.length} đơn</strong>
                  </>
                ) : (
                  'Dưới định mức tồn an toàn'
                )}
              </span>
              <span style={{ color: 'var(--warning)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                Xem <ArrowRight size={13} />
              </span>
            </div>
          </div>

          {/* CARD 4: WAREHOUSE TRANSACTIONS (MONTH / ALL-TIME SWITCH) */}
          <div
            className={`dash-kpi-card ${canTxRead ? 'clickable' : ''}`}
            onClick={() => canTxRead && navigate('/transactions')}
          >
            <div className="dash-kpi-top">
              <div>
                <h3 className="dash-kpi-label">
                  {resolvedTxMode === 'month' ? 'Giao Dịch Trong Tháng' : 'Tổng Giao Dịch Sổ Cái'}
                </h3>
                <div className="dash-kpi-value" style={{ color: 'var(--success)' }}>
                  <span>
                    {(resolvedTxMode === 'month' ? monthlyTxCount : allTimeTxCount).toLocaleString('vi-VN')}
                  </span>
                  <span className="dash-kpi-unit">GD</span>
                </div>
              </div>
              <div className="dash-kpi-icon" style={{ background: 'var(--success-light)', color: 'var(--success)' }}>
                <ArrowLeftRight size={26} />
              </div>
            </div>
            <div className="dash-kpi-footer">
              <div className="dash-pill-group" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className={`dash-pill-btn ${resolvedTxMode === 'month' ? 'active' : ''}`}
                  onClick={() => setTxCardMode('month')}
                >
                  Tháng này ({monthlyTxCount})
                </button>
                <button
                  type="button"
                  className={`dash-pill-btn ${resolvedTxMode === 'all' ? 'active' : ''}`}
                  onClick={() => setTxCardMode('all')}
                >
                  Tất cả
                </button>
              </div>
              {canTxRead && <ArrowRight size={14} color="var(--text-secondary)" />}
            </div>
          </div>
        </div>
      )}

      {/* ============ 3. LIVE 2-DOCK OPERATIONS STRIP (CỬA 01 IN / CỬA 02 OUT) ============ */}
      {(canProcurementRead || canOrdersRead) && (
        <div className="dash-docks-grid">
          {canProcurementRead && (
            <div className="dash-dock-card inbound">
              <div className="dash-dock-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      background: 'var(--success-light)',
                      color: 'var(--success)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <ArrowDownToLine size={20} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      Luồng Nhập Kho — CỬA 01 - IN
                    </h3>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Chờ tiếp nhận: <strong style={{ color: 'var(--success)' }}>{fmtCompactVND(pendingInboundValue)}</strong>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem' }}
                  onClick={() => navigate('/procurement')}
                >
                  Quản lý Cửa 01 <ArrowRight size={13} />
                </button>
              </div>

              <div className="dash-dock-stats">
                <div className="dash-dock-stat">
                  <div className="dash-dock-stat-label">Chờ giao hàng</div>
                  <div className="dash-dock-stat-val" style={{ color: 'var(--accent-primary)' }}>
                    {approvedPOs.length}
                  </div>
                </div>
                <div className="dash-dock-stat">
                  <div className="dash-dock-stat-label">Đang vận chuyển</div>
                  <div className="dash-dock-stat-val" style={{ color: '#8b5cf6' }}>
                    {orderedPOs.length}
                  </div>
                </div>
                <div className="dash-dock-stat">
                  <div className="dash-dock-stat-label">Đã nhập kho</div>
                  <div className="dash-dock-stat-val" style={{ color: 'var(--success)' }}>
                    {receivedPOs.length}
                  </div>
                </div>
              </div>

              {pendingInboundPOs.length > 0 ? (
                <div className="dash-mini-list">
                  {pendingInboundPOs.slice(0, 2).map((po) => {
                    const meta = PO_STATUS_META[po.status] || PO_STATUS_META.APPROVED;
                    return (
                      <div
                        key={po.id}
                        className="dash-mini-row"
                        onClick={() => navigate('/procurement')}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{po.poNumber}</div>
                          <div
                            style={{
                              fontSize: '0.74rem',
                              color: 'var(--text-secondary)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {po.supplierName}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                            {fmtCompactVND(po.totalAmount)}
                          </div>
                          <span
                            style={{
                              display: 'inline-block',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              padding: '1px 7px',
                              borderRadius: 999,
                              color: meta.color,
                              background: meta.bg,
                            }}
                          >
                            {meta.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', padding: '0.4rem 0' }}>
                  Không có đơn đặt hàng NCC nào đang chờ tiếp nhận.
                </div>
              )}
            </div>
          )}

          {canOrdersRead && (
            <div className="dash-dock-card outbound">
              <div className="dash-dock-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      background: 'var(--accent-light)',
                      color: 'var(--accent-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Truck size={20} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      Luồng Xuất Kho — CỬA 02 - OUT
                    </h3>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Đang xử lý: <strong style={{ color: 'var(--accent-primary)' }}>{fmtCompactVND(activeOutboundValue)}</strong>
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem' }}
                  onClick={() => navigate('/orders')}
                >
                  Điều phối Cửa 02 <ArrowRight size={13} />
                </button>
              </div>

              <div className="dash-dock-stats">
                <div className="dash-dock-stat">
                  <div className="dash-dock-stat-label">Chờ xuất kho</div>
                  <div className="dash-dock-stat-val" style={{ color: 'var(--accent-primary)' }}>
                    {activeOutboundOrders.length}
                  </div>
                </div>
                <div className="dash-dock-stat">
                  <div className="dash-dock-stat-label">Đã xuất kho</div>
                  <div className="dash-dock-stat-val" style={{ color: 'var(--success)' }}>
                    {dispatchedOrders.length}
                  </div>
                </div>
                <div className="dash-dock-stat">
                  <div className="dash-dock-stat-label">Hết hàng / Hủy</div>
                  <div className="dash-dock-stat-val" style={{ color: 'var(--text-secondary)' }}>
                    {orders.filter((o) => o.status === 'OUT_OF_STOCK' || o.status === 'CANCELLED').length}
                  </div>
                </div>
              </div>

              {activeOutboundOrders.length > 0 ? (
                <div className="dash-mini-list">
                  {activeOutboundOrders.slice(0, 2).map((ord) => {
                    const meta = ORDER_STATUS_META[ord.status] || ORDER_STATUS_META.ALLOCATED;
                    return (
                      <div
                        key={ord.id}
                        className="dash-mini-row"
                        onClick={() => navigate('/orders')}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{ord.orderNumber}</div>
                          <div
                            style={{
                              fontSize: '0.74rem',
                              color: 'var(--text-secondary)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {ord.customerName}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                            {fmtCompactVND(ord.totalAmount)}
                          </div>
                          <span
                            style={{
                              display: 'inline-block',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              padding: '1px 7px',
                              borderRadius: 999,
                              color: meta.color,
                              background: meta.bg,
                            }}
                          >
                            {meta.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', padding: '0.4rem 0' }}>
                  Tất cả đơn hàng đã được xử lý xuất xưởng.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ============ 4. INTERACTIVE RACK CAPACITY OVERVIEW ============ */}
      <div className="glass-card" style={{ padding: '1.35rem 1.5rem', borderLeft: '4px solid var(--accent-primary)' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            marginBottom: '1.15rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <Layers size={22} color="var(--accent-primary)" />
            <div>
              <h3 className="text-title" style={{ fontSize: '1.08rem', margin: 0 }}>
                Tổng Quan Tỷ Lệ Lấp Đầy Kho ({locations.length} Tầng Kệ)
              </h3>
              <p style={{ fontSize: '0.79rem', color: 'var(--text-secondary)', margin: 0 }}>
                Tổng lấp đầy toàn kho: <strong>{overallFillRate}%</strong> ({onRackTotal.toLocaleString('vi-VN')} /{' '}
                {totalRackCapacity.toLocaleString('vi-VN')} chỗ) — Nhấp vào từng phân khu để mở Sơ đồ 2D
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {unallocatedTotal > 0 && canLocationsRead && (
              <button
                type="button"
                onClick={() => navigate('/warehouse-map?unallocated=1')}
                style={{
                  background: 'rgba(245, 158, 11, 0.14)',
                  color: '#d97706',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  borderRadius: 999,
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  padding: '0.32rem 0.78rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
                title="Mở ngay danh sách hàng chờ phân kệ trên Sơ đồ Kệ kho"
              >
                <span>Chờ xếp kệ: {unallocatedTotal.toLocaleString('vi-VN')} món</span>
                <ArrowRight size={13} />
              </button>
            )}
            {canLocationsRead && (
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '0.32rem 0.72rem', fontSize: '0.78rem' }}
                onClick={() => navigate('/warehouse-map')}
              >
                Mở Sơ Đồ 2D <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>

        <div className="dash-zones-grid">
          {/* ZONE 1 */}
          <div
            className="dash-zone-card"
            style={{ background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.32)' }}
            onClick={() => canLocationsRead && navigate('/warehouse-map?zone=ZONE-HIGH-VAL')}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
              <span style={{ fontWeight: 800, fontSize: '0.84rem', color: '#10b981' }}>KHU NHẶT HÀNG NHANH (A1 & A2)</span>
              <span className="badge" style={{ background: '#10b981', color: '#fff', fontSize: '0.68rem', fontWeight: 800 }}>
                {zoneHighVal.rate}%
              </span>
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginBottom: '0.55rem' }}>
              {zoneHighVal.count} Tầng A01 → A06 (Laptop & Smartphones)
            </div>
            <div style={{ height: '8px', background: 'var(--bg-secondary)', borderRadius: '4px', overflow: 'hidden', marginBottom: '0.45rem' }}>
              <div style={{ width: `${zoneHighVal.rate}%`, height: '100%', background: '#10b981', transition: 'width 0.4s ease' }} />
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
              <span>Đã lưu: <b>{zoneHighVal.used} món</b></span>
              <span>Còn trống: <b style={{ color: '#10b981' }}>{Math.max(0, zoneHighVal.max - zoneHighVal.used)} chỗ</b></span>
            </div>
          </div>

          {/* ZONE 2 */}
          <div
            className="dash-zone-card"
            style={{ background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.32)' }}
            onClick={() => canLocationsRead && navigate('/warehouse-map?zone=ZONE-LARGE-APPLIANCE')}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
              <span style={{ fontWeight: 800, fontSize: '0.84rem', color: '#3b82f6' }}>KHU LUÂN CHUYỂN VỪA (B1 & B2)</span>
              <span className="badge" style={{ background: '#3b82f6', color: '#fff', fontSize: '0.68rem', fontWeight: 800 }}>
                {zoneLargeAppliance.rate}%
              </span>
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginBottom: '0.55rem' }}>
              {zoneLargeAppliance.count} Tầng B01 → B08 (Tivi, Tủ Lạnh & Máy Giặt)
            </div>
            <div style={{ height: '8px', background: 'var(--bg-secondary)', borderRadius: '4px', overflow: 'hidden', marginBottom: '0.45rem' }}>
              <div style={{ width: `${zoneLargeAppliance.rate}%`, height: '100%', background: '#3b82f6', transition: 'width 0.4s ease' }} />
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
              <span>Đã lưu: <b>{zoneLargeAppliance.used} món</b></span>
              <span>Còn trống: <b style={{ color: '#3b82f6' }}>{Math.max(0, zoneLargeAppliance.max - zoneLargeAppliance.used)} chỗ</b></span>
            </div>
          </div>

          {/* ZONE 3 */}
          <div
            className="dash-zone-card"
            style={{ background: 'rgba(139, 92, 246, 0.08)', border: '1px solid rgba(139, 92, 246, 0.32)' }}
            onClick={() => canLocationsRead && navigate('/warehouse-map?zone=ZONE-ACCESSORIES')}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
              <span style={{ fontWeight: 800, fontSize: '0.84rem', color: '#8b5cf6' }}>KHU MẬT ĐỘ CAO (KỆ C & KỆ D)</span>
              <span className="badge" style={{ background: '#8b5cf6', color: '#fff', fontSize: '0.68rem', fontWeight: 800 }}>
                {zoneAccessories.rate}%
              </span>
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginBottom: '0.55rem' }}>
              {zoneAccessories.count} Tầng C01 → C04 & D01 → D03 (Phụ Kiện & Bảo Hành)
            </div>
            <div style={{ height: '8px', background: 'var(--bg-secondary)', borderRadius: '4px', overflow: 'hidden', marginBottom: '0.45rem' }}>
              <div style={{ width: `${zoneAccessories.rate}%`, height: '100%', background: '#8b5cf6', transition: 'width 0.4s ease' }} />
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
              <span>Đã lưu: <b>{zoneAccessories.used} món</b></span>
              <span>Còn trống: <b style={{ color: '#8b5cf6' }}>{Math.max(0, zoneAccessories.max - zoneAccessories.used)} chỗ</b></span>
            </div>
          </div>
        </div>
      </div>

      {/* ============ 5. BALANCED ANALYTICS & AI FORECAST CHARTS ============ */}
      {analytics && (
        <>
          <div className="dash-charts-row-1">
            {/* Wide Trend Chart with 14 / 30 / 90 day toggle */}
            <div className="dash-panel-card">
              <div className="dash-panel-header">
                <h3 className="dash-panel-title">
                  <TrendingUp size={19} color="var(--accent-primary)" />
                  <span>Xu Hướng Biến Động Nhập / Xuất ({trendDays} ngày)</span>
                </h3>
                <div className="dash-pill-group">
                  {[14, 30, 90].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`dash-pill-btn ${trendDays === d ? 'active' : ''}`}
                      onClick={() => {
                        userPickedTrendRef.current = true;
                        setTrendDays(d);
                      }}
                    >
                      {d} ngày
                    </button>
                  ))}
                </div>
              </div>
              <div className="dash-chart-box" style={{ opacity: analyticsLoading ? 0.55 : 1, transition: 'opacity 0.2s' }}>
                {trendData && <Line options={trendOptions} data={trendData} />}
              </div>
            </div>

            {/* Doughnut Stock Health with Center KPI */}
            <div className="dash-panel-card">
              <div className="dash-panel-header">
                <h3 className="dash-panel-title">
                  <PieChart size={19} color="var(--success)" />
                  <span>Sức Khỏe Tồn Kho</span>
                </h3>
                <span className="badge badge-outline" style={{ fontSize: '0.72rem' }}>
                  {totalStatusSkus} SKU
                </span>
              </div>
              <div className="dash-doughnut-wrap">
                {stockStatusData && <Doughnut options={stockStatusOptions} data={stockStatusData} />}
                <div className="dash-doughnut-center">
                  <span style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--success)', lineHeight: 1 }}>
                    {healthyPct}%
                  </span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, marginTop: 2 }}>
                    An toàn
                  </span>
                </div>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-around',
                  paddingTop: '0.5rem',
                  borderTop: '1px solid var(--border-color)',
                  fontSize: '0.78rem',
                }}
              >
                <div style={{ textAlign: 'center' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem' }}>An toàn</div>
                  <strong style={{ color: 'var(--success)' }}>{healthyCount}</strong>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem' }}>Cần nhập</div>
                  <strong style={{ color: 'var(--warning)' }}>{lowCount}</strong>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem' }}>Dư thừa</div>
                  <strong style={{ color: '#6366f1' }}>{overCount}</strong>
                </div>
                {unstockedCount > 0 && (
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem' }}>Chưa nhập</div>
                    <strong style={{ color: '#64748b' }}>{unstockedCount}</strong>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="dash-charts-row-2">
            {/* AI Demand Forecast Panel (XGBoost) */}
            {canForecastRead && (
              <div className="dash-panel-card">
                <div className="dash-panel-header">
                  <h3 className="dash-panel-title">
                    <Sparkles size={19} color="#6366f1" />
                    <span>Dự Báo Nhu Cầu Tiêu Thụ AI ({forecastDays} ngày tới)</span>
                  </h3>
                  <div className="dash-pill-group">
                    {[7, 14, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`dash-pill-btn ${forecastDays === d ? 'active' : ''}`}
                        onClick={() => setForecastDays(d)}
                      >
                        {d} ngày
                      </button>
                    ))}
                  </div>
                </div>

                {forecastLoading && !hasForecast ? (
                  <div className="dash-skeleton" style={{ height: '240px' }} />
                ) : hasForecast ? (
                  <>
                    <div className="dash-chart-box" style={{ height: '205px', opacity: forecastLoading ? 0.55 : 1 }}>
                      <Line options={forecastChartOptions} data={forecastChartData} />
                    </div>
                    {Array.isArray(forecastTrends.products) && forecastTrends.products.length > 0 && (
                      <div className="dash-forecast-list">
                        <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                          Top sản phẩm tiêu thụ dự kiến ({forecastDays} ngày)
                        </div>
                        {forecastTrends.products.slice(0, 3).map((fp) => (
                          <div
                            key={fp.productId || fp.sku}
                            className="dash-forecast-row"
                            onClick={() => fp.sku && navigate(`/products/${encodeURIComponent(fp.sku)}`)}
                            title="Xem chi tiết phân tích EOQ/ROP & dự báo AI"
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div
                                style={{
                                  fontWeight: 700,
                                  color: 'var(--text-primary)',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {fp.name}
                              </div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                SKU: {fp.sku} · Tồn hiện tại: <b>{fp.currentStock ?? 0}</b>
                              </div>
                            </div>
                            <span
                              className="badge"
                              style={{
                                background: 'rgba(99, 102, 241, 0.14)',
                                color: '#6366f1',
                                fontWeight: 700,
                                fontSize: '0.74rem',
                                flexShrink: 0,
                              }}
                            >
                              ~{Math.round((Number(fp.totalForecast) || 0) * 10) / 10} món
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                    Đang tích lũy dữ liệu lưu chuyển kho cho mô hình dự báo AI.
                  </div>
                )}
              </div>
            )}

            {/* Category Valuation / Inbound-Outbound Comparison Switcher */}
            <div className="dash-panel-card">
              <div className="dash-panel-header">
                <h3 className="dash-panel-title">
                  <BarChart3 size={19} color="var(--accent-primary)" />
                  <span>
                    {compareChartTab === 'category'
                      ? 'Giá Trị Tồn Kho Theo Danh Mục'
                      : 'Tương Quan Tổng Nhập / Xuất Kho'}
                  </span>
                </h3>
                <div className="dash-pill-group">
                  <button
                    type="button"
                    className={`dash-pill-btn ${compareChartTab === 'category' ? 'active' : ''}`}
                    onClick={() => setCompareChartTab('category')}
                  >
                    Theo danh mục
                  </button>
                  <button
                    type="button"
                    className={`dash-pill-btn ${compareChartTab === 'io' ? 'active' : ''}`}
                    onClick={() => setCompareChartTab('io')}
                  >
                    Nhập vs Xuất
                  </button>
                </div>
              </div>

              <div className="dash-chart-box" style={{ height: '310px' }}>
                {compareChartTab === 'category' && categoryChartData ? (
                  <Bar options={categoryChartOptions} data={categoryChartData} />
                ) : (
                  ioCompareData && <Bar options={ioCompareOptions} data={ioCompareData} />
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ============ 6. ACTIONABLE OPERATIONS FEEDS (URGENT REORDER & RECENT ACTIVITY) ============ */}
      <div className="dash-feeds-grid">
        {/* Urgent Low-Stock Action List */}
        <div className="dash-panel-card">
          <div className="dash-panel-header">
            <h3 className="dash-panel-title">
              <AlertTriangle size={19} color="var(--warning)" />
              <span>Ưu Tiên Đặt Hàng Gấp</span>
            </h3>
            <button
              type="button"
              className="btn btn-outline"
              style={{ padding: '0.32rem 0.7rem', fontSize: '0.78rem' }}
              onClick={() => setShowLowStockModal(true)}
            >
              Xem tất cả ({reportData?.lowStock || 0}) <ArrowRight size={13} />
            </button>
          </div>

          {urgentLowStockItems.length > 0 ? (
            <div className="dash-feed-list">
              {urgentLowStockItems.map((p) => {
                const cur = p.quantity || 0;
                const min = p.minStockLevel ?? 10;
                const need = Math.max(1, min - cur);
                const pct = min > 0 ? Math.min(100, Math.round((cur / min) * 100)) : 0;
                return (
                  <div key={p.id || p.sku} className="dash-urgent-item">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: '0.86rem',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        onClick={() => p.sku && navigate(`/products/${encodeURIComponent(p.sku)}`)}
                        title={p.name}
                      >
                        {p.name}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem', fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        <span>{p.sku}</span>
                        <span>·</span>
                        <span style={{ color: cur === 0 ? 'var(--danger)' : 'var(--warning)', fontWeight: 700 }}>
                          Tồn: {cur}/{min} {formatUnitVi(p.unit)}
                        </span>
                      </div>
                      <div style={{ height: '5px', background: 'var(--bg-secondary)', borderRadius: 4, overflow: 'hidden', marginTop: '0.35rem', maxWidth: '220px' }}>
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            background: cur === 0 ? 'var(--danger)' : 'var(--warning)',
                          }}
                        />
                      </div>
                    </div>
                    {canProcurementCreate && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{
                          padding: '0.38rem 0.75rem',
                          fontSize: '0.78rem',
                          gap: 5,
                          flexShrink: 0,
                          whiteSpace: 'nowrap',
                        }}
                        onClick={() => handleOpenInboundModal(p)}
                      >
                        <Plus size={14} /> Đặt +{need}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-secondary)' }}>
              <CheckCircle2 size={34} color="var(--success)" style={{ marginBottom: '0.5rem' }} />
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                Toàn bộ kho hàng đang ở mức an toàn!
              </div>
            </div>
          )}
        </div>

        {/* Live Recent Warehouse Activity Feed */}
        {canTxRead && (
          <div className="dash-panel-card">
            <div className="dash-panel-header">
              <h3 className="dash-panel-title">
                <Activity size={19} color="var(--accent-primary)" />
                <span>Nhật Ký Giao Dịch Kho Gần Đây</span>
              </h3>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '0.32rem 0.7rem', fontSize: '0.78rem' }}
                onClick={() => navigate('/transactions')}
              >
                Sổ cái đầy đủ <ArrowRight size={13} />
              </button>
            </div>

            {recentTxs.length > 0 ? (
              <div className="dash-feed-list">
                {recentTxs.map((tx) => {
                  const isInbound = tx.type === 'INBOUND';
                  const isOutbound = tx.type === 'OUTBOUND';
                  const isTransfer = tx.type === 'TRANSFER';
                  const color = isInbound
                    ? '#10b981'
                    : isOutbound
                      ? '#f97316'
                      : isTransfer
                        ? '#2563eb'
                        : '#8b5cf6';
                  const bg = isInbound
                    ? 'rgba(16, 185, 129, 0.14)'
                    : isOutbound
                      ? 'rgba(249, 115, 22, 0.14)'
                      : isTransfer
                        ? 'rgba(37, 99, 235, 0.14)'
                        : 'rgba(139, 92, 246, 0.14)';
                  const IconComp = isInbound
                    ? ArrowDownToLine
                    : isOutbound
                      ? Truck
                      : isTransfer
                        ? Repeat
                        : ClipboardList;
                  const qtyPrefix = isInbound ? '+' : isOutbound ? '-' : isTransfer ? '⇄ ' : '';
                  const routeLabel = isInbound
                    ? `Cửa 01 → ${formatLocationVi(tx.locationTo)}`
                    : isOutbound
                      ? `${formatLocationVi(tx.locationFrom)} → Cửa 02`
                      : isTransfer
                        ? `${formatLocationVi(tx.locationFrom)} → ${formatLocationVi(tx.locationTo)}`
                        : `Kiểm kê tại ${formatLocationVi(tx.locationTo || tx.locationFrom)}`;

                  return (
                    <div key={tx.id} className="dash-activity-item">
                      <div className="dash-activity-icon" style={{ background: bg, color }}>
                        <IconComp size={16} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: '0.84rem',
                            color: 'var(--text-primary)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title={tx.productName || tx.productSku}
                        >
                          {tx.productName || 'Sản phẩm ngừng kinh doanh'}
                        </div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                          {routeLabel} · {fmtRelativeTime(tx.createdAt)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <span
                          style={{
                            fontWeight: 800,
                            fontSize: '0.84rem',
                            color,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {qtyPrefix}
                          {tx.quantity} {formatUnitVi(tx.productUnit)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                Chưa có giao dịch kho nào được ghi nhận.
              </div>
            )}
          </div>
        )}
      </div>

      {/* ============ LOW STOCK ITEMS FULL MODAL ============ */}
      {showLowStockModal && ReactDOM.createPortal(
        <div
          style={{
            position: 'fixed',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            width: '100vw',
            height: '100vh',
            background: 'rgba(7, 13, 36, 0.75)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '1rem',
            margin: 0,
            boxSizing: 'border-box',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowLowStockModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="glass-card animate-scale-in"
            style={{
              maxWidth: 'min(1440px, 98vw)',
              width: '98vw',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '1.25rem 1.5rem',
              borderRadius: '16px',
              background: 'var(--bg-secondary, #ffffff)',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.45)',
              border: '1.5px solid var(--border-color)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <AlertTriangle size={26} color="var(--warning)" />
                <div>
                  <h3 className="text-title" style={{ fontSize: '1.35rem', margin: 0, color: 'var(--text-primary)' }}>
                    Danh Sách Mặt Hàng Cần Nhập Thêm
                  </h3>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Các sản phẩm có số lượng tồn kho dưới ngưỡng an toàn (Min Stock Level)
                  </span>
                </div>
              </div>
              <button type="button" className="btn btn-outline" onClick={() => setShowLowStockModal(false)}>
                ✕ Đóng
              </button>
            </div>

            {reportData?.lowStockItems && reportData.lowStockItems.length > 0 ? (
              <div className="table-container" style={{ overflowX: 'auto' }}>
                <table className="data-table" style={{ width: '100%', fontSize: '0.86rem' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'center', width: '45px', padding: '0.75rem 0.5rem' }}>STT</th>
                      <th style={{ minWidth: '160px', padding: '0.75rem 0.65rem' }}>Sản Phẩm</th>
                      <th style={{ minWidth: '105px', padding: '0.75rem 0.65rem' }}>Danh Mục</th>
                      <th style={{ textAlign: 'center', minWidth: '90px', whiteSpace: 'nowrap', padding: '0.75rem 0.5rem' }}>Tồn Hiện Tại</th>
                      <th style={{ textAlign: 'center', minWidth: '90px', whiteSpace: 'nowrap', padding: '0.75rem 0.5rem' }}>Ngưỡng An Toàn</th>
                      <th style={{ textAlign: 'center', minWidth: '90px', whiteSpace: 'nowrap', padding: '0.75rem 0.5rem' }}>Cần Bổ Sung</th>
                      <th style={{ textAlign: 'right', minWidth: '95px', whiteSpace: 'nowrap', padding: '0.75rem 0.65rem' }}>Đơn Giá</th>
                      <th style={{ textAlign: 'right', minWidth: '110px', whiteSpace: 'nowrap', padding: '0.75rem 0.65rem' }}>Chi Phí Dự Kiến</th>
                      {canProcurementCreate && (
                        <th style={{ textAlign: 'center', width: '135px', minWidth: '135px', whiteSpace: 'nowrap', padding: '0.75rem 0.65rem' }}>Thao Tác</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.lowStockItems.map((p, index) => {
                      const minVal = p.minStockLevel ?? 10;
                      const curQty = p.quantity || 0;
                      const needQty = Math.max(0, minVal - curQty);
                      const unitPrice = parseFloat(p.price) || 0;
                      const estCost = needQty * unitPrice;
                      const unitLabel = formatUnitVi(p.unit);

                      return (
                        <tr key={p.id || index}>
                          <td style={{ textAlign: 'center', fontWeight: 600 }}>{index + 1}</td>
                          <td>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{p.name}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>SKU: {p.sku}</div>
                          </td>
                          <td>
                            <span className="badge badge-outline" style={{ fontSize: '0.75rem' }}>{p.category || 'Khác'}</span>
                          </td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            <span className="badge badge-danger" style={{ fontWeight: 700 }}>{curQty} {unitLabel}</span>
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            {minVal} {unitLabel}
                          </td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            <strong style={{ color: 'var(--warning)', fontSize: '0.95rem' }}>+{needQty} {unitLabel}</strong>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 500, whiteSpace: 'nowrap' }}>{fmtVND(unitPrice)}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-primary)', whiteSpace: 'nowrap' }}>{fmtVND(estCost)}</td>
                          {canProcurementCreate && (
                            <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{
                                  padding: '0.42rem 0.85rem',
                                  fontSize: '0.82rem',
                                  fontWeight: 600,
                                  background: 'var(--success)',
                                  color: '#ffffff',
                                  whiteSpace: 'nowrap',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  borderRadius: '8px',
                                  boxShadow: '0 2px 6px rgba(16, 185, 129, 0.3)',
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                }}
                                onClick={() => {
                                  setShowLowStockModal(false);
                                  handleOpenInboundModal(p);
                                }}
                              >
                                <Plus size={15} /> Nhập Hàng
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                Tất cả sản phẩm trong kho hiện tại đều đạt số lượng an toàn!
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}

      {/* ============ CREATE REPLENISHMENT PO MODAL ============ */}
      <CreatePurchaseOrderModal
        isOpen={showCreatePOModal}
        onClose={() => {
          setShowCreatePOModal(false);
          setInboundProduct(null);
        }}
        title={inboundProduct ? 'Tạo Giao Dịch Nhập Kho Mới' : 'Tạo Đơn Đặt Hàng Mới'}
        subtitle={
          <>
            Lập đơn đặt hàng nhập kho từ nhà cung cấp chính hãng qua{' '}
            <strong>CỬA 01 - IN (CẢNG TIẾP NHẬN A)</strong>
          </>
        }
        submitLabel="Tạo đơn đặt hàng mới"
        initialProductId={inboundProduct?.id || ''}
        initialProduct={inboundProduct}
        initialQuantity={inboundNeedQty}
        initialNotes={inboundNotes}
        onSuccess={() => {
          fetchReport();
          fetchAnalytics(trendDays);
          fetchOperationalWidgets();
        }}
      />
    </div>
  );
};

export default Dashboard;
