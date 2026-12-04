import { useState } from 'react';
import ActionBar from '../../components/parent/ActionBar';
import ActionButton from '../../components/parent/ActionButton';
import Chip from '../../components/parent/Chip';
import FormRow from '../../components/parent/FormRow';
import ListRow from '../../components/parent/ListRow';
import PageColumn from '../../components/parent/PageColumn';
import PageHeader from '../../components/parent/PageHeader';
import PageShell from '../../components/parent/PageShell';
import SectionCard from '../../components/parent/SectionCard';
import Segmented from '../../components/parent/Segmented';
import SideItem from '../../components/parent/SideItem';
import { TABLET_UP, useMediaQuery } from '../../lib/useMediaQuery';
import styles from './ParentKit.module.css';

const PLACES = [
  { id: 'home', icon: 'home', label: 'Home' },
  { id: 'worksheets', icon: 'printer', label: 'Worksheets' },
  { id: 'progress', icon: 'chart', label: 'Progress' },
  { id: 'plans', icon: 'list', label: 'Plans' },
  { id: 'hindi', icon: 'mic', label: 'Hindi voice' },
  { id: 'settings', icon: 'gear', label: 'Settings' },
] as const;

const SCALE = [
  { token: 'title', says: 'Title, 24: the page name' },
  { token: 'section', says: 'Section, 17: a card\'s heading' },
  { token: 'body', says: 'Body, 16: rows, fields, buttons' },
  { token: 'small', says: 'Small, 14: the one helper line' },
  { token: 'caption', says: 'Caption, 12: an eyebrow, a chip' },
] as const;

type Unit = 'questions' | 'minutes';

// The grown-ups layout kit on one page (the redesign of Dec 4, 2026), to look at on a phone and an iPad. Every
// piece is here once, with made-up words that are longer than they should be, so anything that could run past
// its card would show. Development builds only.
export default function ParentKit() {
  const wide = useMediaQuery(TABLET_UP);
  const [place, setPlace] = useState<string>('home');
  const [unit, setUnit] = useState<Unit>('questions');
  const [pick, setPick] = useState('pack');
  const [name, setName] = useState('Number work for the long weekend');
  const [taps, setTaps] = useState(0);
  const tap = (): void => setTaps((n) => n + 1);

  const side = (
    <>
      <div className={styles.brand}>
        <span className={styles.eyebrow}>Sprout</span>
        <b>Layout kit</b>
      </div>
      {PLACES.map((each) => (
        <SideItem key={each.id} icon={each.icon} label={each.label} current={each.id === place} end={each.id === 'worksheets' ? <Chip tone="count">2</Chip> : undefined} onClick={() => setPlace(each.id)} />
      ))}
      <div className={styles.spacer} />
      <ActionButton wide onClick={tap}>
        Done
      </ActionButton>
    </>
  );

  return (
    <PageShell
      page="kit"
      side={wide ? side : undefined}
      columns="two"
      header={
        <PageHeader
          eyebrow="Layout kit"
          title="A page name that is far too long to fit on one line of a phone"
          back={wide ? undefined : { label: 'Back', onClick: tap }}
          action={
            wide ? undefined : (
              <ActionButton size="small" onClick={tap}>
                Done
              </ActionButton>
            )
          }
        />
      }
      bar={
        <ActionBar summary={`${taps} ${taps === 1 ? 'tap' : 'taps'} so far`} detail="The page's one filled button lives here.">
          <ActionButton tone="main" icon="check" onClick={tap}>
            Save
          </ActionButton>
        </ActionBar>
      }
    >
      <PageColumn>
        <SectionCard title="List rows" tone="todo" kind="rows" aside={<Chip tone="count">3</Chip>} data-kit="rows">
          <ListRow
            icon="pencil"
            iconTone="warn"
            title="2 sheets to mark, and this line is cut short"
            detail="Today's plan · Add to 10 · a second line that is also far too long"
            end={
              <ActionButton size="small" onClick={tap}>
                Mark
              </ActionButton>
            }
          />
          <ListRow icon="printer" title="Today's plan on paper" detail="24 questions left" end={<Chip>24 left</Chip>} />
          <ListRow icon="warn" iconTone="warn" title="1 trouble spot" detail="B.1 Compare groups" onOpen={tap} />
          <ListRow title="A row with no icon whose words may take a second line when they are long" wrap end={<Chip tone="plain">Plain</Chip>} />
        </SectionCard>
        <SectionCard title="Form rows" data-kit="form">
          <FormRow label="What to practise" hint="A hint is one line. What explains an option goes here, not in the option.">
            <select value={pick} onChange={(event) => setPick(event.target.value)}>
              <option value="pack">This week's pack</option>
              <option value="long">An option far longer than any card: every skill of every grade, in order, with its full name</option>
            </select>
          </FormRow>
          <FormRow label="Name of the plan">
            <input type="text" value={name} onChange={(event) => setName(event.target.value)} />
          </FormRow>
        </SectionCard>
      </PageColumn>
      <PageColumn>
        <SectionCard title="A two-way choice" aside={<Segmented label="Show" options={[{ id: 'questions', label: 'Questions' }, { id: 'minutes', label: 'Minutes' }]} value={unit} onPick={setUnit} />} data-kit="choice">
          <p className={styles.small}>Showing {unit}. Two to four choices sit side by side; more than four is a select.</p>
        </SectionCard>
        <SectionCard title="Type scale" aside={<Chip>Five sizes</Chip>} data-kit="type">
          {SCALE.map((step) => (
            <p key={step.token} className={styles.step} data-step={step.token}>
              {step.says}
            </p>
          ))}
        </SectionCard>
        <SectionCard title="Buttons and chips" data-kit="buttons">
          <div className={styles.line}>
            <ActionButton onClick={tap}>Quiet</ActionButton>
            <ActionButton size="small" onClick={tap}>
              Small
            </ActionButton>
            <ActionButton icon="printer" disabled>
              Not now
            </ActionButton>
          </div>
          <div className={styles.line}>
            <Chip>Kindergarten, middle</Chip>
            <Chip tone="todo">Not marked</Chip>
            <Chip tone="plain">Marked</Chip>
            <Chip tone="count">12</Chip>
          </div>
          <ActionButton wide onClick={tap}>
            As wide as the card
          </ActionButton>
        </SectionCard>
      </PageColumn>
    </PageShell>
  );
}
