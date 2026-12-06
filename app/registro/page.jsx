import RegistroForm from './registro-form';
import { getTrialDays } from '@/lib/plan-catalog';
import { REFERRAL_DAYS_NEW } from '@/lib/referrals';

export const revalidate = 300;

export default async function Registro() {
  return <RegistroForm trialDays={await getTrialDays()} referralDays={REFERRAL_DAYS_NEW} />;
}
