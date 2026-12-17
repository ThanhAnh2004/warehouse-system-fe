import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../context/AuthContext';
import { 
  Calculator, 
  Settings2, 
  ShieldAlert, 
  AlertTriangle, 
  CheckCircle2, 
  PackageX, 
  ShoppingCart, 
  ArrowRight, 
  Info,
  Layers,
  TrendingDown,
  BookOpen,
  X,
  HelpCircle,
  Sparkles
} from 'lucide-react';
import apiClient from '../api/client';
import { useDialog } from '../context/DialogContext';
import CreatePurchaseOrderModal from './CreatePurchaseOrderModal';

const fmtVND = (n) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(n || 0);

const formatUnitVi = (u) => {
  const low = String(u || '').trim().toLowerCase();
  if (!low || low === 'pcs' || low === 'piece' || low === 'pieces' || low === 'unit') return 'Chiếc';
  return u;
};

const SERVICE_LEVEL_OPTIONS = [
  { label: '90% (Khách hàng thông thường - Z = 1.28)', value: 0.90, z: 1.28 },
  { label: '95% (Chuẩn bán lẻ điện tử - Z = 1.65)', value: 0.95, z: 1.65 },
  { label: '99% (Hàng trọng yếu/Đặc biệt - Z = 2.33)', value: 0.99, z: 2.33 },
];

