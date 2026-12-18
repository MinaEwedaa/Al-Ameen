const request = require('supertest');
const argon2 = require('argon2');
const { DateTime } = require('luxon');
const app = require('../src/app');
const { Staff, Shift, Attendance, Room, Guest, Reservation, GuestSurvey, AuditLog } = require('../src/db/models');
const { ZONE, noonCairo } = require('../src/utils/time');
const { toPiastres } = require('../src/utils/money');

describe('Guest Surveys - Departing Stays Eligibility', () => {
  const password = 'Password123';
  const today = '2026-10-15';
  const yesterday = '2026-10-14';
  const inTwoDays = '2026-10-17';
  const NOW = DateTime.fromISO(`${today}T13:00:00`, { zone: ZONE }).toISO();

  let passwordHash;
  let token;
  let staff;
  let todayShift;

  const auth = () => ({ Authorization: `Bearer ${token}` });

  const ratingsPayload = {
    cleanliness: 5,
    staff: 4,
    speed: 4,
    room_quality: 4,
    check_in: 4,
    check_out: 4,
    stay_again: 5,
    recommend: 5,
  };

  let seq = 0;
  const makeRoomAndGuest = async (roomNumber) => {
    seq += 1;
    const room = await Room.create({
      room_number: roomNumber,
      room_type: 'double',
      floor: 3,
      price_per_night: toPiastres(1000),
      half_day_price: toPiastres(400),
    });
    const guest = await Guest.create({
      name: `Guest ${seq}`,
      name_search: `guest ${seq}`,
      phone: `+20100000000${seq}`,
      id_number_enc: `enc-${seq}`,
      id_number_hash: `hash-${seq}`,
      id_number_last4: String(1000 + seq),
    });
    return { room, guest };
  };

  const makeStay = async ({ room, guest, checkInDay = yesterday, checkOutDay = today, status = 'checked_in', checkOutShiftId = null }) =>
    Reservation.create({
      guest_id: guest._id,
      room_id: room._id,
      check_in_at: noonCairo(checkInDay),
      check_out_at: noonCairo(checkOutDay),
      nights: 1,
      status,
      check_out_shift_id: checkOutShiftId,
      price_per_night_snapshot: room.price_per_night,
      half_day_price_snapshot: room.half_day_price,
      total_amount: room.price_per_night,
    });

  beforeAll(async () => {
    passwordHash = await argon2.hash(password);
  });

  beforeEach(async () => {
    seq = 0;
    await Promise.all([
      Staff.deleteMany({}),
      Shift.deleteMany({}),
      Attendance.deleteMany({}),
      Room.deleteMany({}),
      Guest.deleteMany({}),
      Reservation.deleteMany({}),
      GuestSurvey.deleteMany({}),
      AuditLog.collection.deleteMany({}),
    ]);

    staff = await Staff.create({
      username: 'rec_survey_dep',
      name: 'Rec Survey Dep',
      password_hash: passwordHash,
      default_shift_type: 'morning',
      role: 'receptionist',
      active: true,
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('x-test-time', NOW)
      .send({ username: 'rec_survey_dep', password });

    expect(loginRes.status).toBe(200);
    token = loginRes.body.access_token;
    todayShift = await Shift.findById(loginRes.body.shift.shift_id);
  });

  test('1. guest with expected departure today is listed', async () => {
    const { room, guest } = await makeRoomAndGuest('301');
    const stay = await makeStay({ room, guest, checkOutDay: today, status: 'checked_in' });

    const res = await request(app)
      .get('/api/v1/guest-surveys/departing-stays')
      .set(auth())
      .set('x-test-time', NOW);

    expect(res.status).toBe(200);
    expect(res.body.data.map((d) => d.reservation_id)).toEqual([String(stay._id)]);
  });

  test('2. guest checked out today with expected departure in 2 days is listed and createSurvey returns 201', async () => {
    const { room, guest } = await makeRoomAndGuest('302');
    const stay = await makeStay({
      room,
      guest,
      checkOutDay: inTwoDays,
      status: 'checked_out',
      checkOutShiftId: todayShift._id,
    });

    const listRes = await request(app)
      .get('/api/v1/guest-surveys/departing-stays')
      .set(auth())
      .set('x-test-time', NOW);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data.map((d) => d.reservation_id)).toEqual([String(stay._id)]);

    const createRes = await request(app)
      .post('/api/v1/guest-surveys')
      .set(auth())
      .set('x-test-time', NOW)
      .send({
        reservation_id: String(stay._id),
        ratings: ratingsPayload,
        had_problem: false,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.reservation_id).toBe(String(stay._id));
  });

  test('3. guest checked_out in a previous day shift with future expected date is NOT listed and createSurvey returns 404', async () => {
    const prevShift = await Shift.create({
      staff_id: staff._id,
      shift_date: yesterday,
      shift_type: 'morning',
      start_at: DateTime.fromISO(`${yesterday}T08:00:00`, { zone: ZONE }).toJSDate(),
      end_at: DateTime.fromISO(`${yesterday}T16:00:00`, { zone: ZONE }).toJSDate(),
      status: 'handed_over',
      handed_over_at: DateTime.fromISO(`${yesterday}T16:00:00`, { zone: ZONE }).toJSDate(),
    });

    const { room, guest } = await makeRoomAndGuest('303');
    const stay = await makeStay({
      room,
      guest,
      checkOutDay: inTwoDays,
      status: 'checked_out',
      checkOutShiftId: prevShift._id,
    });

    const listRes = await request(app)
      .get('/api/v1/guest-surveys/departing-stays')
      .set(auth())
      .set('x-test-time', NOW);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toEqual([]);

    const createRes = await request(app)
      .post('/api/v1/guest-surveys')
      .set(auth())
      .set('x-test-time', NOW)
      .send({
        reservation_id: String(stay._id),
        ratings: ratingsPayload,
        had_problem: false,
      });

    expect(createRes.status).toBe(404);
  });

  test('4. guest still checked_in with expected departure in 2 days is NOT listed', async () => {
    const { room, guest } = await makeRoomAndGuest('304');
    await makeStay({
      room,
      guest,
      checkOutDay: inTwoDays,
      status: 'checked_in',
    });

    const res = await request(app)
      .get('/api/v1/guest-surveys/departing-stays')
      .set(auth())
      .set('x-test-time', NOW);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  test('5. a stay that already has a survey is not listed', async () => {
    const { room, guest } = await makeRoomAndGuest('305');
    const stay = await makeStay({
      room,
      guest,
      checkOutDay: inTwoDays,
      status: 'checked_out',
      checkOutShiftId: todayShift._id,
    });

    const createRes = await request(app)
      .post('/api/v1/guest-surveys')
      .set(auth())
      .set('x-test-time', NOW)
      .send({
        reservation_id: String(stay._id),
        ratings: ratingsPayload,
        had_problem: false,
      });
    expect(createRes.status).toBe(201);

    const listRes = await request(app)
      .get('/api/v1/guest-surveys/departing-stays')
      .set(auth())
      .set('x-test-time', NOW);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toEqual([]);
  });

  test('6. guest checked_out in a night shift dated YESTERDAY with future expected date is listed and createSurvey returns 201', async () => {
    const yesterdayNightShift = await Shift.create({
      staff_id: staff._id,
      shift_date: yesterday,
      shift_type: 'night',
      start_at: DateTime.fromISO(`${yesterday}T23:00:00`, { zone: ZONE }).toJSDate(),
      end_at: DateTime.fromISO(`${today}T07:00:00`, { zone: ZONE }).toJSDate(),
      status: 'handed_over',
      handed_over_at: DateTime.fromISO(`${today}T07:00:00`, { zone: ZONE }).toJSDate(),
    });

    const { room, guest } = await makeRoomAndGuest('306');
    const stay = await makeStay({
      room,
      guest,
      checkOutDay: inTwoDays,
      status: 'checked_out',
      checkOutShiftId: yesterdayNightShift._id,
    });

    const listRes = await request(app)
      .get('/api/v1/guest-surveys/departing-stays')
      .set(auth())
      .set('x-test-time', NOW);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data.map((d) => d.reservation_id)).toEqual([String(stay._id)]);

    const createRes = await request(app)
      .post('/api/v1/guest-surveys')
      .set(auth())
      .set('x-test-time', NOW)
      .send({
        reservation_id: String(stay._id),
        ratings: ratingsPayload,
        had_problem: false,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.reservation_id).toBe(String(stay._id));
  });

  test('7. guest checked_out in a morning shift dated YESTERDAY with future expected date is NOT listed and createSurvey returns 404', async () => {
    const yesterdayMorningShift = await Shift.create({
      staff_id: staff._id,
      shift_date: yesterday,
      shift_type: 'morning',
      start_at: DateTime.fromISO(`${yesterday}T08:00:00`, { zone: ZONE }).toJSDate(),
      end_at: DateTime.fromISO(`${yesterday}T16:00:00`, { zone: ZONE }).toJSDate(),
      status: 'handed_over',
      handed_over_at: DateTime.fromISO(`${yesterday}T16:00:00`, { zone: ZONE }).toJSDate(),
    });

    const { room, guest } = await makeRoomAndGuest('307');
    const stay = await makeStay({
      room,
      guest,
      checkOutDay: inTwoDays,
      status: 'checked_out',
      checkOutShiftId: yesterdayMorningShift._id,
    });

    const listRes = await request(app)
      .get('/api/v1/guest-surveys/departing-stays')
      .set(auth())
      .set('x-test-time', NOW);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toEqual([]);

    const createRes = await request(app)
      .post('/api/v1/guest-surveys')
      .set(auth())
      .set('x-test-time', NOW)
      .send({
        reservation_id: String(stay._id),
        ratings: ratingsPayload,
        had_problem: false,
      });

    expect(createRes.status).toBe(404);
  });

  test('8. guest checked_out in a night shift dated TWO DAYS AGO is NOT listed and createSurvey returns 404', async () => {
    const twoDaysAgo = DateTime.fromISO(today, { zone: ZONE }).minus({ days: 2 }).toFormat('yyyy-MM-dd');
    const twoDaysAgoNightShift = await Shift.create({
      staff_id: staff._id,
      shift_date: twoDaysAgo,
      shift_type: 'night',
      start_at: DateTime.fromISO(`${twoDaysAgo}T23:00:00`, { zone: ZONE }).toJSDate(),
      end_at: DateTime.fromISO(`${yesterday}T07:00:00`, { zone: ZONE }).toJSDate(),
      status: 'handed_over',
      handed_over_at: DateTime.fromISO(`${yesterday}T07:00:00`, { zone: ZONE }).toJSDate(),
    });

    const { room, guest } = await makeRoomAndGuest('308');
    const stay = await makeStay({
      room,
      guest,
      checkOutDay: inTwoDays,
      status: 'checked_out',
      checkOutShiftId: twoDaysAgoNightShift._id,
    });

    const listRes = await request(app)
      .get('/api/v1/guest-surveys/departing-stays')
      .set(auth())
      .set('x-test-time', NOW);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toEqual([]);

    const createRes = await request(app)
      .post('/api/v1/guest-surveys')
      .set(auth())
      .set('x-test-time', NOW)
      .send({
        reservation_id: String(stay._id),
        ratings: ratingsPayload,
        had_problem: false,
      });

    expect(createRes.status).toBe(404);
  });
});
