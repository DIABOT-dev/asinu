import { lazy, Suspense, useEffect, useState } from 'react';
import { FeatureLoadingScreen, useFeatureLoading } from '@/components/state/FeatureLoadingScreen';

const loadScanner = () => import('../../src/features/care-circle/screens/CareCircleScanScreen');
const CareCircleScanScreen = lazy(loadScanner);

export default function CareCircleScanRoute() {
  const [pending, setPending] = useState(true);
  const showLoading = useFeatureLoading(pending);

  useEffect(() => {
    let active = true;
    const settle = () => { if (active) setPending(false); };
    void loadScanner().then(settle, settle);
    return () => { active = false; };
  }, []);

  if (showLoading) return <FeatureLoadingScreen />;
  return (
    <Suspense
      fallback={<FeatureLoadingScreen />}
    >
      <CareCircleScanScreen />
    </Suspense>
  );
}
