const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');
const path = require('path');
const mongoose = require('mongoose');
const OpenApiValidator = require('express-openapi-validator');
const env = require('./config/env');
const errorHandler = require('./middleware/errorHandler');
const { generalRateLimiter } = require('./middleware/rateLimit');
const { E } = require('./utils/errors');

const app = express();
app.set('trust proxy', 1);
app.set('query parser', 'simple');
app.disable('x-powered-by');

app.use(
  helmet({
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
  })
);

app.use(
  cors({
    origin: env.allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['Idempotent-Replayed', 'Retry-After'],
  })
);

app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(
  pinoHttp({
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      'req.body.password',
      'req.body.current_password',
      'req.body.new_password',
      'req.body.temporary_password',
      'req.body.national_id',
      '*.password',
      '*.current_password',
      '*.new_password',
      '*.temporary_password',
      '*.national_id',
    ],
    level: env.nodeEnv === 'test' ? 'silent' : 'info',
  })
);

const fs = require('fs');
const swaggerUi = require('swagger-ui-express');
const yaml = require('js-yaml');

const MANAGER_PREFIX = /^\/api\/v1\/manager(\/|$)/;
const SUBMANAGER_PREFIX = /^\/api\/v1\/sub-manager(\/|$)/;

app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api/v1/guest-surveys', require('./modules/guest-surveys/guestSurvey.routes'));
app.use('/api/v1/chatbot', require('./modules/chatbot/chatbot.routes'));

const apiSpecPath = path.resolve(__dirname, '../openapi/staff-management-api.yaml');
const managerApiSpecPath = path.resolve(__dirname, '../openapi/manager-api.yaml');

if (env.nodeEnv !== 'production') {
  const swaggerDocument = yaml.load(fs.readFileSync(apiSpecPath, 'utf8'));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}

// Receptionist validator (ignores manager endpoints)
app.use(
  OpenApiValidator.middleware({
    apiSpec: apiSpecPath,
    validateRequests: { removeAdditional: 'all' },
    validateResponses: env.nodeEnv !== 'production',
    validateSecurity: false,
      ignorePaths: (p) =>
      /^\/(health|docs|api\/v1\/test-|api\/v1\/leave-requests)/.test(p) ||
      MANAGER_PREFIX.test(p) ||
      SUBMANAGER_PREFIX.test(p) ||
      /^\/api\/v1\/(daily-closings|hotel-settings|shift-settings|shift-reports|room-types|staff|shifts\/overview|notifications)/.test(p),
  })
);

// Manager validator (only runs on /api/v1/manager endpoints)
app.use(
  '/api/v1/manager',
  OpenApiValidator.middleware({
    apiSpec: managerApiSpecPath,
    validateRequests: { removeAdditional: true },
    validateResponses: env.nodeEnv !== 'production',
    validateSecurity: false,
    ignorePaths: (p) => !/^\/api\/v1\/manager\/(password-reset-requests|notifications)/.test(p),
  })
);

// General rate limiter on all API endpoints
app.use('/api/v1', generalRateLimiter);

const managerAuth = [require('./middleware/auth').authenticate, require('./middleware/requireRole')('manager', 'admin')];

// Module routes
app.use('/api/v1/auth', require('./modules/auth/auth.routes'));
app.get('/api/v1/shifts/overview', managerAuth, require('./modules/manager/shifts/shifts.controller').overview);
app.use('/api/v1/shifts', require('./modules/shifts/shift.routes'));

app.use('/api/v1/rooms', require('./modules/rooms/room.routes'));
app.use('/api/v1/dashboard', require('./modules/dashboard/dashboard.routes'));
app.use('/api/v1/guests', require('./modules/guests/guest.routes'));
app.use('/api/v1/reservations', require('./modules/reservations/reservation.routes'));
app.use('/api/v1/approval-requests', require('./modules/approvals/approval.routes'));
app.use('/api/v1/payments', require('./modules/payments/payment.routes'));
app.use('/api/v1/expenses', require('./modules/expenses/expense.routes'));
app.use('/api/v1/cleaning-tasks', require('./modules/cleaning/cleaning.routes'));
app.use('/api/v1/maintenance-issues', require('./modules/maintenance/maintenance.routes'));
app.use('/api/v1/leave-requests', require('./modules/manager/leaves/receptionistLeave.routes'));
app.use('/api/v1/manager', require('./modules/manager'));
app.use('/api/v1/sub-manager', require('./modules/submanager'));

// Frontend design & alias routes for manager services calling un-prefixed URLs
app.use('/api/v1/daily-closings', managerAuth, require('./modules/manager/finance/dailyClosings.routes'));
app.use('/api/v1/hotel-settings', managerAuth, require('./modules/manager/settings/hotelSettings.routes'));
app.use('/api/v1/shift-settings', managerAuth, require('./modules/manager/settings/shiftSettings.routes'));
app.use('/api/v1/shift-reports', managerAuth, require('./modules/manager/shiftReports/shiftReports.routes'));
app.use('/api/v1/room-types', managerAuth, require('./modules/manager/roomTypes/roomTypes.routes'));
app.use('/api/v1/staff', managerAuth, require('./modules/manager/staff/staff.routes'));
app.use('/api/v1/notifications', managerAuth, require('./modules/manager/notifications/notifications.routes'));
app.use('/api/v1/search', managerAuth, require('./modules/manager/search/search.routes'));
if (env.nodeEnv === 'test') {
  app.post(
    '/api/v1/test-shift-write',
    require('./middleware/auth').authenticate,
    require('./middleware/requireRole').requireRole('receptionist'),
    require('./middleware/requireShift'),
    (req, res) => res.json({ ok: true, shift_id: String(req.shift._id) })
  );
}

app.use((req, res, next) => {
  next(E.notFound('Not found'));
});

app.use(errorHandler);

module.exports = app;
