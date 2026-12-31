import Icon from '@/components/Icon';
import { fmtDate, inr } from '@/lib/format';
import { isChitInvestment, isMetalInvestment, maturityAfterWithdrawals } from '@/lib/investments';
import { isClosedLifecycleStatus } from '@/lib/investment-lifecycle';

/**
 * Closes a deposit's payment list with the day the money comes back, since the last
 * payment falls one period before maturity. A chit pays out in its pick month and metal
 * has no projected value, so neither gets the row; nor does a plan that is already closed.
 */
export default function MaturityRow({ investment }) {
  if (!investment?.maturity_date || !Number(investment.maturity_value)) return null;
  if (isChitInvestment(investment.type_code) || isMetalInvestment(investment.type_code)) return null;
  if (isClosedLifecycleStatus(investment.lifecycle_status)) return null;

  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5 border-t border-edge bg-mint-50">
      <Icon name="calendar" size={20} className="text-mint-700 flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">Matures {fmtDate(investment.maturity_date)}</p>
        <p className="text-xs text-ink-soft">No payment due. You get the money back.</p>
      </div>
      <div className="text-right flex-shrink-0">
        <p className="text-sm font-medium text-mint-700">{inr(maturityAfterWithdrawals(investment))}</p>
        <p className="text-xs text-ink-soft">Expected</p>
      </div>
    </div>
  );
}
