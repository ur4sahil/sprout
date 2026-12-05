import { useState } from 'react';
import { adopt } from '../../../app/sheetReading';
import { undoSheetMarking } from '../../../app/undoMarking';
import BigButton from '../../../components/BigButton';
import ActionButton from '../../../components/parent/ActionButton';
import CenterRow from '../../../components/CenterRow';
import Icon from '../../../components/Icon';
import Notice from '../../../components/Notice';
import { now } from '../../../lib/clock';
import { logError } from '../../../lib/errorLog';
import { openRepo } from '../../../storage/index';
import type { Child, PrintedSheet } from '../../../storage/schema';
import styles from '../Parent.module.css';

interface Props {
  child: Child;
  sheet: PrintedSheet; // a marked sheet
  look?: 'button' | 'row'; // a small button in a list's row, a big one on the marking page
  label?: string; // the button's words, where a row has no room for both
  onUndone: (sheet: PrintedSheet) => void; // the sheet as kept, not marked any more
}

// "Undo marking" on a marked printed sheet (the owner's choice, Dec 4, 2026: a photo reading can be wrong). It asks
// first; then the sheet's answers leave the child's record (app/undoMarking.ts) and the sheet can be marked again.
export default function UndoMarking({ child, sheet, look = 'button', label = 'Undo marking', onUndone }: Props) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function undo(): Promise<void> {
    setBusy(true);
    setFailed(false);
    try {
      const { repo } = await openRepo();
      const kept = await undoSheetMarking(repo, child, sheet.id, now());
      setAsking(false);
      // The shared reader of the sheet's photos goes on from the sheet as it is now.
      adopt(kept);
      onUndone(kept);
    } catch (error) {
      logError(error);
      setFailed(true);
    }
    setBusy(false);
  }

  if (!asking) {
    return look === 'row' ? (
      <ActionButton size="small" aria-label={label === 'Undo marking' ? undefined : `Undo marking of sheet ${sheet.request.seed}`} onClick={() => setAsking(true)}>
        {label}
      </ActionButton>
    ) : (
      <BigButton tone="quiet" onClick={() => setAsking(true)}>
        <Icon name="repeat" />
        Undo marking
      </BigButton>
    );
  }
  return (
    <div className={styles.panel} role="group" aria-label="Undo marking" data-undo-marking={sheet.id}>
      <p className={styles.prompt}>
        Remove this sheet’s marks from {child.name}’s record? Its {sheet.counted} answers will not count any more, and the sheet can be marked again.
      </p>
      {failed && <Notice role="alert">The marking could not be undone. Try again.</Notice>}
      <CenterRow>
        <BigButton disabled={busy} onClick={() => void undo()}>
          <Icon name="check" />
          Yes, undo marking
        </BigButton>
        <BigButton tone="quiet" disabled={busy} onClick={() => setAsking(false)}>
          <Icon name="close" />
          Keep the marks
        </BigButton>
      </CenterRow>
    </div>
  );
}
