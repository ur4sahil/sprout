import { hasHindi } from '../hindi/text';
import HindiText from './HindiText';

// A line of words that may be Hindi: a step, a hint, an answer written out. Hindi is drawn only by HindiText
// (plan section 22); anything else is drawn as it always was.
export default function Words({ text }: { text: string }) {
  return hasHindi(text) ? <HindiText text={text} /> : <>{text}</>;
}
