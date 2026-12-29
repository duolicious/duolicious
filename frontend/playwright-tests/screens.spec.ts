import { test as base, expect, FrameLocator, Page } from '@playwright/test';
import {
  SIGNED_IN_CLOCK_OFFSET_MS,
  Seed,
  api,
  blake,
  createPerson,
  emery,
  readSeed,
  sendMessage,
  signIn,
  steadyTimeZone,
  viewer,
} from './backend';
import { patchResponse, prepare, snap } from './stable-page';

const test = base.extend({
  timezoneId: async ({}, provide) => {
    await provide(steadyTimeZone(readSeed()));
  },
});

const shown = (page: Page, text: string) =>
  expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();

const tap = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).filter({ visible: true }).last().click();

const visit = async (page: Page, path: string, readyText: string, name: string) => {
  await page.goto(path);
  await shown(page, readyText);
  await snap(page, name);
};

const signInPage = async (
  page: Page,
  seed: Seed,
  theme: string,
  email = viewer.email,
) => {
  const session = await signIn(email);
  const seen = JSON.stringify([session.uuid]);

  await prepare(page, seed.time + SIGNED_IN_CLOCK_OFFSET_MS, {
    session_token: session.token,
    person_uuid: session.uuid,
    app_theme_name: theme,
    web_session_bridge_answered: '1',
    seen_search_filters_hint: seen,
    seen_inbox_filter_hint: seen,
    seen_reply_hint: seen,
    seen_notification_offer: seen,
  });

  return session;
};

test('signed-out screens', async ({ page }) => {
  await prepare(page, readSeed().time);

  await visit(page, '/', 'Join free', 'signed-out-search');

  await tap(page, 'Join free');
  await shown(page, 'Use email');
  await snap(page, 'join-or-sign-in');

  await visit(page, '/email', 'Continue with email', 'email');
  await visit(page, '/invite/snapshot%20club', 'Accept Invite', 'invite');
});

for (const theme of ['light', 'dark']) {
  test(`signed-in screens in the ${theme} theme`, async ({ page }) => {
    test.setTimeout(240_000);

    const seed = readSeed();
    const blake = seed.uuids.blake;

    await signInPage(page, seed, theme);

    await visit(page, '/qa', 'Answer Publicly', `${theme}-qa`);
    await visit(page, '/search', 'Blake, 26', `${theme}-search`);
    await visit(page, '/search/filters', 'Other Basics', `${theme}-search-filters`);

    await page.getByRole('button', { name: /^Gender/ }).click();
    await page.getByRole('checkbox', { name: 'Man', exact: true }).first().click();
    await page.getByRole('checkbox', { name: 'Non-binary' }).first().click();
    await tap(page, 'Continue');
    await expect(page.getByText('You need to select at least one option')).toHaveCSS('opacity', '1');
    await snap(page, `${theme}-gender-filter-error`);

    await visit(page, '/search/filters/qa', 'added any Q&A filters', `${theme}-qa-filters`);
    await visit(page, '/search/filters/two-way', 'Making a filter two-way', `${theme}-two-way-filters`);

    await expect(async () => {
      await page.goto('/feed');
      for (const name of ['Cameron', 'Blake', 'Dakota']) {
        await expect(page.getByText(name, { exact: true }).first()).toBeAttached();
      }
    }).toPass({ timeout: 120_000 });
    await snap(page, `${theme}-feed`);

    await visit(page, '/inbox', 'I saw you like hiking', `${theme}-inbox-intros`);
    await tap(page, 'Chats');
    await shown(page, 'Definitely sourdough');
    await snap(page, `${theme}-inbox-chats`);

    await visit(page, `/chat/${seed.uuids.emery}`, 'Definitely sourdough', `${theme}-conversation`);
    await visit(page, `/chat/${blake}`, 'This is the start of your conversation', `${theme}-empty-conversation`);

    await visit(page, `/${blake}`, 'Engineer', `${theme}-prospect-profile`);
    await page.locator('a[href^="/gallery/"]').filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/gallery\//);
    await snap(page, `${theme}-gallery`);

    await visit(page, `/in-depth/${blake}`, 'Q&A Answers', `${theme}-in-depth`);
    await tap(page, 'Personality');
    await snap(page, `${theme}-in-depth-personality`);

    await visit(page, '/visitors', 'Dakota', `${theme}-visitors`);
    await tap(page, 'You Visited');
    await shown(page, 'Blake');
    await snap(page, `${theme}-you-visited`);

    await visit(page, '/profile', 'Verification', `${theme}-profile`);
    await tap(page, 'Get Verified');
    await shown(page, 'By continuing, you agree');
    await snap(page, `${theme}-get-verified`);

    await page.goto('/profile');
    await page.getByText('My Account', { exact: true }).filter({ visible: true }).last().scrollIntoViewIfNeeded();
    await snap(page, `${theme}-my-account`);

    await tap(page, 'Delete My Account');
    await shown(page, 'It won’t cancel your');
    await snap(page, `${theme}-delete-account`);
  });
}

