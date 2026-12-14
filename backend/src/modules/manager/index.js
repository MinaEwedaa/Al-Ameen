const router = require('express').Router();
const { authenticate } = require('../../middleware/auth');
const requireRole = require('../../middleware/requireRole');

// Sub-managers have their own deliberately limited router under /sub-manager.
// Navigation visibility is not authorization: this boundary must be enforced
// for direct API calls too.
router.use(authenticate, requireRole('manager', 'admin'));

router.use('/password-reset-requests', require('./passwords/password.routes'));
router.use('/notifications', require('./notifications/notifications.routes'));
router.use('/staff', require('./staff/staff.routes'));
router.use('/shifts', require('./shifts/shifts.routes'));
router.use('/rooms', require('./rooms/rooms.routes'));
router.use('/room-types', require('./roomTypes/roomTypes.routes'));
router.use('/housekeeping-tasks', require('./housekeeping/housekeeping.routes'));
router.use('/dashboard', require('./dashboard/dashboard.routes'));
router.use('/activities', require('./activities/activities.routes'));
router.use('/leave-requests', require('./leaves/leave.routes'));
router.use('/approvals', require('./approvals/approvals.routes'));
router.use('/shift-reports', require('./shiftReports/shiftReports.routes'));
router.use('/daily-closings', require('./finance/dailyClosings.routes'));
router.use('/payments', require('./finance/payments.routes'));
router.use('/hotel-settings', require('./settings/hotelSettings.routes'));
router.use('/shift-settings', require('./settings/shiftSettings.routes'));
router.use('/search', require('./search/search.routes'));
router.use('/maintenance-issues', require('./maintenance/maintenance.routes'));
router.use('/reports', require('./reports/reports.routes'));
router.use('/expenses', require('./finance/expenses.routes'));
router.use('/finance', require('./finance/hourlyRevenue.routes'));
router.use('/ai', require('./ai/ai.routes'));

module.exports = router;
