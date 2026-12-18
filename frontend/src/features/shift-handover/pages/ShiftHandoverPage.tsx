import { useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  ArrowLeftRight,
  BedDouble,
  Check,
  FileText,
  LogIn,
  LogOut,
  Sparkles,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { useToast } from '../../../components/ui/ToastContext';
import { ConfirmDialog } from '../../../components/common/ConfirmDialog';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { LoadingState } from '../../../components/common/LoadingState';
import { PageHero } from '../../../components/common/PageHero';
import { getErrorMessage } from '../../../core/errors/getErrorMessage';
import { AppError } from '../../../core/errors/AppError';
import { getAuthSession } from '../../../core/auth/authManager';
import { getTranslation, type Language } from '../../../core/i18n';
import { formatNumber } from '../../../utils/format';
import type { CleaningTask, MaintenanceIssue, ShiftSummary } from '../types/shift-handover.types';
import { getShiftReport } from '../services/shift-handover.api';
import { useHandoverShift, useShiftSummary } from '../hooks/useShiftHandover';
import { useAllRooms } from '../../rooms/services/useRooms';
import './ShiftHandoverPage.css';

const locale = (language: Language) => (language === 'ar' ? 'ar-EG' : 'en-EG');

function formatAmount(value: number, language: Language): string {
  const amount = formatNumber(value, language);
  return language === 'ar' ? `${amount} ج.م` : `EGP ${amount}`;
}

function formatShiftDate(value: string, language: Language): string {
  const dateValue = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value;
  const date = new Date(dateValue);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(locale(language), { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

function formatTime(value: string, language: Language): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(locale(language), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(date);
}

/** `08:00` -> `٠٨:٠٠` in Arabic, unchanged in English */
function formatClockText(value: string, language: Language): string {
  return language === 'ar' ? value.replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]) : value;
}

interface TimelineEntry {
  id: string;
  kind: 'cleaning' | 'maintenance';
  title: string;
  description: string;
  time: string;
}

function getTimelineItems(
  summary: ShiftSummary,
  t: (key: string) => string,
  language: Language,
  roomNumbers: Map<string, string>,
): TimelineEntry[] {
  const room = (id: string) =>
    t('handoverPage.timeline.room').replace('{room}', formatClockText(roomNumbers.get(id) ?? '—', language));
  const items = [
    ...summary.cleaning_tasks.map((task: CleaningTask) => ({
      id: `cleaning-${task.task_id}`,
      kind: 'cleaning' as const,
      title: t(task.status === 'done' ? 'handoverPage.timeline.cleaningDone' : 'handoverPage.timeline.cleaningAssigned'),
      description: `${room(task.room_id)}${task.notes ? ` · ${task.notes}` : ''}`,
      date: task.finished_date ?? task.assigned_date,
    })),
    ...summary.maintenance_issues.map((issue: MaintenanceIssue) => ({
      id: `maintenance-${issue.issue_id}`,
      kind: 'maintenance' as const,
      title: t(issue.status === 'resolved' ? 'handoverPage.timeline.maintenanceResolved' : 'handoverPage.timeline.maintenanceReported'),
      description: `${room(issue.room_id)} · ${issue.problem}`,
      date: issue.resolved_date ?? issue.created_date,
    })),
  ];

  return items
    .sort((first, second) => Date.parse(second.date) - Date.parse(first.date))
    .slice(0, 6)
    .map(({ date, ...item }) => ({ ...item, time: formatTime(date, language) }));
}

interface Tile {
  key: string;
  label: string;
  value: number;
  icon: LucideIcon;
}

export function ShiftHandoverPage() {
  const outlet = useOutletContext<{ language?: Language } | undefined>();
  const language: Language = outlet?.language ?? 'ar';
  const t = (key: string) => getTranslation(language, key);
  const staffName = getAuthSession()?.staffName || t('topbar.userName');
  const avatarLetter = Array.from(staffName)[0] ?? '';
  const handover = useHandoverShift();
  const { data: rooms } = useAllRooms();
  const roomNumbers = new Map<string, string>((rooms ?? []).map((room) => [room.id, room.number]));
  const { data: summary, isLoading, isError, error, refetch } = useShiftSummary(!handover.isSuccess);
  const [notes, setNotes] = useState<string | null>(null);
  const [reportError, setReportError] = useState<unknown>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [reportDownloaded, setReportDownloaded] = useState(false);
  // Shown above the page after the handover when the report could not be downloaded automatically
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const toast = useToast();

  const isHandedOver = handover.isSuccess || summary?.shift.status === 'handed_over';

  // Returns null when the file was downloaded, otherwise the error
  async function downloadReport(shiftId = summary?.shift.shift_id): Promise<unknown> {
    if (!shiftId) return null;
    setIsDownloading(true);
    setReportError(null);
    try {
      const report = await getShiftReport(shiftId);
      const url = URL.createObjectURL(report);
      const link = document.createElement('a');
      link.href = url;
      link.download = `shift-${shiftId}-report.pdf`;
      // In the page, and the file URL kept a moment, so the browser has started the download
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setReportDownloaded(true);
      setReportNotice(null);
      return null;
    } catch (downloadError) {
      setReportError(downloadError);
      return downloadError;
    } finally {
      setIsDownloading(false);
    }
  }

  // The form submit only opens the confirmation dialog; the handover is sent after "confirm and send"
  function requestHandover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (handover.isSuccess || handover.isPending) return;
    setAcknowledged(false);
    setIsConfirming(true);
  }

  // PO: the official report must download automatically once the handover succeeds.
  // The dialog stays open (confirm disabled) while sending, so it cannot be sent twice.
  async function confirmHandover() {
    if (!acknowledged || handover.isPending) return;
    let shift;
    try {
      shift = await handover.mutateAsync({ shift_notes: notes ?? summary?.shift.shift_notes ?? '' });
    } catch {
      // Same as before: the error is shown on the page and the shift stays open
      setIsConfirming(false);
      return;
    }
    setIsConfirming(false);

    const reportFailed = () => {
      setReportError(null);
      setReportNotice(t('handoverPage.reportFailed'));
      toast.notify(t('handoverPage.reportFailed'), 'warning');
    };

    // When the response says the report was not created, do not try to download it
    if (shift.report_status && shift.report_status !== 'ready') {
      reportFailed();
      return;
    }

    const downloadError = await downloadReport(shift.shift_id);
    if (!downloadError) {
      toast.notify(t('handoverPage.success'), 'success');
    } else if (downloadError instanceof AppError && downloadError.code === 'NOT_FOUND') {
      // The backend answers "not found" when the report was not created at handover
      reportFailed();
    } else {
      // Handed over, but the file did not download: the "download report" button stays for another try
      setReportError(null);
      setReportNotice(t('handoverPage.downloadFailed'));
      toast.notify(t('handoverPage.success'), 'success');
    }
  }

  const hero = (actions: boolean) => (
    <PageHero eyebrow={t('handoverPage.eyebrow')} title={t('handoverPage.title')} description={t('handoverPage.description')}>
      {actions && (
        <>
     
          <Button className="shift-handover__submit" variant="gold" form="shift-handover-form" type="submit" disabled={isHandedOver || handover.isPending}>
            <ArrowLeftRight aria-hidden="true" />
            {handover.isPending ? t('handoverPage.submitting') : isHandedOver ? t('handoverPage.submitted') : t('handoverPage.submit')}
          </Button>
        </>
      )}
    </PageHero>
  );

  if (isLoading) return <div className="feature-page shift-handover">{hero(false)}<LoadingState label={t('handoverPage.loading')} /></div>;

  if ((isError && error instanceof AppError && error.code === 'NOT_FOUND') || (!isError && !summary)) {
    return (
      <div className="feature-page shift-handover">
        {hero(false)}
        <EmptyState title={t('handoverPage.noShift')} description={t('handoverPage.noShiftDesc')} />
      </div>
    );
  }

  if (isError || !summary) {
    return (
      <div className="feature-page shift-handover">
        {hero(false)}
        <ErrorState
          title={t('handoverPage.loadError')}
          message={getErrorMessage(error, language)}
          action={<Button variant="secondary" onClick={() => void refetch()}>{t('handoverPage.retry')}</Button>}
        />
      </div>
    );
  }

  // Revenue (stays checked in this shift) when the backend sends the split, otherwise all payments as before
  const revenue = summary.revenue ?? summary.payments;

  const pendingRows: Tile[] = [
    { key: 'cleaning', label: t('handoverPage.pending.cleaning'), value: summary.pending.cleaning_tasks.length, icon: Sparkles },
    { key: 'maintenance', label: t('handoverPage.pending.maintenance'), value: summary.pending.maintenance_issues.length, icon: Wrench },
    { key: 'payments', label: t('handoverPage.pending.payments'), value: summary.pending.unverified_payments.length, icon: Wallet },
  ];
  const pendingTotal = pendingRows.reduce((total, row) => total + row.value, 0);
  const pendingTiles: Tile[] = [...pendingRows, { key: 'total', label: t('handoverPage.pending.total'), value: pendingTotal, icon: Sparkles }];

  const completedTiles: Tile[] = [
    { key: 'rooms', label: t('handoverPage.completed.rooms'), value: summary.rooms_handled.length, icon: BedDouble },
    { key: 'cleaning', label: t('handoverPage.completed.cleaning'), value: summary.cleaning_tasks.filter((task) => task.status === 'done').length, icon: Sparkles },
    { key: 'maintenance', label: t('handoverPage.completed.maintenance'), value: summary.maintenance_issues.filter((issue) => issue.status === 'resolved').length, icon: Wrench },
    { key: 'arrivals', label: t('handoverPage.completed.arrivals'), value: summary.check_ins, icon: LogIn },
    { key: 'departures', label: t('handoverPage.completed.departures'), value: summary.check_outs, icon: LogOut },
  ];

  const timelineItems = getTimelineItems(summary, t, language, roomNumbers);
  const shiftNotes = notes ?? summary.shift.shift_notes ?? '';
  const shiftType = t(`handoverPage.shiftType.${summary.shift.shift_type}`);
  const shiftHours = `${formatClockText(summary.shift.start_time, language)} — ${formatClockText(summary.shift.end_time, language)}`;

  return (
    <div className="feature-page shift-handover">
      {hero(true)}

      {isHandedOver && reportNotice && <ErrorState title={t('handoverPage.actionError')} message={reportNotice} />}

      {isHandedOver && (
        <Card className="shift-handover__report">
          <div>
            <span className={`shift-handover__badge ${reportDownloaded ? 'shift-handover__badge--done' : 'shift-handover__badge--pending'}`}>
              {reportDownloaded ? t('handoverPage.reportDone') : t('handoverPage.reportPending')}
            </span>
            <h2>{t('handoverPage.reportTitle')}</h2>
            <p>{reportDownloaded ? t('handoverPage.reportDescDone') : t('handoverPage.reportDesc')}</p>
          </div>
          <Button variant="gold" onClick={() => void downloadReport()} disabled={isDownloading}>
            <FileText aria-hidden="true" />
            {isDownloading
              ? t('handoverPage.preparing')
              : reportDownloaded
                ? t('handoverPage.reportDownloadAgain')
                : t('handoverPage.reportDownload')}
          </Button>
        </Card>
      )}

      <Card className="shift-handover__info">
        <div className="shift-handover__info-staff">
          <span className="shift-handover__avatar" aria-hidden="true">{avatarLetter}</span>
          <div><span>{t('handoverPage.info.staff')}</span><strong>{staffName}</strong></div>
        </div>
        <div><span>{t('handoverPage.info.shift')}</span><strong>{shiftType}</strong></div>
        <div><span>{t('handoverPage.info.hours')}</span><strong>{shiftHours}</strong></div>
        <div><span>{t('handoverPage.info.date')}</span><strong>{formatShiftDate(summary.shift.shift_date, language)}</strong></div>
      </Card>

      <div className="shift-handover__row shift-handover__row--wide-start">
        <Card className="shift-handover__panel">
          <div className="shift-handover__panel-heading">
            <div><h2>{t('handoverPage.completed.title')}</h2><p>{t('handoverPage.completed.subtitle')}</p></div>
            <span className="shift-handover__pill">{t('handoverPage.completed.badge')}</span>
          </div>
          <div className="shift-handover__completed-grid">
            {completedTiles.map((tile) => (
              <div className="shift-handover__completed-tile" key={tile.key}>
                <span className="shift-handover__tile-label"><tile.icon aria-hidden="true" />{tile.label}</span>
                <strong>{formatNumber(tile.value, language)}</strong>
              </div>
            ))}
          </div>
        </Card>

        <Card className="shift-handover__panel">
          <div className="shift-handover__panel-heading">
            <div><h2>{t('handoverPage.pending.title')}</h2><p>{t('handoverPage.pending.subtitle')}</p></div>
            <span className="shift-handover__pill">{t('handoverPage.pending.count').replace('{count}', formatNumber(pendingTotal, language))}</span>
          </div>
          <div className="shift-handover__pending-grid">
            {pendingTiles.map((tile) => (
              <div className="shift-handover__pending-tile" key={tile.key}>
                <span className="shift-handover__tile-label"><tile.icon aria-hidden="true" />{tile.label}</span>
                <strong>{formatNumber(tile.value, language)}</strong>
              </div>
            ))}
          </div>
          {pendingTotal === 0 && <p className="shift-handover__all-clear">{t('handoverPage.pending.allClear')}</p>}
        </Card>
      </div>

      <div className="shift-handover__row shift-handover__row--wide-start">
        <Card className="shift-handover__panel">
          <div className="shift-handover__panel-heading">
            <div><h2>{t('handoverPage.timeline.title')}</h2><p>{t('handoverPage.timeline.subtitle')}</p></div>
          </div>
          {timelineItems.length > 0 ? (
            <ol className="shift-handover__timeline">
              {timelineItems.map((item) => {
                const Icon = item.kind === 'cleaning' ? Sparkles : Wrench;
                return (
                  <li key={item.id} className="shift-handover__timeline-item">
                    <span className={`shift-handover__timeline-icon shift-handover__timeline-icon--${item.kind}`}><Icon aria-hidden="true" /></span>
                    <div className="shift-handover__timeline-copy">
                      <strong>{item.title}</strong>
                      <p>{item.description}</p>
                    </div>
                    <time>{item.time}</time>
                  </li>
                );
              })}
            </ol>
          ) : (
            <EmptyState title={t('handoverPage.timeline.empty')} description={t('handoverPage.timeline.emptyDesc')} />
          )}
        </Card>

        <section className="shift-handover__finance" aria-label={t('handoverPage.finance.title')}>
          <div className="shift-handover__finance-heading">
            <div><h2>{t('handoverPage.finance.title')}</h2><p>{t('handoverPage.finance.subtitle')}</p></div>
            <Wallet aria-hidden="true" />
          </div>
          <span className="shift-handover__finance-label">{t('handoverPage.finance.total')}</span>
          <strong className="shift-handover__finance-total">{formatAmount(revenue.total, language)}</strong>
          <div className="shift-handover__finance-breakdown">
            <div><span>{t('handoverPage.finance.cash')}</span><strong>{formatAmount(revenue.cash, language)}</strong></div>
            <div><span>{t('handoverPage.finance.instapay')}</span><strong>{formatAmount(revenue.instapay, language)}</strong></div>
            <div><span>{t('handoverPage.finance.vodafone')}</span><strong>{formatAmount(revenue.vodafone_cash, language)}</strong></div>
          </div>
          {summary.collections_total !== undefined && (
            <div className="shift-handover__finance-breakdown shift-handover__finance-debts">
              <div title={t('handoverPage.finance.debtsHint')}>
                <span>{t('handoverPage.finance.debts')}</span>
                <strong>{formatAmount(summary.collections_total, language)}</strong>
              </div>
            </div>
          )}
        </section>
      </div>

      <form id="shift-handover-form" className="shift-handover__form" onSubmit={requestHandover}>
        <Card className="shift-handover__panel">
          <div className="shift-handover__panel-heading">
            <div><h2>{t('handoverPage.notes.title')}</h2><p>{t('handoverPage.notes.subtitle')}</p></div>
            <span className="shift-handover__pill">{t('handoverPage.notes.optional')}</span>
          </div>
          <textarea
            className="shift-handover__notes"
            aria-label={t('handoverPage.notes.title')}
            placeholder={t('handoverPage.notes.placeholder')}
            value={shiftNotes}
            onChange={(event) => setNotes(event.target.value)}
            disabled={isHandedOver}
            rows={4}
          />
        </Card>

        {(reportError || handover.error) && (
          <ErrorState title={t('handoverPage.actionError')} message={getErrorMessage(reportError ?? handover.error, language)} />
        )}

        <div className="shift-handover__footer">
          <div className="shift-handover__footer-copy">
            <span>{t('handoverPage.footer.eyebrow')}</span>
            {isHandedOver && <strong>{t('handoverPage.footer.done')}</strong>}
            <p>{t('handoverPage.footer.message')}</p>
            {!isHandedOver && <p className="shift-handover__export-hint">{t('handoverPage.exportHint')}</p>}
          </div>
                    <div className="shift-handover__footer-actions">
            <Button className="shift-handover__submit" variant="gold" type="submit" disabled={isHandedOver || handover.isPending}>
              {isHandedOver ? <Check aria-hidden="true" /> : <ArrowLeftRight aria-hidden="true" />}
              {handover.isPending ? t('handoverPage.submitting') : isHandedOver ? t('handoverPage.submitted') : t('handoverPage.submit')}
            </Button>
          </div>
        </div>
      </form>

      {isConfirming && (
        <ConfirmDialog
          icon={<ArrowLeftRight />}
          title={t('handoverPage.confirm.title')}
          description={t('handoverPage.confirm.description')}
          confirmLabel={t('handoverPage.confirm.confirm')}
          cancelLabel={t('handoverPage.confirm.cancel')}
          busy={handover.isPending}
          confirmDisabled={!acknowledged}
          onConfirm={() => void confirmHandover()}
          onCancel={() => {
            if (!handover.isPending) setIsConfirming(false);
          }}
        >
          <label className="shift-handover__ack">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            <span>{t('handoverPage.confirmAck')}</span>
          </label>
        </ConfirmDialog>
      )}
    </div>
  );
}