const startFaceCheck = async (page: Page, theme: string) => {
  await signInPage(page, readSeed(), theme);
  await page.route(
    (url) => url.hostname === 'cdn.liveness.rekognition.amazonaws.com',
    (route) => route.continue(),
  );
  await page.routeWebSocket(/amazonaws\.com/, () => {});
  await page.goto('/profile');
  await shown(page, 'Verification');
  await expect(async () => {
    await tap(page, 'Get Verified');
    await shown(page, 'By continuing, you agree');
  }).toPass();
  await tap(page, 'Continue');
};

const faceCheckTest = test.extend({
  channel: ['chromium', { scope: 'worker' }],
});

const shownAfterLoading = (page: Page | FrameLocator, text: string) =>
  expect(page.getByText(text).filter({ visible: true }).first())
    .toBeVisible({ timeout: 30_000 });

for (const theme of ['light', 'dark']) {
  faceCheckTest(`face check without a camera in the ${theme} theme`, async ({ page }) => {
    await page.route(
      (url) => url.pathname === '/liveness-session',
      (route) => route.fulfill({ status: 502 }),
      { times: 1 },
    );

    await startFaceCheck(page, theme);
    await shown(page, 'Something went wrong');
    await shown(page, 'By continuing, you agree');

    await tap(page, 'Continue');
    await shownAfterLoading(page, 'Allow camera access to do the face check.');
    await snap(page, `${theme}-face-check-no-camera`);
  });
}

