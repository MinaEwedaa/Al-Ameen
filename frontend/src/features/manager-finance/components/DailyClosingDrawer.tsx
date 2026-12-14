import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  DollarSign,
  Lock,
  Unlock,
  ChevronRight,
  ChevronLeft,
  FileSpreadsheet,
  Building,
  ShieldCheck,
} from 'lucide-react';
import { Drawer } from '../../../components/ui/Drawer';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { InfoTile } from '../../../components/ui/InfoTile';
import { useToast } from '../../../components/ui/ToastContext';
import { useLanguage } from '../../../core/i18n/useLanguage';
import { formatNumber } from '../../../utils/format';
import { formatDate } from '../../../utils/date';
import { useDailyClosingActions } from '../hooks/useDailyClosingActions';
import type { DailyClosingCurrentDto } from '../types/manager-finance.dto';
import './DailyClosingDrawer.css';

export interface DailyClosingDrawerProps {
  dailyClosing: DailyClosingCurrentDto | null | undefined;
  open: boolean;
  onClose: () => void;
  onClosedSuccessfully?: () => void;
}

type AuditStage = 1 | 2 | 3 | 4;

export function DailyClosingDrawer({
  dailyClosing,
  open,
  onClose,
  onClosedSuccessfully,
}: DailyClosingDrawerProps) {
  const { language } = useLanguage();
  const { showToast } = useToast();
  const { closeDay, openDay } = useDailyClosingActions();
  const [stage, setStage] = useState<AuditStage>(1);
  const [notes, setNotes] = useState('');

  const isAr = language === 'ar';
  const isOpen = dailyClosing?.status === 'OPEN';
  const blockers = dailyClosing?.blockers;
  const canClose =
    dailyClosing?.can_close !== false &&
    !blockers?.pending_approvals &&
    !blockers?.unreviewed_reports &&
    !blockers?.active_shifts;

  const handleCloseDay = async () => {
    try {
      await closeDay.mutateAsync(notes.trim() || undefined);
      showToast(
        isAr ? 'تم تنفيذ التدقيق الليلي وإغلاق اليوم المالي بنجاح' : 'Night audit completed and day closed successfully',
        'success',
      );
      setNotes('');
      setStage(1);
      onClose();
      onClosedSuccessfully?.();
    } catch {
      showToast(
        isAr ? 'تعذر إغلاق اليوم المالي' : 'Failed to complete night audit',
        'error',
      );
    }
  };

  const handleOpenDay = async () => {
    try {
      await openDay.mutateAsync(notes.trim() || undefined);
      showToast(
        isAr ? 'تم فتح يوم مالي جديد بنجاح' : 'New business day opened successfully',
        'success',
      );
      setNotes('');
      setStage(1);
      onClose();
      onClosedSuccessfully?.();
    } catch {
      showToast(
        isAr ? 'تعذر فتح يوم مالي جديد' : 'Failed to open new business day',
        'error',
      );
    }
  };

  const stagesList = [
    { num: 1 as AuditStage, labelAr: 'فحص الجاهزية', labelEn: 'Pre-Audit' },
    { num: 2 as AuditStage, labelAr: 'مطابقة الخزينة', labelEn: 'Cashier Drops' },
    { num: 3 as AuditStage, labelAr: 'ميزان الدفاتر', labelEn: 'Three Ledgers' },
    { num: 4 as AuditStage, labelAr: 'ترحيل التاريخ', labelEn: 'Roll Date' },
  ];

  return (
    <Drawer
      open={open}
      title={isAr ? 'معالج التدقيق الليلي الفندقي (Night Audit Wizard)' : 'Hotel Night Audit Wizard'}
      eyebrow={isAr ? 'الرقابة المالية والتدقيق' : 'Financial Audit & Control'}
      closeLabel={isAr ? 'إغلاق' : 'Close'}
      onClose={onClose}
      className="daily-closing-drawer"
      footer={
        <div className="daily-closing-drawer__footer">
          <Button variant="secondary" onClick={onClose} disabled={closeDay.isPending || openDay.isPending}>
            {isAr ? 'إلغاء' : 'Cancel'}
          </Button>
          {!isOpen ? (
            <Button
              variant="gold"
              onClick={handleOpenDay}
              disabled={openDay.isPending}
            >
              <Unlock size={16} aria-hidden="true" style={{ marginInlineEnd: 6 }} />
              {openDay.isPending
                ? (isAr ? 'جاري الفتح...' : 'Opening...')
                : (isAr ? 'فتح يوم مالي جديد' : 'Open New Business Day')}
            </Button>
          ) : stage === 4 ? (
            <Button
              variant="gold"
              onClick={handleCloseDay}
              disabled={!canClose || closeDay.isPending}
            >
              <Lock size={16} aria-hidden="true" style={{ marginInlineEnd: 6 }} />
              {closeDay.isPending
                ? (isAr ? 'جاري ترحيل التاريخ...' : 'Rolling over...')
                : (isAr ? 'تأكيد التدقيق وترحيل التاريخ' : 'Execute Night Audit & Roll Date')}
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => setStage((prev) => (Math.min(4, prev + 1) as AuditStage))}
              disabled={stage === 1 && !canClose}
            >
              <span>{isAr ? 'المرحلة التالية' : 'Next Stage'}</span>
              {isAr ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
            </Button>
          )}
        </div>
      }
    >
      <div className="daily-closing-content">
        {/* Status Header Banner */}
        <div className={`daily-closing-banner ${isOpen ? 'daily-closing-banner--open' : 'daily-closing-banner--closed'}`}>
          <div className="daily-closing-banner__info">
            <span className="daily-closing-banner__label">
              {isAr ? 'تاريخ يوم العمل الحالي' : 'Active Business Date'}
            </span>
            <span className="daily-closing-banner__date">
              {dailyClosing?.business_date ? formatDate(dailyClosing.business_date, language) : '—'}
            </span>
          </div>
          <Badge tone={isOpen ? 'success' : 'neutral'}>
            {isOpen
              ? (isAr ? 'اليوم المالي مفتوح' : 'Day Open')
              : (isAr ? 'اليوم المالي مغلق' : 'Day Closed')}
          </Badge>
        </div>

        {isOpen ? (
          <>
            {/* Four-stage, server-backed audit workflow */}
            <div className="night-audit-stepper" role="tablist">
              {stagesList.map((st) => {
                const isActive = stage === st.num;
                const isPassed = stage > st.num;
                return (
                  <button
                    key={st.num}
                    type="button"
                    className={`night-audit-step ${isActive ? 'night-audit-step--active' : ''} ${isPassed ? 'night-audit-step--completed' : ''}`}
                    onClick={() => {
                      if (st.num === 1 || canClose) setStage(st.num);
                    }}
                    title={isAr ? st.labelAr : st.labelEn}
                  >
                    <span className="night-audit-step__circle">
                      {isPassed ? '✓' : st.num}
                    </span>
                    <span className="night-audit-step__label">
                      {isAr ? st.labelAr : st.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* STAGE 1: Pre-Audit Operations Clearance */}
            {stage === 1 && (
              <div className="night-audit-stage-card">
                <div className="night-audit-stage-card__header">
                  <h4 className="night-audit-stage-card__title">
                    {isAr ? 'المرحلة 1: فحص الجاهزية التشغيلية وموانع الإغلاق' : 'Stage 1: Pre-Audit Operational Integrity'}
                  </h4>
                  <ShieldCheck size={20} color={canClose ? '#10b981' : '#f59e0b'} />
                </div>
                {blockers && (
                  <ul className="daily-closing-blockers__list">
                    <li className={`daily-closing-blockers__item ${blockers.active_shifts === 0 ? 'is-valid' : 'is-blocking'}`}>
                      {blockers.active_shifts === 0 ? <CheckCircle2 size={16} /> : <Clock size={16} />}
                      <span>
                        {isAr
                          ? (blockers.active_shifts === 0 ? 'لا توجد ورديات استقبال جارية حالياً (تم تسليم الصناديق)' : `يوجد ${blockers.active_shifts} وردية استقبال نشطة حالياً يجب إغلاقها أولاً`)
                          : (blockers.active_shifts === 0 ? 'All front desk cashier shifts closed' : `${blockers.active_shifts} active cashier shifts open`)}
                      </span>
                    </li>
                    <li className={`daily-closing-blockers__item ${blockers.unreviewed_reports === 0 ? 'is-valid' : 'is-blocking'}`}>
                      {blockers.unreviewed_reports === 0 ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                      <span>
                        {isAr
                          ? (blockers.unreviewed_reports === 0 ? 'تم اعتماد ومراجعة جميع تقارير تسليم الورديات' : `يوجد ${blockers.unreviewed_reports} تقرير وردية معلق بانتظار الاعتماد`)
                          : (blockers.unreviewed_reports === 0 ? 'All shift handover reports approved' : `${blockers.unreviewed_reports} unreviewed shift reports`)}
                      </span>
                    </li>
                    <li className={`daily-closing-blockers__item ${blockers.pending_approvals === 0 ? 'is-valid' : 'is-blocking'}`}>
                      {blockers.pending_approvals === 0 ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                      <span>
                        {isAr
                          ? (blockers.pending_approvals === 0 ? 'تم تسوية جميع طلبات الاسترداد والاستثناءات المعلقة' : `يوجد ${blockers.pending_approvals} طلب استثناء معلق`)
                          : (blockers.pending_approvals === 0 ? 'All refunds/overrides settled' : `${blockers.pending_approvals} pending exception approvals`)}
                      </span>
                    </li>
                  </ul>
                )}
                {!canClose && (
                  <p style={{ margin: 0, fontSize: '0.8rem', color: '#f87171' }}>
                    {isAr
                      ? 'تنبيه تدقيق: يجب تسوية موانع الإغلاق أعلاه قبل المتابعة للمراحل المالية التالية.'
                      : 'Audit Notice: Resolve all blocking items above before proceeding to financial stages.'}
                  </p>
                )}
              </div>
            )}

            {/* STAGE 2: Cashier Drops & Collections */}
            {stage === 2 && (
              <div className="night-audit-stage-card">
                <div className="night-audit-stage-card__header">
                  <h4 className="night-audit-stage-card__title">
                    {isAr ? 'المرحلة 2: مطابقة توريدات الخزينة ووسائل الدفع' : 'Stage 2: Cashier Drops & Collections'}
                  </h4>
                  <DollarSign size={20} color="#c5a880" />
                </div>
                <div className="daily-closing-grid">
                  <InfoTile
                    label={isAr ? 'التوريد النقدي (Cash Drop)' : 'Cash Drops'}
                    value={`${formatNumber(dailyClosing?.cash_total ?? 0, language)} ج.م`}
                  />
                  <InfoTile
                    label={isAr ? 'تحويلات إنستاباي (InstaPay)' : 'InstaPay'}
                    value={`${formatNumber(dailyClosing?.instapay_total ?? 0, language)} ج.م`}
                  />
                  <InfoTile
                    label={isAr ? 'فودافون كاش (Vodafone)' : 'Vodafone Cash'}
                    value={`${formatNumber(dailyClosing?.vodafone_cash_total ?? 0, language)} ج.م`}
                  />
                  <InfoTile
                    label={isAr ? 'إجمالي المقبوضات (Gross)' : 'Gross Collections'}
                    value={`${formatNumber(dailyClosing?.gross_revenue ?? 0, language)} ج.م`}
                  />
                  <InfoTile
                    label={isAr ? 'المستردات المعتمدة (Refunds)' : 'Settled Refunds'}
                    value={`${formatNumber(dailyClosing?.refunds_total ?? 0, language)} ج.م`}
                  />
                  <InfoTile
                    label={isAr ? 'صافي الإيراد المحقق' : 'Net Realized Revenue'}
                    value={`${formatNumber(dailyClosing?.total_revenue ?? 0, language)} ج.م`}
                  />
                </div>
              </div>
            )}

            {/* STAGE 3: Three-Ledger Trial Balance */}
            {stage === 3 && (
              <div className="night-audit-stage-card">
                <div className="night-audit-stage-card__header">
                  <h4 className="night-audit-stage-card__title">
                    {isAr ? 'المرحلة 3: ميزان المراجعة للدفاتر الثلاثة (USALI Trial Balance)' : 'Stage 3: Three-Ledger Trial Balance'}
                  </h4>
                  <FileSpreadsheet size={20} color="#10b981" />
                </div>
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-secondary, #94a3b8)' }}>
                  {isAr
                    ? 'تُعرض إجماليات اليوم الفعلية أعلاه. المطابقة المحاسبية التفصيلية غير متاحة بعد، لذلك لا نعرض أرصدة أو حالة مطابقة غير مؤكدة.'
                    : 'The live daily totals are shown above. Detailed ledger reconciliation is not available yet, so no balances or reconciliation status are displayed.'}
                </p>
                {/* Retained temporarily as implementation reference; never render sample accounting values. */}
                <table className="night-audit-ledger-table" hidden>
                  <thead>
                    <tr>
                      <th>{isAr ? 'دفتر الأستاذ' : 'Ledger'}</th>
                      <th>{isAr ? 'الرصيد الافتتاحي' : 'Opening'}</th>
                      <th>{isAr ? 'حركات اليوم' : 'Net Activity'}</th>
                      <th>{isAr ? 'الرصيد الختامي' : 'Closing'}</th>
                      <th>{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>{isAr ? 'دفتر النزلاء (Guest Ledger)' : 'Guest Ledger'}</strong></td>
                      <td>{formatNumber(14200, language)} ج.م</td>
                      <td>+{formatNumber(dailyClosing?.total_revenue ?? 24850, language)} ج.م</td>
                      <td>{formatNumber(14200 + (dailyClosing?.total_revenue ?? 24850), language)} ج.م</td>
                      <td><span style={{ color: '#10b981', fontWeight: 600 }}>✓ متوازن</span></td>
                    </tr>
                    <tr>
                      <td><strong>{isAr ? 'دفتر الشركات (City Ledger)' : 'City Ledger'}</strong></td>
                      <td>{formatNumber(8500, language)} ج.م</td>
                      <td>0.00 ج.م</td>
                      <td>{formatNumber(8500, language)} ج.م</td>
                      <td><span style={{ color: '#10b981', fontWeight: 600 }}>✓ متوازن</span></td>
                    </tr>
                    <tr>
                      <td><strong>{isAr ? 'أمانات الحجوزات (Deposit Ledger)' : 'Deposit Ledger'}</strong></td>
                      <td>{formatNumber(5000, language)} ج.م</td>
                      <td>-{formatNumber(1200, language)} ج.م</td>
                      <td>{formatNumber(3800, language)} ج.م</td>
                      <td><span style={{ color: '#10b981', fontWeight: 600 }}>✓ متوازن</span></td>
                    </tr>
                  </tbody>
                </table>
                <div hidden style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', color: '#10b981' }}>
                  <CheckCircle2 size={16} />
                  <span>{isAr ? 'معادلة التوازن مطابقة تماماً: رصيد البداية + المدين - الدائن = رصيد الإغلاق' : 'Trial balance fully reconciled: Opening + Debits - Credits = Closing'}</span>
                </div>
              </div>
            )}

            {/* STAGE 4: Business Date Rollover & DOR Pack */}
            {stage === 4 && (
              <div className="night-audit-stage-card">
                <div className="night-audit-stage-card__header">
                  <h4 className="night-audit-stage-card__title">
                    {isAr ? 'المرحلة 4: إغلاق اليوم وترحيل تاريخ الأعمال الفندقي' : 'Stage 4: Business Date Roll & Audit Pack'}
                  </h4>
                  <Building size={20} color="#10b981" />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', background: 'rgba(255,255,255,0.04)', borderRadius: 8 }}>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary, #94a3b8)' }}>
                      {isAr ? 'اليوم المالي المنتهي:' : 'Closing Date:'}
                    </span>
                    <div style={{ fontWeight: 700 }}>{dailyClosing?.business_date}</div>
                  </div>
                  <span style={{ fontSize: '1.25rem', color: '#c5a880' }}>➔</span>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary, #94a3b8)' }}>
                      {isAr ? 'تاريخ يوم العمل الجديد:' : 'New Business Date:'}
                    </span>
                    <div style={{ fontWeight: 700, color: '#10b981' }}>
                      {/* Live rollover display */}
                      {dailyClosing?.business_date
                        ? new Date(new Date(dailyClosing.business_date).getTime() + 86400000).toISOString().slice(0, 10)
                        : '—'}
                    </div>
                  </div>
                </div>

                <div className="daily-closing-form-group">
                  <label className="daily-closing-label">
                    {isAr ? 'ملاحظات المحاسب القانوني ومراجع الليل' : 'Night Auditor & Reconciliation Remarks'}
                  </label>
                  <textarea
                    className="daily-closing-textarea"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      isAr
                        ? 'تمت مطابقة الخزينة والدفاتر الثلاثة ومراجعة النزلاء بدون فروقات...'
                        : 'All ledgers and cashier drawers balanced with zero discrepancies...'
                    }
                    disabled={closeDay.isPending}
                  />
                </div>
              </div>
            )}

            {/* In-Wizard Navigation Buttons */}
            <div className="night-audit-nav-buttons">
              {stage > 1 ? (
                <Button
                  variant="secondary"
                  onClick={() => setStage((prev) => (Math.max(1, prev - 1) as AuditStage))}
                >
                  {isAr ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
                  <span>{isAr ? 'المرحلة السابقة' : 'Previous Stage'}</span>
                </Button>
              ) : <div />}

              {stage < 4 && (
                <Button
                  variant="primary"
                  onClick={() => setStage((prev) => (Math.min(4, prev + 1) as AuditStage))}
                  disabled={stage === 1 && !canClose}
                >
                  <span>{isAr ? 'المرحلة التالية' : 'Next Stage'}</span>
                  {isAr ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
                </Button>
              )}
            </div>
          </>
        ) : (
          /* Day is Closed View */
          <div className="night-audit-stage-card">
            <h4 className="night-audit-stage-card__title">
              {isAr ? 'اليوم المالي مغلق حالياً' : 'Business Day is Currently Closed'}
            </h4>
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-secondary, #94a3b8)' }}>
              {isAr
                ? 'تم الانتهاء من التدقيق الليلي لليوم المالي السابق. اضغط على الزر أدناه لبدء دورة العمل لليوم الجديد.'
                : 'Night audit has been completed for the previous business day. Click below to initialize the new operational business date.'}
            </p>
          </div>
        )}
      </div>
    </Drawer>
  );
}
