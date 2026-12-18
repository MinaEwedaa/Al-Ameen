/**
 * Extra details for the shift handover PDF only.
 *
 * Money rules (PO decision):
 * - revenue = ALL payments recorded in this shift (same total as the handover summary card)
 * - debts = what the guests still owe: sum of (total_amount - paid_cache) of all checked-in stays
 *   at the moment of handover (piastres)
 * - net = revenue - expenses
 *
 * Filters use mongoose.trusted() because the app turns on sanitizeFilter (like reservation.service).
 */
const mongoose = require('mongoose');
const { DateTime } = require('luxon');
const { Room, Guest, Reservation, Payment, Expense } = require('../../db/models');
const { ZONE } = require('../../utils/time');
const { toEGP, toPiastres } = require('../../utils/money');

const clock = (date) => (date ? DateTime.fromJSDate(new Date(date)).setZone(ZONE).toFormat('HH:mm') : '');

async function buildReportDetails(shift, summary) {
  const [payments, expenses, checkedInStays] = await Promise.all([
    Payment.find({ shift_id: shift._id }).sort({ payment_datetime: 1 }).lean(),
    Expense.find({ shift_id: shift._id }).sort({ expense_datetime: 1 }).lean(),
    Reservation.find({ status: 'checked_in' }).select('total_amount paid_cache').lean(),
  ]);

  // Payment -> reservation -> room number and guest name
  const reservations = await Reservation.find({ _id: mongoose.trusted({ $in: payments.map((p) => p.reservation_id) }) })
    .select('room_id guest_id')
    .lean();
  const reservationById = new Map(reservations.map((r) => [String(r._id), r]));
  const [rooms, guests] = await Promise.all([
    Room.find({ _id: mongoose.trusted({ $in: reservations.map((r) => r.room_id) }) }).select('room_number').lean(),
    Guest.find({ _id: mongoose.trusted({ $in: reservations.map((r) => r.guest_id) }) }).select('name').lean(),
  ]);
  const roomNumberById = new Map(rooms.map((room) => [String(room._id), room.room_number]));
  const guestNameById = new Map(guests.map((g) => [String(g._id), g.name]));

  const revenuePiastres = { cash: 0, instapay: 0, vodafone_cash: 0 };
  let revenueTotalPiastres = 0;

  const paymentRows = payments.map((payment) => {
    const reservation = reservationById.get(String(payment.reservation_id));

    if (Object.prototype.hasOwnProperty.call(revenuePiastres, payment.payment_method)) {
      revenuePiastres[payment.payment_method] += payment.amount;
    }
    revenueTotalPiastres += payment.amount;

    return {
      time: clock(payment.payment_datetime),
      room_number: reservation ? roomNumberById.get(String(reservation.room_id)) || '—' : '—',
      guest_name: reservation ? guestNameById.get(String(reservation.guest_id)) || '—' : '—',
      method: payment.payment_method,
      amount: toEGP(payment.amount),
      verified: Boolean(payment.payment_verified),
      is_reversal: Boolean(payment.reversal_of_payment_id),
    };
  });

  const expenseRows = expenses.map((expense) => ({
    time: clock(expense.expense_datetime),
    category: expense.category,
    amount: toEGP(expense.amount),
    notes: expense.notes || '',
  }));
  const expensesTotalPiastres = expenses.reduce((sum, e) => sum + e.amount, 0);
  const debtsTotalPiastres = checkedInStays.reduce((sum, r) => sum + (r.total_amount - (r.paid_cache || 0)), 0);
  const netPiastres = revenueTotalPiastres - expensesTotalPiastres;

  const summaryTotalPiastres = toPiastres(summary.payments?.total || 0);
  if (revenueTotalPiastres !== summaryTotalPiastres) {
    console.error('Shift report revenue total mismatch:', {
      revenuePiastres: revenueTotalPiastres,
      summaryPiastres: summaryTotalPiastres,
    });
  }

  return {
    payments: paymentRows,
    expenses: expenseRows,
    revenue: {
      cash: toEGP(revenuePiastres.cash),
      instapay: toEGP(revenuePiastres.instapay),
      vodafone_cash: toEGP(revenuePiastres.vodafone_cash),
      total: toEGP(revenueTotalPiastres),
    },
    debts_total: toEGP(debtsTotalPiastres),
    expenses_total: toEGP(expensesTotalPiastres),
    net: toEGP(netPiastres),
  };
}

module.exports = { buildReportDetails };