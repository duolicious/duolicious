import { test as base, expect, Locator, Page } from '@playwright/test';
import {
  Session,
  createPerson,
  emery,
  sendMessage,
  sendReaction,
  sendVoiceMessage,
} from './backend';

type Point = { x: number, y: number };
type Box = Point & { width: number, height: number };

type Chat = {
  viewer: Session,
  partner: Session,
  question: string,
  reply: string,
  link: string,
  thanks: string,
};

const GIF_URL = 'https://static.klipy.com/gestures.gif';
const GIF = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const TAP_MS = 80;

const test = base.extend<{ chat: Chat }, { seededChat: Chat }>({
  seededChat: [async ({}, provide, { parallelIndex }) => {
    const run = `${Date.now()}${parallelIndex}`;
    const person = (name: string) => createPerson({
      ...emery,
      name,
      email: `gestures-${name}-${run}@example.com`.toLowerCase(),
      answers: [],
    });

    const [viewer, partner] = await Promise.all([person('Kit'), person('Robin')]);

    const chat = {
      viewer,
      partner,
      question: `Is recipe ${run} harder than it looks?`,
      reply: `Much harder, recipe ${run} took me a year to get right`,
      link: `https://example.com/${run}`,
      thanks: `Then recipe ${run} is perfect for you`,
    };

    const question = await sendMessage(partner, viewer, chat.question);
    const reply = await sendMessage(viewer, partner, chat.reply);
    await sendVoiceMessage(partner, viewer);
    await sendMessage(partner, viewer, `Read\n${chat.link}\nfirst`);
    await sendMessage(partner, viewer, GIF_URL);
    await sendMessage(viewer, partner, chat.thanks);
    await sendReaction(viewer, question, '👍');
    await sendReaction(partner, reply, '😂');

    await provide(chat);
  }, { scope: 'worker', timeout: 60_000 }],

  chat: async ({ context, page, seededChat }, provide) => {
    const { viewer, partner, thanks } = seededChat;
    const seen = JSON.stringify([viewer.uuid]);

    await context.route((url) => url.hostname !== 'localhost', (route) => route.fulfill());
    await context.route(GIF_URL, (route) => route.fulfill({
      contentType: 'image/gif',
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(GIF, 'base64'),
    }));

    await page.addInitScript((storage) => {
      for (const [key, value] of Object.entries(storage)) {
        localStorage.setItem(key, value);
      }
    }, {
      session_token: viewer.token,
      person_uuid: viewer.uuid,
      web_session_bridge_answered: '1',
      seen_reply_hint: seen,
      seen_notification_offer: seen,
    });

    await page.goto(`/chat/${partner.uuid}`);
    await expect(message(page, thanks)).toBeInViewport();
    await expect(upsell(page)).toBeVisible();
    await page.waitForTimeout(1000);

    await provide(seededChat);
  },
});

const visible = (locator: Locator) => locator.filter({ visible: true });
const message = (page: Page, text: string) => visible(page.getByText(text)).first();
const upsell = (page: Page) => visible(page.getByRole('button', { name: /^Seen or not\?/ }));
const upsellText = (page: Page) => visible(page.getByText(/^Seen or not\?.+/));
const reactions = (page: Page) => visible(page.getByRole('button', { name: 'More reactions' }));
const delivered = (page: Page) => visible(page.getByText(/^Delivered/));
const paywall = (page: Page) => visible(page.getByText('Get Gold'));
const voice = (page: Page) => visible(page.getByRole('button', { name: /^voice message/i }));
const chip = (page: Page, emoji: string) => visible(page.getByText(emoji, { exact: true })).last();

const box = async (locator: Locator): Promise<Box> => {
  await locator.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await locator.page().waitForTimeout(200);
  const found = await locator.boundingBox();
  if (!found) throw new Error(`${locator} isn't on the screen`);
  return found;
};

const middle = ({ x, y, width, height }: Box): Point =>
  ({ x: x + width / 2, y: y + height / 2 });

