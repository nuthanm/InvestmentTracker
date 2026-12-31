import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import NewInvestmentClient from '../../new/NewInvestmentClient';
import { loadCashAccounts, loadCashUsedBy } from '@/lib/cash-use';
import { attachInvestmentTags } from '@/lib/tag-store';

export default async function EditInvestmentPage({ params }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [investmentRows, goals, documents, cashAccounts, cashUses] = await Promise.all([
    sql`
      SELECT i.*, g.name AS goal_name
      FROM investments i
      LEFT JOIN goals g ON g.id = i.goal_id
      WHERE i.id = ${params.id} AND i.user_id = ${user.id}
      LIMIT 1
    `,
    sql`SELECT id, name FROM goals WHERE user_id = ${user.id} ORDER BY created_at DESC`,
    sql`
      SELECT id, filename, size_bytes, page_count, data_url
      FROM documents
      WHERE investment_id = ${params.id}
      ORDER BY created_at ASC
    `,
    loadCashAccounts(user.id),
    loadCashUsedBy(user.id, params.id),
  ]);

  if (investmentRows.length === 0) notFound();
  const [investment] = await attachInvestmentTags(investmentRows);

  return (
    <NewInvestmentClient
      user={user}
      goals={goals}
      mode="edit"
      initialInvestment={investment}
      initialDocuments={documents}
      cashAccounts={cashAccounts.filter((account) => account.id !== params.id)}
      cashUse={cashUses.find((use) => !use.transaction_id) || null}
    />
  );
}