const EoqCard = ({ product, currentStock: passedStock, forecast, forecastMeta, onMinStockUpdated }) => {
  const { hasPermission } = useContext(AuthContext);
  const { showAlert, showConfirm } = useDialog();
  // Configurable parameters
  const [orderingCost, setOrderingCost] = useState(50000); // S (VNĐ/đơn)
  const [holdingRatePct, setHoldingRatePct] = useState(20); // H (% đơn giá/năm)
  const [leadTime, setLeadTime] = useState(7); // L (ngày chờ hàng về)
  const [serviceLevel, setServiceLevel] = useState(0.95); // Z-score
  const [showSettings, setShowSettings] = useState(false);
  const [showFormulaModal, setShowFormulaModal] = useState(false);
  const [showReorderModal, setShowReorderModal] = useState(false);
  const [orderSuccessMsg, setOrderSuccessMsg] = useState('');
  const [isSyncingMin, setIsSyncingMin] = useState(false);
  const [syncMinMsg, setSyncMinMsg] = useState('');

  const unitLabel = formatUnitVi(product?.unit);

  useEffect(() => {
    if (!showFormulaModal) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setShowFormulaModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showFormulaModal]);

  const isIncubating = forecastMeta?.status === 'INCUBATING' || (!forecast || forecast.length === 0);

  // 1. Phân tích chuỗi dự báo từ AI
  const quantities = forecast && forecast.length
    ? forecast.map((f) => Number(f.predictedQuantity) || 0)
    : [];

  const totalForecastDemand = quantities.reduce((sum, q) => sum + q, 0);
  const avgDailyDemand = quantities.length > 0 ? totalForecastDemand / quantities.length : 0;
  
  // Tính độ lệch chuẩn nhu cầu ngày (sigma_d)
  let stdDailyDemand = 0;
  if (quantities.length > 1) {
    const variance = quantities.reduce((acc, q) => acc + Math.pow(q - avgDailyDemand, 2), 0) / (quantities.length - 1);
    stdDailyDemand = Math.sqrt(variance);
  }
  if (stdDailyDemand === 0 && avgDailyDemand > 0) {
    stdDailyDemand = avgDailyDemand * 0.2; // Ước lượng tối thiểu
  }

  // 2. Thông số kinh tế & Tồn kho
  const effectiveLeadTime = Math.max(1, Number(leadTime) || 1);
  const effectiveOrderingCost = Math.max(0, Number(orderingCost) || 0);
  const effectiveHoldingRatePct = Math.max(1, Number(holdingRatePct) || 1);
  const unitPrice = Number(product?.price) || 0;
  const currentStock = passedStock !== undefined ? Number(passedStock) : (Number(product?.quantity) || 0);
  const holdingCostPerUnit = (effectiveHoldingRatePct / 100) * unitPrice; // H
  const annualDemand = Math.max(1, avgDailyDemand * 365); // D

  // Z-score
  const selectedSL = SERVICE_LEVEL_OPTIONS.find((o) => o.value === serviceLevel) || SERVICE_LEVEL_OPTIONS[1];
  const zScore = selectedSL.z;

  // 3. Công thức Quyết định Tồn kho chuẩn (Mục 2.5 & 3.4 PDF)
  // Safety Stock (SS) = Z * sigma_d * sqrt(L)
  const safetyStock = Math.ceil(zScore * stdDailyDemand * Math.sqrt(effectiveLeadTime));

  // Lead-time Demand = avgDailyDemand * L
  const leadTimeDemand = avgDailyDemand * effectiveLeadTime;

  // Reorder Point (ROP) = (avgDailyDemand * L) + Safety Stock
  const reorderPoint = Math.ceil(leadTimeDemand + safetyStock);

  // EOQ = sqrt(2 * D * S / H)
  const canComputeEOQ = annualDemand > 0 && holdingCostPerUnit > 0;
  const eoq = canComputeEOQ ? Math.round(Math.sqrt((2 * annualDemand * effectiveOrderingCost) / holdingCostPerUnit)) : 0;

  // Tồn kho dự phóng sau kỳ dự báo (Projected Stock = Current Stock - Expected Demand)
  const projectedStock = Math.round((currentStock - totalForecastDemand) * 10) / 10;

  // 4. Phân loại Rủi ro & Đề xuất (Decision Logic)
  let riskStatus = 'OPTIMAL';
  let badgeColor = '#10b981';
  let statusTitle = 'Tồn kho an toàn & Tối ưu';
  let statusDesc = `Tồn kho hiện tại (${currentStock}) cao hơn điểm đặt hàng ROP (${reorderPoint}). Đủ hàng phục vụ an toàn cho kỳ tới.`;
  let isReorderNeeded = false;
  let recommendedQty = 0;

  if (isIncubating) {
    const minStock = Number(product?.minStockLevel) || 20;
    if (currentStock < minStock) {
      riskStatus = 'BELOW_ROP';
      badgeColor = '#f59e0b';
      statusTitle = 'DƯỚI ĐỊNH MỨC TỒN KHO TỐI THIỂU (Min Stock)';
      statusDesc = `Sản phẩm mới đang trong thời gian tích lũy dữ liệu. Tồn kho hiện tại (${currentStock}) đang thấp hơn ngưỡng tối thiểu Min (${minStock}). Khuyến nghị nhập thêm.`;
      isReorderNeeded = true;
      recommendedQty = Math.max(1, minStock * 2 - currentStock);
    } else {
      riskStatus = 'OPTIMAL';
      badgeColor = '#10b981';
      statusTitle = 'Tồn kho trên ngưỡng tối thiểu an toàn';
      statusDesc = `Sản phẩm mới đang trong thời gian tích lũy dữ liệu. Tồn kho hiện tại (${currentStock}) đạt ngưỡng tối thiểu (${minStock}).`;
      isReorderNeeded = false;
      recommendedQty = 0;
    }
  } else if (projectedStock <= 0) {
    riskStatus = 'CRITICAL_STOCKOUT';
    badgeColor = '#ef4444';
    statusTitle = 'NGUY CƠ THIẾU HÀNG TRẦM TRỌNG (Stockout Risk)';
    statusDesc = `Nhu cầu dự báo (${totalForecastDemand.toFixed(1)} ${unitLabel}) vượt quá lượng hàng có sẵn (${currentStock} ${unitLabel}). Tồn kho dự phóng sẽ âm (${projectedStock})!`;
    isReorderNeeded = true;
    recommendedQty = Math.max(eoq, Math.ceil(Math.abs(projectedStock) + safetyStock));
  } else if (currentStock < reorderPoint) {
    riskStatus = 'BELOW_ROP';
    badgeColor = '#f59e0b';
    statusTitle = 'DƯỚI NGƯỠNG ĐẶT HÀNG (Below ROP - Cần đặt bổ sung)';
    statusDesc = `Tồn kho (${currentStock}) đã giảm xuống dưới Điểm đặt hàng lại ROP (${reorderPoint}). Cần kích hoạt đặt hàng bổ sung theo chính sách.`;
    isReorderNeeded = true;
    recommendedQty = eoq;
  } else if (currentStock > 3 * (avgDailyDemand * 30) && currentStock > 50) {
    riskStatus = 'OVERSTOCK';
    badgeColor = '#8b5cf6';
    statusTitle = 'CẢNH BÁO DƯ THỪA TỒN KHO (Overstock)';
    statusDesc = `Tồn kho hiện tại (${currentStock}) vượt quá 3 tháng nhu cầu dự báo. Khuyến nghị giảm nhập để tránh ứ đọng vốn và chi phí lưu kho.`;
    isReorderNeeded = false;
    recommendedQty = 0;
  }

  // Mở form tạo đơn đặt hàng bổ sung từ nhà cung cấp (tùy chỉnh NCC, số lượng, giá sỉ, nhiều mặt hàng)
  const handleConfirmReplenishment = () => {
    if (!product?.id) return;
    setShowReorderModal(true);
  };

  // Đồng bộ ngưỡng Min Stock bằng ROP của AI
  const handleSyncMinWithRop = async () => {
    if (!product?.sku || reorderPoint <= 0 || isIncubating) return;
    setIsSyncingMin(true);
    try {
      await apiClient.patch(`/inventory/products/${product.sku}`, {
        minStockLevel: reorderPoint
      });
      setSyncMinMsg(`Đã cập nhật Ngưỡng Min của sản phẩm thành ${reorderPoint} ${unitLabel} theo Điểm đặt hàng lại ROP!`);
      setTimeout(() => setSyncMinMsg(''), 6000);
      if (onMinStockUpdated) {
        onMinStockUpdated(reorderPoint);
      }
      window.dispatchEvent(new Event('wms:refresh-notifications'));
    } catch (err) {
      console.error('Lỗi khi đồng bộ Min:', err);
      showAlert('Không thể cập nhật Min Stock: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsSyncingMin(false);
    }
  };

  const MetricItem = ({ label, value, sub, highlight, color }) => (
    <div style={{
      padding: '0.9rem 1rem',
      background: 'var(--bg-primary)',
      borderRadius: '12px',
      border: '1px solid var(--border-color)',
      display: 'flex',
      flexDirection: 'column',
      gap: '0.2rem'
    }}>
      <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{label}</span>
      <strong style={{ fontSize: highlight ? '1.45rem' : '1.15rem', color: color || (highlight ? 'var(--accent-primary)' : 'var(--text-primary)') }}>
        {value}
      </strong>
      {sub && <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{sub}</span>}
    </div>
  );

  return (
    <div className="card" style={{ border: `1px solid ${badgeColor}33`, boxShadow: '0 4px 20px rgba(0,0,0,0.06)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <ShieldAlert size={24} color={badgeColor} />
          <div>
            <h3 style={{ fontSize: '1.2rem', margin: 0, fontWeight: 700 }}>
              Hỗ Trợ Ra Quyết Định Tồn Kho (Inventory Decision Support)
            </h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Kết hợp Dự báo AI + Tồn kho an toàn (SS) + Điểm đặt lại (ROP) + Lượng đặt kinh tế (EOQ)
            </span>
          </div>
        </div>
        <button
          className="btn btn-outline"
          onClick={() => setShowSettings((s) => !s)}
          style={{ padding: '0.45rem 0.75rem', background: showSettings ? 'var(--accent-light)' : 'transparent' }}
          title="Tùy chỉnh thông số bài toán tồn kho"
        >
          <Settings2 size={16} /> <span style={{ fontSize: '0.82rem', marginLeft: '4px' }}>Tham số</span>
        </button>
      </div>

      {/* Settings Form */}
      {showSettings && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: '0.75rem',
          marginBottom: '1.25rem',
          padding: '1rem',
          background: 'var(--bg-primary)',
          borderRadius: '12px',
          border: '1px solid var(--border-color)'
        }}>
          <div>
            <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>
              Thời gian giao hàng (Lead Time - L)
            </label>
            <input
              type="number"
              min="1"
              max="60"
              className="form-input"
              value={leadTime}
              onChange={(e) => {
                const raw = e.target.value;
                setLeadTime(raw === '' ? '' : String(parseInt(raw.replace(/[^\d]/g, '') || '0', 10)));
              }}
              onBlur={() => {
                if (leadTime === '' || Number(leadTime) < 1) setLeadTime(1);
                else setLeadTime(Math.min(60, Number(leadTime)));
              }}
              style={{ padding: '0.45rem 0.65rem' }}
            />
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>
              Mức phục vụ (Service Level - Z)
            </label>
            <select
              className="form-input"
              value={serviceLevel}
              onChange={(e) => setServiceLevel(Number(e.target.value))}
              style={{ padding: '0.45rem 0.65rem' }}
            >
              {SERVICE_LEVEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>
              Chi phí đặt đơn (S - VNĐ)
            </label>
            <input
              type="number"
              min="1000"
              step="5000"
              className="form-input"
              value={orderingCost}
              onChange={(e) => {
                const raw = e.target.value;
                setOrderingCost(raw === '' ? '' : String(parseInt(raw.replace(/[^\d]/g, '') || '0', 10)));
              }}
              onBlur={() => {
                if (orderingCost === '' || Number(orderingCost) < 1000) setOrderingCost(50000);
                else setOrderingCost(Number(orderingCost));
              }}
              style={{ padding: '0.45rem 0.65rem' }}
            />
          </div>

          <div>
            <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.3rem' }}>
              Tỷ lệ lưu kho hàng năm (H - %)
            </label>
            <input
              type="number"
              min="1"
              max="100"
              className="form-input"
              value={holdingRatePct}
              onChange={(e) => {
                const raw = e.target.value;
                setHoldingRatePct(raw === '' ? '' : String(parseInt(raw.replace(/[^\d]/g, '') || '0', 10)));
              }}
              onBlur={() => {
                if (holdingRatePct === '' || Number(holdingRatePct) < 1) setHoldingRatePct(20);
                else setHoldingRatePct(Math.min(100, Number(holdingRatePct)));
              }}
              style={{ padding: '0.45rem 0.65rem' }}
            />
          </div>
        </div>
      )}

      {/* Decision Banner (Phân loại rủi ro & Hành động) */}
      <div style={{
        padding: '1.1rem 1.25rem',
        borderRadius: '12px',
        background: `${badgeColor}12`,
        border: `1.5px solid ${badgeColor}`,
        marginBottom: '1.25rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '1rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', maxWidth: '680px' }}>
          {riskStatus === 'CRITICAL_STOCKOUT' && <ShieldAlert size={28} color={badgeColor} style={{ flexShrink: 0, marginTop: '2px' }} />}
          {riskStatus === 'BELOW_ROP' && <AlertTriangle size={28} color={badgeColor} style={{ flexShrink: 0, marginTop: '2px' }} />}
          {riskStatus === 'OPTIMAL' && <CheckCircle2 size={28} color={badgeColor} style={{ flexShrink: 0, marginTop: '2px' }} />}
          {riskStatus === 'OVERSTOCK' && <PackageX size={28} color={badgeColor} style={{ flexShrink: 0, marginTop: '2px' }} />}
          <div>
            <strong style={{ fontSize: '1rem', color: badgeColor, display: 'block', marginBottom: '0.2rem' }}>
              {statusTitle}
            </strong>
            <span style={{ fontSize: '0.84rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
              {statusDesc}
            </span>
          </div>
        </div>

        {/* Action Button: Replenish recommendation */}
        {isReorderNeeded && hasPermission('procurement:create') && (
          <div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleConfirmReplenishment}
              style={{
                background: badgeColor,
                borderColor: badgeColor,
                padding: '0.6rem 1.1rem',
                fontSize: '0.88rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                boxShadow: `0 4px 12px ${badgeColor}40`
              }}
            >
              <ShoppingCart size={16} />
              {`Đặt bổ sung ngay (${recommendedQty} ${unitLabel})`}
            </button>
          </div>
        )}
      </div>

      {orderSuccessMsg && (
        <div style={{ padding: '0.75rem 1rem', background: '#10b98120', border: '1px solid #10b981', borderRadius: '10px', color: '#10b981', fontSize: '0.85rem', marginBottom: '1rem' }}>
          ✓ {orderSuccessMsg}
        </div>
      )}

      {syncMinMsg && (
        <div style={{ padding: '0.75rem 1rem', background: '#6366f120', border: '1px solid #6366f1', borderRadius: '10px', color: '#6366f1', fontSize: '0.85rem', marginBottom: '1rem' }}>
          ✓ {syncMinMsg}
        </div>
      )}

      {/* Metrics Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem' }}>
        <MetricItem
          label="Tồn kho thực tế (On-hand)"
          value={`${currentStock} ${unitLabel}`}
          color="var(--accent-primary)"
          sub={`Ngưỡng tối thiểu: ${product?.minStockLevel || 20}`}
        />

        <MetricItem
          label="Tồn kho an toàn (Safety Stock)"
          value={isIncubating ? 'Chờ dữ liệu' : `${safetyStock} ${unitLabel}`}
          color="#3b82f6"
          sub={isIncubating ? 'Tự động kích hoạt sau 30 ngày' : `Z = ${zScore} · Độ lệch σ = ${stdDailyDemand.toFixed(1)}`}
          highlight={!isIncubating}
        />

        <MetricItem
          label="Điểm đặt hàng lại (ROP)"
          value={isIncubating ? `Min: ${product?.minStockLevel || 20}` : `${reorderPoint} ${unitLabel}`}
          color="#f59e0b"
          sub={
            isIncubating ? (
              'Đang áp dụng định mức Min ban đầu'
            ) : (
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px', gap: '4px' }}>
                <span>Nhu cầu {leadTime} ngày chờ: {leadTimeDemand.toFixed(1)}</span>
                {product?.minStockLevel !== reorderPoint && hasPermission('products:update') && (
                  <button
                    type="button"
                    onClick={handleSyncMinWithRop}
                    disabled={isSyncingMin}
                    style={{
                      background: 'rgba(245, 158, 11, 0.15)',
                      border: '1px solid rgba(245, 158, 11, 0.4)',
                      color: '#d97706',
                      borderRadius: '4px',
                      padding: '1px 5px',
                      fontSize: '0.68rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                    title="Cập nhật ngưỡng Min của sản phẩm bằng ROP do AI tính toán"
                  >
                    {isSyncingMin ? '...' : 'Đặt làm Min'}
                  </button>
                )}
              </span>
            )
          }
          highlight
        />

        <MetricItem
          label="Lượng đặt tối ưu (EOQ)"
          value={isIncubating ? 'Chờ dữ liệu' : `${eoq} ${unitLabel}`}
          color="#10b981"
          sub={isIncubating ? 'Tính sau khi có nhu cầu năm' : "Cân bằng chi phí đặt & lưu kho"}
          highlight={!isIncubating}
        />

        <MetricItem
          label="Nhu cầu TB (AI Dự Báo)"
          value={isIncubating ? '0.0/ngày' : `${avgDailyDemand.toFixed(1)}/ngày`}
          color="var(--text-primary)"
          sub={isIncubating ? 'Đang tích lũy 0/30 ngày' : `Tổng ${quantities.length} ngày: ${totalForecastDemand.toFixed(0)}`}
        />

        <MetricItem
          label="Tồn kho dự phóng"
          value={isIncubating ? `${currentStock} ${unitLabel}` : `${projectedStock} ${unitLabel}`}
          color={isIncubating ? 'var(--text-primary)' : (projectedStock <= 0 ? '#ef4444' : '#10b981')}
          sub={isIncubating ? 'Bằng tồn kho thực tế' : 'Sau 7 ngày tới'}
        />
      </div>

      {/* Academic theory explanation note (Theo đúng Section 1 & 2.5 của Đề tài) */}
      <div style={{
        marginTop: '1.25rem',
        padding: '0.85rem 1rem',
        background: 'var(--bg-primary)',
        borderRadius: '10px',
        border: '1px solid var(--border-color)',
        fontSize: '0.8rem',
        color: 'var(--text-secondary)',
        lineHeight: 1.6
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            <Info size={14} color="var(--accent-primary)" />
            <span>Nguyên tắc quản trị tồn kho lý thuyết:</span>
          </div>
          <button 
            onClick={() => setShowFormulaModal(true)}
            style={{ 
              background: 'none', 
              border: 'none', 
              color: '#3b82f6', 
              fontSize: '0.8rem', 
              cursor: 'pointer', 
              fontWeight: 600, 
              padding: 0,
              textDecoration: 'underline'
            }}
          >
            Xem chi tiết công thức & cách tính →
          </button>
        </div>
        • <b>Điểm đặt hàng lại (ROP = {isIncubating ? `Min ${product?.minStockLevel || 20}` : reorderPoint}):</b> Trả lời câu hỏi <i>"Khi nào nên đặt?"</i>. Khi tồn kho giảm xuống dưới ROP, hệ thống cảnh báo cần đặt hàng ngay.<br />
        • <b>Lượng đặt hàng kinh tế (EOQ = {isIncubating ? 'Chờ dữ liệu' : eoq}):</b> Trả lời câu hỏi <i>"Nên đặt bao nhiêu?"</i> để tổng chi phí lưu kho ({fmtVND(holdingCostPerUnit)}/năm) và chi phí đặt hàng ({fmtVND(orderingCost)}/đơn) là tối ưu nhất. <u>Không dùng EOQ làm ngưỡng đặt hàng</u>.<br />
        • <b>Tồn kho an toàn (Safety Stock = {isIncubating ? 'Chờ dữ liệu' : safetyStock}):</b> Đóng vai trò là gối đệm bảo hiểm bảo vệ kho trước sự biến động ngẫu nhiên của nhu cầu khách hàng.
      </div>

      {/* Formula & Explanation Modal */}
      {showFormulaModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.65)',
          backdropFilter: 'blur(5px)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1.5rem'
        }}>
          <div style={{
            background: 'var(--bg-secondary)',
            color: 'var(--text-primary)',
            width: '100%',
            maxWidth: '840px',
            maxHeight: '90vh',
            borderRadius: '20px',
            border: '1px solid var(--border-color)',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            animation: 'fadeIn 0.2s ease-out'
          }}>
            {/* Modal Header */}
            <div style={{
              padding: '1.25rem 1.75rem',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'var(--bg-primary)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{ padding: '0.5rem', borderRadius: '10px', background: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6' }}>
                  <Calculator size={22} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
                    Bảng Tra Cứu Công Thức & Cách Tính Thông Số Tồn Kho
                  </h3>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Cơ sở toán học theo lý thuyết Quản trị Chuỗi Cung Ứng & Mô hình AI Demand Forecasting
                  </span>
                </div>
              </div>
              <button
                onClick={() => setShowFormulaModal(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '0.4rem',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '1.75rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              
              {/* Product Context Banner */}
              <div style={{
                padding: '0.9rem 1.25rem',
                borderRadius: '12px',
                background: 'rgba(59, 130, 246, 0.06)',
                border: '1px solid rgba(59, 130, 246, 0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.75rem',
                fontSize: '0.84rem'
              }}>
                <div><strong>Sản phẩm hiện tại:</strong> {product?.name} (SKU: {product?.sku})</div>
                <div><strong>Đơn giá:</strong> {fmtVND(unitPrice)}</div>
                <div><strong>Tồn kho On-hand:</strong> {currentStock} {unitLabel}</div>
              </div>

              {/* 1. Nhu cầu TB & Độ biến động */}
              <div className="glass-card" style={{ padding: '1.25rem', borderRadius: '14px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <span style={{ background: '#6366f1', color: '#fff', fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px' }}>1</span>
                  <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>Nhu Cầu Dự Báo Trung Bình (Average Daily Demand - d̄)</h4>
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '0.75rem 1rem', borderRadius: '8px', fontFamily: 'monospace', fontSize: '0.95rem', margin: '0.5rem 0', color: 'var(--accent-primary)', fontWeight: 600 }}>
                  d̄ = (Tổng số lượng dự báo H ngày) / H
                </div>
                <ul style={{ margin: '0.5rem 0 0 1.25rem', padding: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  <li><b>Nguồn gốc:</b> Được suy luận trực tiếp từ <i>Mô hình AI Global XGBoost Regressor</i> dựa trên chu kỳ ngày trong tuần, ngày lễ và lịch sử tiêu thụ.</li>
                  <li><b>Thay số thực tế:</b> Tổng 7 ngày tới dự báo = <b>{totalForecastDemand.toFixed(1)}</b> món → <code style={{ color: 'var(--accent-primary)' }}>d̄ = {totalForecastDemand.toFixed(1)} / 7 = {avgDailyDemand.toFixed(2)} món/ngày</code>.</li>
                  <li><b>Độ biến động (σ_d):</b> Độ lệch chuẩn của chuỗi nhu cầu ngày = <b>{stdDailyDemand.toFixed(2)}</b> (đo lường mức độ thất thường của sức mua).</li>
                </ul>
              </div>

              {/* 2. Safety Stock */}
              <div className="glass-card" style={{ padding: '1.25rem', borderRadius: '14px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <span style={{ background: '#3b82f6', color: '#fff', fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px' }}>2</span>
                  <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>Tồn Kho An Toàn (Safety Stock - SS)</h4>
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '0.75rem 1rem', borderRadius: '8px', fontFamily: 'monospace', fontSize: '0.95rem', margin: '0.5rem 0', color: '#3b82f6', fontWeight: 600 }}>
                  SS = Z × σ_d × √L
                </div>
                <ul style={{ margin: '0.5rem 0 0 1.25rem', padding: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  <li><b>Ý nghĩa:</b> Lớp đệm bảo vệ kho hàng tránh bị đứt hàng khi khách hàng mua đột biến hoặc nhà cung ứng giao hàng trễ.</li>
                  <li><b>Z (Hệ số dịch vụ):</b> {zScore} (Tương ứng với mức phục vụ khách hàng {selectedSL.label.split(' ')[0]}).</li>
                  <li><b>L (Lead Time):</b> {leadTime} ngày (Thời gian từ lúc bấm đặt hàng đến lúc hàng nhập vào kho).</li>
                  <li><b>Thay số thực tế:</b> <code style={{ color: '#3b82f6' }}>SS = {zScore} × {stdDailyDemand.toFixed(2)} × √{leadTime} = {(zScore * stdDailyDemand * Math.sqrt(leadTime)).toFixed(2)} → Làm tròn lên: {safetyStock} {unitLabel}</code>.</li>
                </ul>
              </div>

              {/* 3. Reorder Point (ROP) */}
              <div className="glass-card" style={{ padding: '1.25rem', borderRadius: '14px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <span style={{ background: '#f59e0b', color: '#fff', fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px' }}>3</span>
                  <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>Điểm Đặt Hàng Lại (Reorder Point - ROP)</h4>
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '0.75rem 1rem', borderRadius: '8px', fontFamily: 'monospace', fontSize: '0.95rem', margin: '0.5rem 0', color: '#f59e0b', fontWeight: 600 }}>
                  ROP = (d̄ × L) + SS
                </div>
                <ul style={{ margin: '0.5rem 0 0 1.25rem', padding: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  <li><b>Ý nghĩa:</b> Trả lời câu hỏi <i>"Khi nào nên đặt hàng?"</i>. Khi tồn kho On-hand giảm chạm ngưỡng ROP, hệ thống sẽ tự động phát cảnh báo tái đặt hàng ngay.</li>
                  <li><b>Nhu cầu trong thời gian chờ (Lead-time Demand):</b> d̄ × L = {avgDailyDemand.toFixed(2)} × {leadTime} = {leadTimeDemand.toFixed(2)} món.</li>
                  <li><b>Thay số thực tế:</b> <code style={{ color: '#f59e0b' }}>ROP = {leadTimeDemand.toFixed(2)} + {safetyStock} = {(leadTimeDemand + safetyStock).toFixed(2)} → Làm tròn lên: {reorderPoint} {unitLabel}</code>.</li>
                  {isIncubating && (
                    <li style={{ color: '#f59e0b', marginTop: '4px' }}>
                      * <i>Lưu ý: Sản phẩm mới đang trong thời gian tích lũy dữ liệu nên tạm thời áp dụng ngưỡng Min Stock = {product?.minStockLevel || 20} làm ROP an toàn.</i>
                    </li>
                  )}
                </ul>
              </div>

              {/* 4. Economic Order Quantity (EOQ) */}
              <div className="glass-card" style={{ padding: '1.25rem', borderRadius: '14px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <span style={{ background: '#10b981', color: '#fff', fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px' }}>4</span>
                  <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>Lượng Đặt Hàng Kinh Tế Tối Ưu (Economic Order Quantity - EOQ)</h4>
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '0.75rem 1rem', borderRadius: '8px', fontFamily: 'monospace', fontSize: '0.95rem', margin: '0.5rem 0', color: '#10b981', fontWeight: 600 }}>
                  EOQ = √ [ (2 × D × S) / H ]
                </div>
                <ul style={{ margin: '0.5rem 0 0 1.25rem', padding: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  <li><b>Ý nghĩa:</b> Trả lời câu hỏi <i>"Mỗi lần nên đặt bao nhiêu món?"</i> để <b>tổng chi phí đặt hàng + chi phí lưu kho</b> trong năm đạt mức thấp nhất (Mô hình kinh điển Ford W. Harris).</li>
                  <li><b>D (Nhu cầu năm):</b> d̄ × 365 = {annualDemand.toFixed(0)} món/năm.</li>
                  <li><b>S (Chi phí mỗi lần đặt hàng):</b> {fmtVND(orderingCost)} / đơn đặt.</li>
                  <li><b>H (Chi phí lưu kho 1 đơn vị/năm):</b> {holdingRatePct}% × {fmtVND(unitPrice)} = {fmtVND(holdingCostPerUnit)} / món / năm.</li>
                  <li><b>Thay số thực tế:</b> <code style={{ color: '#10b981' }}>EOQ = √ [ (2 × {annualDemand.toFixed(0)} × {orderingCost}) / {holdingCostPerUnit || 1} ] = {eoq} {unitLabel}</code>.</li>
                  <li style={{ color: '#ef4444' }}>
                    ⚠️ <b>Nguyên tắc bắt buộc:</b> <u>Tuyệt đối không dùng EOQ làm điểm kích hoạt đặt hàng</u>, chỉ dùng EOQ làm số lượng đặt mỗi khi kho chạm mốc ROP.
                  </li>
                </ul>
              </div>

              {/* 5. Tồn kho dự phóng */}
              <div className="glass-card" style={{ padding: '1.25rem', borderRadius: '14px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <span style={{ background: '#ec4899', color: '#fff', fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px' }}>5</span>
                  <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>Tồn Kho Dự Phóng (Projected Stock)</h4>
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '0.75rem 1rem', borderRadius: '8px', fontFamily: 'monospace', fontSize: '0.95rem', margin: '0.5rem 0', color: '#ec4899', fontWeight: 600 }}>
                  Tồn kho dự phóng = Tồn kho On-hand - Tổng nhu cầu dự báo kỳ tới
                </div>
                <ul style={{ margin: '0.5rem 0 0 1.25rem', padding: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  <li><b>Ý nghĩa:</b> Dự báo xem sau 7 ngày nữa trong kho còn bao nhiêu sản phẩm nếu không nhập thêm hàng.</li>
                  <li><b>Thay số thực tế:</b> <code style={{ color: '#ec4899' }}>{currentStock} - {totalForecastDemand.toFixed(1)} = {projectedStock} {unitLabel}</code>.</li>
                  <li>Nếu số này <b>≤ 0</b>, hệ thống ngay lập tức kích hoạt cờ đỏ <b>NGUY CƠ THIẾU HÀNG TRẦM TRỌNG (Stockout Risk)</b> và tính toán số lượng cần bổ sung khẩn cấp.</li>
                </ul>
              </div>

            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '1rem 1.75rem',
              borderTop: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              background: 'var(--bg-primary)'
            }}>
              <button
                className="btn btn-primary"
                onClick={() => setShowFormulaModal(false)}
                style={{ padding: '0.5rem 1.5rem', fontWeight: 600 }}
              >
                Đã hiểu & Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      <CreatePurchaseOrderModal
        isOpen={showReorderModal}
        onClose={() => setShowReorderModal(false)}
        title="Đặt Bổ Sung Hàng Từ Nhà Cung Cấp"
        subtitle={
          <>
            Lập phiếu đặt hàng bổ sung theo mô hình tồn kho chuyển về{' '}
            <strong>CỬA 01 - IN (CẢNG TIẾP NHẬN A)</strong>
          </>
        }
        submitLabel="Tạo đơn đặt hàng mới"
        initialProductId={product?.id || ''}
        initialProduct={product}
        initialQuantity={recommendedQty || 10}
        initialNotes={`[Đề xuất tồn kho] Đặt bổ sung ${product?.name || ''} (SKU: ${product?.sku || ''}), tồn hiện tại: ${currentStock}`}
        onSuccess={(createdPO) => {
          const poCode = createdPO?.poNumber ? ` (${createdPO.poNumber})` : '';
          setOrderSuccessMsg(
            `Đã tạo thành công Đơn đặt hàng bổ sung${poCode} từ nhà cung cấp! Vào mục Nhà cung cấp để duyệt và tiếp nhận qua CỬA 01 - IN.`,
          );
          setTimeout(() => setOrderSuccessMsg(''), 8000);
        }}
      />
    </div>
  );
};

export default EoqCard;
