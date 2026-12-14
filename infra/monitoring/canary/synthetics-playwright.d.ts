/**
 * The part of the Synthetics Playwright runtime module the canary uses. The
 * runtime provides the module; it is not bundled (see scripts/build-canary.ts).
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Synthetics_WritingCanary_Nodejs_Playwright.html
 */
declare module '@aws/synthetics-playwright' {
  import type { Browser, BrowserContext, Page } from '@playwright/test';

  export const synthetics: {
    launch: () => Promise<Browser>;
    getPage: (context: BrowserContext) => Promise<Page>;
    executeStep: <T>(stepName: string, run: () => Promise<T>) => Promise<T>;
    close: () => Promise<void>;
  };
}
