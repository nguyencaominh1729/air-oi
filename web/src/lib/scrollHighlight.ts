/**
 * Programmatic smooth scrolling with post-scroll highlight & focus completion.
 * Uses native scrollIntoView() Promise when supported, falling back cleanly
 * to `scrollend` + idle-scroll detection for Safari/Firefox/older Chromium.
 */

let activeScrollSeq = 0;

function scrollIntoViewAsync(
  element: HTMLElement,
  options: ScrollIntoViewOptions,
): Promise<void> {
  const maybePromise: unknown = element.scrollIntoView(options);

  if (maybePromise instanceof Promise) {
    return maybePromise as Promise<void>;
  }

  return new Promise<void>((resolve) => {
    let timeoutId: number | undefined;

    const finish = () => {
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
      window.removeEventListener('scrollend', finish);
      window.removeEventListener('scroll', onScroll);
      resolve();
    };

    const onScroll = () => {
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
      timeoutId = window.setTimeout(finish, 120);
    };

    window.addEventListener('scrollend', finish, { once: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    timeoutId = window.setTimeout(finish, 140);
  });
}

export async function scrollToTargetAndHighlight(
  targetId: string,
  accentHex = '#38BDF8',
  onSettled?: (targetId: string) => void,
): Promise<void> {
  const element = document.getElementById(targetId);
  if (!element) {
    return;
  }

  const seq = ++activeScrollSeq;
  const reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;

  await scrollIntoViewAsync(element, {
    behavior: reducedMotion ? 'auto' : 'smooth',
    block: 'start',
  });

  if (seq !== activeScrollSeq) {
    return;
  }

  element.style.setProperty('--jump-accent', accentHex);
  element.classList.remove('jump-highlight-active');
  // Trigger reflow so repeating the exact same command replays the highlight ring
  void element.offsetWidth;
  element.classList.add('jump-highlight-active');

  if (!element.hasAttribute('tabindex')) {
    element.setAttribute('tabindex', '-1');
  }
  element.focus({ preventScroll: true });
  onSettled?.(targetId);

  window.setTimeout(() => {
    if (seq === activeScrollSeq) {
      element.classList.remove('jump-highlight-active');
    }
  }, 2400);
}
