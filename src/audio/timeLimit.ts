// A wait with an end. `work` is given a signal to hand to fetch; if it has not settled after `ms` the signal is
// aborted and the answer is null, whether or not the browser really lets the request go. Gives null when it fails too.
// A stalled request (weak Wi-Fi) otherwise holds its place, and everything behind it, for a minute or more.
export async function withinTime<T>(ms: number, work: (signal: AbortSignal) => Promise<T | null>): Promise<T | null> {
  const stopper = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
      stopper.abort();
    }, ms);
  });
  try {
    return await Promise.race([work(stopper.signal).catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

// Whether a reply can be sound: a sign-in page or an error page served with "200 OK" is not. A reply that does not
// say what it is gets the benefit of the doubt.
export function mayBeAudio(reply: Response): boolean {
  const type = reply.headers.get('Content-Type');
  return type === null || type === '' || type.startsWith('audio/') || type.startsWith('application/octet-stream');
}
