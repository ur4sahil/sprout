import type { RouteObject } from 'react-router-dom';
import { Navigate } from 'react-router-dom';
import SignIn from '../screens/account/SignIn';
import Gallery from '../screens/dev/Gallery';
import HindiCheck from '../screens/dev/HindiCheck';
import ParentKit from '../screens/dev/ParentKit';
import DevReview from '../screens/dev/Review';
import Awards from '../screens/kid/Awards';
import Diagnostic from '../screens/kid/Diagnostic';
import FactRace from '../screens/kid/FactRace';
import FastFacts from '../screens/kid/FastFacts';
import Home from '../screens/kid/Home';
import GardenVisit from '../screens/kid/GardenVisit';
import Lesson from '../screens/kid/Lesson';
import Play from '../screens/kid/Play';
import Pairs from '../screens/kid/Pairs';
import MixedBag from '../screens/kid/MixedBag';
import HindiPractice from '../screens/kid/HindiPractice';
import Pop from '../screens/kid/Pop';
import Practice from '../screens/kid/Practice';
import ProfilePicker from '../screens/kid/ProfilePicker';
import Review from '../screens/kid/Review';
import SubjectPage from '../screens/kid/SubjectPage';
import Stories from '../screens/kid/Stories';
import StoryTime from '../screens/kid/StoryTime';
import Dashboard from '../screens/parent/Dashboard';
import ParentFacts from '../screens/parent/Facts';
import Worksheet from '../screens/parent/Worksheet';
import Worksheets from '../screens/parent/Worksheets';
import PracticeSheet from '../screens/parent/PracticeSheet';
import Data from '../screens/parent/Data';
import Log from '../screens/parent/Log';
import MarkSheet from '../screens/parent/MarkSheet';
import ParentHome from '../screens/parent/ParentHome';
import Plans from '../screens/parent/Plans';
import Certificate from '../screens/parent/Certificate';
import HindiRecord from '../screens/parent/HindiRecord';
import Scores from '../screens/parent/Scores';
import Settings from '../screens/parent/Settings';
import SoundCheck from '../screens/parent/SoundCheck';
import Trouble from '../screens/parent/Trouble';

// The only place routes are declared.
export const routes: RouteObject[] = [
  { path: '/', element: <ProfilePicker /> },
  { path: '/home', element: <Home /> },
  { path: '/garden', element: <GardenVisit /> },
  { path: '/play', element: <Play /> },
  { path: '/subject/:subject', element: <SubjectPage /> },
  { path: '/skill/:skillId', element: <Practice /> },
  { path: '/skill/:skillId/learn', element: <Lesson /> },
  { path: '/review', element: <Review /> },
  { path: '/mixed', element: <MixedBag /> },
  { path: '/hindi-practice', element: <HindiPractice /> },
  { path: '/diagnostic', element: <Diagnostic /> },
  { path: '/awards', element: <Awards /> },
  { path: '/stories', element: <Stories /> },
  { path: '/story', element: <StoryTime /> },
  { path: '/games/pop', element: <Pop /> },
  { path: '/games/pairs', element: <Pairs /> },
  { path: '/facts', element: <FastFacts /> },
  { path: '/facts/:setId', element: <FactRace /> },
  // Grown-ups opens on Home (the redesign of Dec 4, 2026): what is waiting, then the jobs.
  { path: '/parent', element: <Navigate to="/parent/home" replace /> },
  { path: '/parent/home', element: <ParentHome /> },
  { path: '/parent/dashboard', element: <Dashboard /> },
  { path: '/parent/scores', element: <Scores /> },
  { path: '/parent/certificate/:childId/:skillId', element: <Certificate /> },
  { path: '/parent/trouble', element: <Trouble /> },
  { path: '/parent/facts', element: <ParentFacts /> },
  // Worksheets open from each child's own home menu (plan section 21, W2) and from the grown-ups' Home: the child
  // is in the address.
  { path: '/parent/worksheets/:childId', element: <Worksheets /> },
  { path: '/parent/worksheets/:childId/mark/:sheetId', element: <MarkSheet /> },
  { path: '/parent/worksheet', element: <Worksheet /> },
  { path: '/parent/practice-sheet', element: <PracticeSheet /> },
  { path: '/parent/log', element: <Log /> },
  { path: '/parent/plans', element: <Plans /> },
  { path: '/parent/settings', element: <Settings /> },
  { path: '/parent/sound', element: <SoundCheck /> },
  { path: '/parent/hindi-record', element: <HindiRecord /> },
  { path: '/parent/data', element: <Data /> },
  { path: '/signin', element: <SignIn /> },
  // Dev routes exist only in development builds.
  ...(import.meta.env.DEV
    ? [
        { path: '/dev/gallery', element: <Gallery /> },
        { path: '/dev/hindi', element: <HindiCheck /> },
        { path: '/dev/parent-kit', element: <ParentKit /> },
        { path: '/dev/review/:skillId', element: <DevReview /> },
      ]
    : []),
  { path: '*', element: <Navigate to="/" replace /> },
];
