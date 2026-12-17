import React, { useState, useEffect, useContext } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import apiClient from '../api/client';
import { useDialog } from '../context/DialogContext';
import { AuthContext } from '../context/AuthContext';
import { ArrowLeft, TrendingUp, PackageSearch, Tag, Edit2, Trash2, Save, X, Clock, AlertCircle, Sparkles, RefreshCw, MapPin, History, Layers, Building2 } from 'lucide-react';
import { calculateSuggestedMinStock } from '../utils/minStockCalculator';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import EoqCard from '../components/EoqCard';

const CATEGORIES = [
  'Điện thoại & Tablet',
  'Laptop & Máy tính',
  'Tivi & Thiết bị giải trí',
  'Tủ lạnh & Điện lạnh',
  'Máy giặt & Gia dụng lớn',
  'Phụ kiện & Thiết bị đeo',
  'Linh kiện & Bán dẫn'
];

const formatUnitVi = (u) => {
  const low = String(u || '').trim().toLowerCase();
  if (!low || low === 'pcs' || low === 'piece' || low === 'pieces' || low === 'unit') return 'Chiếc';
  return u;
};

const formatLocationVi = (loc) => {
  if (!loc || loc === 'DEFAULT_WAREHOUSE') return 'Hàng chờ phân kệ';
  return `Kệ ${loc}`;
};

const TX_TYPE_META = {
  INBOUND: { label: 'Nhập kho', prefix: 'NK', badge: 'badge-success' },
  OUTBOUND: { label: 'Xuất kho', prefix: 'XK', badge: 'badge-danger' },
  TRANSFER: { label: 'Điều chuyển kệ', prefix: 'DC', badge: 'badge-primary' },
  ADJUSTMENT: { label: 'Kiểm kê / Điều chỉnh', prefix: 'KK', badge: 'badge-warning' },
};

