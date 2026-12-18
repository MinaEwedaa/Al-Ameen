const { Schema, model } = require('mongoose');

const EXPENSE_CATEGORIES = [
  'ROOMS_OPERATING',
  'FOOD_BEVERAGE',
  'ADMINISTRATIVE_GENERAL',
  'PROPERTY_MAINTENANCE',
  'UTILITIES_ENERGY',
  'SALARIES_PAYROLL',
  'MARKETING_OTA',
  'CLEANING',
  'MAINTENANCE',
  'UTILITIES',
  'EMERGENCY',
  'SALARIES',
  'OTHER',
  'electricity',
  'water',
  'maintenance_supplies',
  'cleaning_supplies',
  'internet',
  'emergency',
  'other',
];

const expenseSchema = new Schema(
  {
    expense_id: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    category: {
      type: String,
      enum: EXPENSE_CATEGORIES,
      default: 'ROOMS_OPERATING',
    },
    usali_schedule: {
      type: String,
      enum: ['OPERATING_ROOMS', 'OPERATING_FB', 'A_AND_G', 'POM', 'EWW', 'PAYROLL', 'MARKETING', 'OTHER'],
      default: 'OPERATING_ROOMS',
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: 'EGP',
    },
    recorded_by_staff_id: {
      type: Schema.Types.ObjectId,
      ref: 'Staff',
      default: null,
    },
    recorded_by_staff_name: {
      type: String,
      default: null,
    },
    business_date: {
      type: String,
      default: null,
    },
    notes: {
      type: String,
      default: null,
    },
    invoice_url: {
      type: String,
      default: null,
    },
    staff_id: {
      type: Schema.Types.ObjectId,
      ref: 'Staff',
      default: null,
    },
    shift_id: {
      type: Schema.Types.ObjectId,
      ref: 'Shift',
      default: null,
    },
    expense_datetime: {
      type: Date,
      default: null,
    },
    idempotency_key: {
      type: String,
      default: null,
    },
  },
  { timestamps: true }
);

expenseSchema.statics.CATEGORIES = EXPENSE_CATEGORIES;

expenseSchema.index({ shift_id: 1 });
expenseSchema.index(
  { staff_id: 1, idempotency_key: 1 },
  { unique: true, partialFilterExpression: { idempotency_key: { $type: 'string' } } }
);

// Append-only, same rule as Payment: a mistake is corrected from the Manager system.
const blocked = (op) => async function () {
  throw new Error(`Expenses are append-only: ${op} is not allowed`);
};

[
  'updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndDelete',
  'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany',
].forEach((op) => expenseSchema.pre(op, blocked(op)));

expenseSchema.pre('save', async function () {
  if (!this.isNew) throw new Error('Expenses are append-only: save on an existing expense is not allowed');
});

module.exports = model('Expense', expenseSchema);
