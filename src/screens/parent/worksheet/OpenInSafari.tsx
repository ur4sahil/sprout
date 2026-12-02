import { isInstalled } from '../../../lib/platform';
import styles from '../Worksheet.module.css';

// Under Print, in the Home Screen app only: some iPhones (iOS 27.2.1, Dec 1, 2026) never open the print box from a
// Home Screen app, while Safari prints the same page. The link opens this same address in Safari. Safari keeps its own
// copy of Sprout, so the first time it asks the grown-up to sign in; the sheet comes over by sync.
export default function OpenInSafari() {
  const matches = (query: string): boolean => (typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  if (typeof navigator === 'undefined' || !isInstalled(navigator as { userAgent: string; standalone?: boolean }, matches)) return null;
  return (
    <p className={styles.openInSafari} data-open-in-safari="">
      Print does not open?{' '}
      <a href={window.location.href} target="_blank" rel="noopener">
        Open this sheet in Safari
      </a>{' '}
      and print it from there.
    </p>
  );
}