const press = async (page: Page, points: Point[], ms: number) => {
  const cdp = await page.context().newCDPSession(page);
  const [start, ...moves] = points;

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  for (const point of moves) {
    await page.waitForTimeout(ms / moves.length);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
  }
  if (!moves.length) await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
};

const tap = (page: Page, point: Point) => press(page, [point], TAP_MS);
const hold = (page: Page, point: Point) => press(page, [point], 600);
const swipe = (page: Page, from: Point, dx: number, dy: number) =>
  press(
    page,
    Array.from({ length: 11 }, (_, i) =>
      ({ x: from.x + dx * i / 10, y: from.y + dy * i / 10 })),
    250,
  );

const photoBeside = ({ x, y, height }: Box): Point => ({ x: x - 27, y: y + height - 2 });
const photoBesideReaction = ({ x, y, height }: Box): Point => ({ x: x - 27, y: y + height + 8 });

const gif = async (page: Page, { thanks }: Chat): Promise<Point> => {
  const { x, y } = await box(message(page, thanks));
  return { x: Math.min(x, 200), y: y - 100 };
};

const aroundUpsell: Record<string, (text: Box) => Point> = {
  'just above': ({ x, y, width }) => ({ x: x + width / 2, y: y - 4 }),
  'just below': ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height + 8 }),
  'just left of': ({ x, y, height }) => ({ x: x - 24, y: y + height / 2 }),
  'just right of': ({ x, y, width, height }) => ({ x: x + width + 8, y: y + height / 2 }),
};

const expectDelivered = async (page: Page, isShown: boolean) =>
  expect(delivered(page)).toHaveCount(isShown ? 1 : 0);

const expectQuoted = async (page: Page, text: string, isShown: boolean) =>
  expect(visible(page.getByText(text))).toHaveCount(isShown ? 2 : 1);

