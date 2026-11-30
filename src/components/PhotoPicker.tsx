import type { ReactNode } from 'react';
import { useRef } from 'react';
import BigButton from './BigButton';

interface Props {
  children: ReactNode; // the button's words (and icon)
  disabled?: boolean;
  onPhotos: (files: File[]) => void; // one photo for each page, in the order taken
}

// A button that opens the camera (the back one on an iPad) and hands over the photos taken. Grown-up screens only.
export default function PhotoPicker({ children, disabled = false, onPhotos }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <BigButton disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </BigButton>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        data-photo-input=""
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length > 0) onPhotos(files);
        }}
      />
    </>
  );
}
