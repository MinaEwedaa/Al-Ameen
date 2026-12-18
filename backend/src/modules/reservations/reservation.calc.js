// الدالة الوحيدة اللي بتحسب إجمالي الحجز. كل المبالغ بالقروش (Piastres).
// محدش تاني يحسب الإجمالي في أي مكان تاني.
const computeTotal = (r) => {
  const base = r.nights * r.price_per_night_snapshot;
  const extensions = (r.half_day_extensions || 0) * r.half_day_price_snapshot;

  // Old reservations (no early_fee_type): exact old formula
  if (r.early_fee_type === null || r.early_fee_type === undefined) {
    return base + ((r.half_day_extensions || 0) + (r.early_arrival ? 1 : 0)) * r.half_day_price_snapshot;
  }

  let early = 0;
  if (r.early_fee_type === 'full') early = r.price_per_night_snapshot;
  else if (r.early_fee_type === 'half') early = r.half_day_price_snapshot;
  return base + extensions + early;
};

module.exports = { computeTotal };