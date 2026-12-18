import { useEffect, useState } from 'react';
import { BedDouble, UserPlus } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Drawer } from '../../../components/ui/Drawer';
import { Select } from '../../../components/ui/Select';
import { Timeline } from '../../../components/common/Timeline';
import type { Language } from '../../../core/i18n';
import { getTranslation } from '../../../core/i18n';
import { formatRelativeTime } from '../../../utils/date';
import { formatNumber } from '../../../utils/format';
import { ROOM_STATUS_TRANSITIONS } from '../constants/roomOptions';
import type { Room, RoomStatus } from '../types/room.types';
import { RoomStatusBadge } from './RoomStatusBadge';
import { RoomExtrasSections } from './RoomExtrasSections';
import { CurrentStaySection } from './CurrentStaySection';
import './RoomDetailsDrawer.css';

interface RoomDetailsDrawerProps {
  room: Room | undefined;
  language: Language;
  onClose: () => void;
  onSave: (status: RoomStatus, notes: string) => void;
  onWalkIn: (room: Room) => void;
  isSaving: boolean;
}

export function RoomDetailsDrawer({
  room,
  language,
  onClose,
  onSave,
  onWalkIn,
  isSaving,
}: RoomDetailsDrawerProps) {
  const [draftStatus, setDraftStatus] = useState<RoomStatus | undefined>(room?.status);
  const [draftNotes, setDraftNotes] = useState('');
  const t = (key: string) => getTranslation(language, key);

  useEffect(() => {
    setDraftStatus(room?.status);
    setDraftNotes('');
  }, [language, room]);

  if (!room) return null;

  const currentStatus = draftStatus ?? room.status;
  // e.g. "Triple · 3 guests"; storage rooms have no capacity, renovation rooms may not have one yet
  const capacityText = room.capacity
    ? `${t(`rooms.capacity.${room.capacity}`)} · ${t('rooms.capacity.guests').replace('{count}', formatNumber(room.capacity, language))}`
    : room.status === 'storage' ? '—' : t('rooms.capacity.notSet');
  const allowedStatuses = ROOM_STATUS_TRANSITIONS[room.status];
  const changed = currentStatus !== room.status;
  // The current status is always listed first so the select can show it,
  // then the statuses the receptionist is allowed to move to.
  const statusOptions = [
    room.status,
    ...allowedStatuses.filter((status) => status !== room.status),
  ].map((status) => ({
    value: status,
    label: t(`rooms.status.${status}`),
  }));

  const detailTitle = t('rooms.drawer.roomTitle').replace(
    '{number}',
    formatNumber(Number(room.number), language),
  );

  const viewDescription = t('rooms.drawer.viewOn')
    .replace('{floor}', t(`rooms.floor.${room.floor}`))
    .replace('{view}', t(`rooms.views.${room.view}`));

  return (
    <Drawer
      open
      title={detailTitle}
      eyebrow={t('rooms.drawer.detailsEyebrow')}
      onClose={onClose}
      closeLabel={t('rooms.drawer.close')}
      className="room-details-drawer"
      footer={(
        <div className="room-details-drawer__footer">
          <Button variant="secondary" type="button" onClick={onClose}>
            {t('rooms.drawer.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!changed || isSaving}
            onClick={() => onSave(currentStatus, draftNotes)}
          >
            {t('rooms.drawer.saveChanges')}
          </Button>
        </div>
      )}
    >
      <section className="room-details-drawer__summary">
        <span className="room-details-drawer__bed-icon">
          <BedDouble aria-hidden="true" />
        </span>
        <div>
          <strong>{room.type ? t(`rooms.type.${room.type}`) : t('rooms.status.storage')}</strong>
          <span>{viewDescription}</span>
        </div>
        <RoomStatusBadge status={currentStatus} language={language} />
      </section>

      {room.status === 'available' && (
        <section className="room-details-drawer__walk-in">
          <Button
            variant="gold"
            type="button"
            disabled={changed || isSaving}
            onClick={() => onWalkIn(room)}
          >
            <UserPlus aria-hidden="true" />
            {t('rooms.walkIn.title')}
          </Button>
          {changed && (
            <p className="room-details-drawer__empty-log">
              {t('rooms.walkIn.blocked')}
            </p>
          )}
        </section>
      )}

      {room.status === 'occupied' && (
        <CurrentStaySection room={room} language={language} onCheckedOut={onClose} />
      )}
      
      <div className="room-details-drawer__status-select">
        <Select
          label={t('rooms.drawer.newStatus')}
          value={currentStatus}
          options={statusOptions}
          disabled={allowedStatuses.length === 0}
          onChange={(value) => setDraftStatus(value as RoomStatus)}
        />
        {allowedStatuses.length === 0 && (
          <p className="room-details-drawer__empty-log">
            {t('rooms.drawer.noTransitions')}
          </p>
        )}
      </div>

      <section
        className="room-details-drawer__info-grid"
        aria-label={t('rooms.drawer.detailsEyebrow')}
      >
        <div>
          <span>{t('rooms.table.roomType')}</span>
          <strong>{room.type ? t(`rooms.type.${room.type}`) : t('rooms.status.storage')}</strong>
        </div>
        <div>
          <span>{t('rooms.capacity.label')}</span>
          <strong>{capacityText}</strong>
        </div>
        <div>
          <span>{t('rooms.drawer.lastUpdated')}</span>
          <strong>{formatRelativeTime(room.updatedAt, language)}</strong>
        </div>
      </section>

      <RoomExtrasSections roomId={room.id} language={language} />

      <section className="room-details-drawer__section">
        <label
          className="room-details-drawer__section-label"
          htmlFor="room-notes"
        >
          {t('rooms.drawer.notes')}
        </label>
        <textarea
          id="room-notes"
          className="ui-input room-details-drawer__notes"
          value={draftNotes}
          onChange={(event) => setDraftNotes(event.target.value)}
          placeholder={t('rooms.drawer.notesPlaceholder')}
        />
      </section>

      <section className="room-details-drawer__section">
        <h3>{t('rooms.drawer.roomLog')}</h3>
        {room.log.length > 0 ? (
          <Timeline
            markerTone="gold"
            items={[...room.log]
              .sort((left, right) => Date.parse(right.time) - Date.parse(left.time))
              .map((item) => ({
                id: item.id,
                title: t(item.titleKey),
                description: t(item.descriptionKey),
                time: formatRelativeTime(item.time, language),
              }))}
          />
        ) : (
          <p className="room-details-drawer__empty-log">
            {t('rooms.drawer.logEmpty')}
          </p>
        )}
      </section>
    </Drawer>
  );
}