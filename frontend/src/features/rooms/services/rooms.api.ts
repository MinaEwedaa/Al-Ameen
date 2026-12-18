import { request } from '../../../core/api/apiClient';
import type { Language } from '../../../core/i18n';
import type { Paginated } from '../../../core/api/api.types';
import type {
  Room,
  RoomFilters,
  RoomFloor,
  RoomStats,
  RoomStatus,
  UpdateRoomInput,
  WalkInInput,
  WalkInResult,
  CheckOutInput,
  CurrentStay,
  RecordPaymentInput,
} from '../types/room.types';
import { filterAndSortRooms } from '../utils/roomDisplay';

export interface RoomListResult {
  rows: Room[];
  matchingRooms: Room[];
  total: number;
}

export const roomQueryKeys = {
  all: ['rooms'] as const,
  base: () => [...roomQueryKeys.all, 'base'] as const,
  lists: () => [...roomQueryKeys.all, 'list'] as const,
  list: (filters: RoomFilters, language: Language) => [...roomQueryKeys.lists(), filters, language] as const,
  stats: () => [...roomQueryKeys.all, 'stats'] as const,
  detail: (id: string) => [...roomQueryKeys.all, 'detail', id] as const,
    stay: (roomId: string) => [...roomQueryKeys.all, 'stay', roomId] as const,
};

const ROOM_FETCH_LIMIT = 100;

interface ApiRoom {
  room_id: string;
  room_number: string;
  floor: number | null;
  /** 'VIP' or 'Normal'; null for a storage room */
  room_type: string | null;
  /** Number of guests (2, 3 or 4); null when not decided yet or for storage */
  capacity?: number | null;
  status: RoomStatus;
  description: string;
  price_per_night: number;
  half_day_price: number;
  current_guest_name: string | null;
  view: Room['view'] | null;
  updated_at: string | null;
}

interface ApiRoomStatusHistory {
  history_id: string;
  room_id: string;
  status: RoomStatus;
  notes: string | null;
  changed_at: string;
  shift_id: string | null;
}

function mapApiRoom(room: ApiRoom): Room {
  // floor now comes from the backend; values outside 1-3 fallback to 1 until RoomFloor is widened.
  const floor = (room.floor !== null && room.floor >= 1 && room.floor <= 3 ? room.floor : 1) as RoomFloor;

  return {
    // String so it always matches the id in the URL (the mock data uses numeric ids)
    id: String(room.room_id),
    number: room.room_number,
    type: room.room_type ? (room.room_type.toLowerCase() === 'vip' ? 'vip' : 'standard') : null,
    capacity: room.capacity ?? null,
    status: room.status,
    floor,
    view: room.view ?? 'city',
    guestName: room.current_guest_name ?? undefined,
    notes: room.description,
    updatedAt: room.updated_at ?? '',
    log: [],
    pricePerNight: room.price_per_night,
    halfDayPrice: room.half_day_price,
  };
}

function mapStatusHistory(row: ApiRoomStatusHistory) {
  return {
    id: String(row.history_id),
    titleKey: `rooms.status.${row.status}`,
    descriptionKey: row.notes ?? '—',
    time: row.changed_at,
  };
}

export async function getRooms(): Promise<Room[]> {
  const response = await request<Paginated<ApiRoom>>('/rooms', {
    params: { page: 1, limit: ROOM_FETCH_LIMIT },
  });
  return response.data.map(mapApiRoom);
}

export async function listRooms(filters: RoomFilters, language: Language, pageSize: number): Promise<RoomListResult> {
  const matchingRooms = filterAndSortRooms(await getRooms(), filters, language);
  const start = (filters.page - 1) * pageSize;
  return {
    rows: matchingRooms.slice(start, start + pageSize),
    matchingRooms,
    total: matchingRooms.length,
  };
}

export async function getRoom(id: string): Promise<Room | undefined> {
  const room = (await getRooms()).find((item) => item.id === id);
  if (!room) return undefined;

  const history = await request<Paginated<ApiRoomStatusHistory>>(`/rooms/${room.id}/status-history`, {
    params: { page: 1, limit: ROOM_FETCH_LIMIT },
  });
  return { ...room, log: history.data.map(mapStatusHistory) };
}

export async function getRoomStats(): Promise<RoomStats> {
  const rooms = await getRooms();
  return {
    total: rooms.length,
    available: rooms.filter((room) => room.status === 'available').length,
    occupied: rooms.filter((room) => room.status === 'occupied').length,
    cleaning: rooms.filter((room) => room.status === 'cleaning').length,
    maintenance: rooms.filter((room) => room.status === 'maintenance').length,
    vip: rooms.filter((room) => room.type === 'vip').length,
  };
}

export async function saveRoom(input: UpdateRoomInput): Promise<ApiRoomStatusHistory> {
  return request<ApiRoomStatusHistory>(`/rooms/${input.id}/status`, {
    method: 'PATCH',
    body: { status: input.status, notes: input.notes },
  });
}

export async function createWalkIn(input: WalkInInput): Promise<WalkInResult> {
  return request<WalkInResult>('/reservations/walk-in', {
    method: 'POST',
    idempotencyKey: input.idempotencyKey,
    body: {
      new_guest: {
        name: input.guest.name,
        phone: input.guest.phone,
        id_number: input.guest.idNumber,
      },
      room_id: input.roomId,
      check_in: input.checkIn,
      check_out: input.checkOut,
      ...(input.earlyArrival ? { early_arrival: true } : {}),
      payment: {
        amount: input.payment.amount,
        payment_method: input.payment.method,
        ...(input.payment.notes ? { notes: input.payment.notes } : {}),
      },
    },
  });
}
interface ApiReservation {
  reservation_id: string;
  check_in: string;
  check_out: string;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
}

export async function getCurrentStay(roomId: string): Promise<CurrentStay | undefined> {
  const response = await request<Paginated<ApiReservation>>('/reservations', {
    params: { room_id: roomId, status: 'checked_in', page: 1, limit: 1 },
  });
  const reservation = response.data[0];
  if (!reservation) return undefined;
  return {
    reservationId: reservation.reservation_id,
    checkIn: reservation.check_in,
    checkOut: reservation.check_out,
    totalAmount: reservation.total_amount,
    paidAmount: reservation.paid_amount,
    remainingAmount: reservation.remaining_amount,
  };
}

export async function recordPayment(input: RecordPaymentInput): Promise<unknown> {
  return request('/payments', {
    method: 'POST',
    idempotencyKey: input.idempotencyKey,
    body: {
      reservation_id: input.reservationId,
      amount: input.amount,
      payment_method: input.method,
      ...(input.notes ? { notes: input.notes } : {}),
    },
  });
}

export async function checkOutReservation(input: CheckOutInput): Promise<unknown> {
  return request(`/reservations/${input.reservationId}/check-out`, {
    method: 'POST',
    idempotencyKey: input.idempotencyKey,
  });
}