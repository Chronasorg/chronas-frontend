import type { Timeline } from 'vis-timeline';

// Match vis-timeline's pan threshold. Moving back to the start is still a drag.
const PAN_PX = 5;
const TAP_MS = 350;
const CLICK_MS = 500;

function isTrack(target: EventTarget | null): target is Element {
  return (
    target instanceof Element &&
    !!target.closest('.vis-time-axis, .vis-panel.vis-center') &&
    !target.closest('.vis-item, .vis-custom-time, button, a, input, [inert], [aria-hidden="true"]')
  );
}

/**
 * vis-timeline cancels pointerdown, so WebKit can omit the click. Handle only
 * single-finger taps on the scale/background. Leave vis in charge of gestures.
 */
export function bindTimelineTap(
  root: HTMLElement,
  timeline: Pick<Timeline, 'getEventProperties'>,
  select: (event: PointerEvent, time: Date) => void
): () => void {
  let start: PointerEvent | undefined;
  let lastTouch: PointerEvent | undefined;

  function down(event: PointerEvent) {
    lastTouch = undefined;
    start =
      event.pointerType === 'touch' && event.isPrimary && isTrack(event.target) ? event : undefined;
  }

  function move(event: PointerEvent) {
    if (
      start &&
      (event.pointerId !== start.pointerId ||
        Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) >= PAN_PX)
    ) {
      start = undefined;
    }
  }

  function cancel() {
    start = undefined;
  }

  function up(event: PointerEvent) {
    if (event.pointerType !== 'touch') return;
    move(event);
    const tap = start;
    start = undefined;
    if (!isTrack(event.target)) return;
    // Chromium can send a compatibility click even after a short drag.
    lastTouch = event;
    if (!tap || event.timeStamp - tap.timeStamp > TAP_MS) return;
    const { time, item, what } = timeline.getEventProperties(event);
    if (item != null || (what && what !== 'axis' && what !== 'background')) return;

    // The label extends to the right of its tick. A tap on "1100" should
    // select 1100, even when its centre maps to 1148 on a narrow phone.
    const label = event.target.closest('.vis-text.vis-minor');
    const year = label?.className.match(/\bvis-year(-?\d+)\b/)?.[1];
    if (year) time.setFullYear(Number(year), 0, 1);
    select(event, time);
  }

  function click(event: MouseEvent) {
    if (!lastTouch || !event.detail || event.timeStamp - lastTouch.timeStamp > CLICK_MS) return;
    if (Math.hypot(event.clientX - lastTouch.clientX, event.clientY - lastTouch.clientY) > 20)
      return;
    event.stopPropagation();
    lastTouch = undefined;
  }

  root.addEventListener('pointerdown', down, true);
  root.addEventListener('pointermove', move, true);
  root.addEventListener('pointercancel', cancel, true);
  root.addEventListener('pointerup', up, true);
  root.addEventListener('click', click, true);
  return () => {
    root.removeEventListener('pointerdown', down, true);
    root.removeEventListener('pointermove', move, true);
    root.removeEventListener('pointercancel', cancel, true);
    root.removeEventListener('pointerup', up, true);
    root.removeEventListener('click', click, true);
  };
}
