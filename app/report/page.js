import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import ReportClient from './ReportClient';

export const metadata = { title: 'Portfolio report', robots: { index: false, follow: false } };

export default async function ReportPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return <ReportClient />;
}
