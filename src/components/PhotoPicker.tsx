import type { ReactNode } from 'react';
import { useRef } from 'react';
import BigButton from './BigButton';

interface Props {
  children: ReactNode; // the button's words (and icon)
  disabled?: boolean;
  tone?: 'main' | 'quiet';
  // camera: one photo taken now with the back camera. library: one or more photos picked from the photo library
  // (no capture attribute, so the iPhone offers the library and lets several be chosen at once).
  source: 'camera' | 'library';
  onPhotos: (files: File[]) => void; // in the order taken or picked
}

// A button that opens the camera or the photo library and hands over the photos. Grown-up screens only.
export default function PhotoPicker({ children, disabled = false, tone = 'main', source, onPhotos }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <BigButton tone={tone} disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </BigButton>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture={source === 'camera' ? 'environment' : undefined}
        multiple={source === 'library'}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        data-photo-input={source}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length > 0) onPhotos(files);
        }}
      />
    </>
  );
}
