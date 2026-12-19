// What a deposit really earns once income tax and inflation are taken out.
//
// Interest on FD / RD / most deposits is added to your income and taxed at your
// slab rate, plus 4% health & education cess. PPF interest is tax-free.
// Inflation then shrinks what the post-tax maturity can buy on the maturity date.

export const CESS_PCT = 4;
export const DEFAULT_INFLATION_PCT = 6;

// Slab choices offered in the form. Value is the slab % before cess.
export const TAX_SLAB_OPTIONS = [
  { value: 0, label: 'No tax (tax-free, or income below the limit)' },
  { value: 5, label: '5% slab' },
  { value: 10, label: '10% slab' },
  { value: 15, label: '15% slab' },
  { value: 20, label: '20% slab' },
  { value: 25, label: '25% slab' },
  { value: 30, label: '30% slab' },
];

// Types whose interest is exempt by law.
const TAX_FREE_TYPES = new Set(['PPF']);

export function isTaxFreeType(typeCode) {
  return TAX_FREE_TYPES.has(typeCode);
}

const LS_SLAB = 'it.taxSlabPct';
const LS_INFLATION = 'it.inflationPct';

/** Slab to assume for a saved investment that has none stored yet. */
export function defaultSlabFor(typeCode, fallback) {
  return isTaxFreeType(typeCode) ? 0 : fallback;
}

/** Last slab / inflation the user picked, so new investments start from it. */
export function rememberedTaxDefaults() {
  if (typeof window === 'undefined') return { taxSlabPct: 30, inflationPct: DEFAULT_INFLATION_PCT };
  const slab = Number(window.localStorage.getItem(LS_SLAB));
  const infl = Number(window.localStorage.getItem(LS_INFLATION));
  return {
    taxSlabPct: Number.isFinite(slab) && window.localStorage.getItem(LS_SLAB) !== null ? slab : 30,
    inflationPct: Number.isFinite(infl) && infl > 0 ? infl : DEFAULT_INFLATION_PCT,
  };
}

export function rememberTaxDefaults({ taxSlabPct, inflationPct }) {
  if (typeof window === 'undefined') return;
  if (Number.isFinite(Number(taxSlabPct))) window.localStorage.setItem(LS_SLAB, String(taxSlabPct));
  if (Number(inflationPct) > 0) window.localStorage.setItem(LS_INFLATION, String(inflationPct));
}

/** Slab % including cess, e.g. 30 -> 31.2. */
export function effectiveTaxPct(slabPct) {
  const slab = Math.max(0, Number(slabPct) || 0);
  return slab * (1 + CESS_PCT / 100);
}

/**
 * Contributions as { amount, monthsFromStart } so inflation can be applied to
 * each one from the day it was paid.
 */
function contributionSchedule({ amount, months, frequency }) {
  const a = Number(amount) || 0;
  const m = Number(months) || 0;
  if (frequency === 'monthly') {
    return Array.from({ length: Math.floor(m) }, (_, k) => ({ amount: a, monthsFromStart: k }));
  }
  if (frequency === 'yearly') {
    return Array.from({ length: Math.floor(m / 12) }, (_, k) => ({ amount: a, monthsFromStart: k * 12 }));
  }
  return [{ amount: a, monthsFromStart: 0 }];
}

/**
 * @param {object} p
 * @param {number} p.amount         lump sum, or per-period instalment
 * @param {string} p.frequency      lump_sum | monthly | yearly
 * @param {number} p.months         tenure in months
 * @param {number} p.ratePct        nominal annual rate
 * @param {number} p.maturityValue  pre-tax maturity value
 * @param {number} p.taxSlabPct    slab % before cess; 0 when the interest is not taxed
 * @param {number} p.inflationPct   expected yearly inflation
 */
export function computeRealReturns({ amount, frequency, months, ratePct, maturityValue, taxSlabPct, inflationPct }) {
  const schedule = contributionSchedule({ amount, months, frequency });
  const invested = schedule.reduce((sum, c) => sum + c.amount, 0);
  const maturity = Number(maturityValue) || 0;
  const tenureMonths = Number(months) || 0;
  if (!invested || !maturity || !tenureMonths) return null;

  const taxPct = effectiveTaxPct(taxSlabPct);
  const taxFree = taxPct === 0;
  const infl = Math.max(0, Number(inflationPct) || 0) / 100;
  const years = tenureMonths / 12;

  const grossInterest = Math.max(0, maturity - invested);
  const tax = grossInterest * (taxPct / 100);
  const netInterest = grossInterest - tax;
  const netMaturity = invested + netInterest;

  // Rates, per year.
  const nominalRatePct = Number(ratePct) || 0;
  const postTaxRatePct = nominalRatePct * (1 - taxPct / 100);
  const realRatePct = ((1 + postTaxRatePct / 100) / (1 + infl) - 1) * 100;

  // Purchasing power, in today's rupees.
  const deflate = (value, m) => value / Math.pow(1 + infl, m / 12);
  const investedToday = schedule.reduce((sum, c) => sum + deflate(c.amount, c.monthsFromStart), 0);
  const maturityToday = deflate(netMaturity, tenureMonths);
  const realGain = maturityToday - investedToday;
  // Money lost to price rise over the tenure: what the post-tax maturity would
  // need to be just to stand still.
  const inflationLoss = netMaturity - maturityToday;

  return {
    taxFree,
    invested,
    maturity,
    grossInterest,
    taxSlabPct: Number(taxSlabPct) || 0,
    taxPct,
    tax,
    netInterest,
    netMaturity,
    nominalRatePct,
    postTaxRatePct,
    inflationPct: infl * 100,
    realRatePct,
    investedToday,
    maturityToday,
    realGain,
    inflationLoss,
    years,
    beatsInflation: realRatePct > 0.005,
    // Bank rate needed for the post-tax return to just match inflation.
    breakEvenRatePct: taxPct >= 100 ? null : ((1 + infl) - 1) * 100 / (1 - taxPct / 100),
  };
}

/** Reads tax_slab_pct / inflation_pct from a request body. Empty = not set. */
export function parseTaxSettings(body = {}) {
  const rawSlab = body.tax_slab_pct;
  let taxSlabPct = null;
  if (rawSlab !== null && rawSlab !== undefined && rawSlab !== '') {
    const n = Number(rawSlab);
    if (!Number.isFinite(n) || n < 0 || n > 50) {
      const err = new Error('Tax slab must be between 0% and 50%.');
      err.status = 400;
      throw err;
    }
    taxSlabPct = n;
  }
  let inflationPct = null;
  if (body.inflation_pct !== null && body.inflation_pct !== undefined && body.inflation_pct !== '') {
    const n = Number(body.inflation_pct);
    if (!Number.isFinite(n) || n < 0 || n > 30) {
      const err = new Error('Inflation must be between 0% and 30%.');
      err.status = 400;
      throw err;
    }
    inflationPct = n;
  }
  return { taxSlabPct, inflationPct };
}

/**
 * Stores the tax settings on a saved investment. Kept apart from the main
 * insert/update so the app keeps working on a database that has not run
 * 2026-12-20-add-tax-and-inflation.sql yet; returns the updated row or null.
 */
export async function saveTaxSettings(sql, { investmentId, userId, body }) {
  if (!('tax_slab_pct' in body) && !('inflation_pct' in body)) return null;
  const { taxSlabPct, inflationPct } = parseTaxSettings(body);
  try {
    const rows = await sql`
      UPDATE investments
      SET tax_slab_pct = ${taxSlabPct}, inflation_pct = ${inflationPct}
      WHERE id = ${investmentId} AND user_id = ${userId}
      RETURNING *
    `;
    return rows[0] || null;
  } catch (err) {
    const msg = String(err?.message || '').toLowerCase();
    if (err?.code === '42703' || (msg.includes('does not exist') && (msg.includes('tax_slab_pct') || msg.includes('inflation_pct')))) {
      console.warn('tax_slab_pct / inflation_pct columns missing: run db/migrations/2026-12-20-add-tax-and-inflation.sql');
      return null;
    }
    throw err;
  }
}
