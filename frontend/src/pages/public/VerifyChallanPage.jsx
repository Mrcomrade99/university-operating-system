import { ArrowLeft, GraduationCap } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card } from '../../components/common/ui';
import ChallanVerifier from '../../components/forms/ChallanVerifier';

export default function VerifyChallanPage() {
  const [params] = useSearchParams();
  const initial = useMemo(() => (params.get('challan') ? { challanNumber: params.get('challan'), verificationCode: params.get('code') ?? '' } : null), [params]);
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2 font-semibold text-brand-900">
            <GraduationCap className="h-6 w-6 text-brand-700" aria-hidden /> UniversityOS
          </div>
          <Link to="/login" className="flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
            <ArrowLeft className="h-4 w-4" /> Sign in
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-2xl font-semibold text-slate-900">Verify a fee challan</h1>
        <p className="mt-1 text-sm text-slate-500">Check that a challan or receipt is genuine. Only the minimum information needed to confirm authenticity is shown.</p>
        <Card className="mt-6 p-6">
          <ChallanVerifier initial={initial} />
        </Card>
      </main>
    </div>
  );
}
