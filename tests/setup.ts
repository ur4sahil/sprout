import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { endVisit } from '../src/app/parentVisit';
import { setKidBandForTests } from '../src/components/kidBand';
import { useAppStore } from '../src/app/store';
import { setMarkPhotoApiForTests } from '../src/app/markPhotoApi';
import { resetPaperSession } from '../src/app/paperSession';
import { resetSheetNeeds } from '../src/app/sheetNeeds';
import { resetSheetReading } from '../src/app/sheetReading';
import { setSheetPdfApiForTests } from '../src/app/sheetPdf';
import { resetVoiceEngine } from '../src/audio/engine';
import { resetRecordings } from '../src/audio/recordings';
import { setRecordingsApiForTests } from '../src/audio/recordingsApi';
import { setMicForTests } from '../src/audio/recordingsMic';
import { clearErrors } from '../src/lib/errorLog';
import { unfreezeClock } from '../src/lib/clock';
import { setDataApiForTests, setRepoForTests } from '../src/storage/index';
import { memoryRepo } from '../src/storage/memoryRepo';

// The cloud build machine is far slower than a laptop. Waits allow for that.
configure({ asyncUtilTimeout: 10_000 });

// Every test starts on an empty device.
beforeEach(() => {
  setDataApiForTests(null);
  setRepoForTests(memoryRepo());
});

afterEach(() => {
  cleanup();
  clearErrors();
  // As at launch: the server has not said it speaks with the new voices.
  resetVoiceEngine();
  setMarkPhotoApiForTests(null);
  resetSheetReading();
  resetPaperSession();
  resetSheetNeeds();
  setSheetPdfApiForTests(null);
  // No family recordings, no stand-in server for them and no stand-in microphone.
  resetRecordings();
  setRecordingsApiForTests(null);
  setMicForTests(null);
  unfreezeClock();
  // No visit to the grown-ups area is under way.
  endVisit();
  vi.unstubAllGlobals();
  // A child screen's band is read from its style again (none in unit tests: the menu is a column).
  setKidBandForTests(undefined);
  useAppStore.getState().setAccount({ status: 'checking' });
  useAppStore.getState().setStorageSaved(true);
  useAppStore.getState().setChild(null);
  useAppStore.getState().setInstallGuide(false);
  useAppStore.getState().setLink('waiting');
  useAppStore.getState().setNewerBuild(false);
});
