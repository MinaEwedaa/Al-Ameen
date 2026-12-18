export type RoomType = 'standard' | 'vip';
export type RoomStatus =
  | 'available'
  | 'occupied'
  | 'reserved'
  | 'cleaning'
  | 'maintenance'
  /** Out of service while the room is being renovated: shown faded, cannot be booked */
  | 'under_renovation'
  /** A storage room, not a guest room: shown faded, no type or capacity */
  | 'storage';

/** Rooms that are not in service for guests */
export const OUT_OF_SERVICE_STATUSES: readonly RoomStatus[] = ['under_renovation', 'storage'];
export type RoomFloor = 1 | 2 | 3;
export type RoomAvailability = 'all' | 'available' | 'unavailable';

export interface RoomLogEntry {
  id: string;
  titleKey: string;
  descriptionKey: string;
  time: string;
}

export interface Room {
  id: string;
  number: string;
  /** null for a storage room (not a guest room) */
  type: RoomType | null;
  /** How many guests the room takes (2 = double, 3 = triple, 4 = quad); null when not decided yet or for storage */
  capacity: number | null;
  status: RoomStatus; // TODO: confirm with backend
  floor: RoomFloor; // TODO: confirm with backend
  view: 'nile' | 'garden' | 'city'; // TODO: confirm with backend
  guestName?: string;
  guestNameKey?: string;
  arrivalDate?: string;
  notes: string;
  notesKey?: string;
  updatedAt: string;
  log: RoomLogEntry[];
  /** بالجنيه المصري (الباك إند بيرجّعها بعد toEgp) */
  pricePerNight?: number;
  /** سعر نصف اليوم / الوصول المبكر بالجنيه */
  halfDayPrice?: number;
}

export interface RoomFilters {
  q: string;
  type: RoomType | '';
  status: RoomStatus | '';
  floor: RoomFloor | '';
  availability: RoomAvailability;
  page: number;
}

export interface RoomStats {
  total: number;
  available: number;
  occupied: number;
  cleaning: number;
  maintenance: number;
  vip: number;
}

export interface UpdateRoomInput {
  id: string;
  status: RoomStatus;
  notes: string;
}

 export type PaymentMethod = 'cash' | 'instapay' | 'vodafone_cash';

export interface WalkInInput {
  roomId: string;
  guest: { name: string; phone: string; idNumber: string };
  checkIn: string;
  checkOut: string;
  earlyArrival: boolean;
  payment: { amount: number; method: PaymentMethod; notes?: string };
  idempotencyKey: string;
}

export interface WalkInResult {
  reservation_id: string;
  status: string;
}

export interface CurrentStay {
  reservationId: string;
  checkIn: string;
  checkOut: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
}

export interface RecordPaymentInput {
  reservationId: string;
  amount: number;
  method: PaymentMethod;
  notes?: string;
  idempotencyKey: string;
}

export interface CheckOutInput {
  reservationId: string;
  idempotencyKey: string;
}