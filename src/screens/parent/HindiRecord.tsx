import HindiRecorder from './HindiRecorder';
import ParentArea from './ParentArea';

// Grown-ups → Hindi voice, and Settings → "Record Hindi" (plan section 22): a parent records the few Hindi words no
// computer voice says well (VOICE_NEEDED in recordingList.ts) in their own voice. Behind the PIN like every
// grown-up page; the recorder itself is only drawn once the gate has been passed.
export default function HindiRecord() {
  return (
    <ParentArea page="hindi" title="Hindi recordings">
      <HindiRecorder />
    </ParentArea>
  );
}
