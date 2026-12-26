import type { Conversation } from './index';

type HidingSettings = {
  hideRudeIntros: boolean
};

const defaultHidingSettings: HidingSettings = {
  hideRudeIntros: true,
};

const isHiddenIntro = (
  conversation: Conversation,
  { hideRudeIntros }: HidingSettings,
): boolean =>
  conversation.isRude && hideRudeIntros;

export {
  HidingSettings,
  defaultHidingSettings,
  isHiddenIntro,
};
