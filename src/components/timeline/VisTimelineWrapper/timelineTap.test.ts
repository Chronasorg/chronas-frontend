import { describe, expect, it, vi } from 'vitest';
import { bindTimelineTap } from './timelineTap';

function setup() {
  const root = document.createElement('div');
  const track = document.createElement('div');
  track.className = 'vis-time-axis';
  const tick = document.createElement('div');
  tick.className = 'vis-text vis-minor vis-year1100';
  tick.textContent = '1100';
  root.append(track);
  track.append(tick);
  const select = vi.fn();
  const nativeClick = vi.fn();
  track.addEventListener('click', nativeClick);
  const getEventProperties = vi.fn((event: Event) => ({
    event,
    isCluster: false,
    what: 'axis' as const,
    item: null,
    x: 0,
    y: 0,
    pageX: 0,
    pageY: 0,
    time: new Date(1148, 0),
    snappedTime: new Date(1100, 0),
  }));
  const unbind = bindTimelineTap(root, { getEventProperties }, select);
  function pointer(type: string, extra: PointerEventInit = {}, target = tick) {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerType: 'touch',
        isPrimary: true,
        pointerId: 1,
        ...extra,
      })
    );
  }
  function click(detail = 1) {
    tick.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
  }
  return { root, tick, track, select, nativeClick, pointer, click, unbind };
}

describe('timeline touch input', () => {
  it('uses the printed year once, with or without a compatibility click', () => {
    const { pointer, click, select, nativeClick } = setup();
    pointer('pointerdown');
    pointer('pointerup');
    expect(select).toHaveBeenCalledWith(expect.anything(), new Date(1100, 0));
    click();
    expect(nativeClick).not.toHaveBeenCalled();
    pointer('pointerdown');
    pointer('pointerup');
    expect(select).toHaveBeenCalledTimes(2);
  });

  it('uses the event time on the unlabelled axis and preserves keyboard and mouse clicks', () => {
    const { pointer, click, track, select, nativeClick, unbind } = setup();
    pointer('pointerdown', {}, track);
    pointer('pointerup', {}, track);
    expect(select).toHaveBeenCalledWith(expect.anything(), new Date(1148, 0));
    click(0);
    pointer('pointerdown', { pointerType: 'mouse' });
    pointer('pointerup', { pointerType: 'mouse' });
    click();
    expect(nativeClick).toHaveBeenCalledTimes(2);
    unbind();
    pointer('pointerdown');
    pointer('pointerup');
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('rejects drag out and back, pinch, cancellation and release over a hidden drawer', () => {
    const { pointer, select, root } = setup();
    pointer('pointerdown');
    pointer('pointermove', { clientX: 24 });
    pointer('pointerup');
    pointer('pointerdown');
    pointer('pointerdown', { pointerId: 2, isPrimary: false });
    pointer('pointerup', { pointerId: 2, isPrimary: false });
    pointer('pointerup');
    pointer('pointerdown');
    pointer('pointercancel');
    pointer('pointerup');
    pointer('pointerdown');
    root.setAttribute('inert', '');
    pointer('pointerup');
    expect(select).not.toHaveBeenCalled();
  });

  it.each(['vis-item', 'vis-custom-time'])('leaves %s to its own handler', (name) => {
    const { tick, select, pointer, click, nativeClick } = setup();
    tick.classList.add(name);
    pointer('pointerdown');
    pointer('pointerup');
    click();
    expect(select).not.toHaveBeenCalled();
    expect(nativeClick).toHaveBeenCalledOnce();
  });
});
