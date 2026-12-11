import React, { useState, useEffect, useContext } from 'react';
import ReactDOM from 'react-dom';
import apiClient from '../api/client';
import { useDialog } from '../context/DialogContext';
import { AuthContext } from '../context/AuthContext';
import {
  Plus, Search, Download, Calendar, ChevronDown, ChevronUp, ChevronRight,
  FileText, ArrowRight, ArrowDownCircle, ArrowUpCircle, Repeat, SlidersHorizontal, Info, X,
  Activity, ShieldCheck, AlertCircle, CheckCircle2, Copy, Check
} from 'lucide-react';

const PAGE_SIZE = 10;

const TX_TYPES = [
  { key: 'INBOUND', label: 'Nhập Kho (Inbound)', badge: 'badge-success', Icon: ArrowDownCircle },
  { key: 'OUTBOUND', label: 'Xuất Kho (Outbound)', badge: 'badge-danger', Icon: ArrowUpCircle },
  { key: 'TRANSFER', label: 'Điều Chuyển Kệ (Transfer)', badge: 'badge-primary', Icon: Repeat },
  { key: 'ADJUSTMENT', label: 'Kiểm Kê / Điều Chỉnh (Adjustment)', badge: 'badge-warning', Icon: SlidersHorizontal },
];

const TX_PREFIX_MAP = {
  INBOUND: 'NK',
  OUTBOUND: 'XK',
  TRANSFER: 'DC',
  ADJUSTMENT: 'KK',
};

const TX_TYPE_LABEL_VI = {
  INBOUND: 'Nhập kho',
  OUTBOUND: 'Xuất kho',
  TRANSFER: 'Điều chuyển kệ',
  ADJUSTMENT: 'Kiểm kê / Điều chỉnh',
};

const PROGRESS_STATUS_VI = {
  COMPLETED: { label: 'Hoàn thành', color: 'var(--success)', bg: 'var(--success-light)' },
  COMPENSATED: { label: 'Đã hoàn tác', color: 'var(--warning)', bg: 'var(--warning-light)' },
  FAILED: { label: 'Thất bại', color: 'var(--danger)', bg: 'var(--danger-light)' },
  IN_PROGRESS: { label: 'Đang xử lý', color: 'var(--accent-primary)', bg: 'var(--accent-light)' },
};

const STEP_LABELS_VI = {
  INITIAL: 'Khởi tạo giao dịch',
  STOCK_INCREMENT_ACID: 'Cập nhật nhập tồn kho',
  STOCK_DECREMENT_ACID: 'Cập nhật xuất tồn kho',
  STOCK_RELOCATION_ACID: 'Điều chuyển vị trí kệ',
  STOCK_PUTAWAY_ACID: 'Phân bổ hàng lên kệ',
  STOCK_ADJUSTMENT_ACID: 'Điều chỉnh số liệu kiểm kê',
  ACID_EXECUTION: 'Thực thi cập nhật tồn kho',
  COMPLETED: 'Hoàn tất giao dịch',
  'COMPLETED (ACID)': 'Hoàn tất giao dịch',
  FAILED: 'Giao dịch thất bại',
  PENDING: 'Đang chờ xử lý',
};

