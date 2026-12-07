import type { Page } from '@playwright/test';

export async function setFixedCalendarTime(page: Page, time: Date) {
  await page.clock.setFixedTime(time);
  await page.addInitScript(() => {
    // Keep Date subclasses such as TZDate intact while using Playwright's fixed clock.
    const clock = Date;
    const native = Date.prototype.constructor;
    if (clock === native) return;
    window.Date = new Proxy(clock, {
      construct(target, args, newTarget) {
        return Reflect.construct(native, args.length ? args : [target.now()], newTarget);
      },
    });
  });
}
