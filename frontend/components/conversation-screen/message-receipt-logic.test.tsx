import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from '@jest/globals';
import {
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
} from './message-receipt-logic';
import { isMobile } from '../../util/util';

jest.mock('../../util/util', () => ({
  ...jest.requireActual<typeof import('../../util/util')>('../../util/util'),
  isMobile: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

const DELIVERED_AT = new Date('2026-07-21T10:30:00.000Z');
const READ_AT = new Date('2026-07-21T10:31:00.000Z');

beforeEach(() => {
  jest.mocked(isMobile).mockReturnValue(true);
});

const state = (overrides: Partial<ReceiptState> = {}): ReceiptState => ({
  deliveredAt: DELIVERED_AT,
  readAt: null,
  hasGold: false,
  side: 'delivered',
  ...overrides,
});

const kindOf = (overrides: Partial<ReceiptState> = {}): Content['kind'] =>
  receiptContent(state(overrides)).kind;

describe('receiptContent', () => {
  describe('before the message is delivered', () => {
    test('the slot is blank', () => {
      expect(kindOf({ deliveredAt: null })).toEqual('blank');
    });

    test('the slot stays blank on the status side', () => {
      expect(kindOf({ deliveredAt: null, side: 'status' })).toEqual('blank');
    });
  });

  describe('on the delivered side', () => {
    test('the delivery time shows', () => {
      expect(kindOf()).toEqual('delivered');
    });

    test('the delivery time shows even once the message is read', () => {
      expect(kindOf({ readAt: READ_AT, hasGold: true })).toEqual('delivered');
    });
  });

  describe('on the status side', () => {
    test('a gold user is told the message is unread', () => {
      expect(kindOf({ side: 'status', hasGold: true })).toEqual('unread');
    });

    test('a non-gold user is shown the upsell', () => {
      expect(kindOf({ side: 'status' })).toEqual('upsell');
    });

    test('the read time outranks the unread status', () => {
      expect(kindOf({ side: 'status', readAt: READ_AT, hasGold: true }))
        .toEqual('read');
    });

    test('the read time outranks the upsell', () => {
      expect(kindOf({ side: 'status', readAt: READ_AT })).toEqual('read');
    });
  });

  describe('the timestamps it carries', () => {
    test('the delivery time is the message\'s', () => {
      expect(receiptContent(state())).toEqual(
        { kind: 'delivered', timestamp: DELIVERED_AT });
    });

    test('the read time is the receipt\'s', () => {
      expect(receiptContent(state({ side: 'status', readAt: READ_AT })))
        .toEqual({ kind: 'read', timestamp: READ_AT });
    });
  });

  test('the two sides never show the same thing', () => {
    const cases: Partial<ReceiptState>[] = [
      { hasGold: true },
      { readAt: READ_AT, hasGold: true },
      {},
      { readAt: READ_AT },
    ];

    for (const overrides of cases) {
      expect(kindOf({ ...overrides, side: 'delivered' }))
        .not.toEqual(kindOf({ ...overrides, side: 'status' }));
    }
  });
});

describe('contentKey', () => {
  test('the same content keeps the same key', () => {
    expect(contentKey({ kind: 'delivered', timestamp: DELIVERED_AT })).toEqual(
      contentKey({ kind: 'delivered', timestamp: new Date(DELIVERED_AT) }));
  });

  test('a different time is a different key', () => {
    expect(contentKey({ kind: 'delivered', timestamp: DELIVERED_AT })).not.toEqual(
      contentKey({ kind: 'delivered', timestamp: READ_AT }));
  });

  test('the same time under a different kind is a different key', () => {
    expect(contentKey({ kind: 'delivered', timestamp: DELIVERED_AT })).not.toEqual(
      contentKey({ kind: 'read', timestamp: DELIVERED_AT }));
  });

  test('every kind has its own key', () => {
    const keys = [
      contentKey({ kind: 'blank' }),
      contentKey({ kind: 'delivered', timestamp: DELIVERED_AT }),
      contentKey({ kind: 'read', timestamp: DELIVERED_AT }),
      contentKey({ kind: 'unread' }),
      contentKey({ kind: 'upsell' }),
    ];

    expect(new Set(keys).size).toEqual(keys.length);
  });
});

describe('contentText', () => {
  test('the blank slot still occupies a line', () => {
    expect(contentText({ kind: 'blank' })).toEqual('\xa0');
  });

  test('the delivery time is labelled', () => {
    expect(contentText({ kind: 'delivered', timestamp: DELIVERED_AT }))
      .toMatch(/^Delivered /);
  });

  test('a message that has been read is seen, not read', () => {
    expect(contentText({ kind: 'read', timestamp: READ_AT }))
      .toMatch(/^Seen /);
  });

  test('the unseen status is spelled out', () => {
    expect(contentText({ kind: 'unread' })).toEqual('Not seen yet');
  });

  test('the upsell asks what the feature answers', () => {
    expect(contentText({ kind: 'upsell' }))
      .toEqual('Seen or not? Tap to find out');
  });

  test('someone without a touchscreen is asked to click, not tap', () => {
    jest.mocked(isMobile).mockReturnValue(false);

    expect(contentText({ kind: 'upsell' }))
      .toEqual('Seen or not? Click to find out');
  });
});

describe('contentParts', () => {
  test('the delivered label stands apart from the time', () => {
    expect(contentParts({ kind: 'delivered', timestamp: DELIVERED_AT }).label)
      .toEqual('Delivered');
  });

  test('the seen label stands apart from the time', () => {
    expect(contentParts({ kind: 'read', timestamp: READ_AT }).label)
      .toEqual('Seen');
  });

  test('the blank slot carries no label', () => {
    expect(contentParts({ kind: 'blank' }).label).toEqual('');
  });

  test('the upsell\'s question stands apart from its invitation', () => {
    expect(contentParts({ kind: 'upsell' }))
      .toEqual({ label: 'Seen or not?', detail: ' Tap to find out' });
  });

  test('the unseen status is all label', () => {
    expect(contentParts({ kind: 'unread' }))
      .toEqual({ label: 'Not seen yet', detail: '' });
  });

  test('the label and detail together read as the full text', () => {
    const content: Content = { kind: 'read', timestamp: READ_AT };
    const { label, detail } = contentParts(content);

    expect(label + detail).toEqual(contentText(content));
  });
});

describe('newsKey', () => {
  test('the same delivery and read times keep the same key', () => {
    expect(newsKey(DELIVERED_AT, READ_AT))
      .toEqual(newsKey(new Date(DELIVERED_AT), new Date(READ_AT)));
  });

  test('delivery is news', () => {
    expect(newsKey(null, null)).not.toEqual(newsKey(DELIVERED_AT, null));
  });

  test('an arriving receipt is news', () => {
    expect(newsKey(DELIVERED_AT, null))
      .not.toEqual(newsKey(DELIVERED_AT, READ_AT));
  });
});

describe('useReceiptSide', () => {
  let latest: Side;

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const wait = (ms: number) => {
    act(() => {
      jest.advanceTimersByTime(ms);
    });
  };

  type Props = {
    deliveredAt: Date | null
    readAt: Date | null
    hasGold: boolean
    pressToggle: boolean
  };

  const Probe = ({ deliveredAt, readAt, hasGold, pressToggle }: Props) => {
    latest = useReceiptSide(deliveredAt, readAt, hasGold, pressToggle);
    return null;
  };

  const render = (initial: Partial<Props> = {}) => {
    let props: Props = {
      deliveredAt: DELIVERED_AT,
      readAt: null,
      hasGold: true,
      pressToggle: false,
      ...initial,
    };

    let renderer: { update: (element: React.ReactNode) => void };

    act(() => {
      renderer = create(<Probe {...props} />);
    });

    const set = (next: Partial<Props> = {}) => {
      props = { ...props, ...next };

      act(() => {
        renderer.update(<Probe {...props} />);
      });
    };

    return {
      set,
      press: (next: Partial<Props> = {}) =>
        set({ ...next, pressToggle: !props.pressToggle }),
    };
  };

  describe('settling on its own', () => {
    test('a gold user\'s slot starts on the delivery time', () => {
      render();

      expect(latest).toEqual('delivered');
    });

    test('a non-gold user\'s slot starts on the status side', () => {
      render({ hasGold: false });

      expect(latest).toEqual('status');
    });

    test('an arriving receipt takes the slot', () => {
      const { set } = render();

      set({ readAt: READ_AT });

      expect(latest).toEqual('status');
    });

    test('a receipt keeps a non-gold user\'s slot on the status side', () => {
      const { set } = render({ hasGold: false });

      set({ readAt: READ_AT });

      expect(latest).toEqual('status');
    });
  });

  describe('just after a message is sent', () => {
    const send = (props: Partial<Props> = {}) => {
      const rendered = render({ deliveredAt: null, ...props });

      wait(JUST_DELIVERED_MS);
      rendered.set({ deliveredAt: DELIVERED_AT });

      return rendered;
    };

    test('a non-gold user sees the delivery time, then the status side', () => {
      send({ hasGold: false });

      wait(JUST_DELIVERED_MS - 1);
      expect(latest).toEqual('delivered');

      wait(1);
      expect(latest).toEqual('status');
    });

    test('a gold user keeps seeing the delivery time', () => {
      send();
      wait(JUST_DELIVERED_MS);

      expect(latest).toEqual('delivered');
    });

    test('an arriving receipt cuts the delivery time short', () => {
      const { set } = send({ hasGold: false });

      set({ readAt: READ_AT });

      expect(latest).toEqual('status');
    });

    test('a side pinned by hand stays', () => {
      const { press } = send({ hasGold: false });

      press();
      expect(latest).toEqual('status');

      press();
      wait(JUST_DELIVERED_MS);
      expect(latest).toEqual('delivered');
    });
  });

  describe('pinning by hand', () => {
    test('a press pins the other side', () => {
      const { press } = render();

      press();

      expect(latest).toEqual('status');
    });

    test('pressing again pins it back', () => {
      const { press } = render();

      press();
      press();

      expect(latest).toEqual('delivered');
    });

    test('a press shows a non-gold user the delivery time', () => {
      const { press } = render({ hasGold: false });

      press();

      expect(latest).toEqual('delivered');
    });
  });

  describe('news unpinning the slot', () => {
    test('delivery settles the slot afresh', () => {
      const { set, press } = render({ deliveredAt: null });

      press();
      set({ deliveredAt: DELIVERED_AT });

      expect(latest).toEqual('delivered');
    });

    test('delivery settles a non-gold user\'s slot on the delivery time', () => {
      const { set, press } = render({ deliveredAt: null, hasGold: false });

      press();
      set({ deliveredAt: DELIVERED_AT });

      expect(latest).toEqual('delivered');
    });

    test('an arriving receipt takes the slot off what was pinned', () => {
      const { set, press } = render();

      press();
      press();
      set({ readAt: READ_AT });

      expect(latest).toEqual('status');
    });

    test('the slot can be pinned again once news has settled it', () => {
      const { set, press } = render();

      press();
      press();
      set({ readAt: READ_AT });
      press();

      expect(latest).toEqual('delivered');
    });

    test('news leaves an unpinned slot alone', () => {
      const { set } = render();

      set({ readAt: READ_AT });

      expect(latest).toEqual('status');
    });
  });
});
