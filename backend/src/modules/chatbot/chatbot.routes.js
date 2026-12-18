const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/requireRole');
const controller = require('./chatbot.controller');

const router = express.Router();

// نفس حماية باقي الموقع: لازم تسجيل دخول + دور ريسبشنست
router.use(authenticate);
router.use(requireRole('receptionist'));

const keyByStaff = (req) => String(req.auth.staff._id);

// 10 أسئلة في الدقيقة لكل موظف، عشان نحمي الحد المجاني بتاع الـ AI
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: keyByStaff,
  handler: (req, res) =>
    res.status(429).json({
      error: { code: 'TOO_MANY_REQUESTS', message: 'Please wait a minute before asking again.' },
    }),
});

// حد أوسع لأرقام الكروت (مش بتكلم الـ AI، فمش بتستهلك الحد المجاني)
const overviewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: keyByStaff,
  handler: (req, res) =>
    res.status(429).json({
      error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests.' },
    }),
});

// قراءة بس، فمش محتاجة requireShift (زي الداشبورد)
router.post('/messages', chatLimiter, controller.sendMessage);
router.get('/overview', overviewLimiter, controller.getOverview);
router.get('/conversations', overviewLimiter, controller.listConversations);
router.get('/conversations/:id', overviewLimiter, controller.getConversation);

module.exports = router;