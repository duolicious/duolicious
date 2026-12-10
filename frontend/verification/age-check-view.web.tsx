import { ComponentType, useEffect, useState } from 'react';
import { AgeCheckViewProps } from './age-check-session';

const AgeCheckView = (props: AgeCheckViewProps) => {
  const [KidAgeCheck, setKidAgeCheck] =
    useState<ComponentType<AgeCheckViewProps> | null>(null);

  useEffect(() => {
    import('./kid-age-check').then((module) =>
      setKidAgeCheck(() => module.KidAgeCheck));
  }, []);

  return KidAgeCheck && <KidAgeCheck {...props} />;
};

export { AgeCheckView };
