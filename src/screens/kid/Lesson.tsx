import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useAppStore } from '../../app/store';
import { skillById } from '../../content/catalogue';
import { allGenerators } from '../../content/registry';
import { subjectOffered } from '../../engine/grades';
import LessonPlayer from './LessonPlayer';

// /skill/:skillId/learn. The help behind a skill's Learn button. With ?part=2 it opens straight on the second lesson.
export default function Lesson() {
  const { skillId } = useParams();
  const [params] = useSearchParams();
  const child = useAppStore((s) => s.child);
  const skill = skillId ? skillById(skillId) : undefined;
  if (!child) return <Navigate to="/" replace />;
  // A skill of a subject the child is not offered (Hindi while it is off for them) does not open either.
  if (!skill || skill.retired || !subjectOffered(skill.subject, child) || !allGenerators().some((generator) => generator.skillId === skill.id)) return <Navigate to="/home" replace />;
  // ?run=N: the new skill's part in a run through today's plan; practice after the lesson keeps it.
  const run = /^\d+$/.test(params.get('run') ?? '') ? (params.get('run') as string) : undefined;
  return <LessonPlayer key={`${child.id}|${skill.id}`} child={child} skill={skill} startOnPart2={params.get('part') === '2'} run={run} />;
}
