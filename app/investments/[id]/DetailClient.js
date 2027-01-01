'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Shell from '@/components/Shell';
import { TypeThumbnail, investmentThumbKind } from '@/components/GrowthVisual';
import CashSourceField from '@/components/CashSourceField';
import FlexiDeposits, { PaidFromSavings } from '@/components/FlexiDeposits';
import { cashChoiceFor, cashFromFor } from '@/lib/cash-accounts';
import { isFlexiRd } from '@/lib/flexi-rd';
import TagList from '@/components/TagList';
import { inr, inrPaise, fmtDate, labelFor, frequencyLabel, toDateInput } from '@/lib/format';
import MetalInvoiceDetails from '@/components/MetalInvoiceDetails';
import MetalWastageDiscountFields from '@/components/MetalWastageDiscountFields';
import {
  MARKET_TRANSACTION_TYPES,
  METAL_TRANSACTION_TYPES,
  computeTransactionNetAmount,
  getTransactionTypeLabel,
  isLiquiditySaving,
  isMarketInvestment,
  isMetalInvestment,
  isChitInvestment,
  chitPrizeReachedOn,
  chitPrizeWithdrawnAsOf,
  chitSpentPrizeHeld,
  maturityAfterWithdrawals,
  supportsWithdrawals,
  tenureProgress,
  withdrawalLimit,
} from '@/lib/investments';
import { buildRecurringPaymentSchedule } from '@/lib/investments';
import { compareAllPickMonths, summarizeChitPick } from '@/lib/chit';
import ChitPickTable, { chitPickSentence } from '@/components/ChitPickTable';
import {
  SCHEME_STATUS_OPTIONS,
  computeMetalPurchasePricing,
  isPrematureWithdrawal,
  metalAdjustmentNoteLines,
  metalBuyLedgerAmounts,
  parseMetalBillNotes,
  schemeNeedsTracking,
  validateSchemeTracking,
} from '@/lib/metal-pricing';
import {
  LIFECYCLE_STATUS_OPTIONS,
  LIFECYCLE_STATUSES,
  isActiveInvestment,
  computePrematureClosurePreview,
  getLifecycleLabel,
  isClosedLifecycleStatus,
  isPrematureWithdrawalStatus,
} from '@/lib/investment-lifecycle';
import { documentBadge, documentPreviewKind, downloadDataUrl } from '@/lib/documents';
import Icon from '@/components/Icon';
import MaturityRow from '@/components/MaturityRow';
import { HiddenFromLinkBadge } from '@/components/ShareVisibility';
import { isHiddenFromShare, saveShareVisibility } from '@/lib/share-visibility';
import RealReturnsPanel from '@/components/RealReturnsPanel';
import { computeRealReturns, defaultSlabFor, rememberedTaxDefaults } from '@/lib/real-returns';

function buildSchedule(investment) {
  return buildRecurringPaymentSchedule(investment);
}

function dueStatusLabel(date, today) {
  const due = new Date(date);
  due.setHours(0, 0, 0, 0);
  const diff = Math.round((due - today) / (1000 * 60 * 60 * 24));
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff > 1 && diff <= 30) return `Due in ${diff} days`;
  if (diff < 0) return `Overdue by ${Math.abs(diff)} days`;
  return fmtDate(date);
}

function daysUntilMaturity(maturityDate) {
  if (!maturityDate) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const mat = new Date(maturityDate);
  mat.setHours(0, 0, 0, 0);
  return Math.round((mat - today) / (1000 * 60 * 60 * 24));
}

function formatUnits(value) {
  const n = Number(value || 0);
  return n.toFixed(n % 1 === 0 ? 0 : 3);
}

function calculatedGrams(amount, rate) {
  const paidAmount = Number(amount);
  const price = Number(rate);
  if (!(paidAmount > 0) || !(price > 0)) return '';
  return (Math.round((paidAmount / price) * 1000) / 1000).toFixed(3);
}

