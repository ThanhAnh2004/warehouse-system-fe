import React, { useState, useEffect, useContext } from 'react';
import { createPortal } from 'react-dom';
import apiClient from '../api/client';
import { AuthContext } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import { ClipboardList, AlertTriangle, Send, PackageMinus, PackagePlus, Edit2, Trash2, X, Save, Calendar, User, MapPin } from 'lucide-react';

const ADJUSTMENT_TYPES = [
  { key: 'DAMAGED', label: 'Hàng hư hỏng / Đổ vỡ', direction: 'OUTBOUND' },
  { key: 'LOST', label: 'Thất thoát / Thất lạc', direction: 'OUTBOUND' },
  { key: 'EXPIRED', label: 'Hết hạn sử dụng', direction: 'OUTBOUND' },
  { key: 'COUNT_ADD', label: 'Điều chỉnh kiểm kê (+)', direction: 'INBOUND' },
  { key: 'COUNT_REMOVE', label: 'Điều chỉnh kiểm kê (-)', direction: 'OUTBOUND' },
];

const DATE_PRESETS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'TODAY', label: 'Hôm nay' },
  { key: '7DAYS', label: '7 ngày' },
  { key: '30DAYS', label: '30 ngày' },
];

const StockAdjustment = () => {
  const { hasPermission } = useContext(AuthContext);
  const { showAlert, showConfirm } = useDialog();
  const canCreate = hasPermission('adjustments:create');
  const canUpdate = hasPermission('adjustments:update');
  const canDelete = hasPermission('adjustments:delete');
  const [products, setProducts] = useState([]);
  const [productMap, setProductMap] = useState({});
  const [allLocations, setAllLocations] = useState([]);
  const [locationsMap, setLocationsMap] = useState({});
  const [productStocks, setProductStocks] = useState([]);
  const [stocksLoading, setStocksLoading] = useState(false);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [datePreset, setDatePreset] = useState('ALL');

  const [form, setForm] = useState({ productId: '', location: '', typeKey: 'DAMAGED', quantity: '1', reason: '' });

  // Modals state
  const [editingTx, setEditingTx] = useState(null);
  const [editForm, setEditForm] = useState({ quantity: 1, note: '' });
  const [deletingTx, setDeletingTx] = useState(null);
  const [deletingLoading, setDeletingLoading] = useState(false);

  // Lock body scroll & handle Escape key when modal is active
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (deletingTx) setDeletingTx(null);
        else if (editingTx) setEditingTx(null);
      }
    };
    if (editingTx || deletingTx) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', onKeyDown);
    } else {
      document.body.style.overflow = 'auto';
    }
    return () => {
      document.body.style.overflow = 'auto';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editingTx, deletingTx]);

  const fetchProducts = async () => {
    try {
      const res = await apiClient.get('/inventory/products?limit=1000');
      const list = res.data?.data || [];
      setProducts(list);
      const map = {};
      list.forEach((p) => { map[p.id] = { name: p.name, sku: p.sku }; });
      setProductMap(map);
      if (list.length > 0) setForm((f) => ({ ...f, productId: f.productId || list[0].id }));
    } catch (err) {
      console.error('Failed to fetch products:', err);
    }
  };

  const fetchLocations = async () => {
    try {
      const res = await apiClient.get('/inventory/locations');
      const list = Array.isArray(res.data) ? res.data : (res.data?.data || []);
      setAllLocations(list);
      const map = {};
      list.forEach((loc) => {
        if (loc?.code) map[loc.code] = loc;
      });
      setLocationsMap(map);
    } catch (err) {
      console.error('Failed to fetch locations:', err);
    }
  };

  const fetchProductStock = async (productId) => {
    if (!productId) {
      setProductStocks([]);
      return;
    }
    try {
      setStocksLoading(true);
      const res = await apiClient.get(`/inventory/stock/${productId}`);
      const rows = Array.isArray(res.data) ? res.data : (res.data?.data || []);
      const normalized = rows
        .map((r) => {
          const code = r.location || 'DEFAULT_WAREHOUSE';
          const currentQuantity = Number(r.currentQuantity) || 0;
          const reservedQuantity = Number(r.reservedQuantity) || 0;
          const available = Math.max(0, currentQuantity - reservedQuantity);
          return { location: code, currentQuantity, reservedQuantity, available };
        })
        .filter((r) => r.currentQuantity > 0)
        .sort((a, b) => {
          // Ưu tiên vị trí còn hàng khả dụng; kệ vật lý trước Hàng chờ phân kệ
          if ((a.available > 0) !== (b.available > 0)) return a.available > 0 ? -1 : 1;
          const aIsQueue = a.location === 'DEFAULT_WAREHOUSE';
          const bIsQueue = b.location === 'DEFAULT_WAREHOUSE';
          if (aIsQueue !== bIsQueue) return aIsQueue ? 1 : -1;
          return a.location.localeCompare(b.location);
        });
      setProductStocks(normalized);
    } catch (err) {
      console.error('Failed to fetch product stock:', err);
      setProductStocks([]);
    } finally {
      setStocksLoading(false);
    }
  };

  const formatLocationLabel = (code) => {
    if (!code || code === 'DEFAULT_WAREHOUSE') return 'Hàng chờ phân kệ';
    const loc = locationsMap[code];
    if (loc?.rack && loc?.shelfLevel != null) {
      return `${loc.rack} — Tầng ${loc.shelfLevel} (${code})`;
    }
    return `Kệ ${code}`;
  };

  const formatLocationShort = (code) => {
    if (!code || code === 'DEFAULT_WAREHOUSE') return 'Hàng chờ phân kệ';
    return `Kệ ${code}`;
  };

  const getPresetDates = (preset) => {
    const now = new Date();
    if (preset === 'TODAY') {
      const todayStr = now.toISOString().split('T')[0];
      return { startDate: todayStr, endDate: todayStr };
    }
    if (preset === '7DAYS') {
      const past = new Date(now.getTime() - 7 * 86400000);
      return {
        startDate: past.toISOString().split('T')[0],
        endDate: now.toISOString().split('T')[0],
      };
    }
    if (preset === '30DAYS') {
      const past = new Date(now.getTime() - 30 * 86400000);
      return {
        startDate: past.toISOString().split('T')[0],
        endDate: now.toISOString().split('T')[0],
      };
    }
    return { startDate: '', endDate: '' };
  };

  const fetchRecent = async (preset = datePreset) => {
    try {
      setLoading(true);
      const { startDate, endDate } = getPresetDates(preset);
      const params = {
        type: 'ADJUSTMENT',
        limit: 100,
        sortBy: 'createdAt',
        sortOrder: 'DESC',
      };
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const res = await apiClient.get('/transactions/adjustments', { params });
      setRecent(res.data?.data || []);
    } catch (err) {
      console.error('Failed to fetch recent adjustments:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleDatePresetChange = (preset) => {
    setDatePreset(preset);
    fetchRecent(preset);
  };

  useEffect(() => {
    fetchProducts();
    fetchLocations();
    fetchRecent('ALL');
  }, []);

  useEffect(() => {
    if (form.productId) {
      fetchProductStock(form.productId);
    } else {
      setProductStocks([]);
    }
  }, [form.productId]);

  const selectedType = ADJUSTMENT_TYPES.find((t) => t.key === form.typeKey) || ADJUSTMENT_TYPES[0];
  const isIncreaseMode = selectedType.direction === 'INBOUND';

  // Tự động chọn vị trí kiểm kê mặc định hợp lý khi đổi sản phẩm hoặc đổi chiều tăng/giảm
  useEffect(() => {
    if (stocksLoading) return;
    setForm((prev) => {
      if (!isIncreaseMode) {
        const validAvail = productStocks.filter((s) => s.available > 0);
        if (validAvail.some((s) => s.location === prev.location)) return prev;
        if (validAvail.length > 0) return { ...prev, location: validAvail[0].location };
        if (productStocks.length > 0) return { ...prev, location: productStocks[0].location };
        return { ...prev, location: '' };
      } else {
        if (prev.location) return prev;
        if (productStocks.length > 0) return { ...prev, location: productStocks[0].location };
        return { ...prev, location: 'DEFAULT_WAREHOUSE' };
      }
    });
  }, [productStocks, isIncreaseMode, stocksLoading]);

  const selectedStockInfo = productStocks.find((s) => s.location === form.location) || null;
  const hasAnyAvailableToDeduct = productStocks.some((s) => s.available > 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage({ type: '', text: '' });

    const qty = parseInt(form.quantity, 10);
    if (!form.productId) return setMessage({ type: 'error', text: 'Vui lòng chọn sản phẩm.' });
    if (!form.location) {
      return setMessage({
        type: 'error',
        text: isIncreaseMode
          ? 'Vui lòng chọn vị trí cần cộng tồn kho.'
          : 'Sản phẩm này hiện không có tồn kho khả dụng tại vị trí nào để giảm.',
      });
    }
    if (isNaN(qty) || qty <= 0) return setMessage({ type: 'error', text: 'Số lượng phải lớn hơn 0.' });
    if (!form.reason.trim()) return setMessage({ type: 'error', text: 'Vui lòng nhập lý do / mô tả sự cố.' });

    const adjType = ADJUSTMENT_TYPES.find((t) => t.key === form.typeKey);
    const isIncrease = adjType.direction === 'INBOUND';

    if (!isIncrease) {
      const avail = selectedStockInfo ? selectedStockInfo.available : 0;
      const total = selectedStockInfo ? selectedStockInfo.currentQuantity : 0;
      const reserved = selectedStockInfo ? selectedStockInfo.reservedQuantity : 0;
      if (qty > avail) {
        return setMessage({
          type: 'error',
          text:
            reserved > 0
              ? `Không đủ tồn kho khả dụng tại ${formatLocationShort(form.location)} (Tổng tồn: ${total}, đang giữ chỗ đơn hàng: ${reserved}, khả dụng tối đa: ${avail}).`
              : `Tồn kho tại ${formatLocationShort(form.location)} không đủ để giảm (Hiện tại: ${total}, yêu cầu giảm: ${qty}).`,
        });
      }
    }

    const payload = {
      productId: form.productId,
      type: 'ADJUSTMENT',
      quantity: isIncrease ? qty : -qty,
      locationFrom: form.location,
      locationTo: form.location,
      note: `[${adjType.label}] ${form.reason.trim()}`,
    };

    try {
      setSubmitting(true);
      await apiClient.post('/transactions/adjustments', payload);
      window.dispatchEvent(new Event('wms:refresh-notifications'));
      setMessage({
        type: 'success',
        text: `Đã ghi nhận điều chỉnh kiểm kê tại ${formatLocationShort(form.location)}: ${adjType.label} (${isIncrease ? '+' : '-'}${qty}).`,
      });
      setForm((f) => ({ ...f, quantity: '1', reason: '' }));
      fetchRecent(datePreset);
      fetchProductStock(form.productId);
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Ghi nhận điều chỉnh thất bại.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEdit = (tx) => {
    setEditingTx(tx);
    setEditForm({
      quantity: String(Math.abs(tx.quantity)),
      note: tx.note || '',
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingTx) return;
    const isPositive = editingTx.quantity > 0;
    const qty = parseInt(editForm.quantity, 10);
    if (isNaN(qty) || qty <= 0) return showAlert('Số lượng phải lớn hơn 0!');

    try {
      setSubmitting(true);
      await apiClient.patch(`/transactions/adjustments/${editingTx.id}`, {
        quantity: isPositive ? qty : -qty,
        note: editForm.note.trim(),
      });
      window.dispatchEvent(new Event('wms:refresh-notifications'));
      setMessage({ type: 'success', text: 'Đã cập nhật báo cáo điều chỉnh thành công.' });
      setEditingTx(null);
      fetchRecent(datePreset);
      if (form.productId) fetchProductStock(form.productId);
    } catch (err) {
      showAlert('Lỗi cập nhật: ' + (err.response?.data?.message || err.message));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTx) return;
    try {
      setDeletingLoading(true);
      await apiClient.delete(`/transactions/adjustments/${deletingTx.id}`);
      window.dispatchEvent(new Event('wms:refresh-notifications'));
      setMessage({ type: 'success', text: 'Đã xóa báo cáo điều chỉnh thành công.' });
      setDeletingTx(null);
      fetchRecent(datePreset);
      if (form.productId) fetchProductStock(form.productId);
    } catch (err) {
      showAlert('Lỗi xóa báo cáo: ' + (err.response?.data?.message || err.message));
    } finally {
      setDeletingLoading(false);
    }
  };

  const isMobile = window.innerWidth <= 768;
  const modalBackdropStyle = {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    left: isMobile ? 0 : 'var(--sidebar-width, 280px)',
    background: 'rgba(15, 23, 42, 0.65)',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    padding: '1rem',
  };

  return (
    <div className="animate-slide-up" style={{ paddingBottom: '3rem' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'flex-start', alignItems: 'center', gap: '0.75rem', marginBottom: '2rem' }}>
        <ClipboardList size={28} color="var(--accent-primary)" />
        <h1 className="text-title" style={{ marginBottom: 0 }}>Kiểm Kê Kho & Báo Cáo Sự Cố</h1>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: canCreate ? 'minmax(275px, 320px) minmax(0, 1fr)' : '1fr', gap: '1.25rem', alignItems: 'start' }}>
        {/* Form */}
        {canCreate && (
        <div className="glass-card">
          <h3 className="text-subtitle" style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '1.25rem' }}>Báo cáo Sự cố / Kiểm kê</h3>

          {message.text && (
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1rem', fontSize: '0.9rem',
                background: message.type === 'error' ? 'var(--danger-light)' : 'var(--success-light)',
                color: message.type === 'error' ? 'var(--danger)' : 'var(--success)',
              }}
            >
              <AlertTriangle size={16} /> {message.text}
            </div>
          )}

          <form noValidate onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label className="text-subtitle" style={{ fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>Sản Phẩm</label>
              <select
                required
                className="form-input"
                value={form.productId}
                onChange={(e) => {
                  setMessage({ type: '', text: '' });
                  setForm({ ...form, productId: e.target.value, location: '' });
                }}
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                ))}
                {products.length === 0 && <option value="" disabled>Không có sản phẩm nào</option>}
              </select>
            </div>

            <div>
              <label className="text-subtitle" style={{ fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>Loại Sự Cố / Kiểm Kê</label>
              <select className="form-input" value={form.typeKey} onChange={(e) => { setMessage({ type: '', text: '' }); setForm({ ...form, typeKey: e.target.value }); }}>
                {ADJUSTMENT_TYPES.map((t) => (
                  <option key={t.key} value={t.key}>{t.label}</option>
                ))}
              </select>
              <div style={{ marginTop: '0.5rem', fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                {isIncreaseMode
                  ? <><PackagePlus size={15} color="var(--success)" /> Tăng số lượng tồn kho (+)</>
                  : <><PackageMinus size={15} color="var(--danger)" /> Giảm số lượng tồn kho (-)</>}
              </div>
            </div>

            <div>
              <label className="text-subtitle" style={{ fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                Vị Trí Kiểm Kê
              </label>
              <select
                required
                className="form-input"
                value={form.location}
                disabled={stocksLoading || (!isIncreaseMode && productStocks.length === 0)}
                onChange={(e) => {
                  setMessage({ type: '', text: '' });
                  setForm({ ...form, location: e.target.value });
                }}
              >
                {stocksLoading ? (
                  <option value="">Đang tải vị trí tồn kho...</option>
                ) : !isIncreaseMode ? (
                  productStocks.length === 0 ? (
                    <option value="">Sản phẩm chưa có tồn kho tại vị trí nào</option>
                  ) : (
                    productStocks.map((s) => (
                      <option key={s.location} value={s.location} disabled={s.available <= 0}>
                        {formatLocationLabel(s.location)} — Khả dụng: {s.available} / Tồn: {s.currentQuantity}
                        {s.reservedQuantity > 0 ? ` (Giữ chỗ: ${s.reservedQuantity})` : ''}
                        {s.available <= 0 ? ' [Đã giữ chỗ hết]' : ''}
                      </option>
                    ))
                  )
                ) : (
                  <>
                    <optgroup label="Vị trí đang lưu sản phẩm này">
                      {productStocks.map((s) => (
                        <option key={`cur-${s.location}`} value={s.location}>
                          {formatLocationLabel(s.location)} — Tồn hiện tại: {s.currentQuantity}
                        </option>
                      ))}
                      {!productStocks.some((s) => s.location === 'DEFAULT_WAREHOUSE') && (
                        <option value="DEFAULT_WAREHOUSE">Hàng chờ phân kệ — Tồn hiện tại: 0</option>
                      )}
                    </optgroup>
                    {allLocations.filter((l) => l.code && !productStocks.some((s) => s.location === l.code)).length > 0 && (
                      <optgroup label="Tầng kệ kho khác">
                        {allLocations
                          .filter((l) => l.code && !productStocks.some((s) => s.location === l.code))
                          .map((l) => (
                            <option key={`shelf-${l.code}`} value={l.code}>
                              {formatLocationLabel(l.code)} — Tồn hiện tại: 0
                            </option>
                          ))}
                      </optgroup>
                    )}
                  </>
                )}
              </select>

              {!stocksLoading && (
                <div
                  style={{
                    marginTop: '0.45rem',
                    padding: '0.5rem 0.65rem',
                    borderRadius: '8px',
                    fontSize: '0.76rem',
                    lineHeight: 1.45,
                    background: !isIncreaseMode && !hasAnyAvailableToDeduct
                      ? 'rgba(239, 68, 68, 0.08)'
                      : 'var(--bg-secondary, rgba(99, 102, 241, 0.06))',
                    border: !isIncreaseMode && !hasAnyAvailableToDeduct
                      ? '1px solid rgba(239, 68, 68, 0.25)'
                      : '1px solid var(--border-color)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {!isIncreaseMode ? (
                    !hasAnyAvailableToDeduct ? (
                      <span style={{ color: 'var(--danger)', fontWeight: 600 }}>
                        Không có tồn kho khả dụng để giảm (toàn bộ đang giữ chỗ đơn hàng hoặc bằng 0).
                      </span>
                    ) : selectedStockInfo ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem 0.7rem', alignItems: 'center' }}>
                        <span>Tổng tồn: <strong style={{ color: 'var(--text-primary)' }}>{selectedStockInfo.currentQuantity}</strong></span>
                        {selectedStockInfo.reservedQuantity > 0 && (
                          <span style={{ color: '#d97706', fontWeight: 600 }}>
                            Đang giữ chỗ: {selectedStockInfo.reservedQuantity}
                          </span>
                        )}
                        <span style={{ color: 'var(--success, #16a34a)', fontWeight: 700 }}>
                          Giảm tối đa: {selectedStockInfo.available}
                        </span>
                      </div>
                    ) : null
                  ) : (
                    <span>
                      Tồn hiện tại tại <strong style={{ color: 'var(--text-primary)' }}>{formatLocationShort(form.location)}</strong>:{' '}
                      <strong style={{ color: 'var(--accent-primary)' }}>{selectedStockInfo ? selectedStockInfo.currentQuantity : 0}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="text-subtitle" style={{ fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>Số lượng ảnh hưởng</label>
              <input
                required
                type="text"
                inputMode="numeric"
                className="form-input"
                placeholder="Nhập số lượng..."
                value={form.quantity}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
                  setForm({ ...form, quantity: digits });
                }}
              />
            </div>

            <div>
              <label className="text-subtitle" style={{ fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>Lý do / Mô tả chi tiết</label>
              <textarea required className="form-input" rows="3" style={{ resize: 'none', fontFamily: 'inherit' }} placeholder="Ví dụ: 3 chiếc bị vỡ do bốc xếp..." value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || stocksLoading || (!isIncreaseMode && !hasAnyAvailableToDeduct)}
              style={{ marginTop: '0.5rem' }}
            >
              <Send size={16} /> {submitting ? 'Đang gửi...' : 'Gửi Báo Cáo'}
            </button>
          </form>
        </div>
        )}

        {/* Recent adjustments */}
        <div className="glass-card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem',
              marginBottom: '1.25rem',
              paddingBottom: '0.75rem',
              borderBottom: '1px solid var(--border-color, rgba(226, 232, 240, 0.8))',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <h3 className="text-subtitle" style={{ fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                Lịch sử điều chỉnh gần đây
              </h3>
              <span
                style={{
                  fontSize: '0.75rem',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  background: 'var(--bg-secondary, rgba(0, 0, 0, 0.04))',
                  color: 'var(--text-secondary, #64748b)',
                  fontWeight: 600,
                }}
              >
                {recent.length} bản ghi
              </span>
            </div>

            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                background: 'var(--bg-secondary, rgba(0, 0, 0, 0.03))',
                padding: '3px 4px',
                borderRadius: '10px',
                border: '1px solid var(--border-color, #e2e8f0)',
              }}
            >
              <Calendar size={14} style={{ color: 'var(--text-secondary)', marginLeft: '6px', marginRight: '2px' }} />
              {DATE_PRESETS.map((p) => {
                const isActive = datePreset === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => handleDatePresetChange(p.key)}
                    style={{
                      padding: '4px 10px',
                      fontSize: '0.8rem',
                      fontWeight: isActive ? 600 : 500,
                      borderRadius: '7px',
                      border: 'none',
                      cursor: 'pointer',
                      background: isActive ? 'var(--accent-primary, #3b82f6)' : 'transparent',
                      color: isActive ? '#ffffff' : 'var(--text-secondary, #64748b)',
                      boxShadow: isActive ? '0 1px 3px rgba(59, 130, 246, 0.3)' : 'none',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%', minWidth: '780px', tableLayout: 'fixed' }}>
              <thead>
                <tr>
                  <th style={{ width: '38px', textAlign: 'center', padding: '0.65rem 0.2rem' }}>STT</th>
                  <th style={{ width: '94px', textAlign: 'center', padding: '0.65rem 0.25rem' }}>Loại</th>
                  <th style={{ width: '155px', padding: '0.65rem 0.45rem' }}>Sản Phẩm</th>
                  <th style={{ width: '54px', textAlign: 'center', padding: '0.65rem 0.2rem' }}>SL</th>
                  <th style={{ padding: '0.65rem 0.6rem' }}>Lý Do / Ghi Chú</th>
                  <th style={{ width: '108px', textAlign: 'center', padding: '0.65rem 0.3rem' }}>Người Thực Hiện</th>
                  <th style={{ width: '82px', textAlign: 'center', padding: '0.65rem 0.25rem' }}>Thời Gian</th>
                  {(canUpdate || canDelete) && <th style={{ width: '68px', textAlign: 'center', padding: '0.65rem 0.2rem' }}>Thao Tác</th>}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={canUpdate || canDelete ? 8 : 7} style={{ textAlign: 'center', padding: '2rem' }}>Đang tải...</td></tr>
                ) : recent.length === 0 ? (
                  <tr>
                    <td colSpan={canUpdate || canDelete ? 8 : 7} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-secondary)' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                        <ClipboardList size={30} style={{ opacity: 0.35 }} />
                        <span>
                          {datePreset === 'TODAY'
                            ? 'Không có báo cáo điều chỉnh nào trong hôm nay.'
                            : datePreset === '7DAYS'
                            ? 'Không có báo cáo điều chỉnh nào trong 7 ngày qua.'
                            : datePreset === '30DAYS'
                            ? 'Không có báo cáo điều chỉnh nào trong 30 ngày qua.'
                            : 'Chưa có báo cáo điều chỉnh nào.'}
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : recent.map((t, idx) => {
                  const isPositive = t.quantity > 0;
                  const reason = t.note || 'Điều chỉnh kiểm kê';
                  const createdDate = new Date(t.createdAt);
                  const timeStr = createdDate.toLocaleTimeString('vi-VN', { hour12: false });
                  const dateStr = createdDate.toLocaleDateString('vi-VN');
                  return (
                    <tr key={t.id}>
                      <td style={{ textAlign: 'center', fontWeight: 600, fontSize: '0.82rem', color: 'var(--text-secondary)', padding: '0.75rem 0.2rem' }}>{idx + 1}</td>
                      <td style={{ textAlign: 'center', padding: '0.75rem 0.25rem' }}>
                        <span
                          className={`badge ${isPositive ? 'badge-success' : 'badge-danger'}`}
                          style={{ whiteSpace: 'nowrap', fontSize: '0.72rem', padding: '0.24rem 0.48rem' }}
                        >
                          {isPositive ? 'Tăng tồn (+)' : 'Giảm tồn (-)'}
                        </span>
                      </td>
                      <td style={{ fontWeight: 600, fontSize: '0.83rem', padding: '0.75rem 0.45rem', lineHeight: 1.35, wordBreak: 'break-word' }}>
                        {t.productName || productMap[t.productId]?.name || t.productId}
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 400, marginTop: '2px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px' }}>
                          <span>{t.productSku || productMap[t.productId]?.sku || ''}</span>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '2px',
                              padding: '1px 5px',
                              borderRadius: '5px',
                              background: 'rgba(14, 165, 233, 0.1)',
                              color: '#0284c7',
                              fontSize: '0.66rem',
                              fontWeight: 600,
                            }}
                          >
                            <MapPin size={9} />
                            {formatLocationShort(t.locationTo || t.locationFrom)}
                          </span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 700, fontSize: '0.86rem', padding: '0.75rem 0.2rem', color: isPositive ? 'var(--success)' : 'var(--danger)' }}>
                        {isPositive ? '+' : ''}{t.quantity}
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: '0.83rem', lineHeight: 1.48, padding: '0.75rem 0.6rem', wordBreak: 'break-word' }}>
                        {reason}
                      </td>
                      <td style={{ textAlign: 'center', padding: '0.75rem 0.3rem' }}>
                        <span
                          title={t.createdBy || 'Hệ thống'}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 7px',
                            borderRadius: '8px',
                            background: 'rgba(99, 102, 241, 0.08)',
                            border: '1px solid rgba(99, 102, 241, 0.18)',
                            color: 'var(--text-primary)',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            lineHeight: 1.3,
                            maxWidth: '100%',
                            textAlign: 'left',
                            wordBreak: 'break-word',
                          }}
                        >
                          <User size={11} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
                          <span>{t.createdBy || 'Hệ thống'}</span>
                        </span>
                      </td>
                      <td style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.76rem', lineHeight: 1.35, padding: '0.75rem 0.25rem', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{timeStr}</div>
                        <div>{dateStr}</div>
                      </td>
                      {(canUpdate || canDelete) && (
                        <td style={{ textAlign: 'center', padding: '0.75rem 0.2rem' }}>
                          <div style={{ display: 'flex', gap: '3px', justifyContent: 'center' }}>
                            {canUpdate && (
                              <button
                                className="btn btn-outline"
                                style={{ padding: '4px 6px', fontSize: '0.72rem', background: 'transparent' }}
                                onClick={() => handleOpenEdit(t)}
                                title="Sửa báo cáo"
                              >
                                <Edit2 size={13} color="var(--accent-primary)" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                className="btn btn-outline"
                                style={{ padding: '4px 6px', fontSize: '0.72rem', borderColor: 'var(--danger)', color: 'var(--danger)', background: 'transparent' }}
                                onClick={() => setDeletingTx(t)}
                                title="Xóa báo cáo"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modern Workspace-Centered Edit Modal via Portal */}
      {editingTx && createPortal(
        <div
          style={modalBackdropStyle}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingTx(null);
          }}
        >
          <div
            className="glass-card animate-scale-in"
            style={{
              maxWidth: '520px',
              width: '92%',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '1.75rem',
              borderRadius: '16px',
              background: 'var(--bg-card, #ffffff)',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              border: '1px solid var(--border-color)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', paddingBottom: '0.75rem', borderBottom: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Edit2 size={22} color="var(--accent-primary)" />
                <h3 className="text-subtitle" style={{ fontWeight: 700, margin: 0, color: 'var(--text-primary)', fontSize: '1.15rem' }}>Sửa Báo Cáo / Điều Chỉnh</h3>
              </div>
              <button
                className="btn"
                style={{ background: 'transparent', border: 'none', padding: '4px', cursor: 'pointer', color: 'var(--text-secondary)' }}
                onClick={() => setEditingTx(null)}
              >
                <X size={20} />
              </button>
            </div>

            <form noValidate onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ background: 'var(--bg-primary, rgba(0,0,0,0.03))', padding: '0.85rem 1rem', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                <label className="text-subtitle" style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.25rem' }}>Sản Phẩm Điều Chỉnh</label>
                <div style={{ fontWeight: 700, fontSize: '0.98rem', color: 'var(--text-primary)' }}>
                  {productMap[editingTx.productId]?.name || editingTx.productId}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>SKU: {productMap[editingTx.productId]?.sku || 'N/A'}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '0.35rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <MapPin size={13} color="#0284c7" /> Vị trí: <strong style={{ color: 'var(--text-primary)' }}>{formatLocationLabel(editingTx.locationTo || editingTx.locationFrom)}</strong>
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <User size={13} color="var(--accent-primary)" /> Người thực hiện: <strong style={{ color: 'var(--text-primary)' }}>{editingTx.createdBy || 'Hệ thống'}</strong>
                  </span>
                </div>
              </div>

              <div>
                <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.4rem', color: 'var(--text-primary)' }}>Số lượng ảnh hưởng</label>
                <input
                  type="text"
                  inputMode="numeric"
                  className="form-input"
                  style={{ fontSize: '1rem', fontWeight: 600, padding: '0.65rem 0.85rem' }}
                  value={editForm.quantity}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
                    setEditForm({ ...editForm, quantity: digits });
                  }}
                  required
                />
              </div>

              <div>
                <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.4rem', color: 'var(--text-primary)' }}>Lý do / Mô tả chi tiết</label>
                <textarea
                  className="form-input"
                  rows="3"
                  style={{ resize: 'none', fontFamily: 'inherit', fontSize: '0.9rem', padding: '0.65rem 0.85rem' }}
                  value={editForm.note}
                  onChange={(e) => setEditForm({ ...editForm, note: e.target.value })}
                  required
                />
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '0.5rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                <button type="button" className="btn btn-outline" style={{ minWidth: '90px' }} onClick={() => setEditingTx(null)}>
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting} style={{ minWidth: '130px', gap: '6px' }}>
                  <Save size={16} /> {submitting ? 'Đang lưu...' : 'Lưu Thay Đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Custom Modern Workspace-Centered Confirm Delete Modal via Portal */}
      {deletingTx && createPortal(
        <div
          style={modalBackdropStyle}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeletingTx(null);
          }}
        >
          <div
            className="glass-card animate-scale-in"
            style={{
              maxWidth: '440px',
              width: '92%',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '1.75rem',
              borderRadius: '16px',
              background: 'var(--bg-card, #ffffff)',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              border: '1px solid var(--border-color)',
              textAlign: 'center'
            }}
          >
            <div
              style={{
                width: '60px',
                height: '60px',
                borderRadius: '50%',
                background: 'var(--danger-light, rgba(239, 68, 68, 0.15))',
                color: 'var(--danger, #ef4444)',
                display: 'flex',
                alignItems: 'center',
                justify: 'center',
                margin: '0 auto 1.25rem'
              }}
            >
              <AlertTriangle size={32} />
            </div>

            <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
              Xác Nhận Xóa Báo Cáo?
            </h3>

            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '1.5rem' }}>
              Bạn có chắc chắn muốn xóa báo cáo điều chỉnh cho sản phẩm <b style={{ color: 'var(--text-primary)' }}>"{productMap[deletingTx.productId]?.name || 'Sản phẩm'}"</b> không?<br />
              <span style={{ fontSize: '0.8rem', color: 'var(--danger)', marginTop: '4px', display: 'inline-block' }}>
                ⚠️ Thao tác này sẽ tự động hoàn tác số lượng tồn kho!
              </span>
            </p>

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
              <button
                className="btn btn-outline"
                style={{ flex: 1, padding: '0.65rem 1rem' }}
                onClick={() => setDeletingTx(null)}
                disabled={deletingLoading}
              >
                Hủy Bỏ
              </button>
              <button
                className="btn"
                style={{
                  flex: 1,
                  padding: '0.65rem 1rem',
                  background: 'var(--danger, #ef4444)',
                  color: '#ffffff',
                  border: 'none',
                  fontWeight: 600,
                  borderRadius: 'var(--radius-sm, 8px)',
                  cursor: 'pointer'
                }}
                onClick={handleConfirmDelete}
                disabled={deletingLoading}
              >
                {deletingLoading ? 'Đang xóa...' : 'Xác Nhận Xóa'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default StockAdjustment;
