/* =============================================================================
   NET STREAM: reading a streamed network response, in pieces.

   makeStreamReader(read, cancel) turns a pull function into the interface tools
   use: res.chunks(), res.lines(), res.events() (server-sent events) and
   res.text(). read() resolves { text, done } with whatever arrived since the
   last call. Built-in tools get it straight from the broker; script tools get a
   copy inside their worker (tool-worker.js embeds this function's source), so
   it must stay self-contained: no imports, no outside names.
   ============================================================================= */

export function makeStreamReader(read, cancel) {
  let taken = false;
  let finished = false;
  const take = () => {
    if (taken) throw new Error('This response is already being read');
    taken = true;
  };
  async function* pieces() {
    try {
      for (;;) {
        const r = await read();
        if (r && r.text) yield r.text;
        if (!r || r.done) {
          finished = true;
          return;
        }
      }
    } finally {
      // Leaving a for-await loop early (break, return, throw) stops the download.
      if (!finished) {
        finished = true;
        try {
          await cancel();
        } catch (e) {}
      }
    }
  }
  async function* lines() {
    let buf = '';
    for await (const piece of pieces()) {
      buf += piece;
      const parts = buf.split(/\r\n|\n|\r(?!$)/);
      buf = parts.pop();
      for (const line of parts) yield line;
    }
    buf = buf.replace(/\r$/, '');
    if (buf) yield buf;
  }
  // Server-sent events (text/event-stream): yields { event, data, id } per the WHATWG rules.
  async function* events() {
    let data = [];
    let event = '';
    let id = '';
    for await (const line of lines()) {
      if (line === '') {
        if (data.length) yield { event: event || 'message', data: data.join('\n'), id };
        data = [];
        event = '';
        continue;
      }
      if (line[0] === ':') continue;
      const i = line.indexOf(':');
      const field = i < 0 ? line : line.slice(0, i);
      let value = i < 0 ? '' : line.slice(i + 1);
      if (value[0] === ' ') value = value.slice(1);
      if (field === 'data') data.push(value);
      else if (field === 'event') event = value;
      else if (field === 'id' && !value.includes('\0')) id = value;
    }
    if (data.length) yield { event: event || 'message', data: data.join('\n'), id };
  }
  return {
    chunks() {
      take();
      return pieces();
    },
    lines() {
      take();
      return lines();
    },
    events() {
      take();
      return events();
    },
    async text() {
      take();
      let out = '';
      for await (const piece of pieces()) out += piece;
      return out;
    },
    async cancel() {
      if (finished) return;
      finished = true;
      await cancel();
    },
  };
}
