import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useChildDay } from '../../app/childDay';
import { useAppStore } from '../../app/store';
import { useHindiCheckIn } from '../../app/useHindiCheckIn';
import { speak, stop } from '../../audio/speech';
import BigButton from '../../components/BigButton';
import CenterRow from '../../components/CenterRow';
import DailyPhrase from '../../components/DailyPhrase';
import SayItCard from '../../components/SayItCard';
import { hindiLevelOf } from '../../app/hindiSpeaking';
import Icon from '../../components/Icon';
import IconButton from '../../components/IconButton';
import KidScreen from '../../components/KidScreen';
import Notice from '../../components/Notice';
import SkillTile from '../../components/SkillTile';
import Tabs from '../../components/Tabs';
import TileGrid from '../../components/TileGrid';
import { CATALOGUE } from '../../content/catalogue';
import { allGenerators } from '../../content/registry';
import { gradeRank, offeredToChild, subjectOffered } from '../../engine/grades';
import type { Say, SkillGrade } from '../../engine/types';
import { GRADE_NAME, SUBJECTS } from './Home';
import styles from './SubjectPage.module.css';


// One subject: grade tabs, then lettered categories of skill tiles, each category in its own colour band.
export default function SubjectPage() {
  const navigate = useNavigate();
  // Leaving the screen stops what it was saying, or it carries on over the next one.
  useEffect(() => () => stop(), []);
  const { subject: subjectId } = useParams();
  const child = useAppStore((s) => s.child);
  const { day, failed } = useChildDay(child);
  const [picked, setPicked] = useState<SkillGrade | null>(null);
  const subject = SUBJECTS.find((candidate) => candidate.id === subjectId);
  // The Hindi check-in, offered on the Hindi page only (plan section 22).
  const checkIn = useHindiCheckIn(child, subject?.id === 'hindi');
  if (!child) return <Navigate to="/" replace />;
  // A subject the child is not offered has no page: Hindi while it is off for the child (subjectOffered).
  if (!subject || !subjectOffered(subject.id, child)) return <Navigate to="/home" replace />;

  const ready = new Set(allGenerators().map((generator) => generator.skillId));
  // A skill the child is not offered (offeredToChild) is not on the page: the page never locks a skill (one above
  // the child's grade sits under its own grade tab), and Reasoning has no grade tabs, so the word puzzles are left off.
  // Hindi has no grade tabs either: its page is one list, grouped by Hindi level and track (each a category).
  const skills = CATALOGUE.filter((skill) => skill.subject === subject.id && !skill.retired && ready.has(skill.id) && offeredToChild(skill, child));
  const grades = [...new Set(skills.map((skill) => skill.grade))].sort((a, b) => gradeRank(a) - gradeRank(b));
  // Open on the child's own grade when the subject has it, otherwise on the nearest grade below, otherwise the first.
  const own = grades.filter((grade) => gradeRank(grade, child.grade) <= gradeRank(child.grade)).at(-1) ?? grades[0] ?? null;
  const grade = picked !== null && grades.includes(picked) ? picked : own;
  const shown = skills.filter((skill) => skill.grade === grade);
  const categories = [...new Set(shown.map((skill) => skill.category))];
  const say = (text: Say): void => void speak(text, child.settings.speechRate);

  return (
    <KidScreen
      bar={
        <>
          <IconButton icon="home" label="Back to home" onClick={() => void navigate('/home', { replace: true })} />
          <h1 className={styles.title}>
            <Icon name={subject.icon} />{' '}
            {subject.label}
          </h1>
        </>
      }
    >
      {failed && <Notice role="alert">Your scores could not be read. Close the app and open it again.</Notice>}
      {checkIn.failed && <Notice role="alert">That could not be saved. Try again.</Notice>}
      {checkIn.offer !== 'none' && (
        <section className={styles.checkIn} aria-label="Hindi check-in" data-hindi-check-in={checkIn.offer}>
          <h2 className={styles.heading}>Hindi check-in</h2>
          <p className={styles.lead}>A few questions, so Mithu knows where to start.</p>
          <CenterRow>
            <BigButton size="kid" onClick={() => void navigate('/diagnostic?subject=hindi', { replace: true })}>
              <Icon name="compass" />
              {checkIn.offer === 'new' ? 'Start the check-in' : 'Carry on with the check-in'}
            </BigButton>
            <BigButton size="kid" tone="quiet" onClick={checkIn.skip}>
              <Icon name="skip" />
              Start from the beginning
            </BigButton>
          </CenterRow>
        </section>
      )}
      {/* Speaking (plan section 22): today's phrase to say to someone, and record and compare with Mithu. */}
      {subject.id === 'hindi' && <DailyPhrase level={hindiLevelOf(day?.states ?? [])} rate={child.settings.speechRate} />}
      {subject.id === 'hindi' && <SayItCard child={child} />}
      {grades.length > 1 && grade !== null && (
        <Tabs label="Grade" tabs={grades.map((id) => ({ id, label: GRADE_NAME[id] ?? id }))} current={grade} onPick={(id) => setPicked(id as SkillGrade)} />
      )}
      {skills.length === 0 && <Notice role="status">New skills are on their way.</Notice>}
      {categories.map((category, index) => (
        <section key={category} className={styles.category} aria-label={category}>
          <h2 className={styles.heading}>{category}</h2>
          <TileGrid label={category} dense={child.settings.preReader} rows={!child.settings.preReader}>
            {shown
              .filter((skill) => skill.category === category)
              .map((skill) => (
                <SkillTile
                  key={skill.id}
                  skill={skill}
                  look={child.settings.preReader ? 'tile' : 'row'}
                  state={day?.states.find((state) => state.skillId === skill.id)}
                  band={index + 1}
                  onOpen={() => void navigate(`/skill/${skill.id}`, { replace: true })}
                  onSpeak={say}
                />
              ))}
          </TileGrid>
        </section>
      ))}
    </KidScreen>
  );
}
