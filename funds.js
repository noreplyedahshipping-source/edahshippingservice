const { readCollection, generateId } = require('../src/services/jsonStore');
const { getWithdrawableBalance } = require('../src/services/ghanaWalletPolicy');

function money(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function creditWalletAfterDebt(user, amount) {
  const credit = money(amount);
  const debt = Math.max(0, money(user.walletDebt));
  const debtPaid = Math.min(debt, credit);
  const balance = Number(user.walletBalance || 0);
  if (!Number.isFinite(balance) || balance < 0) throw new Error('The customer wallet balance is invalid.');
  user.walletDebt = money(debt - debtPaid);
  user.walletBalance = money(balance + credit - debtPaid);
  return { creditedAmount: money(credit - debtPaid), debtPaid };
}

function registerIncomingFundsSignal(request, user, funds = readCollection('funds')) {
  if (!request?.id || !user?.id) throw new Error('A saved payment request and customer are required.');
  const existing = funds.find(item => item.paymentRequestId === request.id);
  if (existing) return existing;
  const now = new Date().toISOString();
  const amount = money(request.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('The payment amount is invalid.');
  const walletCredited = money(user.walletDebt) <= 0;
  const record = {
    id: generateId('FND'),
    paymentRequestId: request.id,
    userId: user.id,
    userName: String(request.userName || user.name || 'Customer'),
    userEmail: String(request.userEmail || user.email || user.contact || '').toLowerCase(),
    amount,
    currency: String(request.currency || (String(user.country).toLowerCase() === 'nigeria' ? 'NGN' : 'GHS')),
    country: String(request.country || user.country || ''),
    source: String(request.senderBank || 'Bank transfer'),
    providerReference: String(request.paymentToken || ''),
    status: 'under_review',
    available: true,
    withdrawable: false,
    walletCredited,
    remainingAmount: walletCredited ? amount : 0,
    spentAmount: 0,
    createdAt: now,
    updatedAt: now
  };
  if (walletCredited) {
    const balance = Number(user.walletBalance || 0);
    if (!Number.isFinite(balance) || balance < 0) throw new Error('The customer wallet balance is invalid.');
    user.walletBalance = money(balance + amount);
  }
  funds.push(record);
  return record;
}

function initializePendingFundsForUser(funds, user) {
  let changed = false;
  for (const record of funds) {
    if (record.userId !== user.id || record.status !== 'under_review' ||
        record.available !== true || record.withdrawable === true) continue;
    const hasCreditState = Object.prototype.hasOwnProperty.call(record, 'walletCredited');
    const wasDeferred = record.walletCredited === false &&
      Number(record.remainingAmount || 0) === 0 && Number(record.spentAmount || 0) === 0;
    if (hasCreditState && !wasDeferred) continue;
    const amount = money(record.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('A pending payment has an invalid amount.');
    const walletCredited = money(user.walletDebt) <= 0;
    if (!walletCredited && hasCreditState) continue;
    record.walletCredited = walletCredited;
    record.remainingAmount = walletCredited ? amount : 0;
    record.spentAmount = 0;
    record.updatedAt = new Date().toISOString();
    if (walletCredited) {
      const balance = Number(user.walletBalance || 0);
      if (!Number.isFinite(balance) || balance < 0) throw new Error('The customer wallet balance is invalid.');
      user.walletBalance = money(balance + amount);
    }
    changed = true;
  }
  return changed;
}

function consumePendingFunds(funds, userId, amount) {
  let remaining = money(amount);
  if (!Number.isFinite(remaining) || remaining < 0) throw new Error('The wallet purchase amount is invalid.');
  const pending = funds.filter(record =>
    record.userId === userId && record.status === 'under_review' &&
    record.available === true && record.withdrawable !== true &&
    record.walletCredited === true && Number(record.remainingAmount || 0) > 0
  ).sort((left, right) => Date.parse(left.createdAt || '') - Date.parse(right.createdAt || ''));
  for (const record of pending) {
    if (remaining <= 0) break;
    const available = money(record.remainingAmount);
    const used = Math.min(available, remaining);
    record.remainingAmount = money(available - used);
    record.spentAmount = money(Number(record.spentAmount || 0) + used);
    record.updatedAt = new Date().toISOString();
    remaining = money(remaining - used);
  }
}

function pendingFundsRemainingTotal(funds, userId) {
  return money((funds || []).filter(record =>
    record.userId === userId && record.status === 'under_review' &&
    record.available === true && record.withdrawable !== true &&
    record.walletCredited === true
  ).reduce((sum, record) => sum + Number(record.remainingAmount || 0), 0));
}

function pendingFundsReviewTotal(funds, userId) {
  return money((funds || []).filter(record =>
    record.userId === userId && record.status === 'under_review' &&
    record.available === true && record.withdrawable !== true
  ).reduce((sum, record) => sum + Number(record.amount || 0), 0));
}

function getConfirmedWalletBalance(user, funds) {
  if (money(user?.walletDebt) > 0) return 0;
  return Math.max(0, getWithdrawableBalance(user) - pendingFundsRemainingTotal(funds, user?.id));
}

function confirmIncomingFundsSignal(funds, requestId, details, users) {
  const record = funds.find(item => item.paymentRequestId === requestId);
  if (!record || record.status !== 'under_review') return record || null;
  const user = users.find(item => item.id === record.userId);
  if (!user) throw new Error('The payment customer account could not be found.');
  const amount = money(record.amount);
  const remaining = record.walletCredited === true ? money(record.remainingAmount) : 0;
  let debtPaid = 0;
  let creditedAmount = 0;
  if (record.walletCredited === true) {
    debtPaid = Math.min(money(user.walletDebt), remaining);
    user.walletDebt = money(Number(user.walletDebt || 0) - debtPaid);
    const balance = Number(user.walletBalance || 0);
    if (!Number.isFinite(balance) || balance < debtPaid) throw new Error('The pending wallet balance could not be reconciled.');
    user.walletBalance = money(balance - debtPaid);
    creditedAmount = money(remaining - debtPaid);
  } else {
    ({ debtPaid, creditedAmount } = creditWalletAfterDebt(user, amount));
  }
  record.status = 'credited';
  record.available = true;
  record.withdrawable = true;
  record.walletCredited = true;
  record.remainingAmount = 0;
  record.spentAmount = money(record.spentAmount);
  record.debtPaid = money(Number(record.debtPaid || 0) + debtPaid);
  record.confirmedCredit = creditedAmount;
  record.bankReference = String(details?.bankReference || '');
  record.transactionId = String(details?.transactionId || '');
  record.reviewedBy = String(details?.reviewedBy || '');
  record.reviewedAt = new Date().toISOString();
  record.updatedAt = record.reviewedAt;
  return record;
}

function rejectIncomingFundsSignal(funds, requestId, details, users) {
  const record = funds.find(item => item.paymentRequestId === requestId);
  if (!record || record.status !== 'under_review') return record || null;
  if (record.walletCredited === true) {
    const user = users.find(item => item.id === record.userId);
    if (!user) throw new Error('The payment customer account could not be found.');
    const balance = Number(user.walletBalance || 0);
    const remaining = money(record.remainingAmount);
    if (!Number.isFinite(balance) || balance + 0.01 < remaining) {
      throw new Error('The pending wallet balance could not be reconciled for rejection.');
    }
    const spent = money(record.spentAmount);
    user.walletBalance = money(Math.max(0, balance - remaining));
    user.walletDebt = money(Number(user.walletDebt || 0) + spent);
    user.updatedAt = new Date().toISOString();
    record.rejectedSpentAmount = spent;
    record.walletCredited = false;
    record.remainingAmount = 0;
  }
  record.status = 'rejected';
  record.available = false;
  record.withdrawable = false;
  record.reviewedBy = String(details?.reviewedBy || '');
  record.reviewedAt = new Date().toISOString();
  record.updatedAt = record.reviewedAt;
  return record;
}

module.exports = {
  creditWalletAfterDebt,
  registerIncomingFundsSignal,
  initializePendingFundsForUser,
  consumePendingFunds,
  pendingFundsRemainingTotal,
  pendingFundsReviewTotal,
  getConfirmedWalletBalance,
  confirmIncomingFundsSignal,
  rejectIncomingFundsSignal
};
