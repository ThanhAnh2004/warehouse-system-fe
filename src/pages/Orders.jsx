import React, { useState, useEffect, useContext } from 'react';
import ReactDOM from 'react-dom';
import apiClient from '../api/client';
import { useDialog } from '../context/DialogContext';
import { AuthContext } from '../context/AuthContext';
import {
  ShoppingCart,
  Plus,
  Search,
  CheckCircle2,
  Truck,
  AlertCircle,
  Eye,
  X,
  User,
  Phone,
  Home,
  Tag,
  Zap,
  Trash2,
  Package,
  Clock,
} from 'lucide-react';

const STATUS_COLORS = {
  PENDING: { label: 'Chờ xử lý', bg: '#fef3c7', text: '#b45309', border: '#fde68a' },
  ALLOCATED: { label: 'Chờ xuất kho', bg: '#dbeafe', text: '#1d4ed8', border: '#bfdbfe' },
  PICKING: { label: 'Chờ xuất kho', bg: '#dbeafe', text: '#1d4ed8', border: '#bfdbfe' },
  PACKED: { label: 'Chờ xuất kho', bg: '#dbeafe', text: '#1d4ed8', border: '#bfdbfe' },
  DISPATCHED: { label: 'Đã xuất kho (Cửa 02)', bg: '#dcfce7', text: '#15803d', border: '#bbf7d0' },
  CANCELLED: { label: 'Đã hủy', bg: '#f1f5f9', text: '#475569', border: '#cbd5e1' },
  OUT_OF_STOCK: { label: 'Hết hàng', bg: '#fee2e2', text: '#b91c1c', border: '#fecaca' },
};

const STEP_LABELS_VI = {
  ORDER_CREATED: 'Khởi tạo đơn hàng',
  ORDER_INIT: 'Khởi tạo đơn hàng',
  STOCK_RESERVED: 'Giữ chỗ tồn kho',
  INVENTORY_RESERVE: 'Giữ chỗ tồn kho',
  SAGA_ALLOCATED: 'Xác nhận đủ hàng (Sẵn sàng xuất kho)',
  PICK_LIST_DISPATCH: 'Chuẩn bị & Xuất kho (Cửa 02)',
  ORDER_PACKED: 'Đã đóng gói hàng',
  ORDER_DISPATCHED: 'Đã xuất kho (Cửa 02)',
  SAGA_COMPLETED: 'Hoàn tất đơn hàng',
  SAGA_COMPENSATED: 'Hoàn trả tồn kho (Thiếu hàng)',
  COMPENSATE_INVENTORY: 'Hoàn trả tồn kho (Thiếu hàng)',
  OUT_OF_STOCK: 'Hết hàng — Không đủ tồn kho',
  ORDER_CANCELLED: 'Hủy đơn & Hoàn trả tồn kho',
};

const formatUnitVi = (u) => {
  const low = String(u || '').trim().toLowerCase();
  if (!low || low === 'pcs' || low === 'piece' || low === 'pieces' || low === 'unit') return 'Chiếc';
  return u;
};

const isReadyForDispatch = (status) =>
  status === 'ALLOCATED' || status === 'PICKING' || status === 'PACKED';

const formatStepTitleVi = (stepCode) => STEP_LABELS_VI[stepCode] || stepCode || 'Cập nhật trạng thái';

const formatStepActionVi = (action) => {
  if (!action) return '';
  return String(action)
    .replace('(100% Allocated). Sinh phiếu soạn hàng.', 'và sẵn sàng xuất kho qua Cửa 02.')
    .replace('[CẢNG A] CỬA XUẤT HÀNG (CỬA 02 - OUT)', 'Cửa Xuất Hàng (Cửa 02)')
    .replace('Hoàn tất toàn bộ chu trình Saga.', 'Hoàn tất đơn hàng.')
    .replace('Saga bù trừ hoàn trả', 'Hệ thống đã hoàn trả')
    .replace(/\bOUT_OF_STOCK\b/g, 'Hết hàng')
    .replace(/\bpcs\b/gi, 'Chiếc');
};

const formatVND = (amount) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount || 0);

