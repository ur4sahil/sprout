import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './app/App';
import { wakeAudioOnTaps } from './audio/context';
import { refreshRecordings, setRecordingsOn } from './audio/recordings';
import { serverSoundClips, setSoundClips } from './audio/soundClips';
import { logUncaught } from './lib/uncaught';
import { setVoiceOn } from './audio/voice';
// The typeface is bundled with the app, so it is there with no internet.
import '@fontsource-variable/nunito';
// The Hindi typeface (plan section 22), bundled the same way.
import './hindi/font.css';
import './styles/tokens.css';
import './styles/feel.css';

logUncaught();

// The recorded voice is used by the real app. Tests run without it.
setVoiceOn(true);
// So are the recorded letter sounds, fetched from the server when first wanted and held in memory only.
setSoundClips(serverSoundClips());
// The family's own Hindi recordings (plan section 22): which exist is asked at launch and held in memory.
setRecordingsOn(true);
void refreshRecordings();
// Any tap switches the sound back on after the iPad has stopped it (screen lock, the app left, a call).
wakeAudioOnTaps();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
