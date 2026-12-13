import { expect, Page } from '@playwright/test';
import { steadyRandom } from '../screenshot-mode/steady-random';
import { steadyText } from '../screenshot-mode/steady-text';

const steadyTextNodes = (steady: (text: string) => string) => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '';
    const steadied = steady(text);
    if (steadied !== text) {
      node.textContent = steadied;
    }
  }
};

const patchResponse = (
  page: Page,
  pathname: string,
  patch: () => Record<string, boolean | number | string>,
) =>
  page.route((url) => url.pathname === pathname, async (route) => {
    const response = await route.fetch({ maxRetries: 3 });
    await route.fulfill({
      response,
      json: { ...await response.json(), ...patch() },
    });
  });

const prepare = async (
  page: Page,
  time: number,
  storage: Record<string, string> = {},
) => {
  await page.route(
    (url) => url.hostname !== 'localhost',
    (route) => route.abort(),
  );

  await patchResponse(page, '/stats', () => ({ num_active_users: 1234 }));

  await page.addInitScript(`Math.random = (${steadyRandom.toString()})();`);

  await page.addInitScript((storage) => {
    if (window === window.top) {
      crypto.randomUUID = () => {
        throw new Error('Screenshots show each experiment’s control');
      };
    }

    for (const [key, value] of Object.entries(storage)) {
      localStorage.setItem(key, value);
    }
  }, storage);

  await page.clock.install({ time });
};

const snap = async (page: Page, name: string) => {
  await page.mouse.move(0, 0);
  await page.clock.runFor(5000);

  await page.evaluate(`(${steadyTextNodes})(${steadyText})`);

  await expect.soft(page).toHaveScreenshot(`${name}.png`, {
    mask: [page.getByText(/@example\.com/)],
  });
};

export {
  patchResponse,
  prepare,
  snap,
};