const formatShortTxCode = (tx) => {
  if (!tx?.id) return '-';
  const prefix = TX_TYPE_META[tx.type]?.prefix || 'GD';
  const d = tx.createdAt ? new Date(tx.createdAt) : null;
  const datePart =
    d && !Number.isNaN(d.getTime())
      ? `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
      : '';
  const hash = String(tx.id).replace(/-/g, '').slice(0, 6).toUpperCase();
  return datePart ? `${prefix}-${datePart}-${hash}` : `${prefix}-${hash}`;
};

const formatActorVi = (raw) => {
  const val = (raw || '').trim();
  if (!val) return 'Quản trị viên';
  const low = val.toLowerCase();
  if (low === 'system') return 'Hệ thống tự động';
  if (low === 'seed') return 'Dữ liệu khởi tạo';
  if (low === 'procurement') return 'Bộ phận thu mua';
  if (low === 'order-saga') return 'Hệ thống đơn hàng';
  return val;
};

const getImageUrl = (url) => {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000';
  const cleanBaseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const cleanUrl = url.startsWith('/') ? url : `/${url}`;
  return `${cleanBaseUrl}${cleanUrl}`;
};

const ProductDetails = () => {
  const { showAlert, showConfirm } = useDialog();
  const { sku } = useParams();
  const navigate = useNavigate();
  const { user, hasPermission } = useContext(AuthContext);
  const [product, setProduct] = useState(null);
  const [stock, setStock] = useState(0);
  const [stockLocations, setStockLocations] = useState([]);
  const [productSuppliers, setProductSuppliers] = useState([]);
  const [productTransactions, setProductTransactions] = useState([]);
  const [forecast, setForecast] = useState([]);
  const [forecastMeta, setForecastMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    price: '',
    category: 'Điện thoại & Tablet',
    description: '',
    quantity: 0,
    minStockLevel: 20,
    image: null
  });

  const canTxRead = hasPermission('transactions:read');
  const canLocationsRead = hasPermission('locations:read') || hasPermission('locations:allocate');

  const fetchDetails = async () => {
    try {
      setLoading(true);
      const prodRes = await apiClient.get(`/inventory/products/${sku}`);
      const prodData = prodRes.data;
      setProduct(prodData);

      if (prodData && prodData.id) {
        const [stockRes, locsRes, txRes, supRes] = await Promise.allSettled([
          apiClient.get(`/inventory/stock/${prodData.id}`),
          canLocationsRead ? apiClient.get('/inventory/locations') : Promise.resolve({ data: [] }),
          canTxRead
            ? apiClient.get('/transactions', {
                params: { search: prodData.sku, limit: 30, sortBy: 'createdAt', sortOrder: 'DESC' },
              })
            : Promise.resolve({ data: { data: [] } }),
          apiClient.get('/procurement/suppliers'),
        ]);

        const stockRows =
          stockRes.status === 'fulfilled' && Array.isArray(stockRes.value.data)
            ? stockRes.value.data
            : [];
        const totalStock = stockRows.reduce((sum, item) => sum + (item.currentQuantity || 0), 0);
        setStock(totalStock);

        const allLocs =
          locsRes.status === 'fulfilled' && Array.isArray(locsRes.value.data)
            ? locsRes.value.data
            : [];
        const locMetaMap = {};
        allLocs.forEach((l) => {
          locMetaMap[l.code] = l;
        });

        const enrichedStockLocs = stockRows
          .filter((row) => (row.currentQuantity || 0) > 0 || (row.reservedQuantity || 0) > 0)
          .map((row) => {
            const meta = locMetaMap[row.location];
            const currentQty = Number(row.currentQuantity) || 0;
            const reservedQty = Number(row.reservedQuantity) || 0;
            return {
              id: row.id || row.location,
              code: row.location,
              isQueue: !row.location || row.location === 'DEFAULT_WAREHOUSE',
              rack: meta?.rack || (row.location && row.location !== 'DEFAULT_WAREHOUSE' ? `Kệ ${row.location[0]}` : ''),
              shelfLevel: meta?.shelfLevel || null,
              description: meta?.description || '',
              currentQuantity: currentQty,
              reservedQuantity: reservedQty,
              availableQuantity: Math.max(0, currentQty - reservedQty),
            };
          })
          .sort((a, b) => (a.isQueue === b.isQueue ? b.currentQuantity - a.currentQuantity : a.isQueue ? 1 : -1));
        setStockLocations(enrichedStockLocs);

        if (supRes.status === 'fulfilled') {
          const allSuppliers = Array.isArray(supRes.value.data)
            ? supRes.value.data
            : (supRes.value.data?.data || []);
          const matchedSuppliers = allSuppliers
            .filter((sup) =>
              (sup.products || []).some(
                (sp) => sp.productId === prodData.id || sp.productSku === prodData.sku,
              ),
            )
            .map((sup) => ({
              id: sup.id,
              code: sup.code,
              name: sup.name,
            }));
          setProductSuppliers(matchedSuppliers);
        } else {
          setProductSuppliers([]);
        }

        if (txRes.status === 'fulfilled') {
          const rawTxs = txRes.value.data?.data || (Array.isArray(txRes.value.data) ? txRes.value.data : []);
          const exactTxs = rawTxs
            .filter((t) => t.productId === prodData.id || t.productSku === prodData.sku)
            .slice(0, 10);
          setProductTransactions(exactTxs);
        } else {
          setProductTransactions([]);
        }

        if (hasPermission('forecast:read')) {
          try {
            const forecastRes = await apiClient.get(`/inventory/forecast/${prodData.id}`);
            if (forecastRes.data) {
              setForecastMeta(forecastRes.data);
              if (forecastRes.data.forecast) {
                setForecast(forecastRes.data.forecast);
              }
            }
          } catch (e) {
            console.warn("Forecast not available yet or not enough data.");
          }
        }
      }
    } catch (err) {
      console.error(err);
      setProduct(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
  }, [sku, user]);

  const startEditing = () => {
    setEditForm({ 
      name: product.name, 
      price: Number(product.price), 
      category: product.category || 'Điện thoại & Tablet',
      description: product.description || '', 
      quantity: stock,
      minStockLevel: product.minStockLevel || 20,
      image: null 
    });
    setIsEditing(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const payload = {
        name: editForm.name,
        price: Number(editForm.price),
        category: editForm.category,
        description: editForm.description,
        quantity: Number(editForm.quantity),
        minStockLevel: Number(editForm.minStockLevel)
      };

      if (editForm.image) {
        const formData = new FormData();
        Object.keys(payload).forEach(key => {
          if (payload[key] !== null && payload[key] !== undefined) {
            formData.append(key, payload[key]);
          }
        });
        formData.append('image', editForm.image);

        await apiClient.patch(`/inventory/products/${sku}`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
      } else {
        await apiClient.patch(`/inventory/products/${sku}`, payload);
      }
      fetchDetails();
      setIsEditing(false);
      showAlert('Cập nhật thông tin sản phẩm thành công!');
    } catch (e) {
      console.error(e);
      showAlert('Cập nhật sản phẩm thất bại: ' + (e.response?.data?.message || e.message));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if ((await showConfirm('Bạn có chắc chắn muốn xóa sản phẩm này khỏi hệ thống?'))) {
      try {
        await apiClient.delete(`/inventory/products/${sku}`);
        showAlert('Đã xóa sản phẩm thành công!');
        navigate('/inventory');
      } catch (e) {
        console.error(e);
        showAlert('Xóa sản phẩm thất bại: ' + (e.response?.data?.message || e.message));
      }
    }
  };

  if (loading) return <div className="page-container animate-fade-in" style={{ padding: '2rem', textAlign: 'center' }}>Đang tải chi tiết sản phẩm...</div>;
  if (!product) {
    return (
      <div className="page-container animate-fade-in" style={{ padding: '3rem 2rem', textAlign: 'center' }}>
        <PackageSearch size={48} color="var(--text-secondary)" style={{ margin: '0 auto 1rem', opacity: 0.6 }} />
        <h3 style={{ margin: '0 0 0.5rem' }}>Không tìm thấy sản phẩm</h3>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
          Sản phẩm này có thể đã ngừng kinh doanh hoặc mã SKU không còn tồn tại trong danh mục hoạt động.
        </p>
        <button className="btn btn-primary" onClick={() => navigate('/inventory')}>
          <ArrowLeft size={16} /> Quay lại Quản lý Tồn kho
        </button>
      </div>
    );
  }

  const unitLabel = formatUnitVi(product.unit);

  return (
    <div className="animate-fade-in" style={{ paddingBottom: '3rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '2rem' }}>
        <button className="btn btn-outline" onClick={() => navigate('/inventory')} style={{ padding: '0.5rem', borderRadius: '10px' }}>
          <ArrowLeft size={20} />
        </button>
        <h2 className="text-title" style={{ margin: 0 }}>Chi Tiết Sản Phẩm: {product.name}</h2>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: hasPermission('forecast:read') ? '1fr 2fr' : '1fr', gap: '2rem' }}>
        {/* Left Column: Product Info & Edit Form */}
        <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', height: 'fit-content', padding: '1.75rem', borderRadius: '16px' }}>
          <div style={{ textAlign: 'center', padding: '1rem', background: 'var(--bg-glass, rgba(255, 255, 255, 0.05))', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
            {getImageUrl(product.imageUrl) ? (
              <img
                src={getImageUrl(product.imageUrl)}
                alt={product.name}
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = 'flex';
                }}
                style={{ width: '100%', maxWidth: '220px', maxHeight: '220px', borderRadius: '12px', objectFit: 'cover', margin: '0 auto', display: 'block' }}
              />
            ) : null}
            <div style={{ width: '100%', height: '180px', display: getImageUrl(product.imageUrl) ? 'none' : 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
              <PackageSearch size={54} />
            </div>
          </div>

          <div>
            {isEditing ? (
              <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem', color: 'var(--text-primary)' }}>Loại / Danh Mục Sản Phẩm</label>
                  <select className="form-input" style={{ borderRadius: '10px' }} value={editForm.category} onChange={e => setEditForm({ ...editForm, category: e.target.value })}>
                    {CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem', color: 'var(--text-primary)' }}>Tên Sản Phẩm</label>
                  <input 
                    required 
                    type="text" 
                    className="form-input" 
                    style={{ borderRadius: '10px' }}
                    value={editForm.name} 
                    onChange={e => setEditForm({ ...editForm, name: e.target.value })} 
                  />
                </div>

                <div>
                  <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem', color: 'var(--text-primary)' }}>Đơn Giá (VNĐ)</label>
                  <input 
                    required 
                    type="number" 
                    className="form-input" 
                    style={{ borderRadius: '10px' }}
                    value={editForm.price} 
                    onChange={e => setEditForm({ ...editForm, price: e.target.value })} 
                  />
                </div>

                <div>
                  <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem', color: 'var(--text-primary)' }}>Mô Tả Sản Phẩm</label>
                  <textarea 
                    className="form-input" 
                    rows="3" 
                    style={{ resize: 'none', borderRadius: '10px', fontFamily: 'inherit' }}
                    value={editForm.description} 
                    onChange={e => setEditForm({ ...editForm, description: e.target.value })} 
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem', color: 'var(--text-primary)' }}>Số Lượng Tồn Kho</label>
                    <input 
                      required 
                      type="number" 
                      min="0"
                      className="form-input" 
                      style={{ borderRadius: '10px' }}
                      value={editForm.quantity} 
                      onChange={e => setEditForm({ ...editForm, quantity: e.target.value })} 
                    />
                  </div>

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                      <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>Ngưỡng Báo Thiếu (Min)</label>
                      <button
                        type="button"
                        onClick={() => {
                          const { suggestedMin } = calculateSuggestedMinStock({
                            category: editForm.category,
                            price: editForm.price,
                            initialQuantity: editForm.quantity
                          });
                          setEditForm({ ...editForm, minStockLevel: suggestedMin });
                        }}
                        style={{
                          background: 'rgba(99, 102, 241, 0.1)',
                          border: '1px solid rgba(99, 102, 241, 0.3)',
                          color: 'var(--accent-primary)',
                          borderRadius: '6px',
                          padding: '2px 8px',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                        title="Tự động tính toán Min dựa vào Ngành hàng & Giá bán"
                      >
                        <Sparkles size={12} /> Gợi ý Min tự động
                      </button>
                    </div>
                    <input 
                      type="number" 
                      min="1"
                      className="form-input" 
                      style={{ borderRadius: '10px' }}
                      value={editForm.minStockLevel} 
                      onChange={e => setEditForm({ ...editForm, minStockLevel: e.target.value })} 
                    />
                  </div>
                </div>

                <div>
                  <label className="text-subtitle" style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem', color: 'var(--text-primary)' }}>Thay Đổi Ảnh Sản Phẩm</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                    <input
                      id="prod-edit-image"
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={e => setEditForm({ ...editForm, image: e.target.files[0] })}
                    />
                    <label htmlFor="prod-edit-image" className="btn btn-outline" style={{ padding: '0.4rem 0.85rem', fontSize: '0.82rem', cursor: 'pointer', margin: 0 }}>
                      Chọn ảnh mới
                    </label>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {editForm.image ? editForm.image.name : 'Giữ nguyên ảnh hiện tại'}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                  <button type="submit" className="btn btn-primary" disabled={submitting} style={{ flex: 1, gap: '6px', justifyContent: 'center' }}>
                    <Save size={16} /> {submitting ? 'Đang lưu...' : 'Lưu Thay Đổi'}
                  </button>
                  <button 
                    type="button" 
                    className="btn" 
                    style={{ flex: 1, background: '#ef4444', color: '#ffffff', border: 'none', gap: '6px', justifyContent: 'center', fontWeight: 600 }}
                    onClick={() => setIsEditing(false)}
                  >
                    <X size={16} /> Hủy
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div style={{ marginBottom: '1rem' }}>
                  <span className="badge badge-primary" style={{ fontWeight: 700, padding: '0.4rem 0.8rem', fontSize: '0.82rem', borderRadius: '20px' }}>
                    🏷️ {product.category || 'Chưa phân loại'}
                  </span>
                </div>

                <h3 className="text-title" style={{ fontSize: '1.35rem', marginBottom: '0.4rem' }}>{product.name}</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1rem' }}>Mã SKU: <strong style={{ color: 'var(--accent-primary)' }}>{product.sku}</strong></p>
                <div style={{ fontSize: '1.6rem', fontWeight: 'bold', color: 'var(--accent-primary)', marginBottom: '1.5rem' }}>
                  {Number(product.price).toLocaleString('vi-VN')} VNĐ
                </div>
                
                <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginBottom: '1.25rem' }}>
                  <h4 style={{ fontSize: '0.95rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Thông tin Kho:</h4>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Số lượng tồn kho:</span>
                    {(() => {
                      const hasBeenStocked = product.hasBeenStocked ?? stock > 0;
                      const isNotStocked = stock <= 0 && !hasBeenStocked;
                      const isLow = hasBeenStocked && stock < (product.minStockLevel || 20);
                      const color = isNotStocked ? 'var(--text-secondary)' : isLow ? 'var(--danger)' : 'var(--text-primary)';
                      return (
                        <span style={{ fontWeight: 700, color }}>
                          {stock} {unitLabel}
                          {isNotStocked ? (
                            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', padding: '0.2rem 0.5rem', borderRadius: '4px', backgroundColor: 'rgba(100, 116, 139, 0.14)', color: '#475569', fontWeight: 600 }}>
                              Chưa nhập kho
                            </span>
                          ) : isLow && (
                            <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', padding: '0.2rem 0.5rem', borderRadius: '4px', backgroundColor: 'rgba(239, 68, 68, 0.15)', color: 'var(--danger)', fontWeight: 600 }}>
                              {stock <= 0 ? 'Hết hàng' : 'Thiếu hàng'}
                            </span>
                          )}
                        </span>
                      );
                    })()}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Ngưỡng báo thiếu (Min):</span>
                    <strong style={{ color: 'var(--text-primary)' }}>{product.minStockLevel || 20} {unitLabel}</strong>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                    <span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Nhà cung cấp:</span>
                    {productSuppliers.length === 0 ? (
                      <span style={{ color: 'var(--text-secondary)', fontStyle: 'italic', fontSize: '0.88rem', textAlign: 'right' }}>
                        Chưa gán nhà cung cấp
                      </span>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem', textAlign: 'right' }}>
                        {productSuppliers.map((sup) => (
                          <span
                            key={sup.id}
                            onClick={() => hasPermission('procurement:read') && navigate('/procurement')}
                            title={hasPermission('procurement:read') ? `Xem nhà cung cấp ${sup.name}` : sup.name}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontWeight: 700,
                              fontSize: '0.88rem',
                              color: hasPermission('procurement:read') ? 'var(--accent-primary)' : 'var(--text-primary)',
                              cursor: hasPermission('procurement:read') ? 'pointer' : 'default',
                            }}
                          >
                            <Building2 size={13} style={{ flexShrink: 0 }} />
                            <span>{sup.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {product.description && (
                  <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginBottom: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.95rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Mô tả sản phẩm:</h4>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: '1.5', margin: 0 }}>{product.description}</p>
                  </div>
                )}

                {(hasPermission('products:update') || hasPermission('products:delete')) && (
                  <div style={{ display: 'flex', gap: '0.75rem', marginTop: 'auto', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                    {hasPermission('products:update') && (
                      <button className="btn btn-primary" style={{ flex: 1, gap: '6px', justifyContent: 'center' }} onClick={startEditing}>
                        <Edit2 size={16} /> Chỉnh Sửa
                      </button>
                    )}
                    {hasPermission('products:delete') && (
                      <button 
                        className="btn" 
                        style={{ flex: 1, background: '#ef4444', color: '#ffffff', border: 'none', gap: '6px', justifyContent: 'center', fontWeight: 600 }}
                        onClick={handleDelete}
                      >
                        <Trash2 size={16} /> Xóa
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Right Column: Analytics & Forecast */}
        {hasPermission('forecast:read') && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            <EoqCard
              product={product}
              currentStock={stock}
              forecast={forecast}
              forecastMeta={forecastMeta}
              onMinStockUpdated={(newMin) =>
                setProduct((prev) => (prev ? { ...prev, minStockLevel: newMin } : prev))
              }
            />

            <div className="glass-card" style={{ padding: '1.75rem', borderRadius: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <TrendingUp size={20} color="var(--accent-primary)" />
                  <h3 className="text-subtitle" style={{ fontSize: '1.1rem', margin: 0, fontWeight: 700 }}>Biểu Đồ Dự Báo Nhu Cầu Tiêu Thụ</h3>
                </div>
                {forecastMeta?.status === 'INCUBATING' && (
                  <span style={{ 
                    fontSize: '0.8rem', 
                    padding: '0.3rem 0.75rem', 
                    borderRadius: '20px', 
                    background: 'rgba(245, 158, 11, 0.15)', 
                    color: '#f59e0b', 
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}>
                    <Clock size={14} /> Đang tích lũy dữ liệu ({forecastMeta.daysAccumulated || 0}/30 ngày)
                  </span>
                )}
              </div>

              {forecast && forecast.length > 0 ? (
                <div style={{ width: '100%', height: 300 }}>
                  <ResponsiveContainer>
                    <LineChart data={forecast}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                      <XAxis dataKey="date" stroke="var(--text-secondary)" />
                      <YAxis stroke="var(--text-secondary)" />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-color)' }} />
                      <Legend />
                      <Line type="monotone" dataKey="predictedQuantity" name="Số lượng dự báo (Sản phẩm/Ngày)" stroke="var(--accent-primary)" strokeWidth={3} activeDot={{ r: 8 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div style={{ 
                  textAlign: 'center', 
                  padding: '2.5rem 1.5rem', 
                  background: 'var(--bg-primary)', 
                  borderRadius: '12px',
                  border: '1px dashed var(--border-color)'
                }}>
                  <div style={{ display: 'inline-flex', padding: '0.75rem', borderRadius: '50%', background: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b', marginBottom: '1rem' }}>
                    <Clock size={32} />
                  </div>
                  <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '1rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                    {forecastMeta?.status === 'INCUBATING' 
                      ? 'Sản phẩm mới - Chưa kích hoạt dự báo AI'
                      : 'Chưa có đủ dữ liệu lịch sử'}
                  </h4>
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)', maxWidth: '520px', marginInline: 'auto', lineHeight: 1.6 }}>
                    {forecastMeta?.message || 'Sản phẩm cần ở trong kho và phát sinh dữ liệu lưu chuyển tối thiểu 30 ngày để kích hoạt mô hình AI dự báo nhu cầu chính xác cao.'}
                  </p>
                  {forecastMeta?.status === 'INCUBATING' && (
                    <div style={{ marginTop: '1.25rem', maxWidth: '360px', marginInline: 'auto' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                        <span>Tiến trình tích lũy:</span>
                        <strong style={{ color: '#f59e0b' }}>{forecastMeta.daysAccumulated || 0} / 30 ngày</strong>
                      </div>
                      <div style={{ width: '100%', height: '8px', background: 'var(--border-color)', borderRadius: '4px', overflow: 'hidden' }}>
                        <div style={{ 
                          width: `${Math.min(100, Math.max(5, ((forecastMeta.daysAccumulated || 0) / 30) * 100))}%`, 
                          height: '100%', 
                          background: '#f59e0b', 
                          borderRadius: '4px',
                          transition: 'width 0.4s ease'
                        }} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Shelf Storage Locations & Recent Product Transaction History */}
      <div style={{ display: 'grid', gridTemplateColumns: canTxRead ? '1fr 1.6fr' : '1fr', gap: '2rem', marginTop: '2rem', alignItems: 'start' }}>
        {/* Card 1: Shelf Locations */}
        <div className="glass-card" style={{ padding: '1.5rem', borderRadius: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <MapPin size={20} color="var(--accent-primary)" />
              <h3 className="text-subtitle" style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>
                Vị Trí Lưu Trữ Trên Kệ Kho
              </h3>
            </div>
            {canLocationsRead && (
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '0.32rem 0.72rem', fontSize: '0.78rem' }}
                onClick={() => navigate('/warehouse-map')}
              >
                <Layers size={14} /> Mở Sơ Đồ Kệ
              </button>
            )}
          </div>

          {stockLocations.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.75rem 1rem', background: 'var(--bg-primary)', borderRadius: '12px', border: '1px dashed var(--border-color)', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              Sản phẩm hiện chưa có hàng trên kệ kho (tồn kho bằng 0).
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {stockLocations.map((loc) => (
                <div
                  key={loc.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.8rem 1rem',
                    borderRadius: '10px',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-color)',
                    borderLeft: `4px solid ${loc.isQueue ? '#f59e0b' : 'var(--accent-primary)'}`,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      {loc.isQueue ? (
                        <span>Hàng chờ phân kệ</span>
                      ) : (
                        <>
                          <span>{loc.rack}{loc.shelfLevel ? ` — Tầng ${loc.shelfLevel}` : ''}</span>
                          <code style={{ fontSize: '0.78rem', padding: '1px 6px', borderRadius: 4, background: 'var(--accent-light)', color: 'var(--accent-primary)' }}>
                            {loc.code}
                          </code>
                        </>
                      )}
                    </div>
                    {loc.description && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {loc.description}
                      </div>
                    )}
                    {loc.reservedQuantity > 0 && (
                      <div style={{ fontSize: '0.74rem', color: '#d97706', marginTop: 3, fontWeight: 600 }}>
                        Đang giữ chỗ đơn hàng: {loc.reservedQuantity} · Khả dụng: {loc.availableQuantity} {unitLabel}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <strong style={{ fontSize: '1.05rem', color: loc.isQueue ? '#d97706' : 'var(--accent-primary)' }}>
                      {loc.currentQuantity} {unitLabel}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Card 2: Recent Transactions for this Product */}
        {canTxRead && (
          <div className="glass-card" style={{ padding: '1.5rem', borderRadius: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <History size={20} color="var(--accent-primary)" />
                <h3 className="text-subtitle" style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>
                  Lịch Sử Giao Dịch Gần Nhất ({productTransactions.length})
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '0.32rem 0.72rem', fontSize: '0.78rem' }}
                onClick={() => navigate('/transactions')}
              >
                Xem toàn bộ sổ cái
              </button>
            </div>

            {productTransactions.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '1.75rem 1rem', background: 'var(--bg-primary)', borderRadius: '12px', border: '1px dashed var(--border-color)', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                Chưa phát sinh giao dịch nhập, xuất hoặc kiểm kê nào cho mã SKU này.
              </div>
            ) : (
              <div className="table-container" style={{ overflowX: 'auto' }}>
                <table className="data-table" style={{ width: '100%', fontSize: '0.84rem' }}>
                  <thead>
                    <tr>
                      <th>Mã GD</th>
                      <th>Loại</th>
                      <th style={{ textAlign: 'right' }}>Số Lượng</th>
                      <th>Vị Trí</th>
                      <th>Người Tạo</th>
                      <th>Trạng Thái</th>
                      <th>Thời Gian</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productTransactions.map((tx) => {
                      const typeMeta = TX_TYPE_META[tx.type] || { label: tx.type, badge: 'badge-primary' };
                      const isFailed = tx.status === 'FAILED';
                      const locText =
                        tx.type === 'INBOUND'
                          ? `Nhập → ${formatLocationVi(tx.locationTo)}`
                          : tx.type === 'OUTBOUND'
                          ? `Xuất từ ${formatLocationVi(tx.locationFrom)}`
                          : tx.type === 'ADJUSTMENT'
                          ? `Tại ${formatLocationVi(tx.locationFrom || tx.locationTo)}`
                          : `${formatLocationVi(tx.locationFrom)} → ${formatLocationVi(tx.locationTo)}`;

                      return (
                        <tr key={tx.id}>
                          <td>
                            <code style={{ fontWeight: 700, fontSize: '0.78rem', color: 'var(--accent-primary)' }}>
                              {formatShortTxCode(tx)}
                            </code>
                          </td>
                          <td>
                            <span className={`badge ${typeMeta.badge}`} style={{ whiteSpace: 'nowrap', fontSize: '0.72rem' }}>
                              {typeMeta.label}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {tx.type === 'INBOUND' ? '+' : tx.type === 'OUTBOUND' ? '-' : ''}
                            {tx.quantity} {unitLabel}
                          </td>
                          <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{locText}</td>
                          <td style={{ fontSize: '0.8rem' }}>{formatActorVi(tx.createdBy)}</td>
                          <td>
                            <span className={`badge ${isFailed ? 'badge-danger' : 'badge-success'}`} style={{ whiteSpace: 'nowrap', fontSize: '0.7rem' }}>
                              {isFailed ? 'THẤT BẠI' : 'HOÀN THÀNH'}
                            </span>
                          </td>
                          <td style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            {new Date(tx.createdAt).toLocaleString('vi-VN')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ProductDetails;
