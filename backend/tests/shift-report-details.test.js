const {
  Staff,
  Shift,
  Room,
  Guest,
  Reservation,
  Payment,
  Expense,
} = require('../src/db/models');
const { buildSummary, formatShift } = require('../src/modules/shifts/shift.service');
const { buildReportDetails } = require('../src/modules/shifts/shiftReport.details');
const { generateShiftReportPdf } = require('../src/utils/pdf');
const { toPiastres } = require('../src/utils/money');
const { noonCairo } = require('../src/utils/time');

describe('Shift Report Details: revenue, debts and net', () => {
  let staff;
  let s1;
  let s2;
  let room;
  let guest;

  // paidEgp = what the reservation has already paid (stored in paid_cache, piastres)
  const makeRes = (checkInShiftId, idx, paidEgp = 0, status) =>
    Reservation.create({
      guest_id: guest._id,
      room_id: room._id,
      check_in_at: noonCairo('2026-10-14'),
      check_out_at: noonCairo('2026-10-16'),
      nights: 2,
      status: status || (checkInShiftId ? 'checked_in' : 'confirmed'),
      price_per_night_snapshot: toPiastres(1000),
      half_day_price_snapshot: toPiastres(400),
      total_amount: toPiastres(2000 + idx),
      paid_cache: toPiastres(paidEgp),
      check_in_shift_id: checkInShiftId,
    });

  beforeEach(async () => {
    await Promise.all([
      Staff.deleteMany({}),
      Shift.deleteMany({}),
      Room.deleteMany({}),
      Guest.deleteMany({}),
      Reservation.deleteMany({}),
      Payment.collection.deleteMany({}),
      Expense.collection.deleteMany({}),
    ]);

    staff = await Staff.create({
      username: 'rec_pdf',
      name: 'Rec PDF',
      password_hash: 'hash',
      default_shift_type: 'evening',
      role: 'receptionist',
      active: true,
    });

    s1 = await Shift.create({
      staff_id: staff._id,
      shift_date: '2026-10-15',
      shift_type: 'morning',
      start_at: new Date('2026-10-15T05:00:00Z'),
      end_at: new Date('2026-10-15T14:00:00Z'),
      status: 'handed_over',
    });

    s2 = await Shift.create({
      staff_id: staff._id,
      shift_date: '2026-10-15',
      shift_type: 'evening',
      start_at: new Date('2026-10-15T14:00:00Z'),
      end_at: new Date('2026-10-15T21:00:00Z'),
      status: 'handed_over',
      handed_over_at: new Date('2026-10-15T21:00:00Z'),
    });

    room = await Room.create({
      room_number: '201',
      room_type: 'double',
      floor: 2,
      price_per_night: toPiastres(1000),
      half_day_price: toPiastres(400),
    });

    guest = await Guest.create({
      name: 'Nadia Hassan',
      name_search: 'nadia hassan',
      phone: '+201000000010',
      id_number_enc: 'enc',
      id_number_hash: 'hash-pdf-1',
      id_number_last4: '0010',
    });
  });

  test('revenue = all S2 payments (= summary.payments), debts from checked_in, net = revenue - expenses, renders PDF', async () => {
    // checked_in reservations (remaining = total - paid):
    //   r1 (S2):  2001 - 1400 = 601
    //   r2 (S1):  2002 - 1300 = 702   (earlier-shift stay, still counted in debts)
    //   r3 (S1):  2003 -  200 = 1803  (earlier-shift stay)
    //   r4 (S2):  2004 -  700 = 1304
    //   total debts = 4410
    const r1 = await makeRes(s2._id, 1, 1400);
    const r2 = await makeRes(s1._id, 2, 1300);
    const r3 = await makeRes(s1._id, 3, 200);
    const r4 = await makeRes(s2._id, 4, 700);
    // must NOT count in debts: confirmed (not checked in) and checked_out
    await makeRes(null, 50, 0);
    await makeRes(s1._id, 60, 2060, 'checked_out');

    const t = (min) => new Date(new Date('2026-10-15T15:00:00Z').getTime() + min * 60000);

    const p1 = await Payment.create({
      reservation_id: r1._id,
      staff_id: staff._id,
      shift_id: s2._id,
      amount: toPiastres(1000),
      payment_method: 'cash',
      payment_datetime: t(1),
      payment_verified: true,
    });
    await Payment.create({
      reservation_id: r1._id,
      staff_id: staff._id,
      shift_id: s2._id,
      amount: toPiastres(500),
      payment_method: 'instapay',
      payment_datetime: t(2),
      payment_verified: true,
    });
    await Payment.create({
      reservation_id: r1._id,
      staff_id: staff._id,
      shift_id: s2._id,
      amount: toPiastres(-100),
      payment_method: 'cash',
      payment_datetime: t(3),
      payment_verified: true,
      reversal_of_payment_id: p1._id,
    });
    // S2 payment on an S1 stay (r2): now counted as revenue too
    await Payment.create({
      reservation_id: r2._id,
      staff_id: staff._id,
      shift_id: s2._id,
      amount: toPiastres(300),
      payment_method: 'cash',
      payment_datetime: t(4),
      payment_verified: true,
    });
    // S1 payment on R2 (must NOT count in S2)
    await Payment.create({
      reservation_id: r2._id,
      staff_id: staff._id,
      shift_id: s1._id,
      amount: toPiastres(1000),
      payment_method: 'cash',
      payment_datetime: new Date('2026-10-15T10:00:00Z'),
      payment_verified: true,
    });
    // S2 payment on an S1 stay (r3): now counted as revenue too
    await Payment.create({
      reservation_id: r3._id,
      staff_id: staff._id,
      shift_id: s2._id,
      amount: toPiastres(200),
      payment_method: 'vodafone_cash',
      payment_datetime: t(5),
      payment_verified: true,
    });
    await Payment.create({
      reservation_id: r4._id,
      staff_id: staff._id,
      shift_id: s2._id,
      amount: toPiastres(700),
      payment_method: 'vodafone_cash',
      payment_datetime: t(6),
      payment_verified: false,
    });

    await Expense.create({
      staff_id: staff._id,
      shift_id: s2._id,
      category: 'electricity',
      amount: toPiastres(150),
      expense_datetime: t(10),
    });
    await Expense.create({
      staff_id: staff._id,
      shift_id: s2._id,
      category: 'water',
      amount: toPiastres(50),
      expense_datetime: t(11),
    });
    // S1 expense (must NOT count in S2)
    await Expense.create({
      staff_id: staff._id,
      shift_id: s1._id,
      category: 'other',
      amount: toPiastres(400),
      expense_datetime: new Date('2026-10-15T10:00:00Z'),
    });

    const summary = await buildSummary(s2);
    expect(summary.payments).toEqual({
      total: 2600,
      cash: 1200,
      instapay: 500,
      vodafone_cash: 900,
    });

    const details = await buildReportDetails(s2, summary);

    // revenue = ALL payments of the shift = the card total
    expect(details.revenue).toEqual({
      cash: 1200,
      instapay: 500,
      vodafone_cash: 900,
      total: 2600,
    });
    expect(details.revenue.total).toBe(summary.payments.total);

    expect(details.expenses_total).toBe(200);
    expect(details.net).toBe(details.revenue.total - details.expenses_total);
    expect(details.net).toBe(2400);

    // debts = remaining of ALL checked_in reservations (incl. earlier-shift stays)
    expect(details.debts_total).toBe(4410);

    // the old collections concept is gone
    expect(details.collections_total).toBeUndefined();
    expect(details.payments.map((p) => p.amount)).toEqual([1000, 500, -100, 300, 200, 700]);
    details.payments.forEach((p) => expect(p.kind).toBeUndefined());

    const { pdfBuffer, sha256 } = await generateShiftReportPdf({
      ...summary,
      shift: formatShift(s2),
      staff,
      details,
    });
    expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
    expect(pdfBuffer.subarray(0, 4).toString()).toBe('%PDF');
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  test('payment on reservation with null check_in_shift_id is counted in revenue without throwing', async () => {
    const rNull = await makeRes(null, 99);
    await Payment.create({
      reservation_id: rNull._id,
      staff_id: staff._id,
      shift_id: s2._id,
      amount: toPiastres(450),
      payment_method: 'cash',
      payment_datetime: new Date('2026-10-15T15:30:00Z'),
      payment_verified: true,
    });

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const summary = await buildSummary(s2);
    const details = await buildReportDetails(s2, summary);
    warnSpy.mockRestore();

    expect(details.revenue.total).toBe(450);
    expect(details.revenue.total).toBe(summary.payments.total);
    expect(details.net).toBe(450);
    expect(details.debts_total).toBe(0); // the reservation is 'confirmed', not 'checked_in'
    expect(details.collections_total).toBeUndefined();
    expect(details.payments[0].kind).toBeUndefined();
  });
});