import { describe, expect, it } from 'vitest';
import { recentErrors } from '../../src/lib/errorLog';
import { logUncaught } from '../../src/lib/uncaught';

describe('errors nothing else catches', () => {
  it('are kept in the error list: one thrown in a tap, and a rejected promise', () => {
    // A target of its own: an error event on the real window would fail the test run itself.
    const page = new EventTarget();
    const stop = logUncaught(page as unknown as Window);
    page.dispatchEvent(Object.assign(new Event('error'), { error: new Error('in a tap'), message: 'in a tap' }));
    page.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('left running') }));
    stop();
    page.dispatchEvent(Object.assign(new Event('error'), { error: new Error('after'), message: 'after' }));
    expect(recentErrors().map((each) => each.message)).toEqual(['in a tap', 'left running']);
  });
});