const TX_STATUS_META = {
  COMPLETED: { label: 'HOÀN THÀNH', badge: 'badge-success', csvLabel: 'Hoàn thành' },
  FAILED: { label: 'THẤT BẠI', badge: 'badge-danger', csvLabel: 'Thất bại' },
  PENDING: { label: 'ĐANG XỬ LÝ', badge: 'badge-warning', csvLabel: 'Đang xử lý' },
  COMPENSATED: { label: 'ĐÃ HOÀN TÁC', badge: 'badge-warning', csvLabel: 'Đã hoàn tác' },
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

const STEP_STATUS_VI = {
  SUCCESS: { label: 'Thành công', bg: '#059669', color: '#ffffff', border: 'var(--success)' },
  COMPENSATED: { label: 'Đã hoàn tác', bg: '#d97706', color: '#ffffff', border: 'var(--warning)' },
  FAILED: { label: 'Thất bại', bg: '#dc2626', color: '#ffffff', border: 'var(--danger)' },
};

const formatTransactionCode = (tx) => {
  if (!tx?.id) return '-';
  const prefix = TX_PREFIX_MAP[tx.type] || 'GD';
  const d = tx.createdAt ? new Date(tx.createdAt) : null;
  const datePart =
    d && !Number.isNaN(d.getTime())
      ? `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
      : '';
  const shortHash = String(tx.id).replace(/-/g, '').slice(0, 6).toUpperCase();
  return datePart ? `${prefix}-${datePart}-${shortHash}` : `${prefix}-${shortHash}`;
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

const formatStepTitle = (step) => {
  if (!step) return 'Bước xử lý';
  return STEP_LABELS_VI[step] || step.replace(/_/g, ' ');
};

const formatStepAction = (action) => {
  if (!action) return '';
  return String(action)
    .replace(/\[INBOUND\]/g, 'Nhập kho')
    .replace(/\[OUTBOUND\]/g, 'Xuất kho')
    .replace(/\[TRANSFER\]/g, 'Điều chuyển kệ')
    .replace(/\[ADJUSTMENT\]/g, 'Kiểm kê / Điều chỉnh')
    .replace(/Kệ \[DEFAULT_WAREHOUSE\]/g, 'Hàng chờ phân kệ')
    .replace(/\[DEFAULT_WAREHOUSE\]/g, 'Hàng chờ phân kệ')
    .replace(/nguyên khối \(ACID Transaction Committed\)\.?/gi, 'và đã được ghi nhận vào sổ kho.')
    .replace(/trong 1 Database Transaction nguyên khối/gi, 'và ghi nhận vào sổ cái giao dịch');
};

const fmtVND = (n) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(n || 0);

const Transactions = () => {
  const { showAlert, showConfirm } = useDialog();
  const { hasPermission } = useContext(AuthContext);
  const [productMap, setProductMap] = useState({});
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('DESC');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [datePreset, setDatePreset] = useState('ALL');
  const [expandedTxId, setExpandedTxId] = useState(null);

  // Transaction Progress Modal State
  const [selectedProgress, setSelectedProgress] = useState(null);
  const [selectedProgressTx, setSelectedProgressTx] = useState(null);
  const [progressModalOpen, setProgressModalOpen] = useState(false);
  const [progressLoading, setProgressLoading] = useState(false);
  const [copiedTxId, setCopiedTxId] = useState(null);

  const [counts, setCounts] = useState({});
  const [countsLoading, setCountsLoading] = useState(true);

  const [expanded, setExpanded] = useState({});
  const [groups, setGroups] = useState({});

  // Lock body scroll & support Escape key when modal is active
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && progressModalOpen) {
        setProgressModalOpen(false);
      }
    };
    if (progressModalOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', onKeyDown);
    } else {
      document.body.style.overflow = 'auto';
    }
    return () => {
      document.body.style.overflow = 'auto';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [progressModalOpen]);

  const modalBackdropStyle = {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    background: 'rgba(15, 23, 42, 0.58)',
    backdropFilter: 'blur(6px)',
    WebkitBackdropFilter: 'blur(6px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99999,
    padding: '1rem',
    margin: 0,
    boxSizing: 'border-box',
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const fetchProducts = async () => {
    try {
      const prodRes = await apiClient.get('/inventory/products?limit=1000');
      const map = {};
      const list = prodRes.data?.data || [];
      list.forEach(p => {
        map[p.id] = { name: p.name, sku: p.sku, unit: p.unit || 'món', price: parseFloat(p.price) || 0 };
      });
      setProductMap(map);
    } catch (err) {
      console.error(err);
    }
  };

  const handleDatePresetChange = (preset) => {
    setDatePreset(preset);
    const now = new Date();
    if (preset === 'TODAY') {
      const todayStr = now.toISOString().split('T')[0];
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === '7DAYS') {
      const past = new Date(now.getTime() - 7 * 86400000);
      setStartDate(past.toISOString().split('T')[0]);
      setEndDate(now.toISOString().split('T')[0]);
    } else if (preset === '30DAYS') {
      const past = new Date(now.getTime() - 30 * 86400000);
      setStartDate(past.toISOString().split('T')[0]);
      setEndDate(now.toISOString().split('T')[0]);
    } else if (preset === 'MONTH') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(firstDay.toISOString().split('T')[0]);
      setEndDate(now.toISOString().split('T')[0]);
    } else {
      setStartDate('');
      setEndDate('');
    }
  };

  const handleExportCSV = async () => {
    try {
      const res = await apiClient.get('/transactions', {
        params: { page: 1, limit: 5000, search: search.trim(), sortBy, sortOrder, startDate, endDate }
      });
      const list = res.data?.data || [];
      if (list.length === 0) {
        showAlert('Không tìm thấy giao dịch nào để xuất CSV.');
        return;
      }

      const headers = ['Mã Giao Dịch', 'Loại Giao Dịch', 'Tên Sản Phẩm', 'Mã SKU', 'Số Lượng', 'Đơn Giá (VNĐ)', 'Tổng Giá Trị (VNĐ)', 'Trạng Thái', 'Người Tạo', 'Thời Gian', 'Ghi Chú'];
      const rows = list.map(t => {
        const prod = productMap[t.productId];
        const unitPrice = (t.unitPrice && Number(t.unitPrice) > 0) ? Number(t.unitPrice) : (prod?.price || 0);
        const prodName = t.productName || prod?.name || 'Không xác định';
        const prodSku = t.productSku || prod?.sku || '';
        const totalVal = Math.abs(t.quantity * unitPrice);
        const dateStr = new Date(t.createdAt).toLocaleString('vi-VN');
        return [
          `"${formatTransactionCode(t)}"`,
          `"${TX_TYPE_LABEL_VI[t.type] || t.type}"`,
          `"${prodName.replace(/"/g, '""')}"`,
          `"${prodSku.replace(/"/g, '""')}"`,
          t.quantity,
          unitPrice,
          totalVal,
          `"${TX_STATUS_META[t.status]?.csvLabel || t.status}"`,
          `"${formatCreatedBy(t.createdBy).replace(/"/g, '""')}"`,
          `"${dateStr}"`,
          `"${(t.note || '').replace(/"/g, '""')}"`
        ];
      });

      const csvContent = 'data:text/csv;charset=utf-8,﻿' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `Bao_Cao_Giao_Dich_Kho_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      showAlert('Xuất file CSV thất bại: ' + err.message);
    }
  };

  const handleViewProgress = async (tx) => {
    setProgressLoading(true);
    setProgressModalOpen(true);
    setSelectedProgress(null);
    setSelectedProgressTx(tx);
    try {
      const res = await apiClient.get(`/transactions/${tx.id}/saga`);
      setSelectedProgress(res.data);
    } catch (err) {
      console.error('Failed to fetch transaction progress:', err);
    } finally {
      setProgressLoading(false);
    }
  };

  const handleCopyCode = (e, tx) => {
    e.stopPropagation();
    const code = formatTransactionCode(tx);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedTxId(tx.id);
    setTimeout(() => setCopiedTxId((prev) => (prev === tx.id ? null : prev)), 1500);
  };

  const handlePrintVoucher = (tx, displayName, displaySku, displayUnit, unitPrice, totalValue) => {
    const code = formatTransactionCode(tx);
    const typeTitleMap = {
      INBOUND: 'PHIẾU NHẬP KHO HÀNG',
      OUTBOUND: 'PHIẾU XUẤT KHO HÀNG',
      TRANSFER: 'PHIẾU ĐIỀU CHUYỂN KỆ KHO',
      ADJUSTMENT: 'PHIẾU KIỂM KÊ & ĐIỀU CHỈNH TỒN KHO',
    };
    const voucherTitle = typeTitleMap[tx.type] || 'PHIẾU GIAO DỊCH KHO HÀNG';
    const statusLabel = TX_STATUS_META[tx.status]?.csvLabel || tx.status || 'Hoàn thành';
    const actor = formatCreatedBy(tx.createdBy);
    const createdStr = new Date(tx.createdAt).toLocaleString('vi-VN');
    const locationDesc =
      tx.type === 'OUTBOUND'
        ? `Xuất từ ${formatLocationVi(tx.locationFrom || 'A01')}`
        : tx.type === 'INBOUND'
        ? `Nhập kho tổng → ${formatLocationVi(tx.locationTo)}`
        : tx.type === 'ADJUSTMENT' && (!tx.locationTo || tx.locationFrom === tx.locationTo)
        ? `Kiểm kê tại ${formatLocationVi(tx.locationFrom || tx.locationTo)}`
        : `${formatLocationVi(tx.locationFrom)} → ${formatLocationVi(tx.locationTo)}`;

    const esc = (s) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const printWin = window.open('', '_blank', 'width=820,height=700');
    if (!printWin) {
      showAlert(
        `Trình duyệt đã chặn cửa sổ in.\nMã phiếu: ${code}\nSản phẩm: ${displayName} (${tx.quantity} ${displayUnit})\nNgười tạo: ${actor}`,
        'warning',
        'Không Thể Mở Cửa Sổ In',
      );
      return;
    }

    printWin.document.write(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>${esc(voucherTitle)} - ${esc(code)}</title>
  <style>
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 28px; line-height: 1.5; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 20px; }
    .company { font-size: 15px; font-weight: 800; letter-spacing: 0.03em; }
    .sub { font-size: 12px; color: #475569; }
    .title { text-align: center; font-size: 22px; font-weight: 800; margin: 14px 0 4px; letter-spacing: 0.04em; }
    .code { text-align: center; font-size: 13px; color: #2563eb; font-weight: 700; margin-bottom: 20px; font-family: monospace; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 10px 12px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; text-transform: uppercase; font-size: 11px; }
    .right { text-align: right; }
    .center { text-align: center; }
    .note-box { border: 1px dashed #94a3b8; border-radius: 6px; padding: 10px 14px; font-size: 13px; margin-bottom: 32px; }
    .signs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; text-align: center; margin-top: 28px; font-size: 13px; }
    .sign-title { font-weight: 700; margin-bottom: 64px; }
    .sign-hint { color: #64748b; font-size: 11px; font-style: italic; }
    .no-print { text-align: right; margin-bottom: 12px; }
    .no-print button { background: #2563eb; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; font-weight: 600; cursor: pointer; }
    @media print { .no-print { display: none; } body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="no-print"><button onclick="window.print()">In / Lưu PDF</button></div>
  <div class="header">
    <div>
      <div class="company">HỆ THỐNG QUẢN LÝ KHO HÀNG — WMS PRO</div>
      <div class="sub">Kho Tổng Điện Máy &amp; Linh Kiện Công Nghệ</div>
    </div>
    <div style="text-align: right;" class="sub">
      <div><strong>Mẫu số:</strong> WMS-GD</div>
      <div><strong>Ngày in:</strong> ${esc(new Date().toLocaleString('vi-VN'))}</div>
    </div>
  </div>
  <div class="title">${esc(voucherTitle)}</div>
  <div class="code">Số phiếu: ${esc(code)}</div>
  <div class="meta">
    <div><strong>Loại nghiệp vụ:</strong> ${esc(TX_TYPE_LABEL_VI[tx.type] || tx.type)}</div>
    <div><strong>Trạng thái:</strong> ${esc(statusLabel)}</div>
    <div><strong>Người thực hiện:</strong> ${esc(actor)}</div>
    <div><strong>Thời gian ghi nhận:</strong> ${esc(createdStr)}</div>
    <div style="grid-column: span 2;"><strong>Vị trí kệ kho:</strong> ${esc(locationDesc)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="center" style="width: 48px;">STT</th>
        <th>Tên Sản Phẩm</th>
        <th>Mã SKU</th>
        <th class="center">Số Lượng</th>
        <th class="right">Đơn Giá</th>
        <th class="right">Thành Tiền</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="center">1</td>
        <td><strong>${esc(displayName)}</strong></td>
        <td style="font-family: monospace;">${esc(displaySku)}</td>
        <td class="center"><strong>${esc(tx.quantity)} ${esc(displayUnit)}</strong></td>
        <td class="right">${unitPrice > 0 ? esc(fmtVND(unitPrice)) : '-'}</td>
        <td class="right"><strong>${unitPrice > 0 ? esc(fmtVND(totalValue)) : '-'}</strong></td>
      </tr>
    </tbody>
  </table>
  <div class="note-box"><strong>Ghi chú / Lý do:</strong> ${esc(tx.note || 'Không có ghi chú.')}</div>
  <div class="signs">
    <div><div class="sign-title">Người lập phiếu</div><div class="sign-hint">(Ký, ghi rõ họ tên)</div></div>
    <div><div class="sign-title">Thủ kho</div><div class="sign-hint">(Ký, ghi rõ họ tên)</div></div>
    <div><div class="sign-title">Quản lý kho</div><div class="sign-hint">(Ký, duyệt xác nhận)</div></div>
  </div>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 250); };</script>
</body>
</html>`);
    printWin.document.close();
  };



  useEffect(() => {
    const fetchCounts = async () => {
      setCountsLoading(true);
      try {
        const results = await Promise.all(
          TX_TYPES.map(t => apiClient.get('/transactions', {
            params: { type: t.key, limit: 1, search: search.trim(), startDate, endDate }
          }))
        );
        const next = {};
        results.forEach((res, i) => { next[TX_TYPES[i].key] = res.data.total || 0; });
        setCounts(next);
      } catch (err) {
        console.error(err);
      } finally {
        setCountsLoading(false);
      }
    };
    fetchCounts();
  }, [search, startDate, endDate]);

  const fetchGroup = async (type, page = 1) => {
    setGroups(prev => ({ ...prev, [type]: { ...(prev[type] || {}), loading: true } }));
    try {
      const res = await apiClient.get('/transactions', {
        params: { type, page, limit: PAGE_SIZE, search: search.trim(), sortBy, sortOrder, startDate, endDate }
      });
      setGroups(prev => ({
        ...prev,
        [type]: { data: res.data.data || [], total: res.data.total || 0, page, loading: false }
      }));
    } catch (err) {
      console.error(err);
      setGroups(prev => ({ ...prev, [type]: { ...(prev[type] || {}), loading: false } }));
    }
  };

  const toggleGroup = (type) => {
    const willExpand = !expanded[type];
    setExpanded(prev => ({ ...prev, [type]: willExpand }));
    if (willExpand) fetchGroup(type, 1);
  };

  useEffect(() => {
    Object.keys(expanded).forEach(type => {
      if (expanded[type]) fetchGroup(type, 1);
    });
  }, [search, sortBy, sortOrder, startDate, endDate]);

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === 'ASC' ? 'DESC' : 'ASC');
    } else {
      setSortBy(field);
      setSortOrder('ASC');
    }
  };

  const totalAllTypes = TX_TYPES.reduce((sum, t) => sum + (counts[t.key] || 0), 0);

  return (
    <div className="animate-slide-up" style={{ paddingBottom: '3rem' }}>
      {/* Header */}
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 className="text-title" style={{ margin: 0 }}>Lịch Sử Giao Dịch Kho Hàng</h2>
          <p className="text-subtitle" style={{ fontSize: '0.9rem', marginTop: '0.25rem' }}>
            Sổ cái kiểm toán biến động kho tự động (Audit Ledger). Ghi nhận tự động từ đơn Thu Mua (Cửa 01) &amp; đơn Xuất Hàng (Cửa 02).
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          {(hasPermission('transactions:export') || hasPermission('reports:export')) && (
            <button className="btn btn-outline" onClick={handleExportCSV} style={{ background: 'var(--bg-glass)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Download size={18} /> Xuất Báo Cáo CSV
            </button>
          )}
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.5rem', marginBottom: '1.5rem' }}>
        <div className="glass-card" style={{ padding: '1.2rem' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
            Tổng Số Giao Dịch
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '0.4rem' }}>
            {countsLoading ? '...' : totalAllTypes.toLocaleString()}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            Khớp với bộ lọc
          </div>
        </div>

        <div className="glass-card" style={{ padding: '1.2rem', borderLeft: '4px solid var(--accent-primary)' }}>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
            Phạm Vi Thời Gian
          </div>
          <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--accent-primary)', marginTop: '0.4rem' }}>
            {datePreset === 'ALL'
              ? 'Toàn bộ lịch sử'
              : datePreset === 'TODAY'
              ? 'Hôm nay'
              : datePreset === '7DAYS'
              ? '7 ngày gần nhất'
              : datePreset === '30DAYS'
              ? '30 ngày gần nhất'
              : datePreset === 'MONTH'
              ? 'Tháng này'
              : datePreset === 'CUSTOM'
              ? 'Tùy chọn khoảng ngày'
              : datePreset}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="glass-card" style={{ padding: '1.25rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="search-box" style={{ flex: 1, minWidth: '240px' }}>
            <Search size={18} color="var(--text-secondary)" />
            <input
              type="text"
              placeholder="Tìm kiếm theo mã giao dịch, tên sản phẩm, SKU, người tạo, ghi chú..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <Calendar size={18} color="var(--text-secondary)" />
            <button
              className={`btn ${datePreset === 'ALL' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => handleDatePresetChange('ALL')}
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.82rem' }}
            >
              Tất cả
            </button>
            <button
              className={`btn ${datePreset === 'TODAY' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => handleDatePresetChange('TODAY')}
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.82rem' }}
            >
              Hôm nay
            </button>
            <button
              className={`btn ${datePreset === '7DAYS' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => handleDatePresetChange('7DAYS')}
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.82rem' }}
            >
              7 ngày
            </button>
            <button
              className={`btn ${datePreset === '30DAYS' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => handleDatePresetChange('30DAYS')}
              style={{ padding: '0.4rem 0.8rem', fontSize: '0.82rem' }}
            >
              30 ngày
            </button>
          </div>
        </div>
      </div>

      {/* Accordion Transaction Groups */}
      <div className="glass-card" style={{ padding: '0.5rem' }}>
        {TX_TYPES.map((t, idx) => {
          const isOpen = !!expanded[t.key];
          const count = counts[t.key] || 0;
          const group = groups[t.key] || { data: [], total: 0, page: 1, loading: false };
          const totalPages = Math.max(1, Math.ceil((group.total || 0) / PAGE_SIZE));

          return (
            <div key={t.key} style={{ borderBottom: idx < TX_TYPES.length - 1 ? '1px solid var(--border-color)' : 'none' }}>
              <button
                onClick={() => toggleGroup(t.key)}
                style={{
                  width: '100%',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '1.1rem 1rem',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-primary)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <t.Icon size={20} color="var(--text-secondary)" />
                  <span style={{ fontWeight: 700, fontSize: '1.05rem' }}>{t.label}</span>
                  <span className={`badge ${t.badge}`}>{countsLoading ? '...' : count}</span>
                </div>
                {isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              </button>

              {isOpen && (
                <div style={{ padding: '0 0.5rem 1.25rem' }}>
                  {count === 0 ? (
                    <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                      Không có giao dịch {t.label.toLowerCase()} nào phù hợp với bộ lọc
                    </div>
                  ) : (
                    <div className="table-container">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th style={{ width: '45px', textAlign: 'center' }}>STT</th>
                            <th style={{ width: '30px' }}></th>
                            <th>SẢN PHẨM</th>
                            <th
                              onClick={() => handleSort('quantity')}
                              style={{ cursor: 'pointer', userSelect: 'none', color: sortBy === 'quantity' ? 'var(--accent-primary)' : 'inherit', fontWeight: sortBy === 'quantity' ? 700 : 'normal' }}
                            >
                              SỐ LƯỢNG {sortBy === 'quantity' ? (sortOrder === 'ASC' ? '▲' : '▼') : ''}
                            </th>
                            <th>TỔNG GIÁ TRỊ</th>
                            <th
                              onClick={() => handleSort('status')}
                              style={{ cursor: 'pointer', userSelect: 'none', color: sortBy === 'status' ? 'var(--accent-primary)' : 'inherit', fontWeight: sortBy === 'status' ? 700 : 'normal' }}
                            >
                              TRẠNG THÁI {sortBy === 'status' ? (sortOrder === 'ASC' ? '▲' : '▼') : ''}
                            </th>
                            <th
                              onClick={() => handleSort('createdAt')}
                              style={{ cursor: 'pointer', userSelect: 'none', color: sortBy === 'createdAt' ? 'var(--accent-primary)' : 'inherit', fontWeight: sortBy === 'createdAt' ? 700 : 'normal' }}
                            >
                              THỜI GIAN {sortBy === 'createdAt' ? (sortOrder === 'ASC' ? '▲' : '▼') : ''}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.loading ? (
                            <tr><td colSpan="7" style={{ textAlign: 'center', padding: '2rem' }}>Đang tải...</td></tr>
                          ) : (group.data || []).map((tx, index) => {
                            const isExpanded = expandedTxId === tx.id;
                            const prod = productMap[tx.productId];
                            const displayName = tx.productName || prod?.name || tx.productId;
                            const displaySku = tx.productSku || prod?.sku || tx.productId;
                            const displayUnit = formatUnitVi(tx.productUnit || prod?.unit);
                            const unitPrice = (tx.unitPrice && Number(tx.unitPrice) > 0) ? Number(tx.unitPrice) : (prod?.price || 0);
                            const totalValue = Math.abs(tx.quantity * unitPrice);
                            const txStatusMeta = TX_STATUS_META[tx.status] || {
                              label: tx.status || 'KHÔNG XÁC ĐỊNH',
                              badge: 'badge-primary',
                            };

                            return (
                              <React.Fragment key={tx.id}>
                                <tr
                                  style={{ cursor: 'pointer', background: isExpanded ? 'var(--accent-light)' : 'transparent' }}
                                  onClick={() => setExpandedTxId(isExpanded ? null : tx.id)}
                                >
                                  <td style={{ textAlign: 'center', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                    {((group.page || 1) - 1) * PAGE_SIZE + index + 1}
                                  </td>
                                  <td style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
                                    {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                  </td>
                                  <td style={{ fontWeight: 600 }}>
                                    {displayName}
                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 'normal', marginTop: '2px' }}>
                                      SKU: {displaySku}
                                    </div>
                                  </td>
                                  <td style={{ fontWeight: 700 }}>{tx.quantity} {displayUnit}</td>
                                  <td>
                                    {unitPrice > 0 ? (
                                      <>
                                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{fmtVND(totalValue)}</div>
                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>{fmtVND(unitPrice)}/{displayUnit}</div>
                                      </>
                                    ) : '-'}
                                  </td>
                                  <td>
                                    <span className={`badge ${txStatusMeta.badge}`}>
                                      {txStatusMeta.label}
                                    </span>
                                  </td>
                                  <td style={{ color: 'var(--text-secondary)' }}>{new Date(tx.createdAt).toLocaleString('vi-VN')}</td>
                                </tr>

                                {isExpanded && (
                                  <tr style={{ background: 'var(--bg-glass-hover)' }}>
                                    <td colSpan="7" style={{ padding: '1.2rem 2rem', borderBottom: '2px solid var(--accent-primary)' }}>
                                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.2rem', alignItems: 'center' }}>
                                        <div>
                                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>
                                            Mã Giao Dịch
                                          </div>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.3rem' }}>
                                            <span
                                              title={`ID đầy đủ: ${tx.id}`}
                                              style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                padding: '0.2rem 0.6rem',
                                                borderRadius: '8px',
                                                background: 'var(--accent-light)',
                                                color: 'var(--accent-primary)',
                                                fontSize: '0.88rem',
                                                fontWeight: 700,
                                                fontFamily: 'monospace',
                                                letterSpacing: '0.02em',
                                              }}
                                            >
                                              {formatTransactionCode(tx)}
                                            </span>
                                            <button
                                              type="button"
                                              title="Sao chép mã giao dịch"
                                              onClick={(e) => handleCopyCode(e, tx)}
                                              style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                width: '26px',
                                                height: '26px',
                                                borderRadius: '6px',
                                                border: '1px solid var(--border-color)',
                                                background: 'var(--bg-secondary)',
                                                color: copiedTxId === tx.id ? 'var(--success)' : 'var(--text-secondary)',
                                                cursor: 'pointer',
                                              }}
                                            >
                                              {copiedTxId === tx.id ? <Check size={13} /> : <Copy size={13} />}
                                            </button>
                                          </div>
                                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.45rem' }}>
                                            Người tạo: <b style={{ color: 'var(--text-primary)' }}>{formatCreatedBy(tx.createdBy)}</b>
                                          </div>
                                        </div>

                                        <div>
                                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>
                                            Vị Trí Kệ Kho Giao Dịch
                                          </div>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.3rem', fontSize: '0.9rem', fontWeight: 600 }}>
                                            {tx.type === 'OUTBOUND' ? (
                                              <span style={{ color: '#ef4444' }}>🔴 Xuất từ {formatLocationVi(tx.locationFrom || 'A01')}</span>
                                            ) : tx.type === 'INBOUND' ? (
                                              <span style={{ color: '#10b981' }}>🟢 Nhập kho tổng</span>
                                            ) : tx.type === 'ADJUSTMENT' && (!tx.locationTo || tx.locationFrom === tx.locationTo) ? (
                                              <span style={{ color: 'var(--warning)' }}>
                                                🟠 Kiểm kê tại {formatLocationVi(tx.locationFrom || tx.locationTo)}
                                              </span>
                                            ) : (
                                              <>
                                                <span>Từ {formatLocationVi(tx.locationFrom)}</span>
                                                <ArrowRight size={14} color="var(--accent-primary)" />
                                                <span>Đến {formatLocationVi(tx.locationTo)}</span>
                                              </>
                                            )}
                                          </div>
                                        </div>

                                        <div>
                                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>
                                            Ghi Chú / Lý Do
                                          </div>
                                          <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)', marginTop: '0.3rem', fontStyle: 'italic' }}>
                                            {tx.note || 'Không có ghi chú.'}
                                          </div>
                                        </div>

                                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', flexWrap: 'wrap' }}>
                                          <button
                                            className="btn btn-outline"
                                            style={{
                                              padding: '0.4rem 0.85rem',
                                              fontSize: '0.8rem',
                                              display: 'flex',
                                              alignItems: 'center',
                                              gap: '0.35rem',
                                              borderColor: 'var(--accent-primary)',
                                              color: 'var(--accent-primary)',
                                              background: 'var(--accent-light)',
                                            }}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleViewProgress(tx);
                                            }}
                                          >
                                            <Activity size={14} /> Tiến Trình
                                          </button>
                                          <button
                                            className="btn btn-outline"
                                            style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handlePrintVoucher(tx, displayName, displaySku, displayUnit, unitPrice, totalValue);
                                            }}
                                          >
                                            <FileText size={14} /> In Phiếu Giao Dịch
                                          </button>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>

                      {totalPages > 1 && (
                        <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginTop: '1rem', alignItems: 'center' }}>
                          <button
                            className="btn btn-outline"
                            disabled={group.page === 1}
                            onClick={() => fetchGroup(t.key, group.page - 1)}
                            style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem' }}
                          >
                            Trang trước
                          </button>
                          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            Trang <b>{group.page}</b> / <b>{totalPages}</b>
                          </span>
                          <button
                            className="btn btn-outline"
                            disabled={group.page === totalPages}
                            onClick={() => fetchGroup(t.key, group.page + 1)}
                            style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem' }}
                          >
                            Trang sau
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* TRANSACTION PROGRESS MODAL */}
      {progressModalOpen && ReactDOM.createPortal(
        <div style={modalBackdropStyle} onClick={() => setProgressModalOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            className="animate-scale-up"
            style={{
              width: '100%',
              maxWidth: '680px',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '1.75rem',
              background: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              borderRadius: '18px',
              border: '1px solid var(--border-color)',
              boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.35)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                <div style={{ padding: '0.55rem', borderRadius: '12px', background: 'var(--accent-light)', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Activity size={20} />
                </div>
                <div>
                  <span style={{ display: 'inline-block', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '0.18rem 0.55rem', borderRadius: '999px', background: 'var(--accent-light)', color: 'var(--accent-primary)', marginBottom: '0.35rem' }}>
                    Tiến Trình Giao Dịch
                  </span>
                  <h3 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    Tiến Trình Xử Lý Giao Dịch
                  </h3>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                    {selectedProgressTx ? (
                      <>
                        Mã giao dịch: <strong style={{ color: 'var(--text-primary)', fontFamily: 'monospace' }}>{formatTransactionCode(selectedProgressTx)}</strong>
                        {selectedProgressTx.productName ? ` · ${selectedProgressTx.productName}` : ''}
                      </>
                    ) : (
                      'Nhật ký các bước xử lý và ghi nhận tồn kho'
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setProgressModalOpen(false)}
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-color)',
                  cursor: 'pointer',
                  color: 'var(--text-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            {progressLoading ? (
              <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                Đang tải nhật ký tiến trình giao dịch...
              </div>
            ) : !selectedProgress ? (
              <div style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
                <AlertCircle size={40} color="var(--warning)" style={{ margin: '0 auto 1rem' }} />
                <h4 style={{ margin: '0 0 0.5rem', fontWeight: 700, color: 'var(--text-primary)' }}>Không tìm thấy nhật ký tiến trình</h4>
                <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Giao dịch này hiện chưa có dữ liệu chi tiết các bước xử lý.
                </p>
              </div>
            ) : (() => {
              const statusMeta = PROGRESS_STATUS_VI[selectedProgress.status] || {
                label: selectedProgress.status || 'Không xác định',
                color: 'var(--text-primary)',
                bg: 'var(--bg-primary)',
              };
              const txTypeLabel = TX_TYPE_LABEL_VI[selectedProgress.sagaType] || selectedProgress.sagaType || '-';
              const shortCode = selectedProgressTx
                ? formatTransactionCode(selectedProgressTx)
                : `GD-${String(selectedProgress.transactionId || selectedProgress.id || '').replace(/-/g, '').slice(0, 6).toUpperCase()}`;

              return (
                <div>
                  {/* Status Summary Cards */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem', marginBottom: '1.25rem' }}>
                    <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)' }}>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>
                        Trạng Thái
                      </div>
                      <div style={{ marginTop: '0.35rem', fontWeight: 700, fontSize: '0.95rem', color: statusMeta.color, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        {selectedProgress.status === 'FAILED' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
                        {statusMeta.label}
                      </div>
                    </div>

                    <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)' }}>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>
                        Loại Nghiệp Vụ
                      </div>
                      <div style={{ marginTop: '0.35rem', fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                        {txTypeLabel}
                      </div>
                    </div>

                    <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)' }}>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>
                        Bước Hiện Tại
                      </div>
                      <div style={{ marginTop: '0.35rem', fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                        {formatStepTitle(selectedProgress.currentStep)}
                      </div>
                    </div>
                  </div>

                  {/* Error Banner if any */}
                  {selectedProgress.errorMessage && (
                    <div style={{ padding: '0.85rem 1rem', borderRadius: '10px', background: 'var(--danger-light)', border: '1px solid var(--danger)', color: 'var(--danger)', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
                      <b>Thông báo lỗi / Hoàn tác:</b> {selectedProgress.errorMessage}
                    </div>
                  )}

                  {/* Step Logs Timeline */}
                  <div>
                    <h4 style={{ margin: '0 0 0.85rem', fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <ShieldCheck size={17} color="var(--accent-primary)" /> Lịch Sử Thực Thi Từng Bước
                    </h4>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                      {(selectedProgress.stepLogs || []).map((log, idx) => {
                        const stepBadge = STEP_STATUS_VI[log.status] || {
                          label: log.status || 'Hoàn tất',
                          bg: '#2563eb',
                          color: '#ffffff',
                          border: 'var(--accent-primary)',
                        };

                        return (
                          <div
                            key={idx}
                            style={{
                              padding: '0.9rem 1rem',
                              borderRadius: '12px',
                              background: 'var(--bg-primary)',
                              border: '1px solid var(--border-color)',
                              borderLeft: `4px solid ${stepBadge.border}`,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                                Bước {idx + 1}: {formatStepTitle(log.step)}
                              </span>
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                  background: stepBadge.bg,
                                  color: stepBadge.color,
                                }}
                              >
                                {stepBadge.label}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.86rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                              {formatStepAction(log.action)}
                            </div>
                            {log.error && (
                              <div style={{ fontSize: '0.8rem', color: 'var(--danger)', fontStyle: 'italic' }}>
                                Lỗi: {log.error}
                              </div>
                            )}
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                              Thời gian: {new Date(log.timestamp).toLocaleString('vi-VN')}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Progress Details Footer */}
                  <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      Mã giao dịch: <strong style={{ color: 'var(--text-primary)', fontFamily: 'monospace' }}>{shortCode}</strong>
                      {selectedProgressTx ? (
                        <> · Người tạo: <strong style={{ color: 'var(--text-primary)' }}>{formatCreatedBy(selectedProgressTx.createdBy)}</strong></>
                      ) : null}
                    </div>
                    <button className="btn btn-primary" onClick={() => setProgressModalOpen(false)} style={{ padding: '0.45rem 1.35rem', fontSize: '0.85rem' }}>
                      Đóng
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default Transactions;
