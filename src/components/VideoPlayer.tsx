import Icon from './Icon';
import { useEffect, useRef } from 'react';
import { renewAudioContext } from '../audio/context';
import { stop } from '../audio/speech';
import type { Video } from '../content/videos';
import { embedAddress, FRAME_SANDBOX, PLAYER_ORIGIN, playTime, shouldClose } from '../content/videos';
import BigButton from './BigButton';
import styles from './VideoPlayer.module.css';

interface Props {
  video: Video;
  onClose: () => void;
}

const LISTEN_EVERY_MS = 500;
const LISTEN_TRIES = 40;

// A concept video over the whole screen (plan section 10, Video safety).
// The player is YouTube's own, with its own controls, and nothing is drawn over it. It sits in a
// sandboxed frame that cannot open a window or leave the app. The one control drawn here is Close.
// The play time is followed through the player's messages, and the video closes just before its
// end, before suggestions appear.
export default function VideoPlayer({ video, onClose }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    function heard(event: MessageEvent): void {
      if (event.origin !== PLAYER_ORIGIN || event.source !== frame.current?.contentWindow) return;
      stopAsking(); // the player has heard
      const time = playTime(event.data);
      if (time && shouldClose(video, time)) onClose();
    }
    window.addEventListener('message', heard);
    return () => window.removeEventListener('message', heard);
  }, [video, onClose]);

  // When the video goes (Close, its own end, or leaving the screen), Sprout's sound is started afresh: after YouTube
  // has played, the iPad leaves the old audio context silent until the app is opened again (renewAudioContext).
  useEffect(
    () => () => {
      stop();
      renewAudioContext();
    },
    [],
  );

  // The one asking when the frame loads can come before the player is listening, so it is asked again every half second
  // until it answers, for a while (a frame that is not the player never will).
  const asking = useRef<ReturnType<typeof setInterval> | null>(null);
  function stopAsking(): void {
    if (asking.current) clearInterval(asking.current);
    asking.current = null;
  }
  useEffect(() => stopAsking, []);
  function startAsking(): void {
    stopAsking();
    listen();
    let left = LISTEN_TRIES;
    asking.current = setInterval(() => {
      listen();
      left -= 1;
      if (left <= 0) stopAsking();
    }, LISTEN_EVERY_MS);
  }

  // Asks the player to report its play time. It answers with a message every few moments.
  // The frame may have landed somewhere other than the player (a consent or error page, or no network):
  // the browser then refuses a message meant for the player's address, and throws. The video still plays;
  // it only cannot close itself just before the end.
  function listen(): void {
    try {
      frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'sprout', channel: 'widget' }), PLAYER_ORIGIN);
    } catch {
      // Nothing to do: see above.
    }
  }

  return (
    <div className={styles.cover} role="dialog" aria-modal="true" aria-label={video.title} data-video={video.youtubeId}>
      <iframe
        ref={frame}
        className={styles.frame}
        title={video.title}
        src={embedAddress(video, window.location.origin)}
        sandbox={FRAME_SANDBOX}
        allow="encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin"
        onLoad={startAsking}
      />
      <BigButton size="kid" onClick={onClose}>
        <Icon name="close" />Close
      </BigButton>
    </div>
  );
}
