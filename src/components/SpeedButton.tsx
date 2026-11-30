import IconButton from './IconButton';

interface Props {
  slow: boolean; // the slower voice is on
  onToggle: () => void;
}

// The child's own voice speed, in the bar beside the hint (the owner's choice, Nov 30, 2026). A turtle: tap it and
// everything on this screen is said slower. Then it is a rabbit: tap it to go back to the usual voice. A drawing
// only, still, and silent: what the child hears is the question said again.
export default function SpeedButton({ slow, onToggle }: Props) {
  return <IconButton icon={slow ? 'rabbit' : 'turtle'} label={slow ? 'Usual voice' : 'Slower voice'} onClick={onToggle} />;
}
