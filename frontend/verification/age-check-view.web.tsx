import { Suspense, lazy } from 'react';
import { AgeCheckViewProps } from './age-check-session';

const KidAgeCheck = lazy(() =>
  import('./kid-age-check').then((module) => ({ default: module.KidAgeCheck })));

const AgeCheckView = (props: AgeCheckViewProps) => (
  <Suspense fallback={null}>
    <KidAgeCheck {...props} />
  </Suspense>
);

export { AgeCheckView };
