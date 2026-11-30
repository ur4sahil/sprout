import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { hasPass } from '../../app/pin';
import type { Sheet, Shift } from '../../app/worksheet';
import { buildSheet } from '../../app/worksheet';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import Icon from '../../components/Icon';
import Notice from '../../components/Notice';
import { skillById } from '../../content/catalogue';
import type { Skill } from '../../content/catalogue';
import { now } from '../../lib/clock';
import { logError } from '../../lib/errorLog';
import { openRepo } from '../../storage/index';
import type { Child } from '../../storage/schema';
import Gate from './Gate';
import styles from './Worksheet.module.css';
import PaperSection from './worksheet/PaperSection';

// /parent/worksheet?child=&skills=&n=&shift=&seed=. A worksheet and its answer key, laid out for US Letter
// paper (plan section 21). The address holds everything, so the same sheet prints again. Only the sheet
// is printed: the buttons stay on the screen.
export default function Worksheet() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [, setPassed] = useState(0);
  const [found, setFound] = useState<{ child: Child; sheet: Sheet } | null | 'missing'>(null);
  const passed = hasPass();
  const childId = params.get('child') ?? '';
  const skillIds = (params.get('skills') ?? '').split(',').filter((id) => id.length > 0);
  const count = Math.min(Math.max(Number(params.get('n') ?? '10') || 10, 1), 40);
  const shift = (Number(params.get('shift') ?? '0') || 0) as Shift;
  const seed = Number(params.get('seed') ?? '1') || 1;
  const key = `${childId}|${skillIds.join(',')}|${count}|${shift}|${seed}`;

  useEffect(() => {
    if (!passed) return;
    let alive = true;
    void (async () => {
      const { repo } = await openRepo();
      const child = (await repo.listChildren()).find((each) => each.id === childId);
      const skills = skillIds.map((id) => skillById(id)).filter((skill): skill is Skill => skill !== undefined);
      if (!child || skills.length === 0) {
        if (alive) setFound('missing');
        return;
      }
      const sheet = buildSheet(skills, await repo.getSkillStates(child.id), { skillIds, count, shift, seed, grade: child.grade });
      if (alive) setFound({ child, sheet });
    })().catch((error: unknown) => {
      logError(error);
      if (alive) setFound('missing');
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address decides the sheet
  }, [passed, key]);

  const back = (): void => {
    void navigate('/parent/worksheets', { replace: true });
  };
  if (!passed) return <Gate onPass={() => setPassed((n) => n + 1)} onCancel={() => void navigate('/', { replace: true })} />;
  if (found === null) return null;
  const day = now().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  return (
    <main className={styles.page} data-parent-page="worksheet">
      {found === 'missing' ? (
        <Notice role="alert">This worksheet could not be made. Go back and choose again.</Notice>
      ) : (
        <>
          <article className={styles.sheet} aria-label="Worksheet" data-sheet-seed={seed}>
            <header className={styles.head}>
              <h1 className={styles.title}>Sprout worksheet</h1>
              <p className={styles.meta}>
                Name: <strong>{found.child.name}</strong> · {day}
              </p>
            </header>
            {found.sheet.left.length > 0 && (
              <p className={styles.note} data-left-off="">
                Left off: {found.sheet.left.map(({ skill }) => skill.name).join(', ')}, because {found.sheet.left.length === 1 ? 'it is' : 'they are'} answered by listening, with nothing for a grown-up to read aloud.
              </p>
            )}
            {found.sheet.readAloud && (
              <p className={styles.grownUp} data-read-aloud-note="">
                Grown-up: a question with the ear is read aloud. Say the words for its number from Read aloud, on the answer key page, then the child circles or traces the answer.
              </p>
            )}
            {found.sheet.young && (
              <p className={styles.grownUp} data-grown-up="">
                Grown-up: read each question aloud. The little picture by each one shows what to do: circle, write, trace, or draw a line.
              </p>
            )}
            {found.sheet.sections.map((section) => (
              <PaperSection key={section.skill.id} section={section} />
            ))}
            <p className={styles.seed}>Sheet {seed}</p>
          </article>
          <article className={`${styles.sheet} ${styles.key}`} aria-label="Answer key" data-answer-key="">
            <h2 className={styles.title}>Answer key</h2>
            {found.sheet.readAloud && (
              <section aria-label="Read aloud" data-read-aloud="">
                <h3 className={styles.sectionTitle}>Read aloud</h3>
                <ol className={styles.answers}>
                  {found.sheet.items
                    .filter((item) => item.readAloud)
                    .map((item) => (
                      <li key={item.number} value={item.number} data-script={item.number}>
                        Say: “{item.script}”
                      </li>
                    ))}
                </ol>
              </section>
            )}
            {found.sheet.readAloud && <h3 className={styles.sectionTitle}>Answers</h3>}
            <ol className={styles.answers}>
              {found.sheet.items.map((item) => (
                <li key={item.number} value={item.number} data-answer={item.number}>
                  {item.answer} <span className={styles.from}>({item.skill.code} {item.skill.name}{item.together ? ', done together' : ''})</span>
                </li>
              ))}
            </ol>
            <p className={styles.seed}>Sheet {seed}</p>
          </article>
        </>
      )}
      <div className={styles.screenOnly}>
        <CenterRow>
          {found !== 'missing' && (
            <BigButton onClick={() => window.print()}>
              <Icon name="printer" />
              Print
            </BigButton>
          )}
          <BigButton tone="quiet" onClick={back}>
            <Icon name="back" />
            Back
          </BigButton>
        </CenterRow>
      </div>
    </main>
  );
}