const Orders = () => {
  const { showAlert, showConfirm } = useDialog();
  const { isSystemAdmin, hasPermission } = useContext(AuthContext);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null);

  // Lock body scroll & handle Escape key when modal is active
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (showDetailModal) setShowDetailModal(false);
        else if (showCreateModal) setShowCreateModal(false);
      }
    };
    if (showCreateModal || showDetailModal) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', onKeyDown);
    } else {
      document.body.style.overflow = 'auto';
    }
    return () => {
      document.body.style.overflow = 'auto';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showCreateModal, showDetailModal]);

  // Products available for ordering
  const [availableProducts, setAvailableProducts] = useState([]);

  // Create Order Form State
  const [orderForm, setOrderForm] = useState({
    customerName: '',
    customerPhone: '',
    shippingAddress: '',
    orderType: 'RETAIL_ONLINE',
    priority: 'NORMAL',
    notes: '',
    items: [{ productId: '', productName: '', sku: '', quantity: 1, unitPrice: 0 }],
  });
  const [submitting, setSubmitting] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState(null);

  useEffect(() => {
    fetchOrders();
    fetchProducts();
  }, [statusFilter]);

  const fetchOrders = async () => {
    try {
      setLoading(true);
      const params = {};
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (search) params.search = search;
      const res = await apiClient.get('/orders', { params });
      setOrders(res.data || []);
    } catch (err) {
      console.error('Lỗi tải danh sách đơn hàng:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchProducts = async () => {
    try {
      const res = await apiClient.get('/inventory/products?limit=200');
      const list = res.data?.data || res.data?.items || (Array.isArray(res.data) ? res.data : []);
      setAvailableProducts(list);
    } catch (err) {
      console.error('Lỗi tải danh mục sản phẩm:', err);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchOrders();
  };

  const handleProductSelect = (index, productId) => {
    const prod = availableProducts.find((p) => p.id === productId);
    if (!prod) return;
    const newItems = [...orderForm.items];
    newItems[index] = {
      productId: prod.id,
      productName: prod.name,
      sku: prod.sku,
      quantity: 1,
      unitPrice: Number(prod.price) || 0,
    };
    setOrderForm({ ...orderForm, items: newItems });
  };

  const handlePriceChange = (index, price) => {
    const newItems = [...orderForm.items];
    newItems[index].unitPrice = price === '' ? '' : Math.max(0, Number(price));
    setOrderForm({ ...orderForm, items: newItems });
  };

  const handleQuantityChange = (index, qty) => {
    const newItems = [...orderForm.items];
    if (qty === '') {
      newItems[index].quantity = '';
    } else {
      const digits = String(qty).replace(/[^\d]/g, '');
      newItems[index].quantity = digits === '' ? '' : String(parseInt(digits, 10));
    }
    setOrderForm({ ...orderForm, items: newItems });
  };

  const addOrderItem = () => {
    setOrderForm({
      ...orderForm,
      items: [
        ...orderForm.items,
        { productId: '', productName: '', sku: '', quantity: 1, unitPrice: 0 },
      ],
    });
  };

  const removeOrderItem = (index) => {
    if (orderForm.items.length <= 1) return;
    const newItems = orderForm.items.filter((_, i) => i !== index);
    setOrderForm({ ...orderForm, items: newItems });
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    if (!orderForm.customerName.trim()) {
      showAlert('Vui lòng nhập tên khách hàng hoặc người nhận hàng!', 'warning', 'Thiếu Thông Tin');
      return;
    }

    const cleanPhone = (orderForm.customerPhone || '').replace(/[\s.-]/g, '');
    if (cleanPhone && !/^0\d{9,10}$/.test(cleanPhone)) {
      showAlert(
        'Số điện thoại liên hệ không hợp lệ! Vui lòng nhập 10–11 chữ số bắt đầu bằng số 0 (VD: 0987654321).',
        'warning',
        'Sai Định Dạng Số Điện Thoại',
      );
      return;
    }

    const validItems = orderForm.items
      .filter((i) => i.productId)
      .map((it) => ({
        ...it,
        quantity: Math.max(1, Number(it.quantity) || 1),
        unitPrice: Number(it.unitPrice) || 0,
      }));
    if (validItems.length === 0) {
      showAlert('Vui lòng chọn ít nhất một sản phẩm cho đơn hàng!', 'warning', 'Chưa Chọn Sản Phẩm');
      return;
    }

    // Validate available stock across all lines (aggregating duplicate SKUs)
    const requestedByProduct = {};
    validItems.forEach((it) => {
      requestedByProduct[it.productId] = (requestedByProduct[it.productId] || 0) + it.quantity;
    });
    for (const [pid, reqQty] of Object.entries(requestedByProduct)) {
      const prod = availableProducts.find((p) => p.id === pid);
      const avail = Number(prod?.quantity ?? 0);
      if (prod && reqQty > avail) {
        showAlert(
          `Sản phẩm "${prod.name}" (${prod.sku}) chỉ còn ${avail} ${formatUnitVi(prod.unit)} khả dụng trong kho (bạn đang đặt ${reqQty}). Vui lòng điều chỉnh lại số lượng!`,
          'warning',
          'Vượt Quá Tồn Kho Khả Dụng',
        );
        return;
      }
    }

    try {
      setSubmitting(true);
      setOrderFeedback(null);

      const res = await apiClient.post('/orders', {
        ...orderForm,
        customerName: orderForm.customerName.trim(),
        customerPhone: orderForm.customerPhone.trim(),
        shippingFee,
        totalAmount: calculatedOrderTotal,
        items: validItems,
      });

      const created = res.data;
      setOrderFeedback(created);
      fetchOrders();
      fetchProducts();

      if (created.status === 'ALLOCATED') {
        setTimeout(() => {
          setShowCreateModal(false);
          setOrderFeedback(null);
          setOrderForm({
            customerName: '',
            customerPhone: '',
            shippingAddress: '',
            orderType: 'RETAIL_ONLINE',
            priority: 'NORMAL',
            notes: '',
            items: [{ productId: '', productName: '', sku: '', quantity: 1, unitPrice: 0 }],
          });
        }, 2000);
      }
    } catch (err) {
      showAlert('Lỗi tạo đơn hàng: ' + (err.response?.data?.message || err.message), 'error', 'Lỗi');
    } finally {
      setSubmitting(false);
    }
  };

  const openOrderDetail = (order) => {
    setSelectedOrder(order);
    setShowDetailModal(true);
  };

  const handleDispatch = async (order) => {
    const orderId = typeof order === 'string' ? order : order.id;
    const orderNum = typeof order === 'string' ? '' : ` [${order.orderNumber}]`;
    if (
      !(await showConfirm(
        `Xác nhận xuất kho đơn hàng${orderNum} qua Cửa 02? Số lượng tồn kho thực tế sẽ được trừ ngay lập tức.`,
        'Xác Nhận Xuất Kho',
      ))
    ) {
      return;
    }
    try {
      await apiClient.post(`/orders/${orderId}/dispatch`);
      window.dispatchEvent(new Event('wms:refresh-notifications'));
      showAlert(`Đơn hàng${orderNum} đã xuất kho thành công qua Cửa 02!`, 'success', 'Xuất Kho Thành Công');
      fetchOrders();
      fetchProducts();
      if (showDetailModal) setShowDetailModal(false);
    } catch (err) {
      showAlert('Lỗi xuất kho: ' + (err.response?.data?.message || err.message), 'error', 'Lỗi');
    }
  };

  const handleCancelOrder = async (order) => {
    const confirmed = await showConfirm(
      `Xác nhận hủy đơn [${order.orderNumber}]? Hệ thống sẽ tự động hoàn trả toàn bộ tồn kho đang giữ chỗ về kho.`,
      'Xác Nhận Hủy Đơn Hàng',
    );
    if (!confirmed) return;
    try {
      await apiClient.post(`/orders/${order.id}/cancel`);
      showAlert(
        `Đã hủy đơn [${order.orderNumber}] và hoàn trả tồn kho giữ chỗ thành công!`,
        'success',
        'Hủy Đơn Thành Công',
      );
      fetchOrders();
      fetchProducts();
      if (showDetailModal) setShowDetailModal(false);
    } catch (err) {
      showAlert('Lỗi hủy đơn hàng: ' + (err.response?.data?.message || err.message), 'error', 'Lỗi');
    }
  };

  // Stats calculation
  const totalOrders = orders.length;
  const readyToDispatchCount = orders.filter((o) => isReadyForDispatch(o.status)).length;
  const dispatchedCount = orders.filter((o) => o.status === 'DISPATCHED').length;
  const cancelledOrOutCount = orders.filter(
    (o) => o.status === 'OUT_OF_STOCK' || o.status === 'CANCELLED',
  ).length;

  const shippingFee = orderForm.priority === 'HIGH' ? 100000 : 50000;
  const itemsTotal = orderForm.items.reduce(
    (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0),
    0,
  );
  const calculatedOrderTotal = itemsTotal + shippingFee;

  const FILTER_TABS = [
    { key: 'ALL', label: 'Tất cả trạng thái' },
    { key: 'READY', label: 'Chờ xuất kho' },
    { key: 'DISPATCHED', label: 'Đã xuất kho (Cửa 02)' },
    { key: 'OUT_OF_STOCK', label: 'Hết hàng' },
    { key: 'CANCELLED', label: 'Đã hủy' },
  ];

  return (
    <div className="animate-slide-up" style={{ paddingBottom: '3rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 className="text-title" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.25rem' }}>
            <ShoppingCart size={28} color="var(--accent-primary)" />
            Quản Lý Đơn Hàng
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            Quản lý đơn hàng bán ra, tự động giữ chỗ tồn kho và xác nhận xuất kho trực tiếp tại Cửa 02.
          </p>
        </div>

        {(isSystemAdmin || hasPermission('orders:create')) && (
          <button
            className="btn btn-primary"
            onClick={() => setShowCreateModal(true)}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          >
            <Plus size={18} />
            <span>Tạo Đơn Hàng Mới</span>
          </button>
        )}
      </div>

      {/* KPI Stats Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
        <div className="card" style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: '#e0f2fe', color: '#0284c7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ShoppingCart size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Tổng số Đơn hàng</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{totalOrders}</div>
          </div>
        </div>

        <div className="card" style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: '#dbeafe', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Clock size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Chờ xuất kho</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#1d4ed8' }}>{readyToDispatchCount}</div>
          </div>
        </div>

        <div className="card" style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: '#dcfce7', color: '#15803d', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Truck size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Đã xuất kho (Cửa 02)</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#15803d' }}>{dispatchedCount}</div>
          </div>
        </div>

        <div className="card" style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: '#fee2e2', color: '#b91c1c', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <AlertCircle size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Hết hàng / Đã hủy</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#b91c1c' }}>{cancelledOrOutCount}</div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="card" style={{ padding: '1rem', marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.key}
              className={`btn btn-sm ${statusFilter === tab.key ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setStatusFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: '0.5rem', minWidth: '280px' }}>
          <input
            type="text"
            className="input"
            placeholder="Tìm theo Mã đơn, Tên KH, SĐT..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="submit" className="btn btn-outline">
            <Search size={16} />
          </button>
        </form>
      </div>

      {/* Orders Table */}
      <div className="card table-container" style={{ overflowX: 'auto', padding: 0 }}>
        <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: 'var(--bg-secondary)', textAlign: 'left', borderBottom: '2px solid var(--border-color)' }}>
              <th style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>Mã Đơn Hàng</th>
              <th style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>Khách Hàng</th>
              <th style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>Loại Đơn & Ưu Tiên</th>
              <th style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>Trạng Thái</th>
              <th style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>Tổng Tiền</th>
              <th style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>Ngày Tạo</th>
              <th style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>Thao Tác</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem' }}>
                  Đang tải danh sách đơn hàng...
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                  Không tìm thấy đơn hàng nào phù hợp. Bấm <strong>Tạo Đơn Hàng Mới</strong> để bắt đầu lên đơn!
                </td>
              </tr>
            ) : (
              orders.map((order) => {
                const st = STATUS_COLORS[order.status] || STATUS_COLORS.PENDING;
                const ready = isReadyForDispatch(order.status);
                return (
                  <tr key={order.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                    <td style={{ padding: '0.85rem 1rem', fontWeight: 600, borderRight: '1px solid var(--border-color)' }}>
                      <span style={{ color: 'var(--accent-primary)' }}>{order.orderNumber}</span>
                    </td>
                    <td style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>
                      <div style={{ fontWeight: 600 }}>{order.customerName}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{order.customerPhone || 'Không có SĐT'}</div>
                    </td>
                    <td style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>
                      <div style={{ fontSize: '0.85rem' }}>
                        {order.orderType === 'RETAIL_ONLINE' && 'Bán Lẻ Trực Tuyến'}
                        {order.orderType === 'STORE_TRANSFER' && 'Điều Chuyển Chi Nhánh'}
                        {order.orderType === 'WARRANTY_DISPATCH' && 'Đổi Trả Bảo Hành'}
                      </div>
                      {order.priority === 'HIGH' ? (
                        <span style={{ fontSize: '0.75rem', background: 'var(--danger-light)', color: 'var(--danger)', padding: '2px 6px', borderRadius: 4, fontWeight: 700, border: '1px solid var(--danger)' }}>
                          ⚡ HỎA TỐC
                        </span>
                      ) : (
                        <span style={{ fontSize: '0.75rem', background: 'var(--bg-glass)', color: 'var(--text-secondary)', padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border-color)' }}>
                          Tiêu chuẩn
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '0.85rem 1rem', borderRight: '1px solid var(--border-color)' }}>
                      <span
                        className={`status-pill status-pill-${order.status?.toLowerCase().replace(/_/g, '-')}`}
                        style={{
                          background: st.bg,
                          color: st.text,
                          border: `1px solid ${st.border}`,
                        }}
                      >
                        {ready && <CheckCircle2 size={13} />}
                        {order.status === 'DISPATCHED' && <Truck size={13} />}
                        {order.status === 'OUT_OF_STOCK' && <AlertCircle size={13} />}
                        {st.label}
                      </span>
                    </td>
                    <td style={{ padding: '0.85rem 1rem', fontWeight: 600, color: 'var(--accent-primary)', borderRight: '1px solid var(--border-color)' }}>
                      {formatVND(order.totalAmount)}
                    </td>
                    <td style={{ padding: '0.85rem 1rem', fontSize: '0.85rem', color: 'var(--text-secondary)', borderRight: '1px solid var(--border-color)' }}>
                      {new Date(order.createdAt).toLocaleString('vi-VN')}
                    </td>
                    <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                        <button
                          className="btn btn-sm btn-outline"
                          title="Xem chi tiết và tiến trình xử lý đơn hàng"
                          onClick={() => openOrderDetail(order)}
                          style={{ padding: '4px 9px' }}
                        >
                          <Eye size={14} />
                          <span style={{ marginLeft: 4, fontSize: '0.76rem' }}>Chi tiết</span>
                        </button>

                        {ready && (isSystemAdmin || hasPermission('orders:dispatch')) && (
                          <button
                            className="btn btn-sm"
                            title="Xác nhận xuất kho qua Cửa 02"
                            onClick={() => handleDispatch(order)}
                            style={{ background: '#16a34a', color: '#fff', border: 'none', padding: '4px 9px' }}
                          >
                            <Truck size={14} />
                            <span style={{ marginLeft: 4, fontSize: '0.76rem' }}>Xuất Kho</span>
                          </button>
                        )}

                        {ready &&
                          (isSystemAdmin || hasPermission('orders:create')) && (
                            <button
                              className="btn btn-sm btn-outline"
                              title="Hủy đơn và hoàn trả tồn kho giữ chỗ"
                              onClick={() => handleCancelOrder(order)}
                              style={{ padding: '4px 9px', color: '#dc2626', borderColor: 'rgba(220,38,38,0.35)' }}
                            >
                              <X size={14} />
                              <span style={{ marginLeft: 4, fontSize: '0.76rem' }}>Hủy Đơn</span>
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: TẠO ĐƠN HÀNG MỚI - PORTAL TO BODY - STRICT CENTER */}
      {/* ========================================================================= */}
      {showCreateModal && ReactDOM.createPortal(
        <div
          className="modal-backdrop"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100vw',
            height: '100vh',
            background: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '1rem',
            margin: 0,
            boxSizing: 'border-box',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="modal-content animate-scale-in"
            style={{
              maxWidth: '860px',
              width: '95%',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--bg-secondary, #ffffff)',
              borderRadius: '20px',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.5)',
              border: '1px solid var(--border-color)',
              overflow: 'hidden',
              margin: 'auto',
            }}
          >
            {/* Header (Fixed) */}
            <div style={{ flexShrink: 0, padding: '1.25rem 1.75rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-secondary, #ffffff)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: 'linear-gradient(135deg, #0284c7 0%, #2563eb 100%)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(37, 99, 235, 0.35)' }}>
                  <ShoppingCart size={24} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    Tạo Đơn Hàng Mới
                  </h3>
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Tự động kiểm tra và giữ chỗ tồn kho an toàn theo thời gian thực trước khi xuất kho Cửa 02
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                style={{ background: 'var(--bg-primary, #f1f5f9)', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={18} />
              </button>
            </div>

            <form noValidate onSubmit={handleCreateOrder} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden', margin: 0 }}>
              {/* Scrollable Body */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem 1.75rem' }}>
                {/* Order Feedback Alert */}
                {orderFeedback && (
                  <div
                    style={{
                      padding: '1rem 1.25rem',
                      borderRadius: 12,
                      marginBottom: '1.25rem',
                      background: orderFeedback.status === 'ALLOCATED' ? '#dcfce7' : '#fee2e2',
                      border: `1.5px solid ${orderFeedback.status === 'ALLOCATED' ? '#86efac' : '#fca5a5'}`,
                    }}
                  >
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem', color: orderFeedback.status === 'ALLOCATED' ? '#15803d' : '#b91c1c' }}>
                      {orderFeedback.status === 'ALLOCATED' ? <CheckCircle2 size={20} /> : <AlertCircle size={20} />}
                      {orderFeedback.status === 'ALLOCATED'
                        ? 'Tạo đơn thành công: Đã giữ chỗ tồn kho an toàn, đơn hàng sẵn sàng xuất kho!'
                        : 'Không đủ tồn kho khả dụng: Hệ thống đã tự động hoàn trả lượng hàng tạm giữ!'}
                    </div>
                    <div style={{ fontSize: '0.85rem', marginTop: '0.35rem', color: '#1e293b' }}>
                      Mã đơn: <strong>{orderFeedback.orderNumber}</strong> - Trạng thái:{' '}
                      <strong>{STATUS_COLORS[orderFeedback.status]?.label || orderFeedback.status}</strong>
                    </div>
                  </div>
                )}

                {/* Customer Info Card */}
                <div style={{ background: 'var(--bg-primary, #f8fafc)', padding: '1.25rem', borderRadius: 12, border: '1px solid var(--border-color)', marginBottom: '1.25rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '1rem', marginBottom: '0.75rem' }}>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">
                        <User size={14} color="var(--accent-primary)" />
                        Tên khách hàng / Người nhận <span className="req">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        className="input"
                        value={orderForm.customerName}
                        onChange={(e) => setOrderForm({ ...orderForm, customerName: e.target.value })}
                        placeholder="VD: Anh Minh (Siêu thị ĐMX số 128)"
                      />
                    </div>

                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">
                        <Phone size={14} color="var(--accent-primary)" />
                        Số điện thoại liên hệ
                      </label>
                      <input
                        type="text"
                        className="input"
                        value={orderForm.customerPhone}
                        onChange={(e) => setOrderForm({ ...orderForm, customerPhone: e.target.value })}
                        placeholder="VD: 0987 654 321"
                      />
                    </div>
                  </div>

                  <div className="form-group" style={{ margin: 0, marginBottom: '0.75rem' }}>
                    <label className="form-label">
                      <Home size={14} color="var(--accent-primary)" />
                      Địa chỉ giao hàng / Siêu thị nhận
                    </label>
                    <input
                      type="text"
                      className="input"
                      value={orderForm.shippingAddress}
                      onChange={(e) => setOrderForm({ ...orderForm, shippingAddress: e.target.value })}
                      placeholder="VD: Siêu thị Điện Máy Xanh số 128 Trần Não, P. An Khánh, TP. Thủ Đức"
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '1rem' }}>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label">
                        <Tag size={14} color="var(--accent-primary)" />
                        Kênh bán hàng / Phân loại
                      </label>
                      <select
                        className="input select"
                        value={orderForm.orderType}
                        onChange={(e) => setOrderForm({ ...orderForm, orderType: e.target.value })}
                      >
                        <option value="RETAIL_ONLINE">Bán Lẻ Trực Tuyến</option>
                        <option value="STORE_TRANSFER">Cấp Hàng Siêu Thị Điện Máy</option>
                        <option value="WARRANTY_DISPATCH">Xuất Đổi Trả / Bảo Hành Chính Hãng</option>
                      </select>
                    </div>

                    <div className="form-group" style={{ margin: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                        <label className="form-label" style={{ margin: 0 }}>
                          <Zap size={14} color="var(--accent-primary)" />
                          Mức độ ưu tiên
                        </label>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: orderForm.priority === 'HIGH' ? '#ef4444' : '#0284c7', background: orderForm.priority === 'HIGH' ? 'rgba(239, 68, 68, 0.12)' : 'rgba(2, 132, 199, 0.12)', padding: '2px 8px', borderRadius: '6px' }}>
                          Phí vận chuyển: {formatVND(shippingFee)}
                        </span>
                      </div>
                      <select
                        className="input select"
                        value={orderForm.priority}
                        onChange={(e) => setOrderForm({ ...orderForm, priority: e.target.value })}
                      >
                        <option value="NORMAL">Tiêu Chuẩn (24 giờ) - Phí vận chuyển: 50.000 đ</option>
                        <option value="HIGH">Hỏa Tốc Giao Ngay (2 giờ) - Phí vận chuyển: 100.000 đ</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Items Card */}
                <div style={{ background: 'var(--bg-primary, #f8fafc)', padding: '1.25rem', borderRadius: 12, border: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <Package size={18} color="var(--accent-primary)" />
                      <strong style={{ fontSize: '1rem', color: 'var(--text-primary)' }}>
                        Danh Sách Thiết Bị Điện Máy
                      </strong>
                      <span style={{ fontSize: '0.75rem', background: 'var(--bg-secondary)', padding: '2px 8px', borderRadius: 12, color: 'var(--text-secondary)' }}>
                        {orderForm.items.length} món
                      </span>
                    </div>

                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={addOrderItem}
                      style={{ fontSize: '0.85rem', padding: '0.35rem 0.85rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <Plus size={14} /> Thêm sản phẩm
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '2.5fr 1fr 1.2fr 1.2fr 40px', gap: '0.75rem', padding: '0.5rem 0.75rem', fontWeight: 700, fontSize: '0.8rem', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-color)', marginBottom: '0.75rem' }}>
                    <div>SẢN PHẨM THIẾT BỊ</div>
                    <div style={{ textAlign: 'center' }}>SỐ LƯỢNG</div>
                    <div style={{ textAlign: 'right' }}>ĐƠN GIÁ BÁN</div>
                    <div style={{ textAlign: 'right' }}>THÀNH TIỀN</div>
                    <div></div>
                  </div>

                  {orderForm.items.map((item, idx) => {
                    const lineTotal = (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
                    const selectedProd = availableProducts.find((p) => p.id === item.productId);
                    const availQty = selectedProd ? Number(selectedProd.quantity ?? 0) : null;
                    const totalRequestedForSku = item.productId
                      ? orderForm.items
                          .filter((it) => it.productId === item.productId)
                          .reduce((s, it) => s + (Number(it.quantity) || 0), 0)
                      : 0;
                    const exceedsStock = selectedProd && totalRequestedForSku > availQty;

                    return (
                      <div key={idx} style={{ marginBottom: '0.65rem' }}>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '2.5fr 1fr 1.2fr 1.2fr 40px',
                            gap: '0.75rem',
                            alignItems: 'center',
                            padding: '0.35rem 0',
                          }}
                        >
                          <select
                            required
                            className="input select"
                            value={item.productId}
                            onChange={(e) => handleProductSelect(idx, e.target.value)}
                            style={{ fontSize: '0.86rem' }}
                          >
                            <option value="">-- Chọn sản phẩm --</option>
                            {availableProducts.map((p) => {
                              const stockNum = Number(p.quantity ?? 0);
                              return (
                                <option key={p.id} value={p.id} disabled={stockNum <= 0}>
                                  {p.name} ({p.sku}) — Tồn: {stockNum} {formatUnitVi(p.unit)}
                                  {stockNum <= 0 ? (p.hasBeenStocked === false ? ' [Chưa nhập kho]' : ' [Hết hàng]') : ''}
                                </option>
                              );
                            })}
                          </select>

                          <input
                            type="number"
                            min="1"
                            max={availQty > 0 ? availQty : undefined}
                            required
                            placeholder="1"
                            className="input"
                            value={item.quantity ?? ''}
                            onChange={(e) => handleQuantityChange(idx, e.target.value)}
                            onBlur={() => {
                              if (item.quantity === '' || Number(item.quantity) < 1) {
                                const newItems = [...orderForm.items];
                                newItems[idx].quantity = 1;
                                setOrderForm({ ...orderForm, items: newItems });
                              }
                            }}
                            style={{
                              textAlign: 'center',
                              fontWeight: 700,
                              borderColor: exceedsStock ? '#dc2626' : undefined,
                              color: exceedsStock ? '#dc2626' : undefined,
                            }}
                          />

                          <input
                            type="number"
                            min="0"
                            className="input"
                            value={item.unitPrice ?? ''}
                            placeholder="0"
                            onChange={(e) => handlePriceChange(idx, e.target.value)}
                            onBlur={() => {
                              if (item.unitPrice === '') {
                                const newItems = [...orderForm.items];
                                newItems[idx].unitPrice = 0;
                                setOrderForm({ ...orderForm, items: newItems });
                              }
                            }}
                            style={{ textAlign: 'right' }}
                          />

                          <div style={{ textAlign: 'right', fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                            {formatVND(lineTotal)}
                          </div>

                          <div>
                            {orderForm.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeOrderItem(idx)}
                                style={{
                                  background: '#fee2e2',
                                  border: 'none',
                                  color: '#ef4444',
                                  borderRadius: 8,
                                  width: 32,
                                  height: 32,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                }}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </div>

                        {selectedProd && (
                          <div
                            style={{
                              fontSize: '0.76rem',
                              marginTop: '0.15rem',
                              paddingLeft: '0.25rem',
                              color: exceedsStock ? '#dc2626' : 'var(--text-secondary)',
                              fontWeight: exceedsStock ? 600 : 400,
                            }}
                          >
                            {exceedsStock
                              ? `⚠ Vượt quá tồn kho khả dụng! Hiện tại chỉ còn ${availQty} ${formatUnitVi(selectedProd.unit)} (đang yêu cầu ${totalRequestedForSku}).`
                              : `Tồn kho khả dụng: ${availQty} ${formatUnitVi(selectedProd.unit)}`}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Fixed Footer */}
              <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-color)', padding: '1rem 1.75rem', background: 'var(--bg-secondary, #ffffff)', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Tiền hàng:</div>
                    <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {formatVND(itemsTotal)}
                    </div>
                  </div>

                  <div style={{ borderLeft: '1px solid var(--border-color)', paddingLeft: '1.25rem' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      Phí vận chuyển ({orderForm.priority === 'HIGH' ? '⚡ Hỏa tốc' : 'Tiêu chuẩn'}):
                    </div>
                    <div style={{ fontSize: '1rem', fontWeight: 700, color: orderForm.priority === 'HIGH' ? 'var(--danger, #ef4444)' : 'var(--accent-primary)' }}>
                      +{formatVND(shippingFee)}
                    </div>
                  </div>

                  <div style={{ borderLeft: '2px solid var(--border-color)', paddingLeft: '1.25rem' }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Tổng thanh toán:</div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-primary)' }}>
                      {formatVND(calculatedOrderTotal)}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setShowCreateModal(false)}
                    style={{ padding: '0.65rem 1.25rem' }}
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={submitting}
                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.65rem 1.5rem' }}
                  >
                    <CheckCircle2 size={16} />
                    <span>{submitting ? 'Đang xử lý đơn hàng...' : 'Xác Nhận Đặt Hàng'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>,
        document.body,
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: CHI TIẾT & TIẾN TRÌNH XỬ LÝ ĐƠN HÀNG (TIẾNG VIỆT) */}
      {/* ========================================================================= */}
      {showDetailModal && selectedOrder && ReactDOM.createPortal(
        <div
          className="modal-backdrop"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100vw',
            height: '100vh',
            background: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '1rem',
            margin: 0,
            boxSizing: 'border-box',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowDetailModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="modal-content animate-scale-in"
            style={{
              maxWidth: '680px',
              width: '95%',
              maxHeight: '86vh',
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--bg-secondary, #ffffff)',
              borderRadius: '20px',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.5)',
              border: '1px solid var(--border-color)',
              overflow: 'hidden',
              margin: 'auto',
            }}
          >
            {/* Header (Fixed) */}
            <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--border-color)', padding: '1.25rem 1.5rem', background: 'var(--bg-secondary, #ffffff)' }}>
              <div>
                <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '3px 9px', borderRadius: 6, fontSize: '0.74rem', fontWeight: 700 }}>
                  TIẾN TRÌNH ĐƠN HÀNG
                </span>
                <h3 style={{ margin: '0.4rem 0 0.15rem 0', fontSize: '1.25rem' }}>Lịch Sử Xử Lý Đơn Hàng</h3>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Mã đơn: <strong>{selectedOrder.orderNumber}</strong> · Khách hàng: <strong>{selectedOrder.customerName}</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDetailModal(false)}
                style={{ background: 'var(--bg-primary, #f1f5f9)', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Order Items Summary */}
              {Array.isArray(selectedOrder.items) && selectedOrder.items.length > 0 && (
                <div style={{ background: 'var(--bg-primary, #f8fafc)', border: '1px solid var(--border-color)', borderRadius: 12, padding: '0.9rem 1rem' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.55rem' }}>
                    Danh sách sản phẩm trong đơn ({selectedOrder.items.length} mặt hàng)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    {selectedOrder.items.map((it) => {
                      const prodUnit = formatUnitVi(
                        availableProducts.find((p) => p.id === it.productId)?.unit,
                      );
                      return (
                        <div
                          key={it.id || it.sku}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '0.75rem',
                            fontSize: '0.84rem',
                            padding: '0.45rem 0.65rem',
                            borderRadius: 8,
                            background: 'var(--bg-secondary, #ffffff)',
                            border: '1px solid var(--border-color)',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{it.productName}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                              Mã SKU: {it.sku}
                              {it.locationCode
                                ? (() => {
                                    const raw = String(it.locationCode).trim();
                                    const isMulti = raw.includes(',') || raw.includes('(');
                                    if (isMulti) {
                                      const formatted = raw
                                        .split(',')
                                        .map((seg) => {
                                          const s = seg.trim();
                                          if (s.startsWith('DEFAULT_WAREHOUSE')) {
                                            return s.replace('DEFAULT_WAREHOUSE', 'Hàng chờ phân kệ');
                                          }
                                          return s.startsWith('Kệ ') || s.startsWith('Hàng chờ') ? s : `Kệ ${s}`;
                                        })
                                        .join(', ');
                                      return ` · Vị trí lấy hàng: ${formatted}`;
                                    }
                                    return raw === 'DEFAULT_WAREHOUSE'
                                      ? ' · Vị trí: Hàng chờ phân kệ'
                                      : ` · Vị trí: Kệ ${raw}`;
                                  })()
                                : ''}
                            </div>
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <div style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
                              {it.quantity} {prodUnit}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                              {formatVND(it.subtotal || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Financial Breakdown: Items + Shipping + Total */}
                  {(() => {
                    const detailItemsSubtotal = (selectedOrder.items || []).reduce(
                      (sum, it) => sum + Number(it.subtotal || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)),
                      0,
                    );
                    const totalAmt = Number(selectedOrder.totalAmount) || 0;
                    const detailShippingFee =
                      selectedOrder.shippingFee !== undefined && selectedOrder.shippingFee !== null
                        ? Number(selectedOrder.shippingFee)
                        : Math.max(0, totalAmt - detailItemsSubtotal);

                    return (
                      <div
                        style={{
                          marginTop: '0.75rem',
                          paddingTop: '0.7rem',
                          borderTop: '1px dashed var(--border-color)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.3rem',
                          fontSize: '0.83rem',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                          <span>Tiền hàng:</span>
                          <strong style={{ color: 'var(--text-primary)' }}>{formatVND(detailItemsSubtotal)}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                          <span>Phí vận chuyển ({selectedOrder.priority === 'HIGH' ? 'Hỏa tốc' : 'Tiêu chuẩn'}):</span>
                          <strong style={{ color: 'var(--text-primary)' }}>+{formatVND(detailShippingFee)}</strong>
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            paddingTop: '0.35rem',
                            marginTop: '0.15rem',
                            borderTop: '1px solid var(--border-color)',
                            fontSize: '0.92rem',
                          }}
                        >
                          <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Tổng thanh toán:</span>
                          <strong style={{ color: 'var(--accent-primary)', fontSize: '1rem' }}>{formatVND(totalAmt)}</strong>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Step Timeline in Vietnamese */}
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.55rem' }}>
                  Các bước xử lý
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {(selectedOrder.sagaTrace || []).map((step, idx) => {
                    const isFail = step.status === 'FAILED';
                    return (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          gap: '0.85rem',
                          alignItems: 'flex-start',
                          padding: '0.85rem 1rem',
                          borderRadius: 10,
                          background: isFail ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-primary, #f8fafc)',
                          border: '1px solid var(--border-color)',
                          borderLeft: `4px solid ${isFail ? '#ef4444' : '#10b981'}`,
                        }}
                      >
                        <div style={{ marginTop: 2, color: isFail ? '#ef4444' : '#10b981' }}>
                          {isFail ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2, gap: '0.5rem' }}>
                            <strong style={{ fontSize: '0.88rem', color: isFail ? '#dc2626' : 'var(--text-primary)' }}>
                              {formatStepTitleVi(step.step)}
                            </strong>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', flexShrink: 0 }}>
                              {step.timestamp ? new Date(step.timestamp).toLocaleTimeString('vi-VN') : ''}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.84rem', color: 'var(--text-primary)', lineHeight: 1.45 }}>
                            {formatStepActionVi(step.action)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Pinned Footer */}
            <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-color)', padding: '1rem 1.5rem', background: 'var(--bg-secondary, #ffffff)', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div>
                {isReadyForDispatch(selectedOrder.status) &&
                  (isSystemAdmin || hasPermission('orders:create')) && (
                    <button
                      className="btn btn-outline"
                      onClick={() => handleCancelOrder(selectedOrder)}
                      style={{ color: '#dc2626', borderColor: 'rgba(220,38,38,0.4)' }}
                    >
                      Hủy Đơn & Hoàn Tồn Kho
                    </button>
                  )}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                {isReadyForDispatch(selectedOrder.status) &&
                  (isSystemAdmin || hasPermission('orders:dispatch')) && (
                    <button
                      className="btn btn-primary"
                      onClick={() => handleDispatch(selectedOrder)}
                      style={{ background: '#16a34a', border: 'none', display: 'flex', alignItems: 'center', gap: 6 }}
                    >
                      <Truck size={15} /> Xuất Kho (Cửa 02)
                    </button>
                  )}
                <button className="btn btn-outline" onClick={() => setShowDetailModal(false)}>
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};

export default Orders;
