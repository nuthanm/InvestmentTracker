import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { logSecurityEvent } from '@/lib/security';
import { ensureShareColumns } from '@/lib/share-store';
import { goalHiddenByPlans, isHiddenFromShare, metalGoalIsShared, wealthGoalIsShared } from '@/lib/share-visibility';
import { loadMetalGoals } from '@/lib/metal-goal-store';
import { loadWealthGoal } from '@/lib/wealth-goal-store';

function escapeCSV(value) {
  if (value === null || value === undefined) return '';
  const stringValue = String(value);
  if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
}

function arrayToCSV(headers, rows) {
  const headerRow = headers.map(h => escapeCSV(h)).join(',');
  const dataRows = rows.map(row => {
    return headers.map(header => escapeCSV(row[header])).join(',');
  });
  return [headerRow, ...dataRows].join('\n');
}

export async function GET(req) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });

  try {
    await ensureShareColumns();
    const [allGoals, allInvestments, allPayments, notifications, allMetalGoals, wealthGoal] = await Promise.all([
      sql`SELECT * FROM goals WHERE user_id = ${me.id}`,
      sql`SELECT * FROM investments WHERE user_id = ${me.id}`,
      sql`SELECT * FROM payment_records WHERE user_id = ${me.id}`,
      sql`SELECT * FROM notifications WHERE user_id = ${me.id}`,
      loadMetalGoals(me.id),
      loadWealthGoal(me.id),
    ]);

    // Anything hidden from sharing stays out, along with every record that belongs to it.
    const goals = allGoals.filter((goal) => !isHiddenFromShare(goal) && !goalHiddenByPlans(goal, allInvestments));
    const goalIds = new Set(goals.map((goal) => goal.id));
    for (const goal of goals) {
      if (goal.renewed_from && !goalIds.has(goal.renewed_from)) goal.renewed_from = null;
    }
    const investments = allInvestments.filter((plan) => !isHiddenFromShare(plan));
    for (const plan of investments) {
      if (!goalIds.has(plan.goal_id)) plan.goal_id = null;
    }
    const planIds = new Set(investments.map((plan) => plan.id));
    const ofSharedPlan = (row) => planIds.has(row.investment_id);
    const payments = allPayments.filter(ofSharedPlan);
    const overallGoals = [
      ...allMetalGoals.filter((goal) => metalGoalIsShared(goal, allInvestments)).map((goal) => ({
        goal: goal.metal === 'GOLD' ? 'Gold' : 'Silver', person: goal.person ?? 'Overall', target: goal.target_g, unit: 'grams', target_date: null,
      })),
      ...(wealthGoalIsShared(wealthGoal, allInvestments)
        ? [{ goal: 'Wealth', person: 'Overall', target: wealthGoal.amount, unit: 'INR', target_date: wealthGoal.date }] : []),
    ];

    let withdrawals = [];
    try {
      withdrawals = (await sql`SELECT * FROM partial_withdrawals WHERE user_id = ${me.id}`).filter(ofSharedPlan);
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase();
      if (!(msg.includes('partial_withdrawals') && msg.includes('does not exist'))) throw err;
    }

    let cashUses = [];
    try {
      cashUses = await sql`
        SELECT c.used_on, s.plan_name AS paid_from, p.plan_name AS used_for, c.amount
        FROM cash_uses c
        JOIN investments s ON s.id = c.savings_id
        JOIN investments p ON p.id = c.investment_id
        WHERE s.user_id = ${me.id} AND s.hide_from_share = FALSE AND p.hide_from_share = FALSE
        ORDER BY c.used_on ASC
      `;
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase();
      if (!(msg.includes('cash_uses') && msg.includes('does not exist'))) throw err;
    }

    try {
      const tagRows = await sql`
        SELECT it.investment_id, t.name
        FROM investment_tags it
        JOIN tags t ON t.id = it.tag_id
        WHERE t.user_id = ${me.id}
        ORDER BY t.name ASC
      `;
      const namesByInvestment = new Map();
      for (const row of tagRows) {
        const list = namesByInvestment.get(row.investment_id) || [];
        list.push(row.name);
        namesByInvestment.set(row.investment_id, list);
      }
      for (const investment of investments) {
        investment.tags = (namesByInvestment.get(investment.id) || []).join('; ');
      }
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase();
      if (!((msg.includes('tags') || msg.includes('investment_tags')) && msg.includes('does not exist'))) throw err;
    }

    // Build CSV content
    const csvSections = [];
    
    // Goals section
    if (goals.length > 0) {
      const goalHeaders = Object.keys(goals[0]);
      csvSections.push('GOALS');
      csvSections.push(arrayToCSV(goalHeaders, goals));
      csvSections.push('');
    }
    
    if (overallGoals.length > 0) {
      csvSections.push('OVERALL GOALS');
      csvSections.push(arrayToCSV(Object.keys(overallGoals[0]), overallGoals));
      csvSections.push('');
    }

    // Investments section
    if (investments.length > 0) {
      const investmentHeaders = Object.keys(investments[0]);
      csvSections.push('INVESTMENTS');
      csvSections.push(arrayToCSV(investmentHeaders, investments));
      csvSections.push('');
    }
    
    // Payment Records section
    if (payments.length > 0) {
      const paymentHeaders = Object.keys(payments[0]);
      csvSections.push('PAYMENT RECORDS');
      csvSections.push(arrayToCSV(paymentHeaders, payments));
      csvSections.push('');
    }
    
    if (withdrawals.length > 0) {
      const withdrawalHeaders = Object.keys(withdrawals[0]);
      csvSections.push('PARTIAL WITHDRAWALS');
      csvSections.push(arrayToCSV(withdrawalHeaders, withdrawals));
      csvSections.push('');
    }

    if (cashUses.length > 0) {
      csvSections.push('MONEY USED FROM SAVINGS');
      csvSections.push(arrayToCSV(Object.keys(cashUses[0]), cashUses));
      csvSections.push('');
    }

    // Notifications section
    if (notifications.length > 0) {
      const notificationHeaders = Object.keys(notifications[0]);
      csvSections.push('NOTIFICATIONS');
      csvSections.push(arrayToCSV(notificationHeaders, notifications));
      csvSections.push('');
    }

    const csvContent = csvSections.join('\n');

    await logSecurityEvent({ req, userId: me.id, eventType: 'data_export', status: 'success' });

    const filename = `investment-tracker-export-${new Date().toISOString().split('T')[0]}.csv`;
    
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    console.error('data export error', err);
    return NextResponse.json({ error: 'Could not export data.' }, { status: 500 });
  }
}
