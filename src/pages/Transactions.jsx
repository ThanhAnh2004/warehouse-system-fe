import React, { useState, useEffect, useContext } from 'react';
import apiClient from '../api/client';
import { useDialog } from '../context/DialogContext';
import { AuthContext } from '../context/AuthContext';
import {
  Search, Download, Calendar, ChevronDown, ChevronUp, ChevronRight,
  FileText, ArrowRight, ArrowDownCircle, ArrowUpCircle, Repeat, SlidersHorizontal,
  Copy, Check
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
  const [copiedTxId, setCopiedTxId] = useState(null);

  const [counts, setCounts] = useState({});
  const [countsLoading, setCountsLoading] = useState(true);

  const [expanded, setExpanded] = useState({});
  const [groups, setGroups] = useState({});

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
    </div>
  );
};

export default Transactions;
