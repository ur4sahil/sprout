import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { PracticeKind } from '../../../app/paperPractice';
import { itemChoices, kindName, kindsFor, practiceHref, workingOn } from '../../../app/paperPractice';
import BigButton from '../../../components/BigButton';
import Icon from '../../../components/Icon';
import SelectField from '../../../components/SelectField';
import { addDays, now } from '../../../lib/clock';
import { logError } from '../../../lib/errorLog';
import { openRepo } from '../../../storage/index';
import type { Attempt, Child, SkillState } from '../../../storage/schema';
import styles from '../Parent.module.css';

// Paper practice (plan section 21, W5): sheets the app has no screen for. The grown-up picks a kind offered for
// the child's grade and, where it applies, what goes on it, and the sheet opens at /parent/practice-sheet.
export default function PaperPracticeChooser({ child }: { child: Child }) {
  const navigate = useNavigate();
  const kinds = kindsFor(child.grade);
  const [kind, setKind] = useState<PracticeKind>(kinds[0] ?? 'sightWords');
  const [found, setFound] = useState<{ attempts: Attempt[]; states: SkillState[] } | null>(null);
  const [items, setItems] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setFound(null);
    setKind(kindsFor(child.grade)[0] ?? 'sightWords');
    setItems(null);
    void (async () => {
      const { repo } = await openRepo();
      const [attempts, states] = await Promise.all([repo.listAttempts(child.id, { since: addDays(now().toISOString(), -14) }), repo.getSkillStates(child.id)]);
      if (alive) setFound({ attempts, states });
    })().catch(logError);
    return () => {
      alive = false;
    };
  }, [child]);

  if (!found) return null;
  const choices = itemChoices(kind, child.grade, workingOn(kind, found.attempts), found.states, child.name);
  const chosen = items !== null && choices.some((choice) => choice.value === items) ? items : (choices[0]?.value ?? '');
  const open = (): void => {
    const seed = (now().getTime() % 90000) + 10000;
    void navigate(practiceHref(child.id, kind, chosen, seed), { replace: true });
  };
  return (
    <section className={styles.panel} aria-label="Paper practice">
      <h2>Paper practice</h2>
      <p className={styles.soft}>Sheets to do with a pencil, crayons or scissors: tracing, writing, colouring and sorting. Each prints with its answer key when it has answers.</p>
      <SelectField
        label="Kind of sheet"
        value={kind}
        options={kinds.map((each) => ({ value: each, label: kindName(each) }))}
        onValue={(value) => {
          setKind(value as PracticeKind);
          setItems(null);
        }}
      />
      {choices.length > 0 && <SelectField label="On the sheet" value={chosen} options={choices} onValue={setItems} />}
      <BigButton onClick={open}>
        <Icon name="printer" />
        Make the practice sheet
      </BigButton>
    </section>
  );
}
