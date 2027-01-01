import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { loadCashAccounts } from '@/lib/cash-use';
import NewInvestmentClient from './NewInvestmentClient';

export default async function NewInvestmentPage({ searchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const [goals, cashAccounts] = await Promise.all([
    sql`SELECT id, name FROM goals WHERE user_id = ${user.id} ORDER BY created_at DESC`,
    loadCashAccounts(user.id),
  ]);
  return <NewInvestmentClient user={user} goals={goals} cashAccounts={cashAccounts} flexiFromId={searchParams?.flexi_from || null} />;
}
