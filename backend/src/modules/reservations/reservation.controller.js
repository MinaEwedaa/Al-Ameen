const reservationService = require('./reservation.service');
const { cancelReservation } = require('./reservation.cancel');
const { getNow } = require('../../utils/clock');

async function createReservation(req, res, next) {
  try {
    const { guest_id, room_id, check_in, check_out } = req.body; // الحقول المسموحة بالاسم بس
    const result = await reservationService.createReservation({
      guest_id,
      room_id,
      check_in,
      check_out,
      staff: req.auth.staff,
      ip: req.ip,
      now: getNow(req),
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

async function createWalkInReservation(req, res, next) {
  try {
    const { guest_id, new_guest, room_id, check_in, check_out, early_arrival, payment } = req.body;
    const result = await reservationService.createWalkInReservation({
      guest_id,
      new_guest,
      room_id,
      check_in,
      check_out,
      early_arrival,
      payment,
      staff: req.auth.staff,
      shift: req.shift,
      ip: req.ip,
      now: getNow(req),
      idempotencyKey: req.get('Idempotency-Key'),
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

async function listReservations(req, res, next) {
  try {
    const { status, room_id, guest_id, check_in_from, check_in_to, page, limit } = req.query;
    const result = await reservationService.listReservations({
      status,
      room_id,
      guest_id,
      check_in_from,
      check_in_to,
      page,
      limit,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function getReservation(req, res, next) {
  try {
    const { reservation_id } = req.params;
    const result = await reservationService.getReservation({
      reservation_id,
      now: getNow(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function checkIn(req, res, next) {
  try {
    const { reservation_id } = req.params;
    const early_arrival = req.body?.early_arrival;
    const result = await reservationService.checkIn({
      reservation_id,
      early_arrival,
      staff: req.auth.staff,
      shift: req.shift,
      ip: req.ip,
      now: getNow(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function extendStay(req, res, next) {
  try {
    const { reservation_id } = req.params;
    const result = await reservationService.extendStay({
      reservation_id,
      staff: req.auth.staff,
      shift: req.shift,
      ip: req.ip,
      now: getNow(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function checkOut(req, res, next) {
  try {
    const { reservation_id } = req.params;
    const result = await reservationService.checkOut({
      reservation_id,
      staff: req.auth.staff,
      shift: req.shift,
      ip: req.ip,
      now: getNow(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}
async function cancel(req, res, next) {
  try {
    const out = await cancelReservation({
      reservation_id: req.params.reservation_id,
      reason: req.body?.reason,
      staff: req.auth.staff,
      shift: req.shift,
      ip: req.ip,
    });
    res.status(out.status).json(out.body);
  } catch (err) {
    next(err);
  }
}
module.exports = {
  createReservation,
  listReservations,
  getReservation,
  checkIn,
  extendStay,
  checkOut,
  cancel,
  createWalkInReservation,
};