faceCheckTest.describe(() => {
  faceCheckTest.use({ permissions: ['camera'] });

  for (const theme of ['light', 'dark']) {
    faceCheckTest(`face check in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript(() => {
        const dispatchEvent = EventTarget.prototype.dispatchEvent;
        EventTarget.prototype.dispatchEvent = function (this: EventTarget, event: Event) {
          if (this instanceof WebSocket && this.url.includes('amazonaws.com') && event.type === 'open') {
            document.documentElement.dataset.websocketOpen = 'true';
          }
          return dispatchEvent.call(this, event);
        };
      });
      await startFaceCheck(page, theme);
      const frame = page.frameLocator('iframe[src="/liveness"]');
      await shownAfterLoading(frame, 'Connecting…');
      await expect(frame.locator('html[data-websocket-open]')).toBeAttached({ timeout: 30_000 });
      await snap(page, `${theme}-face-check`);
    });
  }
});

for (const theme of ['light', 'dark']) {
  test(`screens that fail to load in the ${theme} theme`, async ({ page }) => {
    test.setTimeout(240_000);

    const seed = readSeed();
    const blake = seed.uuids.blake;
    let failingPaths: string[] = [];

    const visitFailing = async (path: string, ...apiPaths: string[]) => {
      failingPaths = apiPaths;
      await page.goto(path);
    };
    const snapError = async (name: string) => {
      await shown(page, 'Something went wrong');
      await snap(page, `${theme}-${name}-error`);
    };

    await signInPage(page, seed, theme);
    await page.route(
      (url) => failingPaths.some((path) => url.pathname.startsWith(path)),
      (route) => route.fulfill({ status: 502 }),
    );

    await visitFailing('/qa', '/next-questions');
    await snapError('qa');

    await visitFailing('/search/filters', '/search-filters');
    await snapError('search-filters');

    await visitFailing('/search/filters/two-way', '/search-filters');
    await snapError('two-way-filters');

    await visitFailing('/search/filters/qa', '/search-filters');
    await snapError('qa-filters');

    await visitFailing('/search/filters/qa', '/search-filter-questions');
    await page.getByPlaceholder('Search questions...').filter({ visible: true }).fill('music');
    await snapError('qa-filters-search');

    await visitFailing(`/chat/${blake}`, '/conversation-prospect', '/prospect-profile');
    await snapError('empty-conversation');

    await visitFailing(`/${blake}`, '/prospect-profile');
    await snapError('prospect-profile');

    await visitFailing(`/in-depth/${blake}`, '/compare-');
    await snapError('in-depth');
    await tap(page, 'Personality');
    await snapError('in-depth-personality');

    await visitFailing('/profile', '/profile-info');
    await snapError('profile');

    await visitFailing('/profile', '/search-locations');
    await tap(page, 'Location');
    await tap(page, 'Manually enter my location');
    await page.getByPlaceholder('Type a location...').fill('New York');
    await snapError('location');
  });
}

const PAYWALL_ARMS = [
  'carousel',
  'full-list',
  'feature-first',
];

const PAYWALL_PLANS = [
  { id: 'week', price: '2.99', currency: 'USD', cycle: { unit: 'week', units: 1 }, trial: null },
  { id: 'month', price: '7.99', currency: 'USD', cycle: { unit: 'month', units: 1 }, trial: null },
  { id: 'quarter', price: '17.99', currency: 'USD', cycle: { unit: 'month', units: 3 }, trial: null },
];

const PAYWALL_VIEWPORTS = {
  desktop: {
    large: { width: 1280, height: 900 },
    small: { width: 1280, height: 720 },
  },
  phone: {
    large: { width: 390, height: 844 },
    small: { width: 375, height: 667 },
  },
};

test('paywall trial arms', async ({ page }, testInfo) => {
  test.setTimeout(240_000);

  const seed = readSeed();
  const viewports = PAYWALL_VIEWPORTS[testInfo.project.name === 'desktop' ? 'desktop' : 'phone'];
  let personId = 0;

  await patchResponse(page, '/check-session-token', () => ({
    person_id: personId,
    has_gold: false,
  }));
  await page.route(
    (url) => url.pathname === '/paypal/plans',
    (route) => route.fulfill({ json: PAYWALL_PLANS }),
  );

  await signInPage(page, seed, 'light');

  for (const [arm, name] of PAYWALL_ARMS.entries()) {
    personId = arm;

    for (const [size, viewport] of Object.entries(viewports)) {
      await page.setViewportSize(viewport);
      await page.goto(`/chat/${seed.uuids.emery}`);
      await tap(page, 'Seen or not?');
      await shown(page, 'Subscription renews automatically');
      await snap(page, `paywall-${name}-${size}`);
    }
  }
});

test('back button anchored to the profile photo', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');

  const seed = readSeed();
  await signInPage(page, seed, 'light');

  await page.setViewportSize({ width: 1050, height: 720 });
  await visit(page, `/${seed.uuids.blake}`, 'Engineer', 'prospect-profile-1050px');

  for (const width of [990, 900, 500]) {
    await page.setViewportSize({ width, height: 720 });
    await snap(page, `prospect-profile-${width}px`);
  }
});

for (const theme of ['light', 'dark']) {
  test(`filtering intros in the ${theme} theme`, async ({ page }, testInfo) => {
    const seed = readSeed();
    const session = await signInPage(page, seed, theme);
    const riley = await createPerson({
      ...emery,
      email: `riley-${theme}-${Date.now()}@example.com`,
      name: 'Riley',
      answers: [],
    });

    const openFilterMenu = async () => {
      await page.getByRole('button', { name: 'Filters', exact: true }).click();
      await shown(page, 'Use my search filters');
    };
    const editSearchFilters = async (name: string) => {
      await openFilterMenu();
      await tap(page, 'Edit my search filters');
      await shown(page, 'Gender');
      await snap(page, name);
    };

    try {
      await page.goto('/inbox');
      await openFilterMenu();
      await snap(page, `${theme}-inbox-filter-menu`);

      await page.getByRole('switch', { name: 'Use my search filters' }).click();
      await shown(page, 'Edit my search filters');
      await snap(page, `${theme}-inbox-filter-menu-search-filters-on`);
      await page.keyboard.press('Escape');
      await sendMessage(riley, session, `Your sourdough looks amazing! I’ve only ever made croissants, and they always come out flat. Any tips for attempt number ${Date.now()}?`);
      await shown(page, 'Outside your search filters');
      await snap(page, `${theme}-inbox-intros-grouped`);

      await editSearchFilters(`${theme}-inbox-search-filters`);

      if (testInfo.project.name === 'desktop') {
        await page.goto(`/chat/${seed.uuids.emery}`);
        await editSearchFilters(`${theme}-conversation-search-filters`);
      }
    } finally {
      await api('POST', `/delete-conversation/by-uuid/${riley.uuid}`, session);
    }
  });
}

for (const theme of ['light', 'dark']) {
  test(`skipping someone in the ${theme} theme`, async ({ page }, testInfo) => {
    const seed = readSeed();
    const session = await signInPage(page, seed, theme);
    const chat = `/chat/${seed.uuids.emery}`;
    const hasInboxPanel = testInfo.project.name === 'desktop';

    try {
      await page.goto(chat);
      await shown(page, 'Definitely sourdough');
      await tap(page, '\uf2d4');
      await tap(page, 'Skip');
      if (hasInboxPanel) {
        await shown(page, 'You skipped Emery');
        await snap(page, `${theme}-skipped`);
      }

      await visit(page, chat, 'so you can’t message each other', `${theme}-skipped-conversation`);
      await tap(page, 'Undo skip');
      await expect(page.getByText('so you can’t message each other')).toBeHidden();

      if (!hasInboxPanel) return;

      await page.route('**/skip/by-uuid/**', (route) => route.fulfill({ body: '' }));
      await tap(page, '\uf2d4');
      await tap(page, 'Report');
      await page.getByPlaceholder('Write here...').filter({ visible: true }).fill('Kept messaging after I said no thanks.');
      await tap(page, 'Submit');
      await shown(page, 'You reported Emery');
      await snap(page, `${theme}-reported`);
    } finally {
      await api('POST', `/unskip/by-uuid/${seed.uuids.emery}`, session);
    }
  });
}

for (const theme of ['light', 'dark']) {
  test(`deleting conversations in the ${theme} theme`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);

    const hasInboxPanel = testInfo.project.name === 'desktop';
    const session = await signInPage(page, readSeed(), theme);
    const quinn = await createPerson({
      ...emery,
      email: `quinn-${theme}-${Date.now()}@example.com`,
      name: 'Quinn',
      answers: [],
    });

    await sendMessage(quinn, session, `This is intro number ${Date.now()}`);
    await sendMessage(session, quinn, 'Let’s start over');
    await api('POST', `/delete-conversation/by-uuid/${quinn.uuid}`, session);
    await sendMessage(quinn, session, 'You there?');
    await sendMessage(session, quinn, 'Hi Quinn, sorry I missed you');
    await sendMessage(quinn, session, 'Wow, OK. Knew you’d be like this');

    const chat = `/chat/${quinn.uuid}`;
    const openChatMenu = async (readyText: string) => {
      await page.goto(chat);
      await shown(page, readyText);
      await tap(page, '\uf2d4');
    };
    const quinnIsInInbox = async (isInInbox: boolean, message: string) => {
      await page.goto('/inbox');
      await page.getByRole('radio', { name: /^Chats/ }).click();
      await shown(page, 'Definitely sourdough');
      await expect(page.getByText(message).filter({ visible: true })).toHaveCount(isInInbox ? 1 : 0);
    };

    await openChatMenu('Knew you’d be like this');
    await snap(page, `${theme}-conversation-menu`);
    await tap(page, 'Report');
    await shown(page, 'Delete the conversation too');
    await snap(page, `${theme}-report-conversation`);
    await tap(page, 'Cancel');
    await tap(page, '\uf2d4');
    await tap(page, 'Delete');
    await shown(page, 'Delete and skip');
    await snap(page, `${theme}-delete-conversation`);
    await tap(page, 'Skip Quinn too');
    await shown(page, 'If Quinn messages you again, a new conversation will start');
    await tap(page, 'Delete');
    await shown(page, 'Conversation deleted');
    await expect(page).toHaveURL(hasInboxPanel ? chat : '/inbox');
    if (hasInboxPanel) {
      await snap(page, `${theme}-conversation-deleted`);
    }
    await quinnIsInInbox(false, 'Knew you’d be like this');

    await sendMessage(quinn, session, 'Me again');
    await quinnIsInInbox(true, 'Me again');

    await openChatMenu('Me again');
    await expect(page.getByText('Knew you’d be like this')).toHaveCount(0);
    await tap(page, 'Delete');
    await tap(page, 'Delete and skip');
    await shown(page, hasInboxPanel ? 'You skipped Quinn, so they' : 'Conversation deleted');
    await page.goto(chat);
    await shown(page, 'This is the start of your conversation with Quinn');

    await tap(page, 'Undo skip');
    await expect(composer(page)).toBeVisible();
    await sendMessage(quinn, session, 'Still here');
    await shown(page, 'Still here');
    await api('POST', `/skip/by-uuid/${quinn.uuid}`, session);
    await page.goto(chat);
    await shown(page, 'so you can’t message each other');
    await tap(page, 'Delete');
    await shown(page, 'Quinn will stay skipped');
    await tap(page, 'Delete');
    await shown(page, 'Conversation deleted');
    await page.goto(chat);
    await shown(page, 'This is the start of your conversation with Quinn');

    await tap(page, 'Undo skip');
    await expect(composer(page)).toBeVisible();
    await sendMessage(quinn, session, 'Bye then');
    await shown(page, 'Bye then');
    await api('DELETE', '/account', quinn);
    await page.goto(chat);
    await shown(page, 'This person isn’t available right now');
    await tap(page, 'Delete');
    await tap(page, 'Delete');
    await shown(page, 'Conversation deleted');
    await quinnIsInInbox(false, 'Bye then');
    await page.getByRole('button', { name: 'Archive' }).click();
    await shown(page, 'archived conversations to show');
    await expect(page.getByText('Bye then')).toHaveCount(0);
  });
}

for (const theme of ['light', 'dark']) {
  test(`sending feedback in the ${theme} theme`, async ({ page }) => {
    await signInPage(page, readSeed(), theme);

    await page.goto('/profile');
    await page.getByText('Send Feedback', { exact: true }).filter({ visible: true }).last().scrollIntoViewIfNeeded();
    await snap(page, `${theme}-feedback`);

    await tap(page, 'Send Feedback');
    await page.getByPlaceholder('Write here...').filter({ visible: true }).last().fill('I’d love a way to filter by favourite games.');
    await snap(page, `${theme}-feedback-form`);

    await tap(page, 'Submit');
    await shown(page, 'Thanks for your feedback!');
  });
}

for (const theme of ['light', 'dark']) {
  test(`picking an emoji in the ${theme} theme`, async ({ page }) => {
    const seed = readSeed();
    await signInPage(page, seed, theme);
    await page.goto(`/chat/${seed.uuids.emery}`);
    await shown(page, 'favourite thing to bake');

    await page.getByText('favourite thing to bake').filter({ visible: true }).last().click({ delay: 600 });
    await page.getByRole('button', { name: 'More reactions' }).click();
    await expect(page.getByPlaceholder('Search emojis')).toBeVisible();
    await snap(page, `${theme}-emoji-picker`);
  });
}

const SEEDED_INTRO = 'Hey Avery! What’s your favourite thing to bake?';

const composer = (page: Page) =>
  page.getByPlaceholder('Type a message...').filter({ visible: true });

const send = async (page: Page, text: string) => {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
};

const bubble = (page: Page, text: string) =>
  page
    .getByText(text, { exact: true })
    .and(page.locator(':not(textarea, :has(+ textarea))'));

const messageCopiedToComposer = async (page: Page, text: string) => {
  await expect(composer(page)).toHaveValue(text);
  await expect(bubble(page, text)).toBeVisible();
};

const messageDelivered = async (page: Page, text: string) => {
  await expect(composer(page)).toHaveValue('');
  await expect(bubble(page, text)).toBeVisible();
  await expect(page.getByText(/^(Delivered|Seen or not\?)/)).toBeVisible();
};

const openChat = async (
  page: Page,
  seed: Seed,
  name: 'dakota' | 'emery',
) => {
  await signInPage(page, seed, 'light', blake.email);
  await page.addInitScript(() => {
    Math.random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  });
  await page.goto(`/chat/${seed.uuids[name]}`);
  await expect(composer(page)).toBeVisible();
};

const interceptChatFrames = (
  page: Page,
  isDropped: { sent?: (frame: string) => boolean, received?: (frame: string) => boolean },
) =>
  page.routeWebSocket(/\/chat$/, (socket) => {
    const server = socket.connectToServer();

    socket.onMessage((frame) => {
      if (!isDropped.sent?.(String(frame))) server.send(frame);
    });
    server.onMessage((frame) => {
      if (!isDropped.received?.(String(frame))) socket.send(frame);
    });
  });

test('a rejected intro is copied back to the text input and stays as a draft', async ({ page }) => {
  await openChat(page, readSeed(), 'dakota');

  await send(page, SEEDED_INTRO);
  await shown(page, 'That intro’s been used');
  await messageCopiedToComposer(page, SEEDED_INTRO);

  await page.clock.runFor(1000);
  await page.reload();
  await expect(composer(page)).toHaveValue(SEEDED_INTRO);
  await expect(bubble(page, SEEDED_INTRO)).toHaveCount(0);
});

test('a message that is too long is copied back to the text input to be shortened', async ({ page }) => {
  const tooLong = 'Tell me everything about your houseplants. '.repeat(120).trim();
  const shortened = `Tell me about your houseplants, starting with number ${Date.now()}.`;

  await openChat(page, readSeed(), 'emery');

  await send(page, tooLong);
  await shown(page, 'That message is too big!');
  await messageCopiedToComposer(page, tooLong);

  await send(page, shortened);
  await messageDelivered(page, shortened);

  await page.clock.runFor(1000);
  await page.reload();
  await messageDelivered(page, shortened);
});

test('an undelivered message is copied back in front of what was typed since', async ({ page }) => {
  const undelivered = 'Which record should I listen to first?';
  const typedSince = 'I’m new to vinyl.';

  await interceptChatFrames(page, {
    sent: (frame) => frame.includes(undelivered),
  });
  await openChat(page, readSeed(), 'emery');

  await send(page, undelivered);
  await composer(page).fill(typedSince);

  await expect(async () => {
    await page.clock.fastForward(10_000);
    await expect(page.getByText('Message not delivered. Are you online?')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  await expect(composer(page)).toHaveValue(`${undelivered}\n${typedSince}`);
  await expect(bubble(page, undelivered)).toBeVisible();
});

test('a delivered message whose receipt got lost stays in the conversation', async ({ page }) => {
  const delivered = `My favourite plant is number ${Date.now()}.`;

  await interceptChatFrames(page, {
    received: (frame) => frame.includes('duo_message_delivered'),
  });
  await openChat(page, readSeed(), 'emery');

  await send(page, delivered);

  await expect(page.getByText(/^(Delivered|Seen or not\?)/)).toBeVisible({ timeout: 30_000 });
  await messageDelivered(page, delivered);
  await expect(page.getByText('Message not delivered. Are you online?')).toBeHidden();
});
