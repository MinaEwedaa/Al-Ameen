import { Crown, Users } from 'lucide-react';
import { getTranslation, type Language } from '../../../core/i18n';
import { formatNumber } from '../../../utils/format';
import { OUT_OF_SERVICE_STATUSES, type Room } from '../types/room.types';
import { getRoomGuestName } from '../utils/roomDisplay';
import './RoomCard.css';

interface RoomCardProps {
  room: Room;
  language: Language;
  onOpen: (roomId: string) => void;
}

export function RoomCard({ room, language, onOpen }: RoomCardProps) {
  const t = (key: string) => getTranslation(language, key);
  const number = formatNumber(Number(room.number), language);

  function footerText(): string {
    if (room.status === 'occupied') {
      return room.guestName
        ? getRoomGuestName(room, language)
        : t('rooms.guest.roomNumber').replace('{number}', number);
    }
    if (room.status === 'reserved') return t('rooms.guest.confirmedReservation');
    if (room.status === 'under_renovation' || room.status === 'storage') return t('rooms.card.outOfService');
    return '';
  }

  // Under renovation / storage rooms are shown faded: they are not in service for guests
  const outOfService = OUT_OF_SERVICE_STATUSES.includes(room.status);
  const capacityLabel = room.capacity ? t(`rooms.capacity.${room.capacity}`) : '';
  const footer = footerText();

  return (
    <button
      type="button"
      className={`room-card room-card--${room.status}${outOfService ? ' room-card--out-of-service' : ''}`}
      aria-label={`${t('rooms.drawer.roomTitle').replace('{number}', number)} - ${t(`rooms.status.${room.status}`)}`}
      onClick={() => onOpen(room.id)}
    >
      <span className="room-card__top">
        <span className="room-card__id">
          <span className="room-card__label">{t('rooms.card.room')}</span>
          <span className="room-card__number">{number}</span>
        </span>
        {/* The type is shown once, here: only VIP rooms get a badge (the floor is the section heading) */}
        {room.type === 'vip' && (
          <span className="room-card__vip">
            <Crown aria-hidden="true" />
            VIP
          </span>
        )}
      </span>
      <span className="room-card__status">
        <span className="room-card__dot" aria-hidden="true" />
        {t(`rooms.status.${room.status}`)}
      </span>
      {(capacityLabel || footer) && (
        <span className="room-card__bottom">
          {capacityLabel && (
            <span className="room-card__capacity" title={t('rooms.capacity.guests').replace('{count}', formatNumber(room.capacity ?? 0, language))}>
              <Users aria-hidden="true" />
              {capacityLabel}
            </span>
          )}
          {footer && <span className="room-card__footer">{footer}</span>}
        </span>
      )}
    </button>
  );
}