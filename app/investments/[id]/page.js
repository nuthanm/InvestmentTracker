import { redirect, notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import DetailClient from './DetailClient';
import { isMarketInvestment, isMetalInvestment, summarizeMarketTransactions } from '@/lib/investments';
import { isCashAccount } from '@/lib/cash-accounts';
import { loadCashAccounts, loadCashSpentFrom, loadCashUsedBy } from '@/lib/cash-use';
import { FLEXI_RD, isFlexiRd } from '@/lib/flexi-rd';
import { loadDeposits } from '@/lib/flexi-rd-store';
import { isActiveInvestment } from '@/lib/investment-lifecycle';
import { attachInvestmentTags } from '@/lib/tag-store';

function missingTransactionsTable(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('investment_transactions') && msg.includes('does not exist');
}

export default async function InvestmentDetailPage({ params, searchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const rows = await sql`
    SELECT i.*, g.name AS goal_name
    FROM investments i
    LEFT JOIN goals g ON g.id = i.goal_id
    WHERE i.id = ${params.id} AND i.user_id = ${user.id}
    LIMIT 1
  `;
  if (rows.length === 0) notFound();
  const [investment] = await attachInvestmentTags(rows);

  const documents = await sql`
    SELECT id, filename, size_bytes, page_count, data_url
    FROM documents WHERE investment_id = ${params.id}
    ORDER BY created_at ASC
  `;

  let marketTransactions = [];
  let marketSummary = null;
  let marketWarning = '';

  if (isMarketInvestment(rows[0].type_code) || isMetalInvestment(rows[0].type_code)) {
    try {
      marketTransactions = await sql`
        SELECT *
        FROM investment_transactions
        WHERE investment_id = ${params.id} AND user_id = ${user.id}
        ORDER BY trade_date DESC, created_at DESC
      `;
      marketSummary = summarizeMarketTransactions(marketTransactions);
    } catch (err) {
      if (!missingTransactionsTable(err)) throw err;
      marketWarning = 'Market transactions are not available yet. Run db/migrations/2026-06-22-add-market-investment-transactions.sql in Neon SQL Editor.';
      marketSummary = summarizeMarketTransactions([]);
    }
  }

  const goals = await sql`SELECT id, name FROM goals WHERE user_id = ${user.id} ORDER BY created_at DESC`;

  const [cashAccounts, cashUses, cashSpent, deposits, flexiPlans] = await Promise.all([
    loadCashAccounts(user.id),
    loadCashUsedBy(user.id, params.id),
    isCashAccount(investment) ? loadCashSpentFrom(user.id, params.id) : [],
    isFlexiRd(investment) ? loadDeposits(user.id, params.id) : [],
    isCashAccount(investment)
      ? sql`SELECT * FROM investments WHERE user_id = ${user.id} AND type_code = 'RD' AND custom_type = ${FLEXI_RD} ORDER BY created_at DESC`
      : [],
  ]);

  return <DetailClient user={user} investment={isFlexiRd(investment) ? { ...investment, deposits } : investment} documents={documents} marketTransactions={marketTransactions} marketSummary={marketSummary} marketWarning={marketWarning} goals={goals} cashAccounts={cashAccounts} cashUses={cashUses} cashSpent={cashSpent} flexiPlans={flexiPlans.filter(isActiveInvestment)} moveFromId={searchParams?.from || null} />;
}
