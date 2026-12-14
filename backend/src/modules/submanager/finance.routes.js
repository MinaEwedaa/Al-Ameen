const router = require('express').Router();
const { Payment } = require('../../db/models');

const mutationsRetired = (res) => res.status(405).json({
  error: {
    code: 'SUBMANAGER_FINANCE_READ_ONLY',
    message: 'Sub-manager finance is read-only until audited mutation workflows are implemented.',
  },
});

// GET /sub-manager/finance - Get payments and expenses
router.get('/', async (req, res, next) => {
  try {
    // Get recent payments
    const payments = await Payment.find({})
      .sort({ created_at: -1 })
      .limit(100)
      .populate('reservation_id')
      .populate('staff_id')
      .lean();

    res.json({
      payments: payments.map(p => ({
        id: String(p._id),
        room: p.reservation_id?.room_id ? String(p.reservation_id.room_id) : 'N/A',
        guest: 'Guest', // TODO: populate guest name
        amount: p.amount / 100, // Convert from piastres
        method: p.method,
        date: p.created_at.toISOString().split('T')[0],
        time: p.created_at.toTimeString().split(' ')[0],
        status: p.status || 'completed',
        reference: p.reference || '',
        employee: p.staff_id?.name || 'Unknown',
        notes: p.notes || ''
      })),
      expenses: []
    });
  } catch (err) {
    next(err);
  }
});

// These were previously no-op/placeholder mutations. Keep the surface read-only
// rather than acknowledging a change that was never persisted or audited.
router.patch('/payments/:id', (req, res) => mutationsRetired(res));
router.patch('/expenses/:id', (req, res) => mutationsRetired(res));

module.exports = router;
