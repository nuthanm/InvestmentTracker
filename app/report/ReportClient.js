'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toDateInput } from '@/lib/format';
import { buildPortfolioReport } from '@/lib/portfolio-report';
import { rememberedTaxDefaults } from '@/lib/real-returns';
import { onlyShared } from '@/lib/share-visibility';
import ReportPages from './ReportPages';
import './report.css';

const SHEET_WIDTH = 794; // A4 at 96 dpi

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

function hiddenNote({ plans, goals }) {
  const parts = [plans && count(plans, 'plan'), goals && count(goals, 'goal')].filter(Boolean);
  return parts.length ? `${parts.join(' and ')} you hid ${plans + goals === 1 ? 'is' : 'are'} left out.` : '';
}

async function load(url) {
  const res = await fetch(url, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not load your data.');
  return data;
}

/** Shows the report as A4 sheets. The browser's own "Save as PDF" makes the file, so text and charts stay sharp. */
export default function ReportClient() {
  const [report, setReport] = useState(null);
  const [hidden, setHidden] = useState('');
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [investments, goals, metals, wealth] = await Promise.all([
        load('/api/investments'), load('/api/goals'), load('/api/metal-goals'), load('/api/portfolio-goal'),
      ]);
      const { hiddenCount, ...shared } = onlyShared({
        investments: investments.investments,
        goals: goals.goals,
        metalGoals: metals.goals,
        wealthGoal: wealth.goal,
      });
      setHidden(hiddenNote(hiddenCount));
      setReport(buildPortfolioReport({ ...shared, taxDefaults: rememberedTaxDefaults() }));
    } catch (err) {
      console.error('report load error', err);
      setError('Your report could not be loaded. Check your connection and try again.');
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Shrink the sheets to fit narrow screens. Print ignores this.
  useEffect(() => {
    const fit = () => setZoom(Math.min(1, (document.documentElement.clientWidth - 16) / SHEET_WIDTH));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const savePdf = () => {
    // Browsers suggest the page title as the file name.
    const title = document.title;
    document.title = `portfolio-report-${toDateInput(report.today)}`;
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  };

  return (
    <div className="rpt-screen">
      <div className="rpt-bar">
        <Link href="/account">Back to account</Link>
        <p>{hidden && <><strong>{hidden}</strong> Change this under Account, Private view. </>}In the print window, choose “Save as PDF” as the printer.</p>
        <button type="button" onClick={savePdf} disabled={!report}>Save as PDF</button>
      </div>
      {error && <div className="rpt-state" role="alert"><p>{error}</p><button type="button" onClick={refresh}>Try again</button></div>}
      {!error && !report && <p className="rpt-state" role="status">Preparing your report…</p>}
      {report && <div className="rpt" style={{ zoom }}><ReportPages report={report} /></div>}
    </div>
  );
}
