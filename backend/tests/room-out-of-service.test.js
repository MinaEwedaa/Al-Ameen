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
  MaintenanceIssue,
  RoomStatusHistory,
  AuditLog,
} = require('../src/db/models');
const { recomputeRoomStatus } = require('../src/modules/rooms/room.status');
const { ZONE } = require('../src/utils/time');
const { toPiastres } = require('../src/utils/money');

describe('Out-of-service rooms (under_renovation, storage) and room capacity', () => {
  const password = 'Password123';
  const today = '2026-10-15';
  const Cairo13 = DateTime.fromISO(`${today}T13:00:00`, { zone: ZONE }).toISO();

  const CHECK_IN = '2026-10-15T12:00:00+03:00';
  const CHECK_OUT = '2026-10-17T12:00:00+03:00'; // 2 nights x 1500 = 3000 EGP

  const uid = () => crypto.randomUUID();
  let token;
  const auth = () => ({ Authorization: `Bearer ${token}` });

  const createRoom = (overrides = {}) =>
    Room.create({
      room_number: '301',
      room_type: 'Normal',
      capacity: 3,
      floor: 3,
      price_per_night: toPiastres(1500),
      half_day_price: toPiastres(500),
      status: 'available',
      ...overrides,
    });

  const createStorage = (room_number = '102') =>
    createRoom({
      room_number,
      room_type: null,
      capacity: null,
      price_per_night: 0,
      half_day_price: 0,
      status: 'storage',
    });

  const createRenovation = (room_number = '108') =>
    createRoom({
      room_number,
      room_type: 'VIP',
      capacity: null,
      status: 'under_renovation',
    });

  const statusOf = async (room) => (await Room.findById(room._id)).status;

  const patchStatus = (room, status) =>
    request(app)
      .patch(`/api/v1/rooms/${room._id}/status`)
      .set(auth())
      .set('x-test-time', Cairo13)
      .send({ status });

  const newGuest = () => ({ name: 'Test Guest', phone: '01012345678', id_number: 'AB12345678' });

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
      MaintenanceIssue.deleteMany({}),
      RoomStatusHistory.deleteMany({}),
      AuditLog.collection.deleteMany({}),
    ]);

    await Staff.create({
      username: 'reception_oos',
      name: 'Receptionist OOS',
      password_hash: await argon2.hash(password),
      default_shift_type: 'morning',
      role: 'receptionist',
      active: true,
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('x-test-time', Cairo13)
      .send({ username: 'reception_oos', password });
    expect(loginRes.status).toBe(200);
    token = loginRes.body.access_token;
  });

  // ---------- status changes are locked ----------

  test.each(['under_renovation', 'storage'])(
    'PATCH status on a %s room: every allowed request value returns 409 INVALID_STATUS_TRANSITION and the status is unchanged',
    async (oosStatus) => {
      const room = oosStatus === 'storage' ? await createStorage() : await createRenovation();
      for (const target of ['available', 'cleaning', 'maintenance']) {
        const res = await patchStatus(room, target);
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
        expect(await statusOf(room)).toBe(oosStatus);
      }
      expect(await RoomStatusHistory.countDocuments({ room_id: room._id })).toBe(0);
    }
  );

  test('the receptionist cannot SET under_renovation or storage on a normal room (400 from the validator)', async () => {
    const room = await createRoom();
    for (const target of ['under_renovation', 'storage']) {
      const res = await patchStatus(room, target);
      expect(res.status).toBe(400);
      expect(await statusOf(room)).toBe('available');
    }
  });

  // ---------- reading rooms ----------

  test('GET /rooms returns capacity, nullable room_type and the new statuses; ?status=storage filters', async () => {
    await createRoom({ room_number: '101', room_type: 'VIP', capacity: 3 });
    await createStorage('102');
    await createRenovation('108');

    const res = await request(app).get('/api/v1/rooms').set(auth()).set('x-test-time', Cairo13);
    expect(res.status).toBe(200);
    const byNumber = Object.fromEntries(res.body.data.map((r) => [r.room_number, r]));

    expect(byNumber['101']).toMatchObject({ room_type: 'VIP', capacity: 3, status: 'available' });
    expect(byNumber['102']).toMatchObject({ room_type: null, capacity: null, status: 'storage' });
    expect(byNumber['108']).toMatchObject({ room_type: 'VIP', capacity: null, status: 'under_renovation' });

    const filtered = await request(app)
      .get('/api/v1/rooms')
      .query({ status: 'storage' })
      .set(auth())
      .set('x-test-time', Cairo13);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.map((r) => r.room_number)).toEqual(['102']);
  });

  test('availability never returns out-of-service rooms', async () => {
    await createRoom({ room_number: '104' });
    await createStorage('102');
    await createRenovation('108');

    const res = await request(app)
      .get('/api/v1/rooms/availability')
      .query({ check_in: CHECK_IN, check_out: CHECK_OUT })
      .set(auth())
      .set('x-test-time', Cairo13);
    expect(res.status).toBe(200);
    const numbers = res.body.data.map((r) => r.room_number);
    expect(numbers).toContain('104');
    expect(numbers).not.toContain('102');
    expect(numbers).not.toContain('108');
  });

  // ---------- nobody can be put in these rooms ----------

  test.each(['under_renovation', 'storage'])(
    'POST /reservations on a %s room returns 409 and writes nothing',
    async (oosStatus) => {
      const room = oosStatus === 'storage' ? await createStorage() : await createRenovation();

      const guestRes = await request(app)
        .post('/api/v1/guests')
        .set(auth())
        .set('x-test-time', Cairo13)
        .send(newGuest());
      expect(guestRes.status).toBe(201);

      const res = await request(app)
        .post('/api/v1/reservations')
        .set(auth())
        .set('Idempotency-Key', uid())
        .set('x-test-time', Cairo13)
        .send({
          guest_id: guestRes.body.guest_id,
          room_id: String(room._id),
          check_in: CHECK_IN,
          check_out: CHECK_OUT,
        });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
      expect(await Reservation.countDocuments({})).toBe(0);
      expect(await RoomNight.countDocuments({})).toBe(0);
      expect(await statusOf(room)).toBe(oosStatus);
    }
  );

  test.each(['under_renovation', 'storage'])(
    'walk-in on a %s room returns 409 and creates NO guest, reservation, room night or payment',
    async (oosStatus) => {
      const room = oosStatus === 'storage' ? await createStorage() : await createRenovation();

      const res = await request(app)
        .post('/api/v1/reservations/walk-in')
        .set(auth())
        .set('Idempotency-Key', uid())
        .set('x-test-time', Cairo13)
        .send({
          new_guest: newGuest(),
          room_id: String(room._id),
          check_in: CHECK_IN,
          check_out: CHECK_OUT,
          payment: { amount: 3000, payment_method: 'cash' },
        });
      expect(res.status).toBe(409);
      expect(await Guest.countDocuments({})).toBe(0);
      expect(await Reservation.countDocuments({})).toBe(0);
      expect(await RoomNight.countDocuments({})).toBe(0);
      expect(await Payment.countDocuments({})).toBe(0);
      expect(await statusOf(room)).toBe(oosStatus);
    }
  );

  // ---------- cleaning and maintenance ----------

  test.each(['under_renovation', 'storage'])(
    'cleaning task and maintenance issue on a %s room return 409 and the room is unchanged',
    async (oosStatus) => {
      const room = oosStatus === 'storage' ? await createStorage() : await createRenovation();

      const cleaning = await request(app)
        .post('/api/v1/cleaning-tasks')
        .set(auth())
        .set('x-test-time', Cairo13)
        .send({ room_id: String(room._id), priority: 'medium' });
      expect(cleaning.status).toBe(409);
      expect(cleaning.body.error.code).toBe('INVALID_STATUS_TRANSITION');

      const issue = await request(app)
        .post('/api/v1/maintenance-issues')
        .set(auth())
        .set('x-test-time', Cairo13)
        .send({ room_id: String(room._id), problem: 'AC leak', priority: 'high' });
      expect(issue.status).toBe(409);
      expect(issue.body.error.code).toBe('INVALID_STATUS_TRANSITION');

      expect(await CleaningTask.countDocuments({ room_id: room._id })).toBe(0);
      expect(await MaintenanceIssue.countDocuments({ room_id: room._id })).toBe(0);
      expect(await statusOf(room)).toBe(oosStatus);
    }
  );

  test('cleaning task and maintenance issue on a normal room still work as before', async () => {
    const roomA = await createRoom({ room_number: '104' });
    const roomB = await createRoom({ room_number: '105', capacity: 2 });

    const cleaning = await request(app)
      .post('/api/v1/cleaning-tasks')
      .set(auth())
      .set('x-test-time', Cairo13)
      .send({ room_id: String(roomA._id), priority: 'medium' });
    expect(cleaning.status).toBe(201);
    expect(await statusOf(roomA)).toBe('cleaning');

    const issue = await request(app)
      .post('/api/v1/maintenance-issues')
      .set(auth())
      .set('x-test-time', Cairo13)
      .send({ room_id: String(roomB._id), problem: 'AC leak', priority: 'high' });
    expect(issue.status).toBe(201);
    expect(await statusOf(roomB)).toBe('maintenance');
  });

  // ---------- automatic status recompute ----------

  test.each(['under_renovation', 'storage'])(
    'recomputeRoomStatus never changes a %s room (returns null, writes nothing)',
    async (oosStatus) => {
      const room = oosStatus === 'storage' ? await createStorage() : await createRenovation();
      const result = await recomputeRoomStatus({ roomId: room._id, now: new Date() });
      expect(result).toBeNull();
      expect(await statusOf(room)).toBe(oosStatus);
      expect(await RoomStatusHistory.countDocuments({ room_id: room._id })).toBe(0);
    }
  );

  // ---------- dashboard ----------

  test('GET /dashboard rooms_by_status counts the two new statuses', async () => {
    await createRoom({ room_number: '104' });
    await createStorage('102');
    await createStorage('103');
    await createRenovation('108');

    const res = await request(app).get('/api/v1/dashboard').set(auth()).set('x-test-time', Cairo13);
    expect(res.status).toBe(200);
    expect(res.body.total_rooms).toBe(4);
    expect(res.body.rooms_by_status).toMatchObject({
      available: 1,
      storage: 2,
      under_renovation: 1,
    });
  });
});