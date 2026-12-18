const request = require('supertest');
const argon2 = require('argon2');
const crypto = require('crypto');
const { DateTime } = require('luxon');
const app = require('../src/app');
const {
  Staff,
  Shift,
  Attendance,
  Room,
  RoomNight,
  Reservation,
  Payment,
  Guest,
  CleaningTask,
  RoomStatusHistory,
  AuditLog,
} = require('../src/db/models');
const { ZONE, stayDay } = require('../src/utils/time');
const { toPiastres } = require('../src/utils/money');

describe('Check-out releases remaining RoomNight rows', () => {
  const password = 'Password123';
  const day1 = '2026-10-15';
  const day2 = '2026-10-16';
  const day4 = '2026-10-18';
  const CairoDay1 = DateTime.fromISO(`${day1}T13:00:00`, { zone: ZONE }).toISO();
  const CairoDay2 = DateTime.fromISO(`${day2}T13:00:00`, { zone: ZONE }).toISO();
  const CairoDay4Morning = DateTime.fromISO(`${day4}T11:00:00`, { zone: ZONE }).toISO();

  const uid = () => crypto.randomUUID();
  const toIsoDateTime = (s) => (s && s.length === 10 ? `${s}T14:00:00.000Z` : s);

  let token;

  const auth = () => ({
    Authorization: `Bearer ${token}`,
  });

  const createGuest = async (idNum = 'AB12345678') => {
    const res = await request(app)
      .post('/api/v1/guests')
      .set(auth())
      .set('x-test-time', CairoDay1)
      .send({
        name: 'كريم عادل',
        phone: '01098765432',
        id_number: idNum,
      });
    expect(res.status).toBe(201);
    return res.body.guest_id;
  };

  const createRoom = (overrides = {}) =>
    Room.create({
      room_number: '201',
      room_type: 'deluxe',
      floor: 2,
      price_per_night: toPiastres(1500),
      half_day_price: toPiastres(500),
      status: 'available',
      ...overrides,
    });

  const createBooking = async ({
    guest_id,
    room_id,
    check_in = day1,
    check_out = day4,
    nowTime = CairoDay1,
  }) => {
    const res = await request(app)
      .post('/api/v1/reservations')
      .set(auth())
      .set('Idempotency-Key', uid())
      .set('x-test-time', nowTime)
      .send({
        guest_id,
        room_id,
        check_in: toIsoDateTime(check_in),
        check_out: toIsoDateTime(check_out),
      });
    expect(res.status).toBe(201);
    return res.body;
  };

  const recordPayment = async (reservation_id, amount, nowTime = CairoDay1) => {
    const res = await request(app)
      .post('/api/v1/payments')
      .set(auth())
      .set('Idempotency-Key', uid())
      .set('x-test-time', nowTime)
      .send({
        reservation_id,
        amount,
        payment_method: 'cash',
      });
    expect(res.status).toBe(201);
    return res.body;
  };

  const checkInBooking = async (reservation_id, nowTime = CairoDay1) => {
    const res = await request(app)
      .post(`/api/v1/reservations/${reservation_id}/check-in`)
      .set(auth())
      .set('Idempotency-Key', uid())
      .set('x-test-time', nowTime)
      .send({});
    expect(res.status).toBe(200);
    return res.body;
  };

  beforeEach(async () => {
    await Promise.all([
      Staff.deleteMany({}),
      Shift.deleteMany({}),
      Attendance.deleteMany({}),
      Room.deleteMany({}),
      RoomNight.deleteMany({}),
      Reservation.deleteMany({}),
      Payment.collection.deleteMany({}),
      Guest.deleteMany({}),
      CleaningTask.deleteMany({}),
      RoomStatusHistory.deleteMany({}),
      AuditLog.collection.deleteMany({}),
    ]);

    const passwordHash = await argon2.hash(password);
    await Staff.create({
      username: 'reception_checkout',
      name: 'Receptionist Checkout',
      password_hash: passwordHash,
      default_shift_type: 'morning',
      role: 'receptionist',
      active: true,
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('x-test-time', CairoDay1)
      .send({ username: 'reception_checkout', password });

    expect(loginRes.status).toBe(200);
    token = loginRes.body.access_token;
  });

  test('early check-out deletes future RoomNights (>= stayDay(now)), keeps past ones, and allows a new guest to check in', async () => {
    const guest1 = await createGuest('GUEST00001');
    const guest2 = await createGuest('GUEST00002');
    const room = await createRoom();

    const booking1 = await createBooking({
      guest_id: guest1,
      room_id: String(room._id),
      check_in: day1,
      check_out: day4,
    });
    await recordPayment(booking1.reservation_id, 4500);
    await checkInBooking(booking1.reservation_id, CairoDay1);

    const nightsBefore = await RoomNight.find({ reservation_id: booking1.reservation_id })
      .sort({ day: 1 })
      .lean();
    expect(nightsBefore.map((n) => n.day)).toEqual(['2026-10-15', '2026-10-16', '2026-10-17']);

    // Check out on day 2 (stayDay = '2026-10-16'): 2026-10-15 (< today) stays, >= 2026-10-16 deleted
    const checkoutTime = new Date(CairoDay2);
    const todayStayDay = stayDay(checkoutTime);
    expect(todayStayDay).toBe('2026-10-16');

    const coutRes = await request(app)
      .post(`/api/v1/reservations/${booking1.reservation_id}/check-out`)
      .set(auth())
      .set('Idempotency-Key', uid())
      .set('x-test-time', CairoDay2);
    expect(coutRes.status).toBe(200);
    expect(coutRes.body.status).toBe('checked_out');

    const nightsAfter = await RoomNight.find({ reservation_id: booking1.reservation_id }).lean();
    expect(nightsAfter.every((n) => n.day < todayStayDay)).toBe(true);
    expect(nightsAfter.map((n) => n.day)).toEqual(['2026-10-15']);

    // Bring room from cleaning -> available via normal status endpoint
    const statusRes = await request(app)
      .patch(`/api/v1/rooms/${room._id}/status`)
      .set(auth())
      .set('x-test-time', CairoDay2)
      .send({ status: 'available' });
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.status).toBe('available');

    // A different guest books and checks into the same room for the remaining dates
    const booking2 = await createBooking({
      guest_id: guest2,
      room_id: String(room._id),
      check_in: day2,
      check_out: day4,
      nowTime: CairoDay2,
    });
    await recordPayment(booking2.reservation_id, 3000, CairoDay2);
    const cin2 = await checkInBooking(booking2.reservation_id, CairoDay2);
    expect(cin2.status).toBe('checked_in');
  });

  test('money fields (total_amount, paid_cache, remaining) are unchanged after early check-out', async () => {
    const guestId = await createGuest('MONEY00001');
    const room = await createRoom();

    const booking = await createBooking({
      guest_id: guestId,
      room_id: String(room._id),
      check_in: day1,
      check_out: day4,
    });
    await recordPayment(booking.reservation_id, 4500);
    await checkInBooking(booking.reservation_id, CairoDay1);

    const beforeDoc = await Reservation.findById(booking.reservation_id).lean();
    const beforeGet = await request(app)
      .get(`/api/v1/reservations/${booking.reservation_id}`)
      .set(auth())
      .set('x-test-time', CairoDay2);
    expect(beforeGet.status).toBe(200);

    const coutRes = await request(app)
      .post(`/api/v1/reservations/${booking.reservation_id}/check-out`)
      .set(auth())
      .set('Idempotency-Key', uid())
      .set('x-test-time', CairoDay2);
    expect(coutRes.status).toBe(200);

    const afterDoc = await Reservation.findById(booking.reservation_id).lean();
    expect(afterDoc.total_amount).toBe(beforeDoc.total_amount);
    expect(afterDoc.paid_cache).toBe(beforeDoc.paid_cache);
    expect(coutRes.body.total_amount).toBe(beforeGet.body.total_amount);
    expect(coutRes.body.paid_amount).toBe(beforeGet.body.paid_amount);
    expect(coutRes.body.remaining_amount).toBe(beforeGet.body.remaining_amount);
  });

  test('transaction rollback restores RoomNight rows if CleaningTask.create throws', async () => {
    const guestId = await createGuest('ROLLBACK01');
    const room = await createRoom();

    const booking = await createBooking({
      guest_id: guestId,
      room_id: String(room._id),
      check_in: day1,
      check_out: day4,
    });
    await recordPayment(booking.reservation_id, 4500);
    await checkInBooking(booking.reservation_id, CairoDay1);

    const spy = jest.spyOn(CleaningTask, 'create').mockRejectedValueOnce(new Error('Simulated CleaningTask failure'));
    try {
      const coutRes = await request(app)
        .post(`/api/v1/reservations/${booking.reservation_id}/check-out`)
        .set(auth())
        .set('Idempotency-Key', uid())
        .set('x-test-time', CairoDay2);
      expect(coutRes.status).toBe(500);
    } finally {
      spy.mockRestore();
    }

    const resDoc = await Reservation.findById(booking.reservation_id).lean();
    const roomDoc = await Room.findById(room._id).lean();
    const nights = await RoomNight.find({ reservation_id: booking.reservation_id }).sort({ day: 1 }).lean();

    expect(resDoc.status).toBe('checked_in');
    expect(roomDoc.status).toBe('occupied');
    expect(nights.map((n) => n.day)).toEqual(['2026-10-15', '2026-10-16', '2026-10-17']);
  });

  test('normal check-out on the last night works and BALANCE_DUE still blocks unpaid check-out', async () => {
    const guest1 = await createGuest('LASTNIGHT1');
    const room1 = await createRoom({ room_number: '202' });
    const booking1 = await createBooking({
      guest_id: guest1,
      room_id: String(room1._id),
      check_in: day1,
      check_out: day4,
    });
    await recordPayment(booking1.reservation_id, 4500);
    await checkInBooking(booking1.reservation_id, CairoDay1);

    const coutOk = await request(app)
      .post(`/api/v1/reservations/${booking1.reservation_id}/check-out`)
      .set(auth())
      .set('Idempotency-Key', uid())
      .set('x-test-time', CairoDay4Morning);
    expect(coutOk.status).toBe(200);
    expect(coutOk.body.status).toBe('checked_out');

    // Unpaid / partially paid reservation -> 409 BALANCE_DUE
    const guest2 = await createGuest('BALANCEDUE');
    const room2 = await createRoom({ room_number: '203' });
    const booking2 = await createBooking({
      guest_id: guest2,
      room_id: String(room2._id),
      check_in: day1,
      check_out: day4,
    });
    await recordPayment(booking2.reservation_id, 1000);
    await checkInBooking(booking2.reservation_id, CairoDay1);

    const coutBlocked = await request(app)
      .post(`/api/v1/reservations/${booking2.reservation_id}/check-out`)
      .set(auth())
      .set('Idempotency-Key', uid())
      .set('x-test-time', CairoDay4Morning);
    expect(coutBlocked.status).toBe(409);
    expect(coutBlocked.body.error.code).toBe('BALANCE_DUE');

    const nights2 = await RoomNight.find({ reservation_id: booking2.reservation_id }).lean();
    expect(nights2.length).toBe(3);
  });
});