const expectUntouched = async (page: Page, { partner, question, reply }: Chat) => {
  await expect(reactions(page)).toHaveCount(0);
  await expectDelivered(page, false);
  await expectQuoted(page, question, false);
  await expectQuoted(page, reply, false);
  await expect(paywall(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/chat/${partner.uuid}$`));
};

const touches: Record<string, (page: Page, chat: Chat) => Promise<Point>> = {
  'their message': async (page, { question }) => middle(await box(message(page, question))),
  'their photo': async (page, { question }) => photoBeside(await box(message(page, question))),
  'their photo, beside a reaction': async (page, { question }) => photoBesideReaction(await box(message(page, question))),
  'a voice message': async (page) => middle(await box(voice(page))),
};

test.describe('touch', () => {
  test.skip(({ hasTouch }) => !hasTouch);

  test('tapping a GIF loads it, then shows and hides when it was delivered', async ({ page, chat }) => {
    const loaded = page.waitForResponse(GIF_URL);
    await tap(page, await gif(page, chat));
    await loaded;
    await expectDelivered(page, false);

    await tap(page, await gif(page, chat));
    await expectDelivered(page, true);
    await tap(page, await gif(page, chat));
    await expectUntouched(page, chat);
  });

  for (const [name, find] of Object.entries(touches)) {
    test(`tapping ${name} shows and hides when it was delivered`, async ({ page, chat }) => {
      await tap(page, await find(page, chat));
      await expectDelivered(page, true);
      await tap(page, await find(page, chat));
      await expectUntouched(page, chat);
    });
  }

  for (const [name, find] of Object.entries({ ...touches, 'a GIF': gif })) {
    test(`holding ${name} offers reactions`, async ({ page, chat }) => {
      await hold(page, await find(page, chat));
      await expect(reactions(page)).toHaveCount(1);
      await expectDelivered(page, false);
    });
  }

  test('holding your own message does nothing', async ({ page, chat }) => {
    await hold(page, middle(await box(message(page, chat.reply))));
    await expectUntouched(page, chat);
  });

  const underneath: Record<string, (page: Page, chat: Chat) => Promise<Point>> = {
    'a message': async (page, { reply }) => middle(await box(message(page, reply))),
    'the upsell': async (page) => middle(await box(upsell(page))),
    'the link to their profile': async (page) =>
      middle(await box(visible(page.locator('a').filter({ hasText: 'Robin' })).last())),
  };

  for (const [name, find] of Object.entries(underneath)) {
    for (const ms of [10, TAP_MS, 200, 350, 700]) {
      test(`a ${ms} ms press over ${name} only closes the reactions`, async ({ page, chat }) => {
        await hold(page, middle(await box(message(page, chat.question))));
        await expect(reactions(page)).toHaveCount(1);

        const point = await find(page, chat);
        await press(page, [point], ms);
        await expectUntouched(page, chat);
      });
    }
  }

  test('swiping beside the reactions only closes them', async ({ page, chat }) => {
    await hold(page, middle(await box(message(page, chat.question))));
    await swipe(page, middle(await box(message(page, chat.reply))), 100, 0);
    await expectUntouched(page, chat);
  });

  test('picking a reaction adds it, and tapping it removes it', async ({ page, chat }) => {
    await hold(page, middle(await box(voice(page))));
    await tap(page, middle(await box(chip(page, '😮'))));
    await expect(reactions(page)).toHaveCount(0);
    await expect(visible(page.getByText('😮', { exact: true }))).toHaveCount(1);

    await tap(page, middle(await box(chip(page, '😮'))));
    await expect(visible(page.getByText('😮', { exact: true }))).toHaveCount(0);
    await expectUntouched(page, chat);
  });

  for (const [name, dx] of [
    ['their message', -100],
    ['their message', 100],
    ['their photo', 100],
    ['their photo, beside a reaction', 100],
  ] as const) {
    test(`swiping ${name} ${dx < 0 ? 'left' : 'right'} quotes it`, async ({ page, chat }) => {
      await swipe(page, await touches[name](page, chat), dx, 2);
      await expectQuoted(page, chat.question, true);
      await expectDelivered(page, false);
    });
  }

  test('swiping your own message quotes it', async ({ page, chat }) => {
    await swipe(page, middle(await box(message(page, chat.reply))), -100, 2);
    await expectQuoted(page, chat.reply, true);
  });

  test('a short swipe does nothing', async ({ page, chat }) => {
    await swipe(page, middle(await box(message(page, chat.question))), 35, 0);
    await expectUntouched(page, chat);
  });

  test('swiping a GIF does nothing', async ({ page, chat }) => {
    await swipe(page, await gif(page, chat), 100, 2);
    await expectUntouched(page, chat);
  });

  for (const [name, find, dy] of [
    ['their message', touches['their message'], -90],
    ['their photo, beside a reaction', touches['their photo, beside a reaction'], -90],
    ['a GIF', gif, 90],
  ] as const) {
    test(`dragging ${name} scrolls`, async ({ page, chat }) => {
      const point = await find(page, chat);
      const before = await message(page, chat.link).boundingBox();
      await swipe(page, point, 2, dy);
      const after = await message(page, chat.link).boundingBox();
      expect(Math.sign(dy) * ((after?.y ?? 0) - (before?.y ?? 0))).toBeGreaterThan(40);
      await expectUntouched(page, chat);
    });
  }

  test('tapping a link only opens it', async ({ page, chat }) => {
    const opened = page.waitForEvent('popup');
    await tap(page, middle(await box(message(page, chat.link))));
    await expect(await opened).toHaveURL(chat.link);
    await expectUntouched(page, chat);
  });

  test('tapping beside a link shows when it was delivered', async ({ page, chat }) => {
    const { x, y } = await box(message(page, chat.link));
    await tap(page, { x: x + 20, y: y - 12 });
    await expectDelivered(page, true);
  });

  test('tapping play only plays', async ({ page, chat }) => {
    const played = page.waitForRequest(/s3-mock-audio-bucket/);
    await tap(page, middle(await box(visible(page.getByRole('button', { name: 'Play' })))));
    await played;
    await expectUntouched(page, chat);
  });

  for (const [name, find] of Object.entries(aroundUpsell)) {
    test(`tapping ${name} the upsell opens the paywall`, async ({ page, chat: _ }) => {
      await tap(page, find(await box(upsellText(page))));
      await expect(paywall(page)).toBeVisible();
    });
  }

  test('tapping the message above the upsell shows when it was delivered', async ({ page, chat }) => {
    await tap(page, middle(await box(message(page, chat.thanks))));
    await expectDelivered(page, true);
    await expect(paywall(page)).toHaveCount(0);
  });
});

test.describe('mouse', () => {
  test.skip(({ hasTouch }) => hasTouch);

  const click = async (page: Page, point: Point, ms = TAP_MS) => {
    await page.mouse.move(point.x, point.y, { steps: 3 });
    await page.waitForTimeout(300);
    await page.mouse.down();
    await page.waitForTimeout(ms);
    await page.mouse.up();
    await page.waitForTimeout(300);
  };

  const replyButton = ({ x, y, width }: Box): Point => ({ x: x + width - 6, y: y + 6 });

  for (const [name, find] of Object.entries(touches)) {
    test(`clicking ${name} shows and hides when it was delivered`, async ({ page, chat }) => {
      await click(page, await find(page, chat));
      await expectDelivered(page, true);
      await click(page, await find(page, chat));
      await expectDelivered(page, false);
    });
  }

  for (const ms of [TAP_MS, 700]) {
    test(`a ${ms} ms click on the reply button only quotes`, async ({ page, chat }) => {
      await click(page, replyButton(await box(message(page, chat.question))), ms);
      await expectQuoted(page, chat.question, true);
      await expectDelivered(page, false);
    });
  }

  for (const [name, find] of Object.entries(aroundUpsell)) {
    test(`clicking ${name} the upsell opens the paywall`, async ({ page, chat: _ }) => {
      await click(page, find(await box(upsellText(page))));
      await expect(paywall(page)).toBeVisible();
    });
  }

  test('hovering offers reactions, which clicks add and remove', async ({ page, chat }) => {
    const { x, y } = middle(await box(message(page, chat.link)));
    await page.mouse.move(x, y, { steps: 3 });
    await expect(reactions(page)).toHaveCount(1);
    await click(page, middle(await box(chip(page, '😮'))));
    await page.mouse.move(1, 1);
    await expect(reactions(page)).toHaveCount(0);
    await expect(visible(page.getByText('😮', { exact: true }))).toHaveCount(1);

    await click(page, middle(await box(chip(page, '😮'))));
    await page.mouse.move(1, 1);
    await expect(visible(page.getByText('😮', { exact: true }))).toHaveCount(0);
    await expectDelivered(page, false);
  });

  for (const ms of [10, 350]) {
    test(`a ${ms} ms click beside the emoji picker only closes it`, async ({ page, chat }) => {
      const { x, y } = middle(await box(message(page, chat.link)));
      await page.mouse.move(x, y, { steps: 3 });
      await click(page, middle(await box(reactions(page))));
      const search = visible(page.getByPlaceholder(/search/i));
      await expect(search).toHaveCount(1);

      await click(page, middle(await box(upsell(page))), ms);
      await expect(search).toHaveCount(0);
      await expectUntouched(page, chat);
    });
  }

  test('selecting text does not show when it was delivered', async ({ page, chat }) => {
    const { x, y, width } = await box(message(page, chat.question));
    await page.mouse.move(x + 2, y + 8);
    await page.mouse.down();
    await page.mouse.move(x + width - 60, y + 8, { steps: 10 });
    await page.mouse.up();
    await expectDelivered(page, false);
    expect(await page.evaluate(() => String(getSelection()))).not.toBe('');
  });
});
