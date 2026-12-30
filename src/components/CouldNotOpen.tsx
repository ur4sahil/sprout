import BigButton from './BigButton';
import Icon from './Icon';
import Notice from './Notice';

interface Props {
  words: string;
  onHome: () => void;
  onRetry?: () => void; // where the same thing can be tried once more
}

// What a child's screen shows when it cannot go on: the words for a grown-up, and picture buttons a child who cannot
// read can use, so there is always a way out besides the press and hold.
export default function CouldNotOpen({ words, onHome, onRetry }: Props) {
  return (
    <>
      <Notice role="alert">{words}</Notice>
      {onRetry && (
        <BigButton size="kid" onClick={onRetry}>
          <Icon name="repeat" />
          Try again
        </BigButton>
      )}
      <BigButton size="kid" tone={onRetry ? 'quiet' : 'main'} onClick={onHome}>
        <Icon name="home" />
        Home
      </BigButton>
    </>
  );
}
