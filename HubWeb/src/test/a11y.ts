import axe from 'axe-core';

/**
 * Runs axe-core on a rendered container and returns readable violations. Colour contrast needs real layout, which
 * jsdom does not do, so that rule is left to the Playwright run.
 */
export async function a11yViolations(container: Element): Promise<string[]> {
  const result = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  return result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
}
