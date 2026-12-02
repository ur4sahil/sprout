import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import OpenInSafari from '../../src/screens/parent/worksheet/OpenInSafari';

// Under Print, only in the Home Screen app: a link to print the same sheet from Safari (Dec 1, 2026).
describe('Open this sheet in Safari', () => {
  afterEach(() => {
    delete (navigator as { standalone?: boolean }).standalone;
  });

  it('shows in the Home Screen app, linking to this same page in Safari', () => {
    (navigator as { standalone?: boolean }).standalone = true;
    render(<OpenInSafari />);
    const link = screen.getByRole('link', { name: 'Open this sheet in Safari' });
    expect(link.getAttribute('href')).toBe(window.location.href);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('is not there in a browser tab', () => {
    render(<OpenInSafari />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
