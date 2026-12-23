import type { ReactNode } from 'react';
import { renderFeatureLoadingScope } from '../../components/state/FeatureLoadingScreen';
import { ChristmasDecorations } from './ChristmasDecorations';

const edgeOnlyRoutes = new Set([
  'care-circle/qr', 'care-circle/scan',
  'checkin-call/[episodeId]', 'doctor-call/[sessionId]', 'medication/call/[doseId]',
  'doctor-interview/[sessionId]', 'doctor-interview/preview',
  'doctor-consultation/[taskId]', 'logs/blood-pressure', 'logs/glucose',
]);
const nonDecoratedRoutes = new Set([
  'index', 'ai-chat', 'checkin-call/ui-gallery', 'checkin-rewards/demo',
  'logs/weight', 'reminder-config/index', 'subscription/gift', 'profile/index',
]);

export function renderChristmasScreenLayout({ children, route }: { children: ReactNode; route: { name: string } }) {
  // The startup loader has its own decorations; hidden tools and OAuth redirects have no visible scene.
  const decorate = !nonDecoratedRoutes.has(route.name) && !route.name.startsWith('auth/');
  return renderFeatureLoadingScope({
    children,
    route,
    decoration: decorate
      ? <ChristmasDecorations home={route.name === 'home/index'} edgeOnly={edgeOnlyRoutes.has(route.name)} />
      : undefined,
  });
}
