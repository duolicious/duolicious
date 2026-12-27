import { useEffect, useState } from 'react';
import { isMobile, longFriendlyTimestamp } from '../../util/util';

const JUST_DELIVERED_MS = 2000;

const newsKey = (deliveredAt: Date | null, readAt: Date | null): string =>
  `${deliveredAt?.getTime() ?? 0}-${readAt?.getTime() ?? 0}`;

type Content =
  | { kind: 'blank' }
  | { kind: 'delivered', timestamp: Date }
  | { kind: 'read', timestamp: Date }
  | { kind: 'unread' }
  | { kind: 'upsell' };

type Side = 'delivered' | 'status';

type ReceiptState = {
  deliveredAt: Date | null
  readAt: Date | null
  hasGold: boolean
  side: Side
};

const contentKey = (content: Content): string =>
  content.kind === 'delivered' || content.kind === 'read'
    ? `${content.kind}-${content.timestamp.getTime()}`
    : content.kind;

type ContentParts = { label: string, detail: string };

const contentParts = (content: Content): ContentParts => {
  switch (content.kind) {
    case 'blank':
      return { label: '', detail: '\xa0' };
    case 'delivered':
      return {
        label: 'Delivered',
        detail: ` ${longFriendlyTimestamp(content.timestamp)}`,
      };
    case 'read':
      return {
        label: 'Seen',
        detail: ` ${longFriendlyTimestamp(content.timestamp)}`,
      };
    case 'unread':
      return { label: 'Not seen yet', detail: '' };
    case 'upsell':
      return {
        label: 'Seen or not?',
        detail: isMobile() ? ' Tap to find out' : ' Click to find out',
      };
  }
};

const contentText = (content: Content): string => {
  const { label, detail } = contentParts(content);

  return label + detail;
};

const receiptContent = ({
  deliveredAt,
  readAt,
  hasGold,
  side,
}: ReceiptState): Content => {
  if (!deliveredAt) {
    return { kind: 'blank' };
  }

  if (side === 'delivered') {
    return { kind: 'delivered', timestamp: deliveredAt };
  }

  return (
    readAt ? { kind: 'read', timestamp: readAt } :
    hasGold ? { kind: 'unread' } :
    { kind: 'upsell' }
  );
};

const useIsJustSent = (isDelivered: boolean): boolean => {
  const [isJustSent, setIsJustSent] = useState(!isDelivered);

  useEffect(() => {
    if (!isDelivered) return;

    const timeout = setTimeout(() => setIsJustSent(false), JUST_DELIVERED_MS);

    return () => clearTimeout(timeout);
  }, [isDelivered]);

  return isJustSent;
};

// The slot settles on a side by itself, and each press pins it to the other
// one. Delivery or an arriving receipt is news, which unpins the slot: it
// settles afresh rather than staying on what the user last pressed to see.
const useReceiptSide = (
  deliveredAt: Date | null,
  readAt: Date | null,
  hasGold: boolean,
  pressToggle: boolean,
): Side => {
  const news = newsKey(deliveredAt, readAt);

  const [pin, setPin] = useState<{
    side: Side | null
    news: string
    pressToggle: boolean
  }>({ side: null, news, pressToggle });

  const isJustSent = useIsJustSent(!!deliveredAt);

  const settled: Side =
    !readAt && (hasGold || isJustSent) ? 'delivered' : 'status';

  if (pin.news !== news) {
    setPin({ side: null, news, pressToggle });

    return settled;
  }

  if (pin.pressToggle !== pressToggle) {
    const side: Side =
      (pin.side ?? settled) === 'delivered' ? 'status' : 'delivered';

    setPin({ side, news, pressToggle });

    return side;
  }

  return pin.side ?? settled;
};

export {
  Content,
  JUST_DELIVERED_MS,
  ReceiptState,
  Side,
  contentKey,
  contentParts,
  contentText,
  newsKey,
  receiptContent,
  useReceiptSide,
};
