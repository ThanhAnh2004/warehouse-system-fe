import React, { useState, useEffect, useMemo, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/client';
import { AuthContext } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import CreatePurchaseOrderModal from '../components/CreatePurchaseOrderModal';
import {
  Bell,
  Check,
  CheckCheck,
  Trash2,
  RefreshCw,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  PackageX,
  Search,
  ShoppingBag,
  ShoppingCart,
  ExternalLink,
  Layers,
  Clock,
  ArrowUpDown,
  MapPin,
  DollarSign,
  ShieldAlert,
} from 'lucide-react';
import './Alerts.css';

const ZONE_NAMES = {
  'ZONE-HIGH-VAL': 'Khu Thiết Bị Công Nghệ (Kệ A)',
  'ZONE-LARGE-APPLIANCE': 'Khu Tivi & Điện Lạnh Cỡ Lớn (Kệ B)',
  'ZONE-ACCESSORIES': 'Khu Phụ Kiện, Linh Kiện & Bảo Hành (Kệ C & D)',
  'ZONE-ESD-TEMP': 'Khu Phụ Kiện, Linh Kiện & Bảo Hành (Kệ C & D)',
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

const formatRelativeTime = (isoStr) => {
  if (!isoStr) return { text: '', isRelative: false };
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return { text: '', isRelative: false };
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return { text: 'Vừa cập nhật', isRelative: true };
  if (diffSec < 3600) return { text: `${Math.floor(diffSec / 60)} phút trước`, isRelative: true };
  if (diffSec < 86400) return { text: `${Math.floor(diffSec / 3600)} giờ trước`, isRelative: true };
  const days = Math.floor(diffSec / 86400);
  if (days <= 7) return { text: `${days} ngày trước`, isRelative: true };
  return { text: date.toLocaleString('vi-VN'), isRelative: false };
};

const normalizeAlertMessage = (alert, unitText) => {
  const msg = alert.message || '';
  if (alert.alertType === 'OVERSTOCK' || msg.includes('has exceeded the maximum stock level')) {
    return `Tồn kho hiện tại (${alert.currentStock} ${unitText}) đang vượt ngưỡng lưu trữ tối đa (${alert.threshold} ${unitText}). Cần cân nhắc điều chuyển hoặc tạm ngưng nhập.`;
  }
  if ((alert.currentStock ?? 0) <= 0) {
    return `Sản phẩm đã hết hàng hoàn toàn trong kho (0 / ngưỡng an toàn ${alert.threshold} ${unitText}). Cần lập đơn nhập bổ sung khẩn cấp để tránh đứt gãy đơn hàng.`;
  }
  if (
    msg.includes('has fallen below the minimum stock level') ||
    msg.includes('is running out of stock!') ||
    msg.includes('đã giảm xuống dưới mức tồn kho tối thiểu')
  ) {
    return `Mức tồn thực tế (${alert.currentStock} ${unitText}) đã chạm hoặc thấp hơn ngưỡng an toàn (${alert.threshold} ${unitText}). Khuyến nghị lên kế hoạch nhập bù.`;
  }
  return msg;
};

const Alerts = () => {
  const { hasPermission } = useContext(AuthContext);
  const { showAlert, showConfirm } = useDialog();
  const navigate = useNavigate();

  const canProductsRead = hasPermission('products:read') || hasPermission('stock:read');
  const canLocationsRead = hasPermission('locations:read') || hasPermission('locations:allocate');
  const canProcurementCreate = hasPermission('procurement:create');
  const canAlertsManage = hasPermission('alerts:manage');

  const [alerts, setAlerts] = useState([]);
  const [productsList, setProductsList] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);

  // Navigation & Filters
  const [activeTab, setActiveTab] = useState('stock'); // 'stock' | 'racks'
  const [severityFilter, setSeverityFilter] = useState('all'); // 'all' | 'critical' | 'warning' | 'unread' | 'read'
  const [sortBy, setSortBy] = useState('severity'); // 'severity' | 'deficit' | 'cost' | 'newest'
  const [searchTerm, setSearchTerm] = useState('');

  // Quick Replenish PO Modal State
  const [showPOModal, setShowPOModal] = useState(false);
  const [poTargetProduct, setPoTargetProduct] = useState(null);
  const [poTargetQty, setPoTargetQty] = useState(10);
  const [poTargetNotes, setPoTargetNotes] = useState('');

  const syncAndFetchAll = async (showSpinner = true) => {
    try {
      if (showSpinner) setLoading(true);
      else setSyncing(true);

      const alertsPromise = apiClient
        .post('/notifications/sync')
        .catch(() => apiClient.get('/notifications'))
        .catch(() => ({ data: [] }));

      const productsPromise = canProductsRead
        ? apiClient.get('/inventory/products?limit=1000').catch(() => ({ data: { data: [] } }))
        : Promise.resolve({ data: { data: [] } });

      const locationsPromise = canLocationsRead
        ? apiClient.get('/inventory/locations').catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] });

      const [alertsRes, prodRes, locRes] = await Promise.all([
        alertsPromise,
        productsPromise,
        locationsPromise,
      ]);

      setAlerts(Array.isArray(alertsRes.data) ? alertsRes.data : []);
      setProductsList(prodRes.data?.data || []);
      setLocations(Array.isArray(locRes.data) ? locRes.data : []);
      setLastSyncedAt(new Date());
    } catch (err) {
      console.error('Failed to sync warehouse alerts:', err);
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  };

  useEffect(() => {
    syncAndFetchAll(true);
    const interval = setInterval(() => syncAndFetchAll(false), 25000);
    return () => clearInterval(interval);
  }, []);

  const productsMap = useMemo(() => {
    const map = {};
    productsList.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [productsList]);

  // Enrich alerts with SKU, Category, Unit, Price, Severity, Deficit & Cost
  const enrichedAlerts = useMemo(() => {
    return alerts.map((a) => {
      const prod = productsMap[a.productId];
      const isOver = a.alertType === 'OVERSTOCK';
      const currentStock = Number(a.currentStock ?? prod?.quantity ?? 0);
      const threshold = Math.max(1, Number(a.threshold ?? prod?.minStockLevel ?? 10));
      const unitText = formatUnit(prod?.unit);
      const unitPrice = parseFloat(prod?.price) || 0;
      const deficit = isOver ? 0 : Math.max(0, threshold - currentStock);
      const suggestedOrderQty = isOver
        ? 0
        : deficit > 0
        ? deficit
        : Math.max(5, Math.ceil(threshold * 0.5));
      const estCost = deficit * unitPrice;
      const fillPct = isOver
        ? 100
        : Math.min(100, Math.max(0, Math.round((currentStock / threshold) * 100)));

      let severity = 'warning';
      let severityRank = 2;
      if (isOver) {
        severity = 'over';
        severityRank = 3;
      } else if (currentStock <= 0) {
        severity = 'critical';
        severityRank = 1;
      }

      return {
        ...a,
        product: prod || null,
        sku: prod?.sku || '',
        category: prod?.category || '',
        unitText,
        unitPrice,
        currentStock,
        threshold,
        deficit,
        suggestedOrderQty,
        estCost,
        fillPct,
        severity,
        severityRank,
        timestampMs: new Date(a.updatedAt || a.createdAt || 0).getTime(),
      };
    });
  }, [alerts, productsMap]);

  // Stock alert KPI stats
  const stockStats = useMemo(() => {
    const total = enrichedAlerts.length;
    const criticalCount = enrichedAlerts.filter((a) => a.severity === 'critical').length;
    const warningCount = enrichedAlerts.filter((a) => a.severity === 'warning').length;
    const overCount = enrichedAlerts.filter((a) => a.severity === 'over').length;
    const unreadCount = enrichedAlerts.filter((a) => !a.isRead).length;
    const readCount = total - unreadCount;
    const totalDeficit = enrichedAlerts.reduce((s, a) => s + a.deficit, 0);
    const totalEstCost = enrichedAlerts.reduce((s, a) => s + a.estCost, 0);
    return {
      total,
      criticalCount,
      warningCount,
      overCount,
      unreadCount,
      readCount,
      totalDeficit,
      totalEstCost,
    };
  }, [enrichedAlerts]);

  // Rack Capacity Alerts (>= 75% filled)
  const rackAlerts = useMemo(() => {
    const enriched = locations.map((loc) => {
      const currentQty = loc.items?.reduce((s, it) => s + (it.quantity || 0), 0) || 0;
      const maxCap = loc.maxCapacity || 60;
      const rate = maxCap > 0 ? Math.round((currentQty / maxCap) * 100) : 0;
      const status = rate >= 90 ? 'FULL' : rate >= 75 ? 'WARN' : 'OK';
      return { ...loc, currentQty, maxCap, rate, status };
    });

    const totalUsed = enriched.reduce((s, l) => s + l.currentQty, 0);
    const totalMax = enriched.reduce((s, l) => s + l.maxCap, 0);
    const overallFillRate = totalMax > 0 ? Math.min(100, Math.round((totalUsed / totalMax) * 100)) : 0;
    const alertList = enriched
      .filter((l) => l.rate >= 75)
      .sort((a, b) => b.rate - a.rate);
    const fullCount = alertList.filter((l) => l.status === 'FULL').length;

    return { alertList, fullCount, overallFillRate, totalShelves: enriched.length };
  }, [locations]);

  // Filter & Sort active stock alerts
  const filteredAlerts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = enrichedAlerts
      .filter((a) => {
        if (severityFilter === 'critical') return a.severity === 'critical';
        if (severityFilter === 'warning') return a.severity === 'warning' || a.severity === 'over';
        if (severityFilter === 'unread') return !a.isRead;
        if (severityFilter === 'read') return a.isRead;
        return true;
      })
      .filter(
        (a) =>
          !q ||
          a.productName?.toLowerCase().includes(q) ||
          a.sku?.toLowerCase().includes(q) ||
          a.category?.toLowerCase().includes(q) ||
          a.message?.toLowerCase().includes(q),
      );

    return [...list].sort((a, b) => {
      if (sortBy === 'deficit') {
        if (b.deficit !== a.deficit) return b.deficit - a.deficit;
        return a.currentStock - b.currentStock;
      }
      if (sortBy === 'cost') {
        if (b.estCost !== a.estCost) return b.estCost - a.estCost;
        return a.severityRank - b.severityRank;
      }
      if (sortBy === 'newest') {
        return b.timestampMs - a.timestampMs;
      }
      // Default: 'severity' (critical out-of-stock first -> lowest fill % -> unread -> newest)
      if (a.severityRank !== b.severityRank) return a.severityRank - b.severityRank;
      if (a.fillPct !== b.fillPct) return a.fillPct - b.fillPct;
      if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
      return b.timestampMs - a.timestampMs;
    });
  }, [enrichedAlerts, severityFilter, searchTerm, sortBy]);

  const markAsRead = async (id) => {
    try {
      await apiClient.put(`/notifications/${id}/read`);
      setAlerts((prev) => prev.map((a) => (a._id === id ? { ...a, isRead: true } : a)));
    } catch (err) {
      console.error('Failed to mark as read:', err);
    }
  };

  const deleteAlert = async (alert) => {
    if (
      !(await showConfirm(
        `Bạn có chắc chắn muốn xóa cảnh báo cho "${alert.productName}"?`,
        { title: 'Xóa Cảnh Báo', confirmText: 'Xóa Cảnh Báo', variant: 'danger' },
      ))
    ) {
      return;
    }
    try {
      await apiClient.delete(`/notifications/${alert._id}`);
      setAlerts((prev) => prev.filter((a) => a._id !== alert._id));
    } catch (err) {
      console.error('Failed to delete alert:', err);
    }
  };

  const markAllAsRead = async () => {
    const unread = alerts.filter((a) => !a.isRead);
    if (unread.length === 0) return;
    await Promise.all(unread.map((a) => apiClient.put(`/notifications/${a._id}/read`).catch(() => {})));
    setAlerts((prev) => prev.map((a) => ({ ...a, isRead: true })));
  };

  const openReplenishModal = (alert = null) => {
    if (alert) {
      if (!alert.product) {
        showAlert(
          `Sản phẩm "${alert.productName}" không còn hoạt động hoặc chưa có hồ sơ danh mục để tự động chọn nhà cung cấp. Bạn vẫn có thể chọn nhà cung cấp & sản phẩm thủ công trong form.`,
          'warning',
          'Lưu Ý Đặt Bổ Sung',
        );
      }
      setPoTargetProduct(alert.product || null);
      setPoTargetQty(alert.suggestedOrderQty || 10);
      setPoTargetNotes(
        `Đặt nhập bổ sung khẩn cấp từ Cảnh báo kho — ${alert.productName}${alert.sku ? ` (${alert.sku})` : ''} [Tồn: ${alert.currentStock}/${alert.threshold}]`,
      );
    } else {
      setPoTargetProduct(null);
      setPoTargetQty(10);
      setPoTargetNotes('');
    }
    setShowPOModal(true);
  };

  const navigateToAlertProduct = (alert) => {
    const targetKey = alert?.sku || alert?.productId;
    if (!targetKey) return;
    navigate(`/products/${encodeURIComponent(targetKey)}`);
  };

  return (
    <div className="al-page animate-slide-up">
      {/* HEADER */}
      <div className="al-header">
        <div className="al-header-title-wrap">
          <div className="al-header-icon">
            <ShieldAlert size={25} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <h1 className="text-title" style={{ margin: 0 }}>Trung Tâm Cảnh Báo Kho Hàng</h1>
              {stockStats.criticalCount > 0 && (
                <span className="badge badge-danger" style={{ fontWeight: 700 }}>
                  {stockStats.criticalCount} hết hàng khẩn cấp
                </span>
              )}
              {stockStats.unreadCount > 0 && (
                <span className="badge badge-primary" style={{ fontWeight: 700 }}>
                  {stockStats.unreadCount} chưa đọc
                </span>
              )}
            </div>
            <p className="text-subtitle" style={{ margin: '0.25rem 0 0 0', fontSize: '0.88rem' }}>
              Giám sát rủi ro thiếu hụt tồn kho, sản phẩm hết hàng &amp; quá tải kệ lưu trữ theo thời gian thực.
              {lastSyncedAt && (
                <span style={{ marginLeft: '0.5rem', fontSize: '0.78rem', opacity: 0.85 }}>
                  · Đồng bộ lúc {lastSyncedAt.toLocaleTimeString('vi-VN')}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="al-header-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => syncAndFetchAll(false)}
            disabled={syncing}
            style={{ background: 'var(--bg-glass)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <RefreshCw size={15} className={syncing ? 'spin' : ''} />
            {syncing ? 'Đang đồng bộ...' : 'Đồng bộ & Làm mới'}
          </button>

          {stockStats.unreadCount > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={markAllAsRead}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', borderColor: 'var(--success)', color: 'var(--success)' }}
            >
              <CheckCheck size={16} /> Đọc tất cả ({stockStats.unreadCount})
            </button>
          )}

          {canProcurementCreate && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openReplenishModal(null)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <ShoppingBag size={16} /> Tạo Đơn Đặt Hàng
            </button>
          )}
        </div>
      </div>

      {/* SECTION 1: 4 EXECUTIVE RISK KPI CARDS */}
      <div className="al-kpi-grid">
        <button
          type="button"
          className={`glass-card al-kpi-card ${activeTab === 'stock' && severityFilter === 'critical' ? 'active-filter' : ''}`}
          onClick={() => {
            setActiveTab('stock');
            setSeverityFilter(severityFilter === 'critical' ? 'all' : 'critical');
          }}
        >
          <div className="al-kpi-top">
            <div>
              <div className="al-kpi-label">Khẩn Cấp · Hết Hàng</div>
              <div className="al-kpi-value" style={{ color: 'var(--danger)', marginTop: '0.3rem' }}>
                {stockStats.criticalCount}{' '}
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>SKU</span>
              </div>
            </div>
            <div className="al-kpi-icon" style={{ background: 'var(--danger-light)', color: 'var(--danger)' }}>
              <AlertOctagon size={20} />
            </div>
          </div>
          <div className="al-kpi-sub">
            Tồn thực tế = 0 · Cần đặt nhập ngay
          </div>
        </button>

        <button
          type="button"
          className={`glass-card al-kpi-card ${activeTab === 'stock' && severityFilter === 'warning' ? 'active-filter' : ''}`}
          onClick={() => {
            setActiveTab('stock');
            setSeverityFilter(severityFilter === 'warning' ? 'all' : 'warning');
          }}
        >
          <div className="al-kpi-top">
            <div>
              <div className="al-kpi-label">Dưới Ngưỡng An Toàn</div>
              <div className="al-kpi-value" style={{ color: 'var(--warning)', marginTop: '0.3rem' }}>
                {stockStats.warningCount + stockStats.overCount}{' '}
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>SKU</span>
              </div>
            </div>
            <div className="al-kpi-icon" style={{ background: 'var(--warning-light)', color: 'var(--warning)' }}>
              <AlertTriangle size={20} />
            </div>
          </div>
          <div className="al-kpi-sub">
            Chạm ngưỡng tối thiểu · Sắp hết hàng
          </div>
        </button>

        <button
          type="button"
          className="glass-card al-kpi-card"
          onClick={() => {
            setActiveTab('stock');
            setSeverityFilter('all');
            setSortBy('cost');
          }}
        >
          <div className="al-kpi-top">
            <div>
              <div className="al-kpi-label">Dự Trù Nhập Bổ Sung</div>
              <div className="al-kpi-value" style={{ color: 'var(--accent-primary)', marginTop: '0.3rem' }} title={fmtVND(stockStats.totalEstCost)}>
                {fmtCompactVND(stockStats.totalEstCost)}
              </div>
            </div>
            <div className="al-kpi-icon" style={{ background: 'var(--accent-light)', color: 'var(--accent-primary)' }}>
              <DollarSign size={20} />
            </div>
          </div>
          <div className="al-kpi-sub">
            Tổng cần bù: <strong style={{ color: 'var(--text-primary)' }}>+{stockStats.totalDeficit.toLocaleString('vi-VN')} món</strong>
          </div>
        </button>

        <button
          type="button"
          className={`glass-card al-kpi-card ${activeTab === 'racks' ? 'active-filter' : ''}`}
          onClick={() => {
            if (canLocationsRead) setActiveTab(activeTab === 'racks' ? 'stock' : 'racks');
            else setSeverityFilter('unread');
          }}
        >
          <div className="al-kpi-top">
            <div>
              <div className="al-kpi-label">Cảnh Báo Kệ &amp; Chưa Đọc</div>
              <div className="al-kpi-value" style={{ color: rackAlerts.fullCount > 0 ? '#8b5cf6' : 'var(--success)', marginTop: '0.3rem' }}>
                {rackAlerts.alertList.length}{' '}
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>tầng kệ</span>
              </div>
            </div>
            <div className="al-kpi-icon" style={{ background: 'rgba(139, 92, 246, 0.14)', color: '#8b5cf6' }}>
              <Layers size={20} />
            </div>
          </div>
          <div className="al-kpi-sub">
            {rackAlerts.fullCount} tầng đầy ≥90% · {stockStats.unreadCount} thông báo mới
          </div>
        </button>
      </div>

      {/* SECTION 2: SEVERITY HEALTH DISTRIBUTION STRIP */}
      {stockStats.total > 0 && (
        <div className="glass-card al-health-strip">
          <div className="al-health-top">
            <span style={{ fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <Bell size={15} color="var(--accent-primary)" />
              Phân Bổ Mức Độ Cảnh Báo Tồn Kho ({stockStats.total} cảnh báo đang hoạt động)
            </span>
            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
              Tỷ lệ khẩn cấp:{' '}
              <strong style={{ color: stockStats.criticalCount > 0 ? 'var(--danger)' : 'var(--success)' }}>
                {Math.round((stockStats.criticalCount / stockStats.total) * 100)}%
              </strong>
            </span>
          </div>

          <div className="al-stacked-bar">
            {stockStats.criticalCount > 0 && (
              <div
                style={{ width: `${(stockStats.criticalCount / stockStats.total) * 100}%`, background: '#dc2626' }}
                title={`Khẩn cấp (Hết hàng): ${stockStats.criticalCount}`}
              />
            )}
            {stockStats.warningCount > 0 && (
              <div
                style={{ width: `${(stockStats.warningCount / stockStats.total) * 100}%`, background: '#f59e0b' }}
                title={`Dưới ngưỡng an toàn: ${stockStats.warningCount}`}
              />
            )}
            {stockStats.overCount > 0 && (
              <div
                style={{ width: `${(stockStats.overCount / stockStats.total) * 100}%`, background: '#8b5cf6' }}
                title={`Vượt tồn tối đa: ${stockStats.overCount}`}
              />
            )}
          </div>

          <div className="al-health-legend">
            <span>
              <span className="al-dot" style={{ background: '#dc2626' }} />
              Khẩn cấp (Hết hàng): <strong style={{ color: 'var(--text-primary)' }}>{stockStats.criticalCount}</strong>
            </span>
            <span>
              <span className="al-dot" style={{ background: '#f59e0b' }} />
              Cảnh báo tồn thấp: <strong style={{ color: 'var(--text-primary)' }}>{stockStats.warningCount}</strong>
            </span>
            {stockStats.overCount > 0 && (
              <span>
                <span className="al-dot" style={{ background: '#8b5cf6' }} />
                Vượt tồn tối đa: <strong style={{ color: 'var(--text-primary)' }}>{stockStats.overCount}</strong>
              </span>
            )}
            <span style={{ marginLeft: 'auto' }}>
              Đã xử lý đọc: <strong style={{ color: 'var(--success)' }}>{stockStats.readCount}/{stockStats.total}</strong>
            </span>
          </div>
        </div>
      )}

      {/* SECTION 3: TABS + SEVERITY FILTER + SORT + SEARCH TOOLBAR */}
      <div className="glass-card al-toolbar-card">
        <div className="al-mode-row">
          <div className="al-mode-tabs">
            <button
              type="button"
              className={`al-mode-tab ${activeTab === 'stock' ? 'active' : ''}`}
              onClick={() => setActiveTab('stock')}
            >
              <AlertTriangle size={15} />
              Cảnh Báo Tồn Kho
              <span className="al-count-pill">{stockStats.total}</span>
            </button>
            {canLocationsRead && (
              <button
                type="button"
                className={`al-mode-tab ${activeTab === 'racks' ? 'active' : ''}`}
                onClick={() => setActiveTab('racks')}
              >
                <Layers size={15} />
                Cảnh Báo Kệ Kho (≥75%)
                <span className="al-count-pill">{rackAlerts.alertList.length}</span>
              </button>
            )}
          </div>

          {activeTab === 'racks' && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => navigate('/warehouse-map')}
              style={{ padding: '0.4rem 0.85rem', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <MapPin size={14} /> Mở Sơ Đồ Kệ Kho
            </button>
          )}
        </div>

        {activeTab === 'stock' && (
          <div className="al-filter-row">
            <div className="al-pill-group">
              <button
                type="button"
                className={`al-pill ${severityFilter === 'all' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('all')}
              >
                Tất cả ({stockStats.total})
              </button>
              <button
                type="button"
                className={`al-pill ${severityFilter === 'critical' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('critical')}
              >
                Hết hàng ({stockStats.criticalCount})
              </button>
              <button
                type="button"
                className={`al-pill ${severityFilter === 'warning' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('warning')}
              >
                Tồn thấp ({stockStats.warningCount + stockStats.overCount})
              </button>
              <button
                type="button"
                className={`al-pill ${severityFilter === 'unread' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('unread')}
              >
                Chưa đọc ({stockStats.unreadCount})
              </button>
              <button
                type="button"
                className={`al-pill ${severityFilter === 'read' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('read')}
              >
                Đã đọc ({stockStats.readCount})
              </button>
            </div>

            <div className="al-controls-right">
              <div className="al-sort-box">
                <ArrowUpDown size={14} color="var(--accent-primary)" />
                <span>Sắp xếp:</span>
                <select
                  aria-label="Sắp xếp cảnh báo"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                >
                  <option value="severity">Mức độ nghiêm trọng</option>
                  <option value="deficit">Thiếu hụt nhiều nhất</option>
                  <option value="cost">Chi phí nhập cao nhất</option>
                  <option value="newest">Mới nhất</option>
                </select>
              </div>

              <div className="al-search-box">
                <Search size={15} color="var(--text-secondary)" />
                <input
                  type="text"
                  placeholder="Tìm tên sản phẩm, mã SKU, danh mục..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SECTION 4: ALERT CONTENT */}
      {loading ? (
        <div className="glass-card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '3rem' }}>
          <RefreshCw size={24} className="spin" style={{ margin: '0 auto 0.75rem' }} />
          <div>Đang đồng bộ cảnh báo tồn kho &amp; trạng thái kệ thực tế...</div>
        </div>
      ) : activeTab === 'racks' ? (
        /* TAB 2: RACK CAPACITY ALERTS */
        rackAlerts.alertList.length === 0 ? (
          <div className="glass-card" style={{ textAlign: 'center', padding: '3rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.7rem' }}>
            <CheckCircle2 size={44} color="var(--success)" />
            <h3 style={{ margin: 0, color: 'var(--text-primary)' }}>Không gian kệ kho đang thông thoáng</h3>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Không có tầng kệ nào vượt mức lấp đầy 75%. Tỷ lệ lấp đầy toàn kho hiện tại: <strong>{rackAlerts.overallFillRate}%</strong> ({rackAlerts.totalShelves} tầng kệ).
            </p>
          </div>
        ) : (
          <div className="al-rack-grid">
            {rackAlerts.alertList.map((loc) => {
              const isFull = loc.status === 'FULL';
              const accent = isFull ? 'var(--danger)' : 'var(--warning)';
              const accentLight = isFull ? 'var(--danger-light)' : 'var(--warning-light)';
              const freeSlots = Math.max(0, loc.maxCap - loc.currentQty);

              return (
                <div
                  key={loc.id}
                  className="al-rack-card"
                  style={{ borderTopColor: accent }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                        Tầng {loc.code} · {loc.aisle || loc.rack || 'Kệ kho'}
                      </div>
                      <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)' }}>
                        {ZONE_NAMES[loc.zone] || loc.zone}
                      </div>
                    </div>
                    <span className="badge" style={{ background: accentLight, color: accent, fontWeight: 800, fontSize: '0.72rem' }}>
                      {isFull ? 'ĐẦY KỆ ≥90%' : 'SẮP ĐẦY'}
                    </span>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '0.3rem' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        Đang lưu: <strong style={{ color: 'var(--text-primary)' }}>{loc.currentQty} / {loc.maxCap} món</strong>
                      </span>
                      <strong style={{ color: accent }}>{loc.rate}%</strong>
                    </div>
                    <div className="al-gauge-track" style={{ width: '100%' }}>
                      <div className="al-gauge-fill" style={{ width: `${Math.min(100, loc.rate)}%`, background: accent }} />
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
                      {freeSlots === 0
                        ? 'Hết chỗ trống — cần chuyển bớt hàng sang tầng khác cùng phân khu.'
                        : `Chỉ còn trống ${freeSlots} vị trí trên tầng này.`}
                    </div>
                  </div>

                  {Array.isArray(loc.items) && loc.items.length > 0 && (
                    <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', background: 'var(--bg-primary)', padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.2rem' }}>
                        Đang chứa ({loc.items.length} mã hàng):
                      </div>
                      {loc.items.slice(0, 3).map((it, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            • {it.productName || it.sku || it.productId}
                          </span>
                          <strong style={{ color: 'var(--text-primary)', flexShrink: 0 }}>{it.quantity} món</strong>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => navigate('/warehouse-map')}
                    style={{ marginTop: 'auto', width: '100%', justifyContent: 'center', fontSize: '0.82rem', padding: '0.45rem' }}
                  >
                    <MapPin size={14} /> Điều phối trên Sơ đồ kệ
                  </button>
                </div>
              );
            })}
          </div>
        )
      ) : filteredAlerts.length === 0 ? (
        /* EMPTY STATE FOR STOCK ALERTS */
        <div className="glass-card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '3rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
          {severityFilter === 'unread' && alerts.length > 0 ? (
            <>
              <CheckCircle2 size={42} color="var(--success)" />
              <h3 style={{ margin: 0, color: 'var(--text-primary)' }}>Đã đọc toàn bộ {alerts.length} cảnh báo</h3>
              <p style={{ margin: 0 }}>Chuyển sang bộ lọc &ldquo;Tất cả&rdquo; hoặc &ldquo;Hết hàng&rdquo; để theo dõi và lập đơn bổ sung.</p>
            </>
          ) : searchTerm.trim() ? (
            <>
              <Search size={42} color="var(--text-secondary)" />
              <h3 style={{ margin: 0, color: 'var(--text-primary)' }}>Không tìm thấy cảnh báo khớp &ldquo;{searchTerm}&rdquo;</h3>
              <button type="button" className="btn btn-outline" onClick={() => setSearchTerm('')}>
                Xóa bộ lọc tìm kiếm
              </button>
            </>
          ) : (
            <>
              <CheckCircle2 size={42} color="var(--success)" />
              <h3 style={{ margin: 0, color: 'var(--text-primary)' }}>Không có cảnh báo nào thuộc nhóm này</h3>
              <p style={{ margin: 0 }}>Tồn kho của các sản phẩm đang ở mức an toàn.</p>
            </>
          )}
        </div>
      ) : (
        /* ACTIONABLE INCIDENT ALERT CARDS */
        <div className="al-list">
          {filteredAlerts.map((alert) => {
            const sevClass =
              alert.severity === 'critical'
                ? 'sev-critical'
                : alert.severity === 'over'
                ? 'sev-over'
                : 'sev-warning';
            const barColor =
              alert.severity === 'critical'
                ? 'var(--danger)'
                : alert.severity === 'over'
                ? '#8b5cf6'
                : 'var(--warning)';

            return (
              <div
                key={alert._id}
                className={`al-card ${sevClass} ${!alert.isRead ? 'is-unread' : ''}`}
              >
                {/* Left Severity Icon */}
                <div className={`al-card-icon ${sevClass}`}>
                  {alert.severity === 'critical' ? (
                    <AlertOctagon size={22} />
                  ) : alert.severity === 'over' ? (
                    <PackageX size={22} />
                  ) : (
                    <AlertTriangle size={22} />
                  )}
                </div>

                {/* Middle Incident Body */}
                <div style={{ minWidth: 0 }}>
                  <div className="al-card-title-row">
                    <button
                      type="button"
                      className="al-product-link"
                      onClick={() => navigateToAlertProduct(alert)}
                    >
                      {alert.productName}
                    </button>

                    <span className={`al-sev-badge ${sevClass}`}>
                      {alert.severity === 'critical'
                        ? 'Khẩn cấp · Hết hàng'
                        : alert.severity === 'over'
                        ? 'Vượt tồn tối đa'
                        : 'Cảnh báo · Tồn thấp'}
                    </span>

                    {alert.sku && <span className="al-sku-chip">{alert.sku}</span>}

                    {alert.category && (
                      <span className="badge badge-primary" style={{ fontSize: '0.68rem', fontWeight: 600 }}>
                        {alert.category}
                      </span>
                    )}

                    {!alert.isRead && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.7rem', fontWeight: 700, color: barColor }}>
                        <span className="al-unread-dot" style={{ background: barColor }} /> Mới
                      </span>
                    )}
                  </div>

                  {/* Stock vs Threshold Visual Gauge */}
                  <div className="al-gauge-row">
                    <div className="al-gauge-track" title={`Tỷ lệ tồn so với ngưỡng: ${alert.fillPct}%`}>
                      <div
                        className="al-gauge-fill"
                        style={{
                          width: `${alert.currentStock === 0 ? 4 : Math.max(8, alert.fillPct)}%`,
                          background: barColor,
                        }}
                      />
                    </div>

                    <div className="al-metrics-inline">
                      <span>
                        Tồn hiện tại:{' '}
                        <strong style={{ color: barColor }}>
                          {alert.currentStock.toLocaleString('vi-VN')} {alert.unitText}
                        </strong>
                      </span>
                      <span>
                        Ngưỡng an toàn:{' '}
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {alert.threshold.toLocaleString('vi-VN')} {alert.unitText}
                        </strong>
                      </span>
                      {alert.deficit > 0 && (
                        <span>
                          Cần nhập bù:{' '}
                          <strong style={{ color: 'var(--accent-primary)' }}>
                            +{alert.deficit.toLocaleString('vi-VN')} {alert.unitText}
                          </strong>
                          {alert.estCost > 0 && (
                            <span style={{ color: 'var(--text-secondary)', marginLeft: '4px' }}>
                              (~{fmtCompactVND(alert.estCost)})
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {normalizeAlertMessage(alert, alert.unitText)}
                  </p>

                  <div className="al-meta-footer">
                    {(() => {
                      const rawTs = alert.updatedAt || alert.createdAt;
                      const rel = formatRelativeTime(rawTs);
                      return (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Clock size={12} />
                          {rel.text}
                          {rel.isRelative && rawTs && (
                            <span style={{ opacity: 0.75 }}>
                              ({new Date(rawTs).toLocaleString('vi-VN')})
                            </span>
                          )}
                        </span>
                      );
                    })()}
                  </div>
                </div>

                {/* Right Action Buttons */}
                <div className="al-card-actions">
                  {canProcurementCreate && alert.severity !== 'over' && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => openReplenishModal(alert)}
                      style={{
                        padding: '0.42rem 0.85rem',
                        fontSize: '0.78rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        background: alert.severity === 'critical' ? 'var(--danger)' : 'var(--accent-primary)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <ShoppingCart size={14} /> Đặt bổ sung
                    </button>
                  )}

                  {(alert.sku || alert.productId) && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => navigateToAlertProduct(alert)}
                      title="Xem chi tiết sản phẩm & AI dự báo"
                      style={{
                        padding: '0.42rem 0.7rem',
                        fontSize: '0.78rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <ExternalLink size={13} /> Chi tiết
                    </button>
                  )}

                  {!alert.isRead && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => markAsRead(alert._id)}
                      title="Đánh dấu đã đọc"
                      style={{
                        padding: '0.42rem 0.6rem',
                        borderColor: 'var(--success)',
                        color: 'var(--success)',
                        background: 'transparent',
                      }}
                    >
                      <Check size={15} />
                    </button>
                  )}

                  {canAlertsManage && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => deleteAlert(alert)}
                      title="Xóa cảnh báo"
                      style={{
                        padding: '0.42rem 0.6rem',
                        borderColor: 'var(--danger)',
                        color: 'var(--danger)',
                        background: 'transparent',
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SHARED CREATE PO MODAL FOR 1-CLICK REPLENISHMENT */}
      <CreatePurchaseOrderModal
        isOpen={showPOModal}
        onClose={() => setShowPOModal(false)}
        title={poTargetProduct ? 'Đặt Bổ Sung Sản Phẩm Cảnh Báo' : 'Tạo Đơn Đặt Hàng Mới'}
        subtitle="Lập phiếu đặt hàng chính hãng từ nhà cung cấp về CỬA 01 - IN"
        submitLabel="Tạo đơn đặt hàng mới"
        availableProducts={productsList}
        initialProduct={poTargetProduct}
        initialProductId={poTargetProduct?.id || ''}
        initialQuantity={poTargetQty}
        initialNotes={poTargetNotes}
        onSuccess={() => {
          setShowPOModal(false);
          syncAndFetchAll(false);
        }}
      />
    </div>
  );
};

export default Alerts;
