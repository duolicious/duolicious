import { LivenessFrame } from './liveness-frame';
import { AgeCheckViewProps } from './age-check-session';

const AgeCheckView = ({ onMessage, ...props }: AgeCheckViewProps) => (
  <LivenessFrame props={{ duoAgeCheck: props }} onMessage={onMessage} />
);

export { AgeCheckView };