function fmtDateTime(value) {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function sortTransactionsDesc(list) {
  const key = (tx) => `${toDateInput(tx.trade_date)}|${new Date(tx.created_at || 0).toISOString()}`;
  return [...list].sort((a, b) => key(b).localeCompare(key(a)));
}

const EMPTY_TX_FORM = { transaction_type: 'buy', trade_date: '', units: '', price_per_unit: '', cash_amount: '', charges: '0', taxes: '0', notes: '' };

// Metal buys append these computed lines to notes on save; strip them before editing so they are not duplicated.
const GENERATED_METAL_NOTE_PREFIXES = ['Pricing:', 'Discount:', 'GST:', 'Bill compare:', 'Wastage:', 'Stone:', 'Bill discount:', 'Amount paid:', 'Scheme making input:', 'Scheme tracking:', 'Premature withdrawal:', 'Premature gold settlement', 'Scheme grams'];

function stripGeneratedMetalNotes(notes) {
  return String(notes || '')
    .split('\n')
    .filter((line) => !GENERATED_METAL_NOTE_PREFIXES.some((prefix) => line.trim().startsWith(prefix)))
    .join('\n')
    .trim();
}

const AUDIT_FIELDS = [
  ['transaction_type', 'Type'],
  ['trade_date', 'Date'],
  ['units', 'Units'],
  ['price_per_unit', 'Price'],
  ['total_amount', 'Amount'],
  ['charges', 'Charges'],
  ['taxes', 'Taxes'],
  ['notes', 'Notes'],
];

function auditFieldValue(field, value) {
  if (value == null || value === '') return '—';
  if (field === 'transaction_type') return getTransactionTypeLabel(value);
  if (field === 'trade_date') return fmtDate(value);
  if (field === 'units') return formatUnits(value);
  if (field === 'notes') return String(value);
  return inrPaise(value);
}

function describeAuditChanges(event) {
  const before = event.before_data || {};
  const after = event.after_data || {};
  return AUDIT_FIELDS
    .filter(([field]) => {
      const a = before[field];
      const b = after[field];
      if (field === 'trade_date') return toDateInput(a) !== toDateInput(b);
      if (field === 'notes' || field === 'transaction_type') return String(a ?? '') !== String(b ?? '');
      return Number(a || 0) !== Number(b || 0);
    })
    .map(([field, label]) => ({ label, from: auditFieldValue(field, before[field]), to: auditFieldValue(field, after[field]) }));
}

function auditSnapshotLine(data, unitLabel) {
  if (!data) return '';
  const parts = [getTransactionTypeLabel(data.transaction_type), fmtDate(data.trade_date)];
  if (Number(data.units || 0) > 0) parts.push(`${formatUnits(data.units)} ${unitLabel}`);
  if (Number(data.price_per_unit || 0) > 0) parts.push(`@ ${inrPaise(data.price_per_unit)}`);
  parts.push(inrPaise(computeTransactionNetAmount(data)));
  return parts.join(' · ');
}

export default function DetailClient({
  user,
  investment: i,
  documents,
  marketTransactions = [],
  marketSummary = null,
  marketWarning = '',
  goals = [],
  cashAccounts = [],
  cashUses = [],
  cashSpent = [],
  flexiPlans = [],
  moveFromId = null,
}) {
  const router = useRouter();
  const [viewing, setViewing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showSchemePurchase, setShowSchemePurchase] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [editingGoal, setEditingGoal] = useState(false);
  const [goalId, setGoalId] = useState(i.goal_id || '');
  const [savingGoal, setSavingGoal] = useState(false);
  const [goalError, setGoalError] = useState('');
  const [forLiquidity, setForLiquidity] = useState(isLiquiditySaving(i));
  const [savingPurpose, setSavingPurpose] = useState(false);
  const [purposeError, setPurposeError] = useState('');

  const [hideFromShare, setHideFromShare] = useState(isHiddenFromShare(i));
  const [savingShare, setSavingShare] = useState(false);
  const [shareError, setShareError] = useState('');

  const toggleShare = async () => {
    const next = !hideFromShare;
    setSavingShare(true);
    setShareError('');
    try {
      await saveShareVisibility({ kind: 'investment', ids: [i.id], hidden: next });
      setHideFromShare(next);
      router.refresh();
    } catch (err) {
      setShareError(err.message);
    } finally {
      setSavingShare(false);
    }
  };

  const togglePurpose = async () => {
    const next = !forLiquidity;
    setSavingPurpose(true);
    setPurposeError('');
    try {
      const res = await fetch(`/api/investments/${i.id}/liquidity`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ for_liquidity: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update purpose.');
      setForLiquidity(next);
      router.refresh();
    } catch (err) {
      setPurposeError(err.message || 'Could not update purpose.');
    } finally {
      setSavingPurpose(false);
    }
  };

  const saveGoal = async () => {
    setSavingGoal(true);
    setGoalError('');
    try {
      const res = await fetch(`/api/investments/${i.id}/goal`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal_id: goalId || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update goal.');
      setEditingGoal(false);
      router.refresh();
    } catch (err) {
      setGoalError(err.message || 'Could not update goal.');
    } finally {
      setSavingGoal(false);
    }
  };

  const [paymentRecords, setPaymentRecords] = useState({});
  const [metalDrafts, setMetalDrafts] = useState({});
  const [togglingPeriod, setTogglingPeriod] = useState(null);
  const [paymentsLoaded, setPaymentsLoaded] = useState(false);
  const [paymentsWritable, setPaymentsWritable] = useState(true);
  const [paymentsError, setPaymentsError] = useState('');
  const [manualPaidDate, setManualPaidDate] = useState({});
  const [withdrawals, setWithdrawals] = useState([]);
  const [withdrawalsWritable, setWithdrawalsWritable] = useState(true);
  const [withdrawalAmount, setWithdrawalAmount] = useState('');
  const [withdrawalDate, setWithdrawalDate] = useState(() => toDateInput(new Date()));
  const [withdrawalNotes, setWithdrawalNotes] = useState('');
  const [savingWithdrawal, setSavingWithdrawal] = useState(false);
  const [removingWithdrawalId, setRemovingWithdrawalId] = useState(null);
  const [withdrawalError, setWithdrawalError] = useState('');

  const marketType = isMarketInvestment(i.type_code);
  const metalType = isMetalInvestment(i.type_code);
  const chitType = isChitInvestment(i.type_code);

  // Fallback for investments saved before tax / inflation were recorded.
  const [taxDefaults, setTaxDefaults] = useState({ taxSlabPct: 30, inflationPct: 6 });
  useEffect(() => { setTaxDefaults(rememberedTaxDefaults()); }, []);
  const [chitPreviewMonth, setChitPreviewMonth] = useState(Number(i.chit_details?.pick_month) || 1);
  const thumbKind = investmentThumbKind(i.type_code, i.custom_type, i.plan_name);
  const isTransactionType = marketType || metalType;
  const [transactions, setTransactions] = useState(marketTransactions.map((tx) => ({ ...tx, net_amount: computeTransactionNetAmount(tx) })));
  const [summary, setSummary] = useState(marketSummary);
  const [transactionError, setTransactionError] = useState(marketWarning);
  const [savingTransaction, setSavingTransaction] = useState(false);
  const [txForm, setTxForm] = useState({ ...EMPTY_TX_FORM, trade_date: toDateInput(new Date()) });
  const [editingTxId, setEditingTxId] = useState(null);
  const [cashChoice, setCashChoice] = useState('');
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState(null);
  const [deletingTxId, setDeletingTxId] = useState(null);
  const [historyError, setHistoryError] = useState('');
  const [auditEvents, setAuditEvents] = useState([]);
  const [auditError, setAuditError] = useState('');
  const [showAudit, setShowAudit] = useState(false);
  const txFormRef = useRef(null);
  const [makingChargePct, setMakingChargePct] = useState('0');
  const [useMakingPercent, setUseMakingPercent] = useState(true);
  const [actualMakingValue, setActualMakingValue] = useState('0');
  const [payableMakingValue, setPayableMakingValue] = useState('0');
  const [gstInputMode, setGstInputMode] = useState('percentage');
  const [useGstSplit, setUseGstSplit] = useState(true);
  const [sgstPct, setSgstPct] = useState('1.5');
  const [cgstPct, setCgstPct] = useState('1.5');
  const [sgstValue, setSgstValue] = useState('0');
  const [cgstValue, setCgstValue] = useState('0');
  const [gstTotalValue, setGstTotalValue] = useState('0');
  const [autoCalcCharges, setAutoCalcCharges] = useState(true);
  const [purchaseMode, setPurchaseMode] = useState('general');
  const [schemeActualMakingPct, setSchemeActualMakingPct] = useState('12');
  const [schemeGivenMakingPct, setSchemeGivenMakingPct] = useState('8');
  const [schemeBenefitAmount, setSchemeBenefitAmount] = useState('0');
  const [schemeStatus, setSchemeStatus] = useState('closed');
  const [schemeMonths, setSchemeMonths] = useState('11');
  const [schemeMonthlyAmount, setSchemeMonthlyAmount] = useState('0');
  const [schemePaidMonths, setSchemePaidMonths] = useState('0');
  const [schemePlanMonths, setSchemePlanMonths] = useState('11');
  const [schemePlanMonthly, setSchemePlanMonthly] = useState('');
  const [schemePlanPaid, setSchemePlanPaid] = useState('0');
  const [savingSchemePlan, setSavingSchemePlan] = useState(false);
  const [schemePlanError, setSchemePlanError] = useState('');
  const [schemeAccumulatedGrams, setSchemeAccumulatedGrams] = useState('');
  const [schemePurchasedGrams, setSchemePurchasedGrams] = useState('');
  const [prematurePenaltyPct, setPrematurePenaltyPct] = useState('0');
  const [wastageMode, setWastageMode] = useState('percentage');
  const [wastagePct, setWastagePct] = useState('0');
  const [wastageValue, setWastageValue] = useState('0');
  const [stoneValue, setStoneValue] = useState('0');
  const [discountMode, setDiscountMode] = useState('percentage');
  const [discountPct, setDiscountPct] = useState('0');
  const [discountValue, setDiscountValue] = useState('0');
  const [lifecycleStatus, setLifecycleStatus] = useState(i.lifecycle_status || LIFECYCLE_STATUSES.ACTIVE);
  const [closureDate, setClosureDate] = useState(toDateInput(i.closure_date) || toDateInput(new Date()));
  const [closureAmount, setClosureAmount] = useState(i.closure_amount != null ? String(i.closure_amount) : '');
  const [appliedRatePct, setAppliedRatePct] = useState(i.applied_rate_pct != null ? String(i.applied_rate_pct) : String(i.rate_pct || ''));
  const [lifecyclePenaltyAmount, setLifecyclePenaltyAmount] = useState(i.penalty_amount != null ? String(i.penalty_amount) : '0');
  const [lifecyclePenaltyPct, setLifecyclePenaltyPct] = useState(i.penalty_pct != null ? String(i.penalty_pct) : '0');
  const [closureNotes, setClosureNotes] = useState(i.closure_notes || '');
  const [closureError, setClosureError] = useState('');
  const [savingClosure, setSavingClosure] = useState(false);

  const freq = i.payment_frequency || 'lump_sum';
  const isMetalScheme = metalType && (freq === 'monthly' || freq === 'yearly') && Number(i.tenure_months) > 0 && Number(i.amount) > 0;
  const isRecurring = (isMetalScheme || !isTransactionType) && (freq === 'monthly' || freq === 'yearly');
  const canWithdraw = supportsWithdrawals(i);

  const realReturns = useMemo(() => {
    if (forLiquidity || isTransactionType || chitType) return null;
    return computeRealReturns({
      amount: Number(i.amount) || 0,
      frequency: freq,
      months: Number(i.tenure_months || 0) + Number(i.tenure_days || 0) / 30,
      ratePct: Number(i.rate_pct) || 0,
      maturityValue: Number(i.maturity_value) || 0,
      taxSlabPct: i.tax_slab_pct != null ? Number(i.tax_slab_pct) : defaultSlabFor(i.type_code, taxDefaults.taxSlabPct),
      inflationPct: i.inflation_pct != null ? Number(i.inflation_pct) : taxDefaults.inflationPct,
    });
  }, [forLiquidity, isTransactionType, chitType, i, freq, taxDefaults]);

  const saveSchemePlan = async (e) => {
    e.preventDefault();
    setSchemePlanError('');
    const months = Math.floor(Number(schemePlanMonths));
    const monthly = Number(schemePlanMonthly);
    const paid = Math.floor(Number(schemePlanPaid || 0));
    if (!(months > 0) || !(monthly > 0)) {
      setSchemePlanError('Enter the scheme months and the monthly amount.');
      return;
    }
    if (paid < 0 || paid > months) {
      setSchemePlanError('Paid months must be between 0 and total scheme months.');
      return;
    }
    setSavingSchemePlan(true);
    try {
      const res = await fetch(`/api/investments/${i.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type_code: i.type_code,
          custom_type: i.custom_type,
          bank: i.bank,
          plan_name: i.plan_name,
          nominee: i.nominee,
          account_holder: i.account_holder,
          goal_id: i.goal_id,
          start_date: toDateInput(i.start_date),
          metal_scheme: { months, monthly_amount: monthly, paid_months: paid },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start the scheme.');
      router.refresh();
    } catch (err) {
      setSchemePlanError(err.message);
      setSavingSchemePlan(false);
    }
  };

  const onDelete = async () => {
    setDeleteError('');
    setDeleting(true);
    try {
      const res = await fetch(`/api/investments/${i.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete.');
      router.push('/investments');
      router.refresh();
    } catch (err) {
      setDeleteError(err.message);
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (!isRecurring) return;
    setPaymentsError('');
    fetch(`/api/investments/${i.id}/payments`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not load payment history.');
        return d;
      })
      .then((d) => {
        const map = {};
        (d.records || []).forEach((r) => { map[r.period_label] = r; });
        setPaymentRecords(map);
        setPaymentsWritable(d.writable !== false);
        if (d.warning) setPaymentsError(d.warning);
      })
      .catch((err) => setPaymentsError(err.message || 'Could not load payment history.'))
      .finally(() => setPaymentsLoaded(true));
  }, [i.id, isRecurring]);

  useEffect(() => {
    if (!canWithdraw) return;
    fetch(`/api/investments/${i.id}/withdrawals`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not load withdrawals.');
        return d;
      })
      .then((d) => {
        setWithdrawals(d.withdrawals || []);
        setWithdrawalsWritable(d.writable !== false);
        if (d.warning) setWithdrawalError(d.warning);
      })
      .catch((err) => setWithdrawalError(err.message || 'Could not load withdrawals.'));
  }, [i.id, canWithdraw]);

  // The date picked here, else the saved paid date, else the due date (today if that is still to come).
  const paidDateFor = (slot) => {
    const picked = manualPaidDate[slot.period_label];
    if (picked) return picked;
    const record = paymentRecords[slot.period_label];
    if (record?.paid && record.paid_at) return toDateInput(record.paid_at);
    const due = toDateInput(slot.due_date);
    const today = toDateInput(new Date());
    return due > today ? today : due;
  };

  const savePayment = async (slot, { paid, draft }) => {
    setPaymentsError('');
    const record = paymentRecords[slot.period_label];
    const selectedDate = paidDateFor(slot);
    if (paid && manualPaidDate[slot.period_label] && selectedDate > toDateInput(new Date())) {
      setPaymentsError(`${slot.period_label}: the paid date cannot be in the future.`);
      return;
    }
    setTogglingPeriod(slot.period_label);
    const savedAmount = record?.paid && record.amount != null ? record.amount : slot.amount;
    const amount = draft?.amount != null && draft.amount !== '' ? Number(draft.amount) : Number(savedAmount);
    try {
      const res = await fetch(`/api/investments/${i.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...slot,
          amount,
          rate_per_gram: draft?.rate,
          grams: draft?.grams,
          grams_manual: !!draft?.manual,
          paid,
          paid_at: paid ? selectedDate : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update payment record.');
      setPaymentRecords((prev) => ({ ...prev, [slot.period_label]: data.record }));
      const withoutSlot = (prev) => {
        const next = { ...prev };
        delete next[slot.period_label];
        return next;
      };
      setMetalDrafts(withoutSlot);
      setManualPaidDate(withoutSlot);
      if (isMetalScheme) router.refresh();
    } catch (err) {
      setPaymentsError(err.message || 'Could not update payment record.');
    } finally {
      setTogglingPeriod(null);
    }
  };

  const togglePayment = async (slot, draft) => {
    const current = paymentRecords[slot.period_label];
    await savePayment(slot, { paid: !(current?.paid), draft });
  };

  const recordWithdrawal = async (e) => {
    e.preventDefault();
    setWithdrawalError('');
    setSavingWithdrawal(true);
    try {
      const res = await fetch(`/api/investments/${i.id}/withdrawals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: Number(withdrawalAmount),
          withdrawn_on: withdrawalDate,
          notes: withdrawalNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not record the withdrawal.');
      setWithdrawals((prev) => [...prev, data.withdrawal].sort((a, b) => String(a.withdrawn_on).localeCompare(String(b.withdrawn_on))));
      setWithdrawalAmount('');
      setWithdrawalNotes('');
    } catch (err) {
      setWithdrawalError(err.message || 'Could not record the withdrawal.');
    } finally {
      setSavingWithdrawal(false);
    }
  };

  const removeWithdrawal = async (withdrawalId) => {
    setWithdrawalError('');
    setRemovingWithdrawalId(withdrawalId);
    try {
      const res = await fetch(`/api/investments/${i.id}/withdrawals?withdrawalId=${encodeURIComponent(withdrawalId)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove the withdrawal.');
      setWithdrawals((prev) => prev.filter((row) => row.id !== withdrawalId));
    } catch (err) {
      setWithdrawalError(err.message || 'Could not remove the withdrawal.');
    } finally {
      setRemovingWithdrawalId(null);
    }
  };

  const cashUsesOf = (txId) => cashUses.filter((use) => use.transaction_id === txId);
  const planCashUses = cashUses.filter((use) => !use.transaction_id);
  const cashReturned = isActiveInvestment(i)
    ? cashUses.reduce((sum, use) => sum + Number(use.amount), 0)
    : 0;

  const submitTransaction = async (e) => {
    e.preventDefault();
    setTransactionError('');
    setSavingTransaction(true);

    const type = txForm.transaction_type;
    const units = Number(txForm.units || 0);
    const price = Number(txForm.price_per_unit || 0);
    const ledger = metalType && type === 'buy' && metalPricing ? metalBuyLedgerAmounts(metalPricing) : null;
    const charges = ledger ? ledger.charges : Number(txForm.charges || 0);
    const taxes = ledger ? ledger.taxes : Number(txForm.taxes || 0);
    const cashAmount = Number(txForm.cash_amount || 0);

    try {
      const metalBuyTransaction = metalType && type === 'buy';

      if (metalBuyTransaction) {
        if (useMakingPercent) {
          if (Number(makingChargePct || 0) < 0) throw new Error('Making charge % cannot be negative.');
        } else {
          if (Number(actualMakingValue || 0) < 0 || Number(payableMakingValue || 0) < 0) {
            throw new Error('Making charge values cannot be negative.');
          }
        }
        if (i.type_code === 'GOLD') {
          const wastageInput = wastageMode === 'value' ? wastageValue : wastagePct;
          const discountInput = discountMode === 'value' ? discountValue : discountPct;
          if (Number(wastageInput || 0) < 0) throw new Error('Wastage cannot be negative.');
          if (Number(stoneValue || 0) < 0) throw new Error('Stone amount cannot be negative.');
          if (Number(discountInput || 0) < 0) throw new Error('Discount cannot be negative.');
        }

        if (useGstSplit) {
          if (gstInputMode === 'percentage' && (Number(sgstPct || 0) < 0 || Number(cgstPct || 0) < 0)) {
            throw new Error('SGST/CGST % cannot be negative.');
          }
          if (gstInputMode === 'value' && (Number(sgstValue || 0) < 0 || Number(cgstValue || 0) < 0)) {
            throw new Error('SGST/CGST values cannot be negative.');
          }
        } else if (Number(gstTotalValue || 0) < 0) {
          throw new Error('GST total cannot be negative.');
        }

        if (purchaseMode === 'scheme') {
          if (Number(schemeActualMakingPct || 0) < 0 || Number(schemeGivenMakingPct || 0) < 0) {
            throw new Error('Scheme making charge % values cannot be negative.');
          }
          if (Number(schemeBenefitAmount || 0) < 0) {
            throw new Error('Scheme benefit amount cannot be negative.');
          }
          if (Number(schemeAccumulatedGrams || 0) < 0 || Number(schemePurchasedGrams || 0) < 0) {
            throw new Error('Scheme accumulated/purchased grams cannot be negative.');
          }
          const schemeTrackingError = validateSchemeTracking({
            schemeStatus,
            schemeMonths,
            schemeMonthlyAmount,
            schemePaidMonths,
          });
          if (schemeTrackingError) throw new Error(schemeTrackingError);
          if (isPrematureWithdrawal(schemeStatus) && Number(prematurePenaltyPct || 0) < 0) {
            throw new Error('Premature withdrawal penalty % cannot be negative.');
          }
        }
        if (ledger && ledger.amountPaid <= 0) throw new Error('Amount paid must be greater than zero. Lower the discount.');
      }

      const notesLines = [];
      if (txForm.notes.trim()) notesLines.push(txForm.notes.trim());
      if (metalBuyTransaction) {
        if (metalPricing) {
          notesLines.push(
            `Pricing: actual making ${metalPricing.actualMakingPct.toFixed(2)}% (${inrPaise(metalPricing.actualMakingAmount)}), payable making ${metalPricing.schemeMakingPct.toFixed(2)}% (${inrPaise(metalPricing.payableMakingAmount)})`
          );
          notesLines.push(
            `Discount: making ${metalPricing.makingDiscountPct.toFixed(2)}% (${inrPaise(metalPricing.makingDiscountAmount)}), scheme benefit ${inrPaise(metalPricing.manualBenefit)}, total discount ${inrPaise(metalPricing.totalDiscountAmount)}`
          );
          notesLines.push(
            `GST: SGST ${metalPricing.derivedSgstPct.toFixed(2)}% (${inrPaise(metalPricing.sgstAmount)}), CGST ${metalPricing.derivedCgstPct.toFixed(2)}% (${inrPaise(metalPricing.cgstAmount)}), total ${metalPricing.totalGstPct.toFixed(2)}% (${inrPaise(metalPricing.totalGst)})`
          );
          notesLines.push(
            `Bill compare: general ${inrPaise(metalPricing.generalTotal)} vs current ${inrPaise(metalPricing.schemeTotal)} (${metalPricing.comparisonDifference >= 0 ? 'saving' : 'loss'} ${inr(Math.abs(metalPricing.comparisonDifference))})`
          );
          notesLines.push(...metalAdjustmentNoteLines({
            useWastagePercent: wastageMode !== 'value',
            wastagePct,
            useDiscountPercent: discountMode !== 'value',
            discountPct,
            pricing: metalPricing,
          }));
        }
        if (purchaseMode === 'scheme' && metalPricing) {
          notesLines.push(
            `Scheme making input: actual ${Number(schemeActualMakingPct || 0).toFixed(2)}%, offered ${Number(schemeGivenMakingPct || 0).toFixed(2)}%`
          );
          if (schemeNeedsTracking(schemeStatus)) {
            notesLines.push(
              `Scheme tracking: ${Number(schemePaidMonths || 0)}/${Number(schemeMonths || 0)} months, monthly ${inr(Number(schemeMonthlyAmount || 0))}, paid ${inrPaise(metalPricing.paidAmount)}, remaining ${inrPaise(metalPricing.remainingSchemeAmount)}`
            );
          }
          if (metalPricing.isPrematureWithdrawal) {
            notesLines.push(
              `Premature withdrawal: penalty ${Number(prematurePenaltyPct || 0).toFixed(2)}% (${inrPaise(metalPricing.prematurePenaltyAmount)}), cash refund ${inrPaise(metalPricing.prematureCashRefund)}, benefit forfeited ${inrPaise(metalPricing.prematureBenefitForfeited)}`
            );
            if (metalPricing.hasPurchaseQuote) {
              notesLines.push(
                `Premature gold settlement at general rates: ${inrPaise(metalPricing.prematureGeneralSettlement)} payable after ${inrPaise(metalPricing.paidAmount)} scheme credit`
              );
            }
          }
          notesLines.push(
            `Scheme grams: accumulated ${metalPricing.accumulatedGrams.toFixed(3)}g, purchased ${metalPricing.purchasedGrams.toFixed(3)}g, difference ${metalPricing.gramsDifference >= 0 ? '+' : ''}${metalPricing.gramsDifference.toFixed(3)}g (${metalPricing.gramsBonusPct >= 0 ? '+' : ''}${metalPricing.gramsBonusPct.toFixed(2)}%)`
          );
          notesLines.push(`Scheme grams payable amount: ${inrPaise(metalPricing.extraGramPayableAmount || 0)}`);
        }
      }

      const payload = {
        ...(showCashFrom ? { cash_from: cashFromFor(cashAccounts, cashChoice, { uses: editingTxId ? cashUsesOf(editingTxId) : [] }) } : {}),
        transaction_type: type,
        trade_date: txForm.trade_date,
        units: ['dividend'].includes(type) ? 0 : units,
        price_per_unit: ['dividend', 'bonus', 'split'].includes(type) ? 0 : price,
        total_amount: type === 'dividend' ? cashAmount : (ledger ? ledger.totalAmount : units * price),
        charges,
        taxes,
        notes: notesLines.length ? notesLines.join('\n') : null,
      };

      const url = editingTxId
        ? `/api/investments/${i.id}/transactions/${editingTxId}`
        : `/api/investments/${i.id}/transactions`;
      const res = await fetch(url, {
        method: editingTxId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save transaction.');
      const saved = { ...data.record, net_amount: data.record.net_amount ?? computeTransactionNetAmount(data.record) };
      setTransactions((prev) => sortTransactionsDesc(editingTxId
        ? prev.map((tx) => (tx.id === saved.id ? saved : tx))
        : [saved, ...prev]));
      setSummary(data.summary);
      resetTxForm();
      loadAudit();
      router.refresh();
    } catch (err) {
      setTransactionError(err.message || 'Could not save transaction.');
    } finally {
      setSavingTransaction(false);
    }
  };

  function resetTxForm() {
    setEditingTxId(null);
    setCashChoice('');
    setTxForm({ ...EMPTY_TX_FORM, trade_date: toDateInput(new Date()) });
    setAutoCalcCharges(true);
    if (metalType) {
      setUseMakingPercent(true);
      setActualMakingValue('0');
      setPayableMakingValue('0');
      setGstInputMode('percentage');
      setUseGstSplit(true);
      setSgstPct('1.5');
      setCgstPct('1.5');
      setSgstValue('0');
      setCgstValue('0');
      setGstTotalValue('0');
      setSchemeAccumulatedGrams('');
      setSchemePurchasedGrams('');
      setWastageMode('percentage');
      setWastagePct('0');
      setWastageValue('0');
      setStoneValue('0');
      setDiscountMode('percentage');
      setDiscountPct('0');
      setDiscountValue('0');
    }
  }

  const startEditTransaction = (tx) => {
    const type = String(tx.transaction_type || 'buy');
    const metalBuy = metalType && type === 'buy';
    setTransactionError('');
    setConfirmDeleteTxId(null);
    setEditingTxId(tx.id);
    setCashChoice(cashChoiceFor(cashAccounts, cashUsesOf(tx.id)));
    setTxForm({
      transaction_type: type,
      trade_date: toDateInput(tx.trade_date),
      units: Number(tx.units || 0) ? String(Number(tx.units)) : '',
      price_per_unit: Number(tx.price_per_unit || 0) ? String(Number(tx.price_per_unit)) : '',
      cash_amount: type === 'dividend' ? String(Number(tx.total_amount || 0)) : '',
      charges: String(Number(tx.charges || 0)),
      taxes: String(Number(tx.taxes || 0)),
      notes: metalBuy ? stripGeneratedMetalNotes(tx.notes) : (tx.notes || ''),
    });
    setAutoCalcCharges(false);
    if (metalBuy) {
      // Saved metal buys keep making and GST as amounts. Gold wastage, stone, and discount are restored from the bill notes.
      const parsed = i.type_code === 'GOLD' ? parseMetalBillNotes(tx.notes) : null;
      const makingAmount = parsed?.payableMaking != null
        ? parsed.payableMaking
        : String(Number(tx.charges || 0));
      setPurchaseMode('general');
      setUseMakingPercent(false);
      setActualMakingValue(makingAmount);
      setPayableMakingValue(makingAmount);
      setUseGstSplit(false);
      setGstTotalValue(String(Number(tx.taxes || 0)));
      setWastageMode(parsed?.wastage?.mode || 'percentage');
      setWastagePct(parsed?.wastage?.percent || '0');
      setWastageValue(parsed?.wastage?.mode === 'value' ? (parsed.wastage.value || '0') : '0');
      setStoneValue(parsed?.stone || '0');
      setDiscountMode(parsed?.discount?.mode || 'percentage');
      setDiscountPct(parsed?.discount?.percent || '0');
      setDiscountValue(parsed?.discount?.mode === 'value' ? (parsed.discount.value || '0') : '0');
    }
    txFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const deleteTransaction = async (txId) => {
    setHistoryError('');
    setDeletingTxId(txId);
    try {
      const res = await fetch(`/api/investments/${i.id}/transactions/${txId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete transaction.');
      setTransactions((prev) => prev.filter((tx) => tx.id !== txId));
      setSummary(data.summary);
      setConfirmDeleteTxId(null);
      if (editingTxId === txId) resetTxForm();
      loadAudit();
      router.refresh();
    } catch (err) {
      setHistoryError(err.message || 'Could not delete transaction.');
    } finally {
      setDeletingTxId(null);
    }
  };

  const loadAudit = useCallback(async () => {
    if (!isTransactionType) return;
    try {
      const res = await fetch(`/api/investments/${i.id}/transactions/audit`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load transaction activity.');
      setAuditEvents(data.events || []);
      setAuditError('');
    } catch (err) {
      setAuditError(err.message || 'Could not load transaction activity.');
    }
  }, [i.id, isTransactionType]);

  useEffect(() => { loadAudit(); }, [loadAudit]);

  const monthlyPct = (Number(i.rate_pct) / 12).toFixed(3);

  const chitSummary = chitType && i.chit_details
    ? summarizeChitPick(i.chit_details, i.tenure_months, i.chit_details.pick_month)
    : null;
  const chitComparison = chitType && i.chit_details ? compareAllPickMonths(i.chit_details, i.tenure_months) : [];
  const chitPreview = chitComparison.find((r) => r.pick_month === chitPreviewMonth) || null;

  let totalInvested = Number(i.amount);
  if (chitType && chitSummary) totalInvested = Number(chitSummary.total_paid);
  else if (freq === 'monthly' && i.tenure_months) totalInvested = Number(i.amount) * Number(i.tenure_months);
  else if (freq === 'yearly' && i.tenure_months) totalInvested = Number(i.amount) * Math.floor(Number(i.tenure_months) / 12);

  const flexiRd = isFlexiRd(i);
  const amountLabel = forLiquidity ? 'Balance' : flexiRd ? 'Total deposited' : chitType ? 'Chit value' : freq === 'monthly' ? 'Monthly contribution' : freq === 'yearly' ? 'Yearly contribution' : 'Amount';
  const freqSuffix = chitType ? '' : freq === 'monthly' ? '/mo' : freq === 'yearly' ? '/yr' : '';

  const daysLeft = daysUntilMaturity(i.maturity_date);
  const maturityMatured = daysLeft !== null && daysLeft <= 0;
  const maturityUrgent = daysLeft !== null && daysLeft > 0 && daysLeft <= 30;
  const maturityWarning = daysLeft !== null && daysLeft > 30 && daysLeft <= 90;

  const schedule = isRecurring ? buildSchedule(i) : [];
  const paidCount = schedule.filter((s) => paymentRecords[s.period_label]?.paid).length;
  const schemeGramsHeld = schedule.reduce((sum, slot) => {
    const record = paymentRecords[slot.period_label];
    if (!record?.paid) return sum;
    return sum + Number(record.grams || 0);
  }, 0);
  const totalPaid = schedule.reduce((sum, s) => {
    if (!paymentRecords[s.period_label]?.paid) return sum;
    return sum + Number(paymentRecords[s.period_label]?.amount ?? s.amount ?? 0);
  }, 0);
  const withdrawnTotal = withdrawals.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const planNow = { ...i, partial_withdrawals: withdrawals };
  // Set once some or all of a chit's prize has been used; what is left of it is the saving.
  const prizeLeft = chitSpentPrizeHeld(planNow);
  const stillInvested = prizeLeft ?? Math.max(0, (isRecurring ? totalPaid : Number(i.amount || 0)) - withdrawnTotal);
  const chitTaken = chitPrizeReachedOn(i);
  const withdrawable = withdrawalLimit(planNow, { paidTotal: totalPaid, withdrawnOn: withdrawalDate });
  const monthlyInt = ((isRecurring ? Number(i.amount) : stillInvested) * Number(i.rate_pct)) / 100 / 12;
  const scheduleTotal = schedule.reduce((sum, s) => sum + Number(s.amount || 0), 0) || totalInvested;
  const expectedPaid = (() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return schedule.filter((s) => new Date(s.due_date) <= today).length;
  })();
  const planProgress = tenureProgress(isRecurring && paymentsLoaded
    ? {
      ...i,
      payment_schedule_length: schedule.length,
      payment_paid_count: paidCount,
      payment_overdue_count: Math.max(0, expectedPaid - paidCount),
    }
    : i);

  const currentSummary = summary || {
    total_units: 0,
    invested_amount: 0,
    redeemed_amount: 0,
    dividend_amount: 0,
    realized_gain_loss: 0,
    remaining_cost_basis: 0,
    average_buy_price: 0,
    current_value: 0,
    is_closed: false,
  };

  const investedOverride = isRecurring
    ? (paymentsLoaded ? Math.max(0, totalPaid - (withdrawnTotal - chitPrizeWithdrawnAsOf(planNow))) : undefined)
    : (withdrawnTotal > 0 ? stillInvested : undefined);

  const closurePreview = useMemo(() => {
    if (lifecycleStatus === LIFECYCLE_STATUSES.ACTIVE) return null;
    return computePrematureClosurePreview(i, {
      closureDate,
      appliedRatePct: isTransactionType ? undefined : Number(appliedRatePct || i.rate_pct || 0),
      penaltyAmount: Number(lifecyclePenaltyAmount || 0),
      penaltyPct: Number(lifecyclePenaltyPct || 0),
      investedOverride,
    }, currentSummary);
  }, [
    appliedRatePct,
    closureDate,
    currentSummary,
    i,
    investedOverride,
    isTransactionType,
    lifecyclePenaltyAmount,
    lifecyclePenaltyPct,
    lifecycleStatus,
  ]);

  useEffect(() => {
    if (lifecycleStatus === LIFECYCLE_STATUSES.ACTIVE) return;
    if (closureAmount.trim() !== '') return;
    if (closurePreview?.closureValue != null) {
      setClosureAmount(String(closurePreview.closureValue));
    }
  }, [closureAmount, closurePreview, lifecycleStatus]);

  const saveClosure = async (e) => {
    e.preventDefault();
    setClosureError('');
    setSavingClosure(true);
    try {
      const res = await fetch(`/api/investments/${i.id}/closure`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lifecycle_status: lifecycleStatus,
          closure_date: lifecycleStatus === LIFECYCLE_STATUSES.ACTIVE ? null : closureDate,
          closure_amount: lifecycleStatus === LIFECYCLE_STATUSES.ACTIVE ? null : Number(closureAmount || closurePreview?.closureValue || 0),
          applied_rate_pct: isTransactionType ? null : Number(appliedRatePct || i.rate_pct || 0),
          penalty_amount: isTransactionType ? null : Number(lifecyclePenaltyAmount || 0),
          penalty_pct: isTransactionType ? null : Number(lifecyclePenaltyPct || 0),
          closure_notes: closureNotes,
          invested_override: investedOverride,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save closure details.');
      router.refresh();
    } catch (err) {
      setClosureError(err.message || 'Could not save closure details.');
    } finally {
      setSavingClosure(false);
    }
  };

  const selectedType = txForm.transaction_type;
  // A scheme purchase is mostly paid by its earlier instalments, so it never lowers a balance.
  const showCashFrom = selectedType === 'buy' && !isMetalScheme && !(metalType && purchaseMode === 'scheme');
  const showUnitsAndPrice = !['dividend', 'bonus', 'split'].includes(selectedType);
  const showCashAmount = selectedType === 'dividend';
  const showUnitOnly = ['bonus', 'split'].includes(selectedType);
  const metalBuyType = metalType && selectedType === 'buy';

  const metalPricing = useMemo(() => {
    if (!metalBuyType) return null;

    return computeMetalPurchasePricing({
      units: Number(txForm.units || 0),
      price: Number(txForm.price_per_unit || 0),
      purchaseMode,
      schemeStatus,
      schemeActualMakingPct,
      schemeGivenMakingPct,
      schemeBenefitAmount,
      schemeMonths,
      schemeMonthlyAmount,
      schemePaidMonths,
      schemeAccumulatedGrams,
      schemePurchasedGrams,
      makingChargePct,
      useMakingPercent,
      actualMakingValue,
      payableMakingValue,
      useGstSplit,
      gstInputMode,
      sgstPct,
      cgstPct,
      sgstValue,
      cgstValue,
      gstTotalValue,
      prematurePenaltyPct,
      useWastagePercent: i.type_code === 'GOLD' && wastageMode !== 'value',
      wastagePct: i.type_code === 'GOLD' && wastageMode !== 'value' ? wastagePct : 0,
      wastageValue: i.type_code === 'GOLD' && wastageMode === 'value' ? wastageValue : 0,
      stoneValue: i.type_code === 'GOLD' ? stoneValue : 0,
      useDiscountPercent: i.type_code === 'GOLD' && discountMode !== 'value',
      discountPct: i.type_code === 'GOLD' && discountMode !== 'value' ? discountPct : 0,
      discountValue: i.type_code === 'GOLD' && discountMode === 'value' ? discountValue : 0,
    });
  }, [
    cgstPct,
    cgstValue,
    gstInputMode,
    makingChargePct,
    metalBuyType,
    purchaseMode,
    sgstPct,
    sgstValue,
    gstTotalValue,
    useGstSplit,
    useMakingPercent,
    actualMakingValue,
    payableMakingValue,
    prematurePenaltyPct,
    schemeActualMakingPct,
    schemeAccumulatedGrams,
    schemeBenefitAmount,
    schemeGivenMakingPct,
    schemeMonths,
    schemeMonthlyAmount,
    schemePurchasedGrams,
    schemePaidMonths,
    schemeStatus,
    txForm.price_per_unit,
    txForm.units,
    i.type_code,
    discountMode,
    discountPct,
    discountValue,
    stoneValue,
    wastageMode,
    wastagePct,
    wastageValue,
  ]);

  useEffect(() => {
    if (!metalBuyType || !autoCalcCharges || !metalPricing) return;

    setTxForm((prev) => ({
      ...prev,
      charges: metalPricing.payableMakingAmount.toFixed(2),
      taxes: metalPricing.totalGst.toFixed(2),
    }));
    if (useGstSplit) setGstTotalValue(metalPricing.totalGst.toFixed(2));
  }, [autoCalcCharges, metalBuyType, metalPricing, purchaseMode, useGstSplit]);

  const lifecycleClosed = isClosedLifecycleStatus(i.lifecycle_status);

  return (
    <Shell user={user}>
      <div className="px-4 md:px-8 py-5 md:py-6 max-w-3xl mx-auto w-full">
        <button type="button" onClick={() => router.back()} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink mb-4"><Icon name="chevronLeft" size={16} />Back</button>

        {!forLiquidity && !lifecycleClosed && !marketType && (maturityMatured || maturityUrgent || maturityWarning) && (
          <div className={`flex items-start gap-3 rounded-xl p-3.5 mb-4 ${maturityMatured ? 'bg-mint-50 border border-mint-600/30' : maturityUrgent ? 'bg-danger-soft border border-danger/30' : 'bg-honey-50 border border-honey-600/30'}`}>
            <span className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${maturityMatured ? 'bg-mint-50 text-mint-700' : maturityUrgent ? 'bg-honey-50 text-honey-600' : 'bg-sky-50 text-sky-600'}`}><Icon name={maturityMatured ? 'checkCircle' : maturityUrgent ? 'bell' : 'calendar'} size={16} /></span>
            <div>
              <p className={`text-sm font-medium ${maturityMatured ? 'text-mint-700' : maturityUrgent ? 'text-danger' : 'text-honey-600'}`}>
                {maturityMatured ? (daysLeft === 0 ? 'Matures today' : `Matured ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} ago`) : maturityUrgent ? `Matures in ${daysLeft} day${daysLeft === 1 ? '' : 's'}!` : `Matures in ${daysLeft} days`}
              </p>
              <p className="text-xs text-ink-soft mt-0.5">
                {maturityMatured ? 'This investment reached maturity. You can mark closure or plan reinvestment.' : maturityUrgent ? 'This investment is about to mature. Plan your next steps — renew, withdraw, or reinvest.' : 'This investment is maturing soon. Consider your renewal or withdrawal options.'}
              </p>
            </div>
          </div>
        )}

        {lifecycleClosed && (
          <div className={`flex items-start gap-3 rounded-xl p-3.5 mb-4 ${isPrematureWithdrawalStatus(i.lifecycle_status) ? 'bg-danger-soft border border-danger/30' : 'bg-mint-50 border border-mint-600/30'}`}>
            <span className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${isPrematureWithdrawalStatus(i.lifecycle_status) ? 'bg-honey-50 text-honey-600' : 'bg-mint-50 text-mint-700'}`}><Icon name={isPrematureWithdrawalStatus(i.lifecycle_status) ? 'alert' : 'checkCircle'} size={16} /></span>
            <div>
              <p className={`text-sm font-medium ${isPrematureWithdrawalStatus(i.lifecycle_status) ? 'text-danger' : 'text-mint-700'}`}>
                {getLifecycleLabel(i.lifecycle_status)}{i.closure_date ? ` · ${fmtDate(i.closure_date)}` : ''}
              </p>
              <p className="text-xs text-ink-soft mt-0.5">
                {i.closure_amount != null
                  ? <>Received <span className="font-medium text-ink">{inr(i.closure_amount)}</span>{i.penalty_amount ? <> · penalty {inr(i.penalty_amount)}</> : null}{i.interest_loss ? <> · interest loss {inr(i.interest_loss)}</> : null}</>
                  : 'Closure recorded. Add the received amount below if needed.'}
              </p>
            </div>
          </div>
        )}

        <div className="bg-paper-tint rounded-2xl p-5 mb-5">
          <div className="flex items-center gap-2.5">
            {thumbKind ? (
              <span className="h-10 w-10 flex-shrink-0">
                <TypeThumbnail
                  typeCode={i.type_code}
                  customType={i.custom_type}
                  planName={i.plan_name}
                  ratio={planProgress ? planProgress.ratio : null}
                  wilted={Boolean(planProgress?.deducted)}
                  complete={Boolean(planProgress?.complete)}
                />
              </span>
            ) : null}
            <p className="text-xs tracking-wider text-ink-mute uppercase">
              {labelFor(i)}
              {forLiquidity && <span className="ml-2 align-middle text-2xs px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-600 border border-sky-600/30 font-medium tracking-wide">Liquidity</span>}
              {hideFromShare && <HiddenFromLinkBadge className="ml-2" />}
            </p>
          </div>
          {forLiquidity ? (
            <>
              <p className="text-2xl md:text-3xl font-medium tracking-tight mt-1">{inr(i.amount)}</p>
              <p className="text-sm text-ink-soft mt-1">Available in the bank</p>
            </>
          ) : marketType ? (
            <>
              <p className="text-2xl md:text-3xl font-medium tracking-tight mt-1">{inr(currentSummary.remaining_cost_basis || 0)}</p>
              <p className="text-sm text-ink-soft mt-1">{formatUnits(currentSummary.total_units)} units held{currentSummary.is_closed && ' · position closed'}</p>
              <p className="text-sm text-ink-soft mt-1">Invested <span className="font-medium text-ink">{inr(currentSummary.invested_amount || 0)}</span> · Redeemed <span className="font-medium text-ink">{inr(currentSummary.redeemed_amount || 0)}</span></p>
            </>
          ) : isMetalScheme ? (
            <>
              <p className="text-2xl md:text-3xl font-medium tracking-tight mt-1">
                {inr(i.amount)}<span className="text-base text-ink-soft font-normal">{freqSuffix}</span>
              </p>
              <p className="text-sm text-ink-soft mt-1">
                Saved so far <span className="font-medium text-ink">{inr(paymentsLoaded ? stillInvested : 0)}</span>
                <span className="text-ink-mute"> of {inr(scheduleTotal || totalInvested)}</span>
              </p>
              {paymentsLoaded && (
                <p className="text-sm text-ink-soft mt-0.5">
                  <span className="font-medium text-ink">{paidCount}</span>
                  <span className="text-ink-mute">/{schedule.length} months paid</span>
                </p>
              )}
              <p className="text-sm text-ink-soft mt-1">
                {formatUnits(schemeGramsHeld || currentSummary.total_units)} g accumulated
                {Number(currentSummary.remaining_cost_basis) > 0 && <> · cost <span className="font-medium text-ink">{inr(currentSummary.remaining_cost_basis)}</span></>}
              </p>
            </>
          ) : metalType ? (
            <>
              <p className="text-2xl md:text-3xl font-medium tracking-tight mt-1">{formatUnits(currentSummary.total_units)} g</p>
              <p className="text-sm text-ink-soft mt-1">Total cost basis <span className="font-medium text-ink">{inr(currentSummary.remaining_cost_basis || 0)}</span></p>
              <p className="text-sm text-ink-soft mt-1">Avg purchase price <span className="font-medium text-honey-600">{inr(currentSummary.average_buy_price || 0)} / g</span></p>
            </>
          ) : isRecurring ? (
            <>
              <p className="text-2xl md:text-3xl font-medium tracking-tight mt-1">
                {chitType ? inr(i.amount) : <>{inr(i.amount)}<span className="text-base text-ink-soft font-normal">{freqSuffix}</span></>}
              </p>
              {chitType && chitSummary && (
                <p className="text-sm text-ink-soft mt-1">
                  Pick month {chitSummary.pick_month} · Prize <span className="font-medium text-ink">{inr(chitSummary.prize)}</span>
                  {' · '}
                  <span className={Number(chitSummary.profit_loss) >= 0 ? 'text-mint-600 font-medium' : 'text-danger font-medium'}>
                    {Number(chitSummary.profit_loss) >= 0 ? '+' : ''}{inr(chitSummary.profit_loss)}
                  </span>
                </p>
              )}
              {paymentsLoaded ? (
                <>
                  <p className="text-sm text-ink-soft mt-1">
                    {prizeLeft != null ? 'Prize still in savings' : 'Still invested'}: <span className="font-medium text-ink">{inr(stillInvested)}</span>
                    <span className="text-ink-mute"> / {inr(prizeLeft != null ? chitSummary?.prize : scheduleTotal)}</span>
                  </p>
                  {withdrawnTotal > 0 && (
                    <p className="text-sm text-ink-soft mt-0.5">
                      Paid <span className="font-medium text-ink">{inr(totalPaid)}</span>
                      <span className="text-ink-mute"> {prizeLeft != null ? '·' : '−'} withdrawn {inr(withdrawnTotal)}</span>
                    </p>
                  )}
                  <p className="text-sm text-ink-soft mt-0.5">
                    <span className="font-medium text-ink">{paidCount}</span>
                    <span className="text-ink-mute">/{schedule.length} {freq === 'yearly' ? 'years' : 'months'} paid</span>
                    {schedule.length - paidCount > 0 && (
                      <span className="text-ink-mute"> · {schedule.length - paidCount} remaining</span>
                    )}
                  </p>
                </>
              ) : (
                <p className="text-sm text-ink-soft mt-1">Total invested: <span className="font-medium text-ink">{inr(totalInvested)}</span></p>
              )}
              <p className="text-sm text-ink-soft mt-1">
                {chitType ? 'Prize' : 'Matures to'}{' '}
                <span className="text-mint-600 font-medium">{inr(chitType || !i.maturity_value ? (i.maturity_value || totalInvested) : maturityAfterWithdrawals(planNow))}</span>
                {i.maturity_date && <> · ends {fmtDate(i.maturity_date)}</>}
              </p>
            </>
          ) : (
            <>
              <p className="text-2xl md:text-3xl font-medium tracking-tight mt-1">{inr(i.amount)}</p>
              {withdrawnTotal > 0 && (
                <p className="text-sm text-ink-soft mt-1">
                  Still invested: <span className="font-medium text-ink">{inr(stillInvested)}</span>
                  <span className="text-ink-mute"> · withdrawn {inr(withdrawnTotal)}</span>
                </p>
              )}
              <p className="text-sm text-ink-soft mt-2">Matures to <span className="text-mint-600 font-medium">{inr(maturityAfterWithdrawals(planNow))}</span>{i.maturity_date && <> on {fmtDate(i.maturity_date)}</>}</p>
            </>
          )}
          <TagList tags={i.tags} hrefFor={(name) => `/investments?tag=${encodeURIComponent(name)}`} className="mt-3" />
        </div>

        <div className="grid md:grid-cols-2 gap-x-8 mb-5">
          <Row label={metalType ? 'Store / source' : 'Bank / platform'} value={i.bank} />
          <Row label={metalType ? 'Item description' : 'Plan'} value={i.plan_name} />
          {(!isTransactionType || forLiquidity || isMetalScheme) && <Row label={amountLabel} value={`${inr(i.amount)}${forLiquidity ? '' : freqSuffix}`} />}
          {!forLiquidity && !isTransactionType && isRecurring && (
            <>
              <Row
                label={prizeLeft != null ? 'Prize still in savings' : 'Still invested'}
                value={paymentsLoaded
                  ? <><span>{inr(stillInvested)}</span><span className="text-ink-soft font-normal"> / {inr(prizeLeft != null ? chitSummary?.prize : scheduleTotal)}</span></>
                  : inr(totalInvested)
                }
              />
              {paymentsLoaded && withdrawnTotal > 0 && (
                <Row label="Withdrawn" value={<span className="text-danger">− {inr(withdrawnTotal)}</span>} />
              )}
            </>
          )}
          {!forLiquidity && chitType && chitSummary && (
            <>
              <Row label="Pick month" value={`Month ${chitSummary.pick_month}`} />
              <Row label="Prize received" value={inr(chitSummary.prize)} />
              {i.chit_details?.prize_use?.mode && i.chit_details.prize_use.mode !== 'kept' && (
                <Row
                  label="Prize used"
                  value={
                    <span className="text-right">
                      {i.chit_details.prize_use.mode === 'spent'
                        ? 'Spent all (not in savings)'
                        : `Kept ${inr(i.chit_details.prize_use.kept_amount || 0)}, spent ${inr(Math.max(0, Number(chitSummary.prize) - Number(i.chit_details.prize_use.kept_amount || 0)))}`}
                      {i.chit_details.prize_use.spent_on ? ` · ${i.chit_details.prize_use.spent_on}` : ''}
                      {i.chit_details.prize_use.note && (
                        <span className="block text-xs text-ink-mute font-normal">{i.chit_details.prize_use.note}</span>
                      )}
                    </span>
                  }
                />
              )}
              <Row
                label="Profit / loss"
                value={
                  <span className={Number(chitSummary.profit_loss) >= 0 ? 'text-mint-600' : 'text-danger'}>
                    {Number(chitSummary.profit_loss) >= 0 ? '+' : ''}{inr(chitSummary.profit_loss)}
                  </span>
                }
              />
              <Row
                label={chitSummary.rate_kind === 'loan' ? 'Loan rate' : 'Savings rate'}
                value={
                  chitSummary.annual_rate_pct == null
                    ? '—'
                    : `${Number(chitSummary.annual_rate_pct).toFixed(2)}% p.a. · ${Number(chitSummary.monthly_rate_pct).toFixed(2)}% /mo`
                }
              />
            </>
          )}
          {!forLiquidity && !isTransactionType && !chitType && <Row label="Rate" value={`${i.rate_pct}% p.a. (≈ ${monthlyPct}%/mo)`} />}
          {!forLiquidity && !isTransactionType && !isRecurring && <Row label="Monthly interest" value={<span className="text-mint-600">{inr(monthlyInt)}</span>} />}
          {!forLiquidity && !isTransactionType && <Row label="Payment frequency" value={flexiRd ? 'Any amount, any day' : frequencyLabel(freq)} />}
          {!forLiquidity && !isTransactionType && <Row label="Tenure" value={`${i.tenure_months} months${i.tenure_days ? ` ${i.tenure_days} days` : ''}`} />}
          {marketType && <Row label="Units held" value={formatUnits(currentSummary.total_units)} />}
          {marketType && <Row label="Average buy price" value={inr(currentSummary.average_buy_price || 0)} />}
          {marketType && <Row label="Invested amount" value={inr(currentSummary.invested_amount || 0)} />}
          {marketType && <Row label="Redeemed amount" value={inr(currentSummary.redeemed_amount || 0)} />}
          {marketType && <Row label="Realized gain / loss" value={<span className={Number(currentSummary.realized_gain_loss || 0) >= 0 ? 'text-mint-600' : 'text-danger'}>{inr(currentSummary.realized_gain_loss || 0)}</span>} />}
          {marketType && <Row label="Remaining cost basis" value={inr(currentSummary.remaining_cost_basis || 0)} />}
          {metalType && <Row label="Weight held" value={`${formatUnits(currentSummary.total_units)} g`} />}
          {metalType && <Row label="Avg purchase price" value={`${inr(currentSummary.average_buy_price || 0)} / g`} />}
          {metalType && <Row label="Total cost (incl. charges)" value={inr(currentSummary.remaining_cost_basis || 0)} />}
          <Row label={forLiquidity ? 'As of' : 'Started'} value={fmtDate(i.start_date)} />
          <div className="flex justify-between py-2.5 border-b border-dashed border-edge text-sm gap-3 items-center">
            <span className="text-ink-soft flex-shrink-0">Goal</span>
            {editingGoal ? (
              <div className="flex items-center gap-2 flex-1 justify-end flex-wrap">
                <select
                  value={goalId}
                  onChange={(e) => setGoalId(e.target.value)}
                  className="field-input text-sm py-1 px-2 flex-1 min-w-0 max-w-[200px]"
                >
                  <option value="">— No goal —</option>
                  {goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                <button onClick={saveGoal} disabled={savingGoal} className="text-xs font-medium text-mint-600 hover:underline disabled:opacity-50">{savingGoal ? 'Saving…' : 'Save'}</button>
                <button onClick={() => { setEditingGoal(false); setGoalId(i.goal_id || ''); setGoalError(''); }} className="text-xs text-ink-mute hover:underline">Cancel</button>
                {goalError && <span className="text-xs text-danger w-full text-right">{goalError}</span>}
              </div>
            ) : (
              <span className="font-medium text-right flex items-center gap-2">
                {i.goal_name ? <Link href="/goals" className="link-more">{i.goal_name}<Icon name="chevronRight" size={14} /></Link> : <span className="text-ink-mute">—</span>}
                <button onClick={() => setEditingGoal(true)} className="text-xs text-ink-mute hover:text-mint-600 transition">change</button>
              </span>
            )}
          </div>
          <Row label="Nominee" value={i.nominee} />
          {isRecurring && !forLiquidity && freq === 'monthly' && i.debit_day && <Row label="Deducted on" value={`Day ${i.debit_day} of each month`} />}
          {isRecurring && !forLiquidity && i.paid_from && <Row label="Paid from" value={i.paid_from} />}
          {planCashUses.length > 0 && (
            <Row
              label="Paid from"
              value={planCashUses.map((use) => (
                <Link key={use.id} href={`/investments/${use.savings_id}`} className="link-more flex justify-end">
                  {use.savings_name}{planCashUses.length > 1 && ` · ${inrPaise(use.amount)}`}<Icon name="chevronRight" size={14} />
                </Link>
              ))}
            />
          )}
          <Row label="Account holder" value={i.account_holder || 'Self'} />
          <div className="flex justify-between py-2.5 border-b border-dashed border-edge text-sm gap-3 items-start">
            <span className="text-ink-soft flex-shrink-0">Purpose</span>
            <span className="flex flex-col items-end gap-0.5 text-right">
              <span className="font-medium">{forLiquidity ? 'Saving for liquidity' : 'Investment'}</span>
              {forLiquidity ? (
                <Link href={`/investments/${i.id}/edit`} className="link-more text-xs">Change to an investment</Link>
              ) : (
                <button type="button" onClick={togglePurpose} disabled={savingPurpose} className="link-more text-xs disabled:opacity-50">
                  {savingPurpose ? 'Saving…' : 'Save as bank balance'}
                </button>
              )}
              {purposeError && <span className="block text-xs text-danger mt-1">{purposeError}</span>}
            </span>
          </div>
          <div className="flex justify-between py-2.5 border-b border-dashed border-edge text-sm gap-3 items-start">
            <span className="text-ink-soft flex-shrink-0">Share link</span>
            <span className="flex flex-col items-end gap-0.5 text-right">
              <span className="font-medium">{hideFromShare ? 'Hidden, only you see this' : 'Shown on your view link'}</span>
              <button type="button" onClick={toggleShare} disabled={savingShare} className="link-more text-xs disabled:opacity-50">
                {savingShare ? 'Saving…' : hideFromShare ? 'Show on link' : 'Hide from link'}
              </button>
              {shareError && <span role="alert" className="block text-xs text-danger mt-1">{shareError}</span>}
            </span>
          </div>
          {!forLiquidity && !isTransactionType && <Row label="Auto-renew" value={i.auto_renew ? <span className="text-mint-600">on · reminder 30d before</span> : 'off'} />}
          {isTransactionType && !metalType && <Row label="Position" value={currentSummary.is_closed ? 'Closed' : 'Active'} />}
          <Row label="Lifecycle" value={getLifecycleLabel(i.lifecycle_status || LIFECYCLE_STATUSES.ACTIVE)} />
        </div>

        {realReturns && (
          <section className="mb-5">
            <RealReturnsPanel result={realReturns} holder={i.account_holder} />
            <p className="text-xs text-ink-mute mt-2 flex flex-wrap gap-x-2">
              <span>
                {i.tax_slab_pct == null ? 'Using your default tax slab and inflation.' : 'Tax slab and inflation saved with this investment.'}
              </span>
              <Link href={`/investments/${i.id}/edit`} className="link-more">Change tax or inflation</Link>
            </p>
          </section>
        )}

        <section className="mb-5 bg-paper-card border border-edge rounded-2xl p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <p className="text-sm font-medium">Closure & premature withdrawal</p>
              <p className="text-xs text-ink-soft mt-0.5">Applies to FD, RD, PPF, mutual funds, gold schemes, and other plans.</p>
            </div>
          </div>
          {closureError && <p className="text-xs text-danger mb-3">{closureError}</p>}
          <form onSubmit={saveClosure} className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-ink-soft mb-1.5">Status</label>
              <select value={lifecycleStatus} onChange={(e) => setLifecycleStatus(e.target.value)} className="field-input">
                {LIFECYCLE_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            {lifecycleStatus !== LIFECYCLE_STATUSES.ACTIVE && (
              <>
                <div>
                  <label className="block text-xs text-ink-soft mb-1.5">Closure date</label>
                  <input type="date" value={closureDate} onChange={(e) => setClosureDate(e.target.value)} className="field-input" />
                </div>
                {!isTransactionType && (
                  <>
                    <div>
                      <label className="block text-xs text-ink-soft mb-1.5">Contracted ROI (% p.a.)</label>
                      <input type="number" step="0.01" value={Number(i.rate_pct || 0)} readOnly className="field-input bg-paper-tint text-ink-soft" />
                    </div>
                    <div>
                      <label className="block text-xs text-ink-soft mb-1.5">Effective ROI on exit (% p.a.)</label>
                      <input type="number" step="0.01" value={appliedRatePct} onChange={(e) => setAppliedRatePct(e.target.value)} className="field-input" />
                      <p className="text-2xs text-ink-mute mt-1">Bank card rate applied on premature closure (e.g. SBI effective ROI).</p>
                    </div>
                    <div>
                      <label className="block text-xs text-ink-soft mb-1.5">Penalty (₹)</label>
                      <input type="number" min="0" step="0.01" value={lifecyclePenaltyAmount} onChange={(e) => setLifecyclePenaltyAmount(e.target.value)} className="field-input" />
                    </div>
                    <div>
                      <label className="block text-xs text-ink-soft mb-1.5">Penalty on interest (%) <span className="text-2xs text-ink-mute">optional fallback</span></label>
                      <input type="number" min="0" step="0.01" value={lifecyclePenaltyPct} onChange={(e) => setLifecyclePenaltyPct(e.target.value)} className="field-input" />
                      <p className="text-2xs text-ink-mute mt-1">Used only when penalty ₹ is zero.</p>
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-xs text-ink-soft mb-1.5">Closure amount (₹)</label>
                  <input type="number" min="0" step="0.01" value={closureAmount} onChange={(e) => setClosureAmount(e.target.value)} className="field-input" placeholder={closurePreview?.closureValue != null ? String(closurePreview.closureValue) : '0'} />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs text-ink-soft mb-1.5">Notes <span className="text-2xs text-ink-mute">optional</span></label>
                  <textarea rows="2" value={closureNotes} onChange={(e) => setClosureNotes(e.target.value)} className="field-input" placeholder="Penalty terms, reference number, reinvestment plan…" />
                </div>
                {closurePreview && (
                  <div className="md:col-span-2 rounded-xl border border-edge bg-paper-tint px-3 py-3 text-sm space-y-1.5">
                    <p className="text-xs tracking-wider text-ink-mute uppercase">Review closure details</p>
                    {closurePreview.kind === 'rate_based' ? (
                      <>
                        <div className="flex justify-between"><span className="text-ink-soft">Principal amount</span><span className="font-medium">{inr(closurePreview.investedPrincipal)}</span></div>
                        <div className="flex justify-between"><span className="text-ink-soft">Closure amount</span><span className="font-medium text-mint-600">{inr(closurePreview.closureValue)}</span></div>
                        <div className="flex justify-between"><span className="text-ink-soft">Contracted ROI</span><span className="font-medium">{closurePreview.contractedRatePct.toFixed(2)}%</span></div>
                        <div className="flex justify-between"><span className="text-ink-soft">Effective ROI</span><span className="font-medium">{closurePreview.effectiveRatePct.toFixed(2)}%</span></div>
                        <div className="flex justify-between"><span className="text-ink-soft">Interest at contracted rate</span><span className="font-medium">{inr(closurePreview.interestAtContractedRate)}</span></div>
                        <div className="flex justify-between"><span className="text-ink-soft">Interest at effective rate</span><span className="font-medium text-mint-600">{inr(closurePreview.interestAtEffectiveRate)}</span></div>
                        {isPrematureWithdrawalStatus(lifecycleStatus) && (
                          <div className="rounded-xl border border-honey-600/30 bg-honey-50 px-3 py-2.5 mt-2 text-xs text-honey-700">
                            You will lose <span className="font-medium">{inr(closurePreview.interestLoss)}</span> by closing prematurely now.
                            {closurePreview.penaltyAmount > 0 && (
                              <> Additionally a penalty of <span className="font-medium">{inr(closurePreview.penaltyAmount)}</span> is applicable.</>
                            )}
                          </div>
                        )}
                        <div className="flex justify-between pt-1 border-t border-edge"><span className="text-ink-soft">Total premature cost (loss + penalty)</span><span className="font-medium text-danger">{inr(closurePreview.totalPrematureCost)}</span></div>
                        <div className="flex justify-between"><span className="text-ink-soft">Benefit forfeited vs full maturity</span><span className="font-medium text-danger">{inr(closurePreview.benefitForfeited)}</span></div>
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between"><span className="text-ink-soft">Total invested</span><span className="font-medium">{inr(closurePreview.investedPrincipal)}</span></div>
                        <div className="flex justify-between"><span className="text-ink-soft">Redeemed / received</span><span className="font-medium">{inr(closurePreview.closureValue)}</span></div>
                        {closurePreview.realizedGainLoss != null && (
                          <div className="flex justify-between"><span className="text-ink-soft">Realized gain / loss</span><span className={`font-medium ${Number(closurePreview.realizedGainLoss) >= 0 ? 'text-mint-600' : 'text-danger'}`}>{inr(closurePreview.realizedGainLoss)}</span></div>
                        )}
                        {isTransactionType && !closurePreview.isFullyRedeemed && isPrematureWithdrawalStatus(lifecycleStatus) && (
                          <p className="text-xs text-honey-700 pt-1">Redeem or sell all units before saving premature withdrawal for market holdings.</p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
            <div className="md:col-span-2 flex justify-end">
              <button type="submit" disabled={savingClosure} className="btn-primary py-2 px-4 rounded-lg text-sm font-medium">{savingClosure ? 'Saving…' : 'Save closure details'}</button>
            </div>
          </form>
        </section>

        {!forLiquidity && chitType && chitSummary && chitComparison.length > 0 && (
          <section className="mb-5">
            <p className="text-xs tracking-wider text-ink-mute uppercase mb-2">Savings or loan?</p>
            <div className="bg-paper-tint rounded-xl p-3.5 text-sm mb-3 space-y-1.5">
              <p>{chitPickSentence(chitSummary, { actual: true })}</p>
              {chitPreview && chitPreview.pick_month !== chitSummary.pick_month && (
                <p className="text-ink-soft">
                  {chitPickSentence(chitPreview)}{' '}
                  {(() => {
                    const diff = Number(chitPreview.profit_loss) - Number(chitSummary.profit_loss);
                    if (!diff) return null;
                    return (
                      <span className={diff > 0 ? 'text-mint-600 font-medium' : 'text-danger font-medium'}>
                        {diff > 0 ? `${inr(diff)} better` : `${inr(-diff)} worse`} than your pick.
                      </span>
                    );
                  })()}
                </p>
              )}
            </div>
            <ChitPickTable
              rows={chitComparison}
              selectedMonth={chitPreviewMonth}
              actualMonth={chitSummary.pick_month}
              onSelect={setChitPreviewMonth}
            />
          </section>
        )}

        {isTransactionType && (
          <section className="mb-5 space-y-4">
            {marketType && (
              <div>
                <p className="text-xs tracking-wider text-ink-mute uppercase mb-2">Transaction summary</p>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                  <SummaryCard label="Units held" value={formatUnits(currentSummary.total_units)} />
                  <SummaryCard label="Avg cost" value={inr(currentSummary.average_buy_price || 0)} />
                  <SummaryCard label="Realized P/L" value={inr(currentSummary.realized_gain_loss || 0)} tone={Number(currentSummary.realized_gain_loss || 0) >= 0 ? 'text-mint-600' : 'text-danger'} />
                  <SummaryCard label="Invested" value={inr(currentSummary.invested_amount || 0)} />
                  <SummaryCard label="Redeemed" value={inr(currentSummary.redeemed_amount || 0)} />
                  <SummaryCard label="Dividends" value={inr(currentSummary.dividend_amount || 0)} />
                </div>
              </div>
            )}
            {metalType && (
              <div>
                <p className="text-xs tracking-wider text-ink-mute uppercase mb-2">Metal summary</p>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                  <SummaryCard label="Weight held" value={`${formatUnits(currentSummary.total_units)} g`} />
                  <SummaryCard label="Avg price / g" value={inr(currentSummary.average_buy_price || 0)} />
                  <SummaryCard label="Total cost" value={inr(currentSummary.remaining_cost_basis || 0)} />
                </div>
              </div>
            )}

            {metalType && !isMetalScheme && (
              <form onSubmit={saveSchemePlan} className="bg-paper-card border border-edge rounded-2xl p-4">
                <p className="text-sm font-medium">Accumulate monthly, like a recurring deposit</p>
                <p className="text-xs text-ink-soft mt-1">Start the scheme now. Each month can be marked paid. The purchase stays here for when you convert the balance.</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
                  <div>
                    <label className="block text-xs text-ink-soft mb-1">Scheme months</label>
                    <input type="number" min="1" step="1" value={schemePlanMonths} onChange={(e) => setSchemePlanMonths(e.target.value)} className="field-input" />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-soft mb-1">Monthly payment (₹)</label>
                    <input type="number" min="0" step="0.01" value={schemePlanMonthly} onChange={(e) => setSchemePlanMonthly(e.target.value)} className="field-input" />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-soft mb-1">Months already paid</label>
                    <input type="number" min="0" step="1" value={schemePlanPaid} onChange={(e) => setSchemePlanPaid(e.target.value)} className="field-input" />
                  </div>
                </div>
                {schemePlanError && <p className="text-xs text-danger mt-2">{schemePlanError}</p>}
                <div className="flex justify-end mt-3">
                  <button type="submit" disabled={savingSchemePlan} className="btn-primary py-2 px-4 rounded-lg text-sm font-medium">{savingSchemePlan ? 'Saving…' : 'Start monthly scheme'}</button>
                </div>
              </form>
            )}

            {(!isMetalScheme || lifecycleClosed || editingTxId || showSchemePurchase) ? (
            <div ref={txFormRef} className={`bg-paper-card border rounded-2xl p-4 scroll-mt-4 ${editingTxId ? 'border-sky-600/40 ring-2 ring-sky-600/10' : 'border-edge'}`}>
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-medium">{editingTxId ? 'Edit transaction' : (metalType ? 'Add purchase / sale' : 'Add transaction')}</p>
                {editingTxId
                  ? <button type="button" onClick={() => { resetTxForm(); setTransactionError(''); }} className="text-xs text-sky-700 hover:underline">Cancel edit</button>
                  : <span className="text-xs text-ink-soft">{metalType ? 'Purchase, sell' : 'Buy, redeem, switch, dividend'}</span>}
              </div>
              {transactionError && <p className="text-xs text-danger mb-3">{transactionError}</p>}
              {metalType && (
                <div className="mb-3 rounded-xl border border-honey-600/25 bg-honey-50 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-honey-700 font-medium">Accumulated so far: {formatUnits(currentSummary.total_units)} g</span>
                    <span className="text-honey-700">Cost basis: {inr(currentSummary.remaining_cost_basis || 0)}</span>
                  </div>
                </div>
              )}
              <form onSubmit={submitTransaction} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-ink-soft mb-1.5">Transaction type</label>
                  <select value={txForm.transaction_type} onChange={(e) => setTxForm((prev) => ({ ...prev, transaction_type: e.target.value }))} className="field-input">
                    {(metalType ? METAL_TRANSACTION_TYPES : MARKET_TRANSACTION_TYPES).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-ink-soft mb-1.5">{metalType ? 'Date of purchase' : 'Trade date'}</label>
                  <input type="date" value={txForm.trade_date} onChange={(e) => setTxForm((prev) => ({ ...prev, trade_date: e.target.value }))} className="field-input" />
                </div>
                {(showUnitsAndPrice || showUnitOnly) && (
                  <div>
                    <label className="block text-xs text-ink-soft mb-1.5">{metalType ? 'Weight (grams)' : 'Units'}</label>
                    <input type="number" step={metalType ? '0.001' : '0.000001'} value={txForm.units} onChange={(e) => setTxForm((prev) => ({ ...prev, units: e.target.value }))} className="field-input" />
                  </div>
                )}
                {showUnitsAndPrice && (
                  <div>
                    <label className="block text-xs text-ink-soft mb-1.5">{metalType ? 'Price per gram (₹)' : 'Price / NAV per unit (₹)'}</label>
                    <input type="number" step="0.01" value={txForm.price_per_unit} onChange={(e) => setTxForm((prev) => ({ ...prev, price_per_unit: e.target.value }))} className="field-input" />
                  </div>
                )}
                {showCashAmount && (
                  <div>
                    <label className="block text-xs text-ink-soft mb-1.5">Dividend amount (₹)</label>
                    <input type="number" step="0.01" value={txForm.cash_amount} onChange={(e) => setTxForm((prev) => ({ ...prev, cash_amount: e.target.value }))} className="field-input" />
                  </div>
                )}
                {!showUnitOnly && (
                  <>
                    {metalBuyType && (
                      <>
                        <div className="md:col-span-2">
                          <label className="block text-xs text-ink-soft mb-1.5">Purchase method</label>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => setPurchaseMode('general')} className={`chip ${purchaseMode === 'general' ? 'on' : ''}`}>General purchase</button>
                            <button type="button" onClick={() => setPurchaseMode('scheme')} className={`chip ${purchaseMode === 'scheme' ? 'on' : ''}`}>Scheme purchase</button>
                          </div>
                        </div>

                        <div className={purchaseMode === 'general' ? 'md:col-span-2' : ''}>
                          <label className="block text-xs text-ink-soft mb-1.5">Making charges</label>
                          <select
                            value={useMakingPercent ? 'percentage' : 'value'}
                            onChange={(e) => {
                              const nextIsPercent = e.target.value === 'percentage';
                              if (!nextIsPercent && metalPricing) {
                                setActualMakingValue((prev) => (Number(prev) > 0 ? prev : metalPricing.actualMakingAmount.toFixed(2)));
                                setPayableMakingValue((prev) => (Number(prev) > 0 ? prev : metalPricing.payableMakingAmount.toFixed(2)));
                              }
                              setUseMakingPercent(nextIsPercent);
                              setAutoCalcCharges(true);
                            }}
                            className="field-input"
                          >
                            <option value="percentage">Percent of metal value</option>
                            <option value="value">Rupee amount on the bill</option>
                          </select>
                          <p className="text-xs text-ink-mute mt-1">
                            {purchaseMode === 'general'
                              ? (i.type_code === 'GOLD'
                                ? 'Direct purchase. GST is calculated on gold value, wastage, stone, and making charges, after any discount.'
                                : 'Direct purchase, with no scheme discount. GST is calculated on metal value plus making charges.')
                              : 'Use a percent when the bill shows a rate, or the rupee amount printed on the bill. Scheme purchases can compare the normal charge with the lower scheme charge.'}
                          </p>
                        </div>
                        {purchaseMode === 'general' ? (
                          useMakingPercent ? (
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Making charge (%)</label>
                              <input
                                type="number"
                                step="0.01"
                                value={makingChargePct}
                                onChange={(e) => { setMakingChargePct(e.target.value); setAutoCalcCharges(true); }}
                                className="field-input"
                              />
                            </div>
                          ) : (
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Making charges (₹)</label>
                              <input
                                type="number"
                                step="0.01"
                                value={actualMakingValue}
                                onChange={(e) => {
                                  setActualMakingValue(e.target.value);
                                  setPayableMakingValue(e.target.value);
                                  setAutoCalcCharges(true);
                                }}
                                className="field-input"
                              />
                            </div>
                          )
                        ) : useMakingPercent ? (
                          <>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Normal making charge (%)</label>
                              <input
                                type="number"
                                step="0.01"
                                value={schemeActualMakingPct}
                                onChange={(e) => { setSchemeActualMakingPct(e.target.value); setAutoCalcCharges(true); }}
                                className="field-input"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Scheme making charge (%)</label>
                              <input
                                type="number"
                                step="0.01"
                                value={schemeGivenMakingPct}
                                onChange={(e) => {
                                  setSchemeGivenMakingPct(e.target.value);
                                  setMakingChargePct(e.target.value);
                                  setAutoCalcCharges(true);
                                }}
                                className="field-input"
                              />
                            </div>
                          </>
                        ) : (
                          <>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Normal making charge (₹)</label>
                              <input type="number" step="0.01" value={actualMakingValue} onChange={(e) => { setActualMakingValue(e.target.value); setAutoCalcCharges(true); }} className="field-input" />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Making charge you pay (₹)</label>
                              <input type="number" step="0.01" value={payableMakingValue} onChange={(e) => { setPayableMakingValue(e.target.value); setAutoCalcCharges(true); }} className="field-input" />
                            </div>
                          </>
                        )}

                        {i.type_code === 'GOLD' && (
                          <MetalWastageDiscountFields
                            wastageMode={wastageMode}
                            onWastageMode={(mode) => {
                              if (mode === 'value' && metalPricing) {
                                setWastageValue((prev) => (Number(prev) > 0 ? prev : metalPricing.wastageAmount.toFixed(2)));
                              }
                              setWastageMode(mode);
                              setAutoCalcCharges(true);
                            }}
                            wastagePct={wastagePct}
                            onWastagePct={(value) => { setWastagePct(value); setAutoCalcCharges(true); }}
                            wastageValue={wastageValue}
                            onWastageValue={(value) => { setWastageValue(value); setAutoCalcCharges(true); }}
                            stoneValue={stoneValue}
                            onStoneValue={(value) => { setStoneValue(value); setAutoCalcCharges(true); }}
                            discountMode={discountMode}
                            onDiscountMode={(mode) => {
                              if (mode === 'value' && metalPricing) {
                                setDiscountValue((prev) => (Number(prev) > 0 ? prev : metalPricing.billDiscountAmount.toFixed(2)));
                              }
                              setDiscountMode(mode);
                              setAutoCalcCharges(true);
                            }}
                            discountPct={discountPct}
                            onDiscountPct={(value) => { setDiscountPct(value); setAutoCalcCharges(true); }}
                            discountValue={discountValue}
                            onDiscountValue={(value) => { setDiscountValue(value); setAutoCalcCharges(true); }}
                            pricing={metalPricing}
                          />
                        )}

                        <div className="md:col-span-2 rounded-xl border border-edge bg-paper px-3 py-2.5">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-xs text-ink-soft mb-1">GST style</label>
                              <select value={useGstSplit ? 'split' : 'total'} onChange={(e) => { setUseGstSplit(e.target.value === 'split'); setAutoCalcCharges(true); }} className="field-input">
                                <option value="split">SGST + CGST split</option>
                                <option value="total">Single GST total</option>
                              </select>
                            </div>
                            {useGstSplit ? (
                              <div>
                                <label className="block text-xs text-ink-soft mb-1">GST input mode</label>
                                <select value={gstInputMode} onChange={(e) => { setGstInputMode(e.target.value); setAutoCalcCharges(true); }} className="field-input">
                                  <option value="percentage">Enter %</option>
                                  <option value="value">Enter ₹ values</option>
                                </select>
                              </div>
                            ) : (
                              <div>
                                <label className="block text-xs text-ink-soft mb-1">GST total value (₹)</label>
                                <input type="number" step="0.01" value={gstTotalValue} onChange={(e) => { setGstTotalValue(e.target.value); setAutoCalcCharges(true); }} className="field-input" />
                              </div>
                            )}
                          </div>
                          {useGstSplit && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2">
                              <div>
                                <label className="block text-xs text-ink-soft mb-1">SGST {gstInputMode === 'percentage' ? '(%)' : '(₹)'}</label>
                                <input type="number" step="0.01" value={gstInputMode === 'percentage' ? sgstPct : sgstValue} onChange={(e) => {
                                  if (gstInputMode === 'percentage') setSgstPct(e.target.value);
                                  else setSgstValue(e.target.value);
                                  setAutoCalcCharges(true);
                                }} className="field-input" />
                              </div>
                              <div>
                                <label className="block text-xs text-ink-soft mb-1">CGST {gstInputMode === 'percentage' ? '(%)' : '(₹)'}</label>
                                <input type="number" step="0.01" value={gstInputMode === 'percentage' ? cgstPct : cgstValue} onChange={(e) => {
                                  if (gstInputMode === 'percentage') setCgstPct(e.target.value);
                                  else setCgstValue(e.target.value);
                                  setAutoCalcCharges(true);
                                }} className="field-input" />
                              </div>
                            </div>
                          )}
                          <div className="mt-2 text-xs text-ink-mute">
                            {metalPricing
                              ? `GST on ${i.type_code === 'GOLD' ? 'gold, wastage, stone, and making, after discount' : 'metal + making'}: SGST ${metalPricing.derivedSgstPct.toFixed(2)}% (${inrPaise(metalPricing.sgstAmount)}), CGST ${metalPricing.derivedCgstPct.toFixed(2)}% (${inrPaise(metalPricing.cgstAmount)}), Total ${metalPricing.totalGstPct.toFixed(2)}% (${inrPaise(metalPricing.totalGst)})`
                              : 'Enter weight and price to view GST conversion.'}
                          </div>
                        </div>

                        {purchaseMode === 'scheme' && (
                          <>
                            <div className="md:col-span-2 rounded-xl border border-honey-600/30 bg-honey-50 px-3 py-2.5 text-sm">
                              <p className="font-medium text-honey-700">Scheme details</p>
                              <p className="text-xs text-honey-700/80 mt-1">Compare general vs scheme purchase to see savings or loss.</p>
                            </div>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Actual making charge (%)</label>
                              <input type="number" step="0.01" value={schemeActualMakingPct} onChange={(e) => setSchemeActualMakingPct(e.target.value)} className="field-input" />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Scheme making charge (%)</label>
                              <input type="number" step="0.01" value={schemeGivenMakingPct} onChange={(e) => { setSchemeGivenMakingPct(e.target.value); setMakingChargePct(e.target.value); setAutoCalcCharges(true); }} className="field-input" />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Extra scheme benefit (₹)</label>
                              <input type="number" step="0.01" value={schemeBenefitAmount} onChange={(e) => setSchemeBenefitAmount(e.target.value)} className="field-input" />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Scheme accumulated grams</label>
                              <input type="number" step="0.001" value={schemeAccumulatedGrams} onChange={(e) => setSchemeAccumulatedGrams(e.target.value)} className="field-input" placeholder="2.499" />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Purchased grams</label>
                              <input type="number" step="0.001" value={schemePurchasedGrams} onChange={(e) => setSchemePurchasedGrams(e.target.value)} className="field-input" placeholder="2.582" />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-soft mb-1.5">Scheme status</label>
                              <select value={schemeStatus} onChange={(e) => setSchemeStatus(e.target.value)} className="field-input">
                                {SCHEME_STATUS_OPTIONS.map((option) => (
                                  <option key={option.value} value={option.value}>{option.label}</option>
                                ))}
                              </select>
                            </div>

                            {schemeNeedsTracking(schemeStatus) && (
                              <>
                                <div>
                                  <label className="block text-xs text-ink-soft mb-1.5">Scheme months</label>
                                  <input type="number" min="1" step="1" value={schemeMonths} onChange={(e) => setSchemeMonths(e.target.value)} className="field-input" />
                                </div>
                                <div>
                                  <label className="block text-xs text-ink-soft mb-1.5">Monthly payment (₹)</label>
                                  <input type="number" min="0" step="0.01" value={schemeMonthlyAmount} onChange={(e) => setSchemeMonthlyAmount(e.target.value)} className="field-input" />
                                </div>
                                <div>
                                  <label className="block text-xs text-ink-soft mb-1.5">Months paid</label>
                                  <input type="number" min="0" step="1" value={schemePaidMonths} onChange={(e) => setSchemePaidMonths(e.target.value)} className="field-input" />
                                </div>
                                {isPrematureWithdrawal(schemeStatus) && (
                                  <div>
                                    <label className="block text-xs text-ink-soft mb-1.5">Withdrawal penalty (%)</label>
                                    <input type="number" min="0" step="0.01" value={prematurePenaltyPct} onChange={(e) => setPrematurePenaltyPct(e.target.value)} className="field-input" placeholder="0" />
                                  </div>
                                )}
                              </>
                            )}


                          </>
                        )}
                      </>
                    )}

                    <div>
                      <label className="block text-xs text-ink-soft mb-1.5">{metalBuyType ? 'Making charge amount (₹)' : 'Charges (₹)'}</label>
                      <input type="number" step="0.01" value={metalBuyType ? (useMakingPercent ? (metalPricing ? metalPricing.payableMakingAmount.toFixed(2) : '0.00') : actualMakingValue) : txForm.charges} onChange={(e) => {
                        const value = e.target.value;
                        setTxForm((prev) => ({ ...prev, charges: value }));
                        if (metalBuyType) {
                          setUseMakingPercent(false);
                          setActualMakingValue(value);
                          setPayableMakingValue(value);
                          setAutoCalcCharges(true);
                        }
                      }} className="field-input" />
                    </div>
                    {metalBuyType ? (
                      <div>
                        <label className="block text-xs text-ink-soft mb-1.5">GST total (SGST + CGST) (₹)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={useGstSplit ? (metalPricing ? metalPricing.totalGst.toFixed(2) : '0.00') : gstTotalValue}
                          onChange={(e) => {
                            setTxForm((prev) => ({ ...prev, taxes: e.target.value }));
                            setGstTotalValue(e.target.value);
                            setUseGstSplit(false);
                            setAutoCalcCharges(true);
                          }}
                          className="field-input"
                        />
                        <button type="button" onClick={() => {
                          setUseGstSplit(true);
                          setGstInputMode('percentage');
                          setSgstPct((prev) => (Number(prev) > 0 ? prev : '1.5'));
                          setCgstPct((prev) => (Number(prev) > 0 ? prev : '1.5'));
                          setAutoCalcCharges(true);
                        }} className="mt-1 text-xs text-sky-700 hover:underline">Use auto-calculated values</button>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs text-ink-soft mb-1.5">Taxes (₹)</label>
                        <input type="number" step="0.01" value={txForm.taxes} onChange={(e) => setTxForm((prev) => ({ ...prev, taxes: e.target.value }))} className="field-input" />
                      </div>
                    )}
                  </>
                )}
                <div className="md:col-span-2">
                  <label className="block text-xs text-ink-soft mb-1.5">Notes <span className="text-2xs text-ink-mute">optional</span></label>
                  <textarea rows="3" value={txForm.notes} onChange={(e) => setTxForm((prev) => ({ ...prev, notes: e.target.value }))} className="field-input" />
                </div>
                {showCashFrom && (
                  <div className="md:col-span-2">
                    <CashSourceField
                      accounts={cashAccounts}
                      value={cashChoice}
                      onChange={setCashChoice}
                      amount={metalBuyType && metalPricing
                        ? metalBuyLedgerAmounts(metalPricing).amountPaid
                        : Number(txForm.units || 0) * Number(txForm.price_per_unit || 0) + Number(txForm.charges || 0) + Number(txForm.taxes || 0)}
                      date={txForm.trade_date}
                      uses={editingTxId ? cashUsesOf(editingTxId) : []}
                    />
                  </div>
                )}
                {metalBuyType && (
                  <div className="md:col-span-2 rounded-xl border border-edge bg-paper-tint px-3 py-3 text-sm">
                    <MetalInvoiceDetails
                      pricing={metalPricing}
                      purchaseMode={purchaseMode}
                      metalName={i.type_code === 'SILV' ? 'silver' : 'gold'}
                    />
                  </div>
                )}
                <div className="md:col-span-2 flex justify-end gap-2">
                  {editingTxId && (
                    <button type="button" onClick={() => { resetTxForm(); setTransactionError(''); }} className="btn-ghost py-2 px-4 rounded-lg text-sm">Cancel</button>
                  )}
                  <button type="submit" disabled={savingTransaction} className="btn-primary py-2 px-4 rounded-lg text-sm font-medium">
                    {savingTransaction ? 'Saving…' : (editingTxId ? 'Update transaction' : 'Save transaction')}
                  </button>
                </div>
              </form>
            </div>
            ) : (
              <div className="bg-paper-card border border-edge rounded-2xl p-4">
                <p className="text-sm font-medium">Scheme is still active</p>
                <p className="text-xs text-ink-soft mt-1">Keep marking the monthly payments. The purchase invoice appears when you redeem, close the scheme, or withdraw early.</p>
                <button
                  type="button"
                  onClick={() => { setShowSchemePurchase(true); setPurchaseMode('scheme'); setSchemeStatus('closed'); }}
                  className="btn-primary mt-3 py-2 px-4 rounded-lg text-sm font-medium"
                >
                  Redeem, close, or withdraw early
                </button>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs tracking-wider text-ink-mute uppercase">Transaction history</p>
                <span className="text-xs text-ink-soft">{transactions.length} entries</span>
              </div>
              {historyError && <p role="alert" className="text-xs text-danger mb-2">{historyError}</p>}
              <div className="bg-paper-card border border-edge rounded-2xl overflow-hidden">
                {transactions.length === 0 ? (
                  <div className="px-4 py-6 text-sm text-ink-soft text-center">{metalType ? (isMetalScheme && !lifecycleClosed && !showSchemePurchase ? 'No purchase yet. Monthly payments are listed below.' : 'No purchases yet. Record your first purchase above.') : 'No transactions yet. Add your first buy or SIP above.'}</div>
                ) : transactions.map((tx, idx) => {
                  const unitLabel = metalType ? 'g' : 'units';
                  const isEditing = editingTxId === tx.id;
                  const isConfirmingDelete = confirmDeleteTxId === tx.id;
                  return (
                    <div key={tx.id} className={`px-4 py-3 ${idx > 0 ? 'border-t border-edge' : ''} ${isEditing ? 'bg-sky-50' : ''}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium">{getTransactionTypeLabel(tx.transaction_type)} <span className="text-ink-mute font-normal">· {fmtDate(tx.trade_date)}</span></p>
                          {isEditing && <p className="text-xs text-sky-700 mt-0.5">Editing above</p>}
                        </div>
                        <p className="text-sm font-medium">{inrPaise(tx.net_amount ?? computeTransactionNetAmount(tx))}</p>
                      </div>
                      <dl className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-1.5 text-xs">
                        <TxDetail label={metalType ? 'Weight' : 'Units'} value={`${formatUnits(tx.units)} ${unitLabel}`} />
                        <TxDetail label={metalType ? 'Price / g' : 'Price / unit'} value={inrPaise(tx.price_per_unit)} />
                        <TxDetail label="Gross amount" value={inrPaise(tx.total_amount)} />
                        <TxDetail label="Charges" value={inrPaise(tx.charges)} />
                        <TxDetail label="Taxes" value={inrPaise(tx.taxes)} />
                        <TxDetail label="Net amount" value={inrPaise(tx.net_amount ?? computeTransactionNetAmount(tx))} />
                        <TxDetail label="Added on" value={fmtDateTime(tx.created_at)} />
                        <TxDetail label="Last edited" value={tx.updated_at ? fmtDateTime(tx.updated_at) : '—'} />
                      </dl>
                      <PaidFromSavings uses={cashUsesOf(tx.id)} className="mt-2" />
                      {tx.notes && <p className="text-xs text-ink-soft mt-2 whitespace-pre-line">{tx.notes}</p>}
                      <div className="mt-2 flex items-center justify-end gap-3 text-xs">
                        {isConfirmingDelete ? (
                          <>
                            <span className="text-ink-soft">Delete this transaction?{cashUsesOf(tx.id).length > 0 && ` ${inrPaise(cashUsesOf(tx.id).reduce((sum, use) => sum + Number(use.amount), 0))} goes back to savings.`}</span>
                            <button type="button" onClick={() => setConfirmDeleteTxId(null)} disabled={deletingTxId === tx.id} className="text-ink-soft hover:underline">Keep</button>
                            <button type="button" onClick={() => deleteTransaction(tx.id)} disabled={deletingTxId === tx.id} className="text-danger font-medium hover:underline">{deletingTxId === tx.id ? 'Deleting…' : 'Yes, delete'}</button>
                          </>
                        ) : (
                          <>
                            <button type="button" onClick={() => startEditTransaction(tx)} className="text-sky-700 hover:underline">Edit</button>
                            <button type="button" onClick={() => { setHistoryError(''); setConfirmDeleteTxId(tx.id); }} className="text-danger hover:underline">Delete</button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs tracking-wider text-ink-mute uppercase">Transaction activity log</p>
                <button type="button" onClick={() => setShowAudit((v) => !v)} className="text-xs text-sky-700 hover:underline">
                  {showAudit ? 'Hide' : `Show (${auditEvents.length})`}
                </button>
              </div>
              {auditError && <p className="text-xs text-danger mb-2">{auditError}</p>}
              {showAudit && (
                <div className="bg-paper-card border border-edge rounded-2xl overflow-hidden">
                  {auditEvents.length === 0 ? (
                    <div className="px-4 py-6 text-sm text-ink-soft text-center">No activity recorded yet. Adds, edits and deletes will appear here.</div>
                  ) : auditEvents.map((event, idx) => {
                    const unitLabel = metalType ? 'g' : 'units';
                    const changes = event.action === 'update' ? describeAuditChanges(event) : [];
                    const tone = event.action === 'delete' ? 'text-danger' : event.action === 'update' ? 'text-sky-700' : 'text-mint-600';
                    const label = event.action === 'delete' ? 'Deleted' : event.action === 'update' ? 'Edited' : 'Added';
                    return (
                      <div key={event.id} className={`px-4 py-3 text-xs ${idx > 0 ? 'border-t border-edge' : ''}`}>
                        <div className="flex items-start justify-between gap-3">
                          <p><span className={`font-medium ${tone}`}>{label}</span> <span className="text-ink-soft">{auditSnapshotLine(event.after_data || event.before_data, unitLabel)}</span></p>
                          <span className="text-ink-mute whitespace-nowrap">{fmtDateTime(event.created_at)}</span>
                        </div>
                        {event.action === 'update' && (
                          changes.length === 0
                            ? <p className="text-ink-mute mt-1">Saved with no changes.</p>
                            : (
                              <ul className="mt-1 space-y-0.5">
                                {changes.map((change) => (
                                  <li key={change.label} className="text-ink-soft">
                                    {change.label}: <span className="line-through text-ink-mute">{change.from}</span> → <span className="text-ink font-medium">{change.to}</span>
                                  </li>
                                ))}
                              </ul>
                            )
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {isRecurring && (
          <section className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs tracking-wider text-ink-mute uppercase">{isMetalScheme ? 'Monthly payments' : 'Payment history'}</p>
              {paymentsLoaded && (
                <span className="text-xs text-ink-soft">{paidCount}/{schedule.length} paid · {inr(totalPaid)} of {inr(scheduleTotal)}{isMetalScheme && schemeGramsHeld > 0 ? ` · ${formatUnits(schemeGramsHeld)} g` : ''}{expectedPaid > 0 && paidCount < expectedPaid && <span className="ml-1.5 text-danger font-medium">{expectedPaid - paidCount} overdue</span>}</span>
              )}
            </div>
            {paymentsError && <p role="alert" aria-live="polite" className="text-xs text-danger mb-2">{paymentsError}</p>}
            {!paymentsLoaded ? (
              <div className="space-y-1.5">{[0, 1, 2].map((n) => <div key={n} className="h-10 bg-paper-tint rounded-xl animate-pulse" />)}</div>
            ) : (
              <div className="bg-paper-card border border-edge rounded-2xl overflow-hidden">
                {schedule.map((slot, idx) => {
                  const record = paymentRecords[slot.period_label];
                  const paid = record?.paid;
                  const today = new Date();
                  today.setHours(0, 0, 0, 0);
                  const isDue = new Date(slot.due_date) <= today;
                  const isToggling = togglingPeriod === slot.period_label;
                  const selectedPaidDate = paidDateFor(slot);
                  const paidDateChanged = !!paid && selectedPaidDate !== toDateInput(record?.paid_at);
                  const paidDateId = `paid-on-${idx}`;
                  const storedAmount = record?.amount != null ? String(record.amount) : String(slot.amount);
                  const storedRate = record?.rate_per_gram != null && Number(record.rate_per_gram) > 0 ? String(record.rate_per_gram) : '';
                  const storedManual = record?.grams_manual === true || record?.grams_manual === 't';
                  const storedGrams = record?.grams != null && Number(record.grams) > 0 ? String(Number(record.grams)) : calculatedGrams(storedAmount, storedRate);
                  const draft = metalDrafts[slot.period_label] || { amount: storedAmount, rate: storedRate, grams: storedGrams, manual: storedManual };
                  const setDraft = (patch) => setMetalDrafts((prev) => ({ ...prev, [slot.period_label]: { ...draft, ...patch } }));
                  return (
                    <div key={slot.period_label} className={`flex items-start gap-3 px-3.5 py-2.5 ${idx > 0 ? 'border-t border-edge' : ''} ${!paid && isDue ? 'bg-danger-soft/30' : ''}`}>
                      <button onClick={() => togglePayment(slot, isMetalScheme ? draft : null)} disabled={isToggling || !paymentsWritable} className={`mt-0.5 w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition ${paid ? 'bg-mint-600 border-mint-600' : 'border-edge hover:border-mint-600'} ${!paymentsWritable ? 'opacity-50 cursor-not-allowed' : ''}`} title={paid ? 'Mark unpaid' : 'Mark paid'}>
                        {paid && <Icon name="check" size={12} strokeWidth={3} className="text-white" />}
                        {isToggling && <span className="text-ink-mute text-2xs">…</span>}
                      </button>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium">{slot.period_label}</p>
                        {!paid && <p className="text-xs text-ink-mute">{dueStatusLabel(slot.due_date, today)}</p>}
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <label htmlFor={paidDateId} className="text-2xs text-ink-mute">Paid on</label>
                          <input id={paidDateId} type="date" value={selectedPaidDate} max={toDateInput(new Date())} onChange={(e) => setManualPaidDate((prev) => ({ ...prev, [slot.period_label]: e.target.value }))} disabled={!paymentsWritable || isToggling} className="text-xs px-2 py-1 rounded-md border border-edge bg-paper-card" />
                          {paidDateChanged && !isMetalScheme && (
                            <button type="button" disabled={isToggling || !paymentsWritable} onClick={() => savePayment(slot, { paid: true })} className="link-more text-xs disabled:opacity-50">Save date</button>
                          )}
                        </div>
                        {isMetalScheme && (
                          <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                              <label className="block text-2xs text-ink-mute mb-1">Amount (₹)</label>
                              <input type="number" min="0" step="0.01" value={draft.amount} disabled={!paymentsWritable || isToggling} onChange={(e) => {
                                const amount = e.target.value;
                                setDraft({ amount, grams: draft.manual ? draft.grams : calculatedGrams(amount, draft.rate) });
                              }} className="field-input text-sm" />
                            </div>
                            <div>
                              <label className="block text-2xs text-ink-mute mb-1">Rate / gram (₹)</label>
                              <input type="number" min="0" step="0.01" value={draft.rate} disabled={!paymentsWritable || isToggling} onChange={(e) => {
                                const rate = e.target.value;
                                setDraft({ rate, grams: draft.manual ? draft.grams : calculatedGrams(draft.amount, rate) });
                              }} className="field-input text-sm" />
                            </div>
                            <div>
                              <label className="block text-2xs text-ink-mute mb-1">Grams {draft.manual ? '(edited)' : '(calculated)'}</label>
                              <input type="number" min="0" step="0.001" value={draft.grams} disabled={!paymentsWritable || isToggling} onChange={(e) => setDraft({ grams: e.target.value, manual: true })} className="field-input text-sm" />
                              {draft.manual && (
                                <button type="button" className="mt-1 link-more text-xs" onClick={() => setDraft({ grams: calculatedGrams(draft.amount, draft.rate), manual: false })}>Use calculated</button>
                              )}
                            </div>
                          </div>
                        )}
                        {isMetalScheme && paid && (
                          <div className="mt-2 flex justify-end">
                            <button type="button" disabled={isToggling || !paymentsWritable} onClick={() => savePayment(slot, { paid: true, draft })} className="text-xs text-mint-700 font-medium hover:underline">Save this month</button>
                          </div>
                        )}
                      </div>
                      {!isMetalScheme && (
                      <div className="text-right flex-shrink-0">
                        <p className="text-sm font-medium">{inr(slot.amount)}</p>
                        {paid ? <p className="text-xs text-mint-600">Paid{record.paid_at ? ` · ${fmtDate(record.paid_at)}` : ''}</p> : isDue ? <p className="text-xs text-danger">Overdue</p> : <p className="text-xs text-ink-mute">Upcoming</p>}
                      </div>
                      )}
                      {isMetalScheme && (
                        <div className="text-right flex-shrink-0">
                          <p className="text-sm font-medium">{draft.grams ? `${draft.grams} g` : inr(draft.amount || slot.amount)}</p>
                          {paid ? <p className="text-xs text-mint-600">Paid{record.paid_at ? ` · ${fmtDate(record.paid_at)}` : ''}</p> : isDue ? <p className="text-xs text-danger">Overdue</p> : <p className="text-xs text-ink-mute">Upcoming</p>}
                        </div>
                      )}
                    </div>
                  );
                })}
                <MaturityRow investment={planNow} />
              </div>
            )}
          </section>
        )}

        {canWithdraw && (
          <section className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs tracking-wider text-ink-mute uppercase">{chitTaken ? 'Money taken from this chit' : 'Withdrawals'}</p>
              {(paymentsLoaded || !isRecurring) && (
                <span className="text-xs text-ink-soft">
                  {isRecurring && `${paidCount}/${schedule.length} paid · `}{inr(stillInvested)} {prizeLeft != null ? 'still in savings' : 'still invested'}
                </span>
              )}
            </div>
            <p className="text-xs text-ink-soft mb-2">
              {chitTaken && chitSummary
                ? `You took this chit in month ${chitSummary.pick_month}. Record what you used from the ${inr(chitSummary.prize)} prize and it stops counting in your cash savings. The chit stays active, so keep marking the instalments you still pay.`
                : 'You can take out part or all of the money. The plan stays active, and only the amount still invested goes down in your cash savings.'}
            </p>
            {withdrawalError && <p role="alert" aria-live="polite" className="text-xs text-danger mb-2">{withdrawalError}</p>}
            {withdrawals.length > 0 && (
              <div className="bg-paper-card border border-edge rounded-2xl overflow-hidden mb-3">
                {withdrawals.map((row, idx) => (
                  <div key={row.id} className={`flex items-center gap-3 px-3.5 py-2.5 ${idx > 0 ? 'border-t border-edge' : ''}`}>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">{fmtDate(row.withdrawn_on)}</p>
                      {row.notes ? <p className="text-xs text-ink-soft mt-0.5">{row.notes}</p> : null}
                    </div>
                    <p className="text-sm font-medium text-danger">− {inr(row.amount)}</p>
                    {withdrawalsWritable && (
                      <button type="button" onClick={() => removeWithdrawal(row.id)} disabled={removingWithdrawalId === row.id} className="text-xs text-ink-soft hover:text-danger">
                        {removingWithdrawalId === row.id ? '…' : 'Remove'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {withdrawalsWritable && !lifecycleClosed && (
              <form onSubmit={recordWithdrawal} className="bg-paper-card border border-edge rounded-2xl p-3.5">
                <div className="grid sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-2xs text-ink-mute mb-1">Amount</label>
                    <input type="number" min="0.01" step="0.01" value={withdrawalAmount} onChange={(e) => setWithdrawalAmount(e.target.value)} className="field-input text-sm" placeholder="0" required />
                  </div>
                  <div>
                    <label className="block text-2xs text-ink-mute mb-1">Withdrawn on</label>
                    <input type="date" value={withdrawalDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setWithdrawalDate(e.target.value)} className="field-input text-sm" required />
                  </div>
                  <div>
                    <label className="block text-2xs text-ink-mute mb-1">Note</label>
                    <input type="text" value={withdrawalNotes} onChange={(e) => setWithdrawalNotes(e.target.value)} className="field-input text-sm" placeholder="Optional" maxLength={500} />
                  </div>
                </div>
                <div className="flex items-center justify-between mt-3 gap-3">
                  <p className="text-xs text-ink-mute">
                    {{ prize: 'Left from the prize', paid: 'Available from checked payments', amount: 'Available to withdraw' }[withdrawable.source]}: {inr(withdrawable.left)}
                    {withdrawable.left > 0 && (
                      <button type="button" onClick={() => setWithdrawalAmount(String(withdrawable.left))} className="link-more text-xs ml-2">Use full amount</button>
                    )}
                  </p>
                  <button type="submit" disabled={savingWithdrawal || withdrawable.left <= 0} className="btn-primary py-2 px-3 rounded-lg text-sm font-medium">{savingWithdrawal ? 'Saving…' : 'Record withdrawal'}</button>
                </div>
              </form>
            )}
            {withdrawals.length === 0 && !withdrawalsWritable && !withdrawalError && (
              <p className="text-sm text-ink-soft">No withdrawals recorded.</p>
            )}
          </section>
        )}

        {flexiRd && !forLiquidity && (
          <FlexiDeposits investment={i} deposits={i.deposits || []} cashAccounts={cashAccounts} cashUses={cashUses} writable={isActiveInvestment(i)} fromId={moveFromId} />
        )}

        {forLiquidity && !isTransactionType && Number(i.amount) > 0 && (
          <section className="mb-5 bg-paper-card border border-edge rounded-2xl p-4">
            <p className="text-sm font-medium">Is some of this money in a flexi RD?</p>
            <p className="text-xs text-ink-soft mt-0.5">Move that amount so this balance matches the bank. You choose how much on the next page.</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {flexiPlans.map((plan) => (
                <Link key={plan.id} href={`/investments/${plan.id}?from=${i.id}#deposits`} className="btn-ghost py-2 px-3 rounded-lg text-sm">Add to {plan.plan_name} · {plan.bank}</Link>
              ))}
              <Link href={`/investments/new?flexi_from=${i.id}`} className={`${flexiPlans.length ? 'btn-ghost' : 'btn-primary'} py-2 px-3 rounded-lg text-sm font-medium`}>Move to a new flexi RD</Link>
            </div>
          </section>
        )}

        {cashSpent.length > 0 && (
          <section className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs tracking-wider text-ink-mute uppercase">Where this money went</p>
              <span className="text-xs text-ink-soft">{inrPaise(cashSpent.reduce((sum, row) => sum + Number(row.amount), 0))} used</span>
            </div>
            <div className="bg-paper-card border border-edge rounded-2xl overflow-hidden">
              {cashSpent.map((row, idx) => (
                <Link key={row.id} href={`/investments/${row.investment_id}`} className={`flex items-center gap-3 px-3.5 py-2.5 hover:bg-paper-tint ${idx > 0 ? 'border-t border-edge' : ''}`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{row.plan_name}</p>
                    <p className="text-xs text-ink-soft mt-0.5">{labelFor(row)} · {fmtDate(row.used_on)}</p>
                  </div>
                  <p className="text-sm font-medium text-danger">− {inrPaise(row.amount)}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {documents.length > 0 && (
          <section className="mb-5">
            <p className="text-xs tracking-wider text-ink-mute uppercase mb-2">Documents</p>
            {documents.map((d) => {
              const badge = documentBadge(d.filename);
              const canPreview = documentPreviewKind(d.filename) !== 'download';
              return (
                <button key={d.id} onClick={() => setViewing(d)} className="w-full flex items-center gap-3 p-3 bg-paper-card border border-edge rounded-xl mb-2 hover:border-mint-600 transition text-left">
                  <div className={`w-8 h-9 rounded text-2xs font-medium flex items-center justify-center flex-shrink-0 ${badge.className}`}>{badge.label}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{d.filename}</p>
                    <p className="text-xs text-ink-mute">{(d.size_bytes / 1024).toFixed(0)} KB · {canPreview ? 'tap to view' : 'tap to download'}</p>
                  </div>
                  <span className="text-ink-mute text-sm">›</span>
                </button>
              );
            })}
          </section>
        )}

        <div className="flex items-center gap-3 pt-3 border-t border-edge flex-wrap">
          <Link href={`/investments/${i.id}/edit`} className="btn-ghost py-2 px-4 rounded-lg text-sm">Edit investment</Link>
          <button onClick={() => { setDeleteError(''); setConfirmDelete(true); }} className="text-sm text-danger px-4 py-2 hover:underline">Delete investment</button>
        </div>
      </div>

      {confirmDelete && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4" onClick={() => { if (!deleting) setConfirmDelete(false); }}>
          <div className="bg-paper-card border border-edge rounded-2xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-medium text-ink mb-2">Delete this investment</h3>
            <p className="text-sm text-ink-soft mb-6">This cannot be undone. The plan, its payments, and its purchases will be removed.{cashReturned > 0 && ` ${inrPaise(cashReturned)} goes back to the savings it was paid from.`}</p>
            {deleteError && <p className="text-xs text-danger mb-3">{deleteError}</p>}
            <div className="flex gap-3 justify-end">
              <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting} className="px-4 py-2 text-sm rounded-lg border border-edge hover:bg-paper-tint disabled:opacity-50">Cancel</button>
              <button type="button" onClick={onDelete} disabled={deleting} className="px-4 py-2 text-sm rounded-lg bg-danger text-paper font-medium disabled:opacity-50">{deleting ? 'Deleting…' : 'Yes, delete'}</button>
            </div>
          </div>
        </div>
      )}

      {viewing && (
        <div className="fixed inset-0 bg-black/70 z-50 flex flex-col anim-fade" onClick={() => setViewing(null)}>
          <div className="bg-paper-card border-b border-edge px-4 py-3 flex justify-between items-center" onClick={(e) => e.stopPropagation()}>
            <span className="text-sm font-medium truncate">{viewing.filename}</span>
            <button onClick={() => setViewing(null)} className="text-2xl leading-none px-2 text-ink-soft">×</button>
          </div>
          <div className="flex-1 overflow-auto p-3 flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
            {documentPreviewKind(viewing.filename) === 'image' ? (
              <img src={viewing.data_url} alt={viewing.filename} className="max-w-full max-h-full object-contain bg-white rounded" />
            ) : documentPreviewKind(viewing.filename) === 'pdf' ? (
              <iframe src={viewing.data_url} className="w-full h-full min-h-[70vh] bg-white rounded" title={viewing.filename} />
            ) : (
              <div className="bg-paper-card rounded-xl p-6 text-center max-w-sm">
                <p className="text-sm font-medium break-all">{viewing.filename}</p>
                <p className="text-xs text-ink-soft mt-2">This file opens in Word, Excel, or another app on your computer.</p>
                <button type="button" onClick={() => downloadDataUrl(viewing.data_url, viewing.filename)} className="btn-primary mt-4 py-2 px-4 rounded-lg text-sm font-medium">Download</button>
              </div>
            )}
          </div>
        </div>
      )}
    </Shell>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between py-2.5 border-b border-dashed border-edge text-sm gap-3">
      <span className="text-ink-soft">{label}</span>
      <span className="font-medium text-right">{value}</span>
    </div>
  );
}

function TxDetail({ label, value }) {
  return (
    <div className="flex justify-between md:block gap-2">
      <dt className="text-ink-mute">{label}</dt>
      <dd className="font-medium md:mt-0.5">{value}</dd>
    </div>
  );
}

function SummaryCard({ label, value, tone = '' }) {
  return (
    <div className="rounded-xl border border-edge bg-paper-card px-3 py-2.5">
      <p className="text-xs text-ink-mute">{label}</p>
      <p className={`text-sm font-medium mt-1 ${tone}`}>{value}</p>
    </div>
  );
}
