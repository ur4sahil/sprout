// Photo marking (plan section 21, W6): the marking computer's pure parts, kept apart from marker.mjs so the app's
// tests can check them. Builds the vision model's prompt from a job, and reads what the model sends back, however
// messy, into one reading per question number. Plain JavaScript, no dependencies.

export const UNCLEAR = 'unclear';

// What one question looks like on paper, in a line the model can follow.
function questionLine(question) {
  const options = Array.isArray(question.options) && question.options.length > 0 ? ` Options: ${question.options.map((option) => (option.letter ? `${option.letter} = ${option.is}` : option.is)).join('; ')}.` : '';
  const groups = Array.isArray(question.groups) && question.groups.length > 0 ? ` Groups: ${question.groups.join('; ')}.` : '';
  return `Question ${question.number}: ${question.how}${options}${groups}`;
}

// The prompt for one photo of a job: page `page` of `pages`. It asks only what the child wrote or circled, never
// for the right answer, and for "unclear" when the model is not sure.
// A job of one photo of a known page (sent page by page since Dec 4, 2026) names that page as `sheetPage` of
// `sheetPages`; the prompt then says which printed page it is. Older jobs leave them out and nothing changes.
export function buildPrompt(job, page = 1, pages = 1) {
  const questions = Array.isArray(job?.questions) ? job.questions : [];
  const here = questions.filter((question) => question.page === null || question.page === undefined || question.page === page);
  const example = Object.fromEntries(here.slice(0, 2).map((question, i) => [String(question.number), i === 0 ? '<what the child marked>' : UNCLEAR]));
  const known = Number.isInteger(job?.sheetPage) && Number.isInteger(job?.sheetPages) && pages === 1;
  const where = known ? `page ${job.sheetPage} of ${job.sheetPages}` : `page ${page} of ${pages}`;
  // A job of crops (answers read on the phone, Dec 4, 2026): each photo is one question's answer cut out of the page,
  // straightened, so the question's number may not be in it.
  const opening =
    job?.crops === true
      ? [
          "This is a small piece cut out of a photo of a young child's printed worksheet: the place where one question is answered by hand, with a pencil or crayon.",
          'Report only what the child wrote, traced or drew there. Anything printed (boxes, dotted letters, lines, the question itself) is not the answer.',
        ]
      : [
          `This is a photo of ${where} of a young child's printed worksheet, filled in by hand with a pencil or crayon.`,
          'Each question has its number printed beside it. For each question listed below, report only what the child wrote, circled, traced or drew.',
        ];
  return [
    ...opening,
    'Do not work out the questions yourself and do not correct the child. Report what is on the paper, even if it looks wrong.',
    job?.crops === true ? `If nothing is written, or you are not sure what it says, report "${UNCLEAR}".` : `If a question is not on this photo, or you are not sure what the child marked, report "${UNCLEAR}".`,
    '',
    ...here.map(questionLine),
    '',
    `Reply with JSON only, in this shape: {"answers": ${JSON.stringify(example)}}.`,
    'Use the question numbers as keys and a short string for each value.',
  ].join('\n');
}

// The first JSON object in the model's text: it may wrap it in words or a code fence, or add a trailing comma.
export function extractJson(text) {
  if (typeof text !== 'string') return null;
  const tries = [text.trim(), text.replace(/```(?:json)?/gi, '').trim()];
  for (const each of tries) {
    try {
      const value = JSON.parse(each);
      if (typeof value === 'object' && value !== null) return value;
    } catch {
      // Not plain JSON: look inside it.
    }
  }
  const start = text.indexOf('{');
  if (start < 0) return null;
  for (let end = text.lastIndexOf('}'); end > start; end = text.lastIndexOf('}', end - 1)) {
    const piece = text.slice(start, end + 1);
    for (const candidate of [piece, piece.replace(/,\s*([}\]])/g, '$1')]) {
      try {
        const value = JSON.parse(candidate);
        if (typeof value === 'object' && value !== null) return value;
      } catch {
        // Try a shorter piece.
      }
    }
  }
  return null;
}

const numberOf = (key) => {
  const found = /(\d{1,3})/.exec(String(key));
  return found ? Number(found[1]) : null;
};

function asReading(value) {
  if (value === null || value === undefined) return UNCLEAR;
  if (Array.isArray(value)) return value.map(asReading).join(', ');
  if (typeof value === 'object') return asReading(value.reading ?? value.answer ?? value.value ?? value.written ?? value.circled ?? null);
  const text = String(value).trim();
  if (text.length === 0 || /^(unclear|unknown|not sure|n\/a|none|\?+|<.*>)$/i.test(text)) return UNCLEAR;
  return text.slice(0, 120);
}

// One page's readings: { "<number>": "<what was read>" } for the job's question numbers only. A question the model
// left out is left out here too.
export function parseReadings(text, job) {
  const wanted = new Set((Array.isArray(job?.questions) ? job.questions : []).map((question) => question.number));
  const found = extractJson(text);
  const out = {};
  if (!found) return out;
  const body = found.answers ?? found.readings ?? found.questions ?? found;
  const put = (key, value) => {
    const number = numberOf(key);
    if (number !== null && wanted.has(number) && !(String(number) in out)) out[String(number)] = asReading(value);
  };
  if (Array.isArray(body)) {
    for (const entry of body) if (entry && typeof entry === 'object') put(entry.number ?? entry.question ?? entry.q ?? entry.id, entry);
  } else if (typeof body === 'object' && body !== null) {
    for (const [key, value] of Object.entries(body)) put(key, value);
  }
  return out;
}

// All the pages put together. A question read clearly on one page only takes that reading. Two pages that read it
// differently: the page it is on, when the job says, else "unclear". Read on no page clearly: "unclear" when some page
// said so, else left out (the app counts both as wrong).
export function mergePages(pages, job) {
  const out = {};
  for (const question of Array.isArray(job?.questions) ? job.questions : []) {
    const key = String(question.number);
    const said = pages.map((page) => page?.[key]).filter((value) => typeof value === 'string');
    const clear = [...new Set(said.filter((value) => value !== UNCLEAR))];
    if (clear.length === 1) out[key] = clear[0];
    else if (clear.length > 1) {
      const own = typeof question.page === 'number' ? pages[question.page - 1]?.[key] : undefined;
      out[key] = typeof own === 'string' && own !== UNCLEAR ? own : UNCLEAR;
    } else if (said.length > 0) out[key] = UNCLEAR;
  }
  return out;
}
