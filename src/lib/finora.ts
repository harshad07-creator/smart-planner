export type Transaction = {
  id: string;
  type: 'income' | 'expense';
  title: string;
  amount: number;
  category: string;
  date: string;
  payment: string;
  notes: string;
};

export type Contribution = { id: string; amount: number; date: string; note: string };
export type Goal = {
  id: string;
  name: string;
  target: number;
  saved: number;
  date: string;
  monthlyContribution?: number;
  contributions?: Contribution[];
};
export type Bill = { id: string; name: string; amount: number; due: string; paid: boolean; category: string };
export type Budget = { category: string; limit: number };

export const categories = ['Housing', 'Food', 'Transport', 'Health', 'Shopping', 'Entertainment', 'Education', 'Investments', 'Salary', 'Freelance', 'Other'];

export const seedTransactions: Transaction[] = [
  { id: 't1', type: 'income', title: 'Monthly salary', amount: 85000, category: 'Salary', date: '2026-12-01', payment: 'Bank', notes: 'Salary credit' },
  { id: 't2', type: 'expense', title: 'Apartment rent', amount: 22000, category: 'Housing', date: '2026-12-02', payment: 'UPI', notes: 'Monthly rent' },
  { id: 't3', type: 'expense', title: 'Supermarket', amount: 6800, category: 'Food', date: '2026-12-04', payment: 'Credit card', notes: 'Groceries' },
  { id: 't4', type: 'expense', title: 'Metro pass', amount: 2400, category: 'Transport', date: '2026-12-05', payment: 'UPI', notes: 'Monthly travel' },
  { id: 't5', type: 'expense', title: 'Weekend dinner', amount: 3200, category: 'Food', date: '2026-12-05', payment: 'UPI', notes: 'Dining out' },
  { id: 't6', type: 'income', title: 'Freelance project', amount: 18000, category: 'Freelance', date: '2026-12-03', payment: 'Bank', notes: 'Design project' },
];

export const seedGoals: Goal[] = [
  { id: 'g1', name: 'Emergency fund', target: 180000, saved: 96000, date: '2027-06-30' },
  { id: 'g2', name: 'Japan trip', target: 150000, saved: 45000, date: '2027-12-15' },
];

export const seedBills: Bill[] = [
  { id: 'b1', name: 'Electricity', amount: 1800, due: '2026-12-08', paid: false, category: 'Utilities' },
  { id: 'b2', name: 'Internet', amount: 999, due: '2026-12-12', paid: false, category: 'Utilities' },
  { id: 'b3', name: 'Streaming subscription', amount: 649, due: '2026-12-15', paid: true, category: 'Entertainment' },
];

export const seedBudgets: Budget[] = [
  { category: 'Housing', limit: 28000 },
  { category: 'Food', limit: 12000 },
  { category: 'Transport', limit: 6000 },
  { category: 'Shopping', limit: 9000 },
  { category: 'Entertainment', limit: 7000 },
];

export function money(value: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
}

export function shortMoney(value: number) {
  if (value >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
  if (value >= 1000) return `₹${(value / 1000).toFixed(1)}k`;
  return `₹${value}`;
}
