import { LivenessFrame } from './liveness-frame';
import { LivenessViewProps } from './liveness-session';

const LivenessView = ({ onMessage, ...props }: LivenessViewProps) => (
  <LivenessFrame props={{ duoLiveness: props }} onMessage={onMessage} />
);

export { LivenessView };
