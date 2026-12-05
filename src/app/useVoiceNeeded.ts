import { useEffect, useSyncExternalStore } from 'react';
import { voiceNeededLeft } from '../audio/recordingList';
import { askIfUnknown, knownRecordings, onRecordingsChange } from '../audio/recordings';

// How many of the words no computer voice says well (VOICE_NEEDED) the family has still to record, for the
// grown-ups' Home and sidebar. Until the server's list has been heard none count as recorded, and the list is asked
// for (at most every 30 s) so the count settles as soon as it can.
export function useVoiceNeeded(): number {
  const recorded = useSyncExternalStore(onRecordingsChange, knownRecordings);
  useEffect(() => {
    askIfUnknown();
  }, []);
  return voiceNeededLeft(recorded).length;
}
