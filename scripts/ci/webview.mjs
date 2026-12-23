// Emulator tests: finds, reads and taps things in the app's web view through its developer tools.
// This works only because the emulator image is a developer version of Android. The app itself does not open this door.
// Usage: node webview.mjs <devtools port> find|tap|value <text>
const [port, action, text] = process.argv.slice(2);

const pages = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) })).json();
const page = pages.find((p) => p.type === 'page' && /localhost|127\.0\.0\.1/.test(p.url));
if (!page) throw new Error('the page of the app was not found');
const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${page.id}`);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no connection to the page')); });
// The emulator draws 3D in software. One answer can take many seconds.
setTimeout(() => { console.error('no answer from the page'); process.exit(3); }, 90_000).unref();
let id = 0;
const open = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d); };
const send = (method, params) => new Promise((ok, no) => {
  open.set(++id, (d) => (d.error ? no(new Error(d.error.message)) : ok(d.result)));
  ws.send(JSON.stringify({ id, method, params }));
});

function look(action, source) {
  if (action === 'value') return [...document.querySelectorAll('.value')].find((v) => v.querySelector('small')?.textContent === source)?.querySelector('b')?.textContent ?? '';
  const wanted = new RegExp(source);
  const hits = [...document.querySelectorAll('button, a, [role], h1, h2, b, p, span, small, em, i, div.chip *')]
    .map((el) => ({ el, name: el.getAttribute('aria-label') ?? el.textContent.trim() }))
    .filter(({ el, name }) => wanted.test(name) && el.checkVisibility())
    // Buttons first, then the shortest text: the most exact element.
    .sort((a, b) => Number(b.el.matches('button, a, [role]')) - Number(a.el.matches('button, a, [role]')) || a.name.length - b.name.length);
  for (const { el } of hits) {
    let r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) { el.scrollIntoView({ block: 'center' }); r = el.getBoundingClientRect(); }
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    // A person can only touch what is not covered by something else.
    if (top && (el.contains(top) || top.contains(el))) return `${Math.round(x)} ${Math.round(y)}`;
  }
  return '';
}

const read = async () => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${look})(${JSON.stringify(action)}, ${JSON.stringify(text)})`, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result;
};
let result = await read();
// Panels slide in. Tap only when the place stays the same.
for (let i = 0; action === 'tap' && i < 10; i++) {
  await new Promise((r) => setTimeout(r, 250));
  const next = await read();
  const still = next.value === result.value;
  result = next;
  if (still) break;
}
if (action === 'tap' && result.value) {
  const [x, y] = result.value.split(' ').map(Number);
  await send('Runtime.evaluate', { expression: "window.clicked = false; document.addEventListener('click', () => { window.clicked = true; }, { capture: true, once: true })" });
  const clicked = async () => {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 300));
      if ((await send('Runtime.evaluate', { expression: 'window.clicked', returnByValue: true })).result.value) return true;
    }
    return false;
  };
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  if (!(await clicked())) {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    if (!(await clicked())) throw new Error(`the page did not notice the tap on ${text}`);
  }
}
if (result.value) console.log(result.value);
ws.close();
process.exitCode = result.value ? 0 : 1;
