// A storage of the browser that is blocked or refuses a write, for the pages of a test.

import type { Page } from "@playwright/test";

// Even reaching for the storage throws, as in a browser that is told to keep nothing. To be
// called before the page is opened. It lasts for every load.
export async function blockStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("", "SecurityError");
      },
    });
  });
}

// From now on, and until the next load, the storage throws at a write to such a key. Without
// one it takes everything again. Reading and removing go on.
export async function refuseWrites(page: Page, keys?: RegExp): Promise<void> {
  await page.evaluate((refused) => {
    const kept = Reflect.get(window, "keptSetItem") ?? Storage.prototype.setItem;
    Reflect.set(window, "keptSetItem", kept);
    Storage.prototype.setItem =
      refused === undefined
        ? kept
        : function (this: Storage, key: string, value: string) {
            if (new RegExp(refused).test(key)) {
              throw new DOMException("", "QuotaExceededError");
            }
            kept.call(this, key, value);
          };
  }, keys?.source);
}

// The storage takes everything but a new list, or everything again.
export const refuseLists = (page: Page, isRefused: boolean): Promise<void> =>
  refuseWrites(page, isRefused ? /^stepwise\.profiles$/ : undefined);
