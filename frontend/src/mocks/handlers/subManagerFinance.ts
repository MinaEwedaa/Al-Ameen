import { http, HttpResponse } from 'msw';
import { subManagerFinanceSeed } from '../data/subManagerFinanceSeed';
import { expenseDetails, paymentDetails } from '../data/subManagerFinanceDetails';
import { expenseDetailsEn, paymentDetailsEn } from '../data/subManagerFinanceDetails.en';
import type {
  ExpenseCategory,
  ExpenseRecord,
  PaymentRecord,
  PaymentStatus,
} from '../../features/submanager-finance/types/submanager-finance.types';

const API = '/api/v1';

const payments: PaymentRecord[] = subManagerFinanceSeed.payments.map((payment, index) => {
  const details = paymentDetails[index];
  const detailsEn = paymentDetailsEn[index];
  const idNumber = 8421 + index;
  return {
    id: `PAY-${idNumber}`,
    room: details.room,
    guest: details.guest,
    guestEn: detailsEn.guest,
    amount: payment.amount,
    method: payment.method as PaymentRecord['method'],
    date: subManagerFinanceSeed.chartDate,
    time: `${String(payment.hour).padStart(2, '0')}:${String(payment.minute).padStart(2, '0')}`,
    status: payment.status as PaymentStatus,
    reference: details.reference,
    employee: details.employee,
    employeeEn: detailsEn.employee,
    notes: details.notes,
    notesEn: detailsEn.notes,
  };
});

const expenses: ExpenseRecord[] = subManagerFinanceSeed.expenses.map((expense, index) => {
  const details = expenseDetails[index];
  const detailsEn = expenseDetailsEn[index];
  return {
    id: `EXP-${16 + index}`,
    category: expense.source as ExpenseCategory,
    amount: expense.amount,
    date: subManagerFinanceSeed.chartDate,
    time: details.time,
    notes: details.notes,
    notesEn: detailsEn.notes,
    recordedBy: details.recordedBy,
    recordedByEn: detailsEn.recordedBy,
  };
});

export const subManagerFinanceHandlers = [
  http.get(`${API}/sub-manager/finance`, () => HttpResponse.json({ payments, expenses })),
  http.patch(`${API}/sub-manager/finance/payments/:paymentId`, () => HttpResponse.json(
    { error: { code: 'SUBMANAGER_FINANCE_READ_ONLY', message: 'Sub-manager finance is read-only until audited mutation workflows are implemented.' } },
    { status: 405 },
  )),
  http.patch(`${API}/sub-manager/finance/expenses/:expenseId`, () => HttpResponse.json(
    { error: { code: 'SUBMANAGER_FINANCE_READ_ONLY', message: 'Sub-manager finance is read-only until audited mutation workflows are implemented.' } },
    { status: 405 },
  )),
];
