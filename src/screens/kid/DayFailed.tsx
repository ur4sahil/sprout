import CouldNotOpen from '../../components/CouldNotOpen';
import KidScreen from '../../components/KidScreen';

// Start, a review, the Mixed bag and Hindi practice all begin by reading the child's day. When it cannot be read they
// say so, with a way home, never an empty screen.
export default function DayFailed({ onHome }: { onHome: () => void }) {
  return (
    <KidScreen>
      <CouldNotOpen words="Your scores could not be read. Close the app and open it again." onHome={onHome} />
    </KidScreen>
  );
}
