#!/bin/bash
# Snack Rally screenshot + console capture helper. One private headless Chrome per call, so many agents can run it at once.
#
# Usage: snack-rally/dev/shot.sh <page-relative-path-with-query> <out.png> [width=1280] [height=720] [wait-ms=3000]
#   page is relative to the project root, e.g. "snack-rally.html?auto=1&track=grove" or "snack-rally/dev/gl-demo.html?split=1".
#   An absolute path, file:// or http(s):// URL also works. wait-ms is REAL time after the load event.
#
# Prints to stdout:
#   [console.log|warn|error] ...   every console call (with source:line)
#   [exception] ...                uncaught errors / unhandled rejections with stack
#   [log] ...                      browser log entries (WebGL warnings, failed loads, CSP, ...)
#   [selftest] ...                 text of <pre id="sr-selftest"> if present (waits up to +10 s for it to fill)
#   [eval] ...                     result of $SHOT_EVAL if set
#   [shot] ...                     output file, size and a blank-frame check
# Exit code: 0 ok, 1 Chrome/page failed or no PNG, 2 PNG looks blank (flat colour), 3 page threw an uncaught exception.
#
# Environment:
#   SHOT_GL=metal (default)  hardware ANGLE/Metal: WebGL draws fine in headless mode on this Mac.
#   SHOT_GL=swiftshader      software fallback (--use-angle=swiftshader --enable-unsafe-swiftshader). Slower.
#   SHOT_SCALE=2             device pixel ratio (default 1).
#   SHOT_TOUCH=1             emulate a touch device (mobile viewport, touch events, coarse pointer).
#   SHOT_EVAL='js expr'      evaluated in the page after the wait; the JSON result is printed.
#   CHROME=/path/to/chrome   override the browser binary.
#
# How it works (found by testing on this Mac, Chrome 159): Chrome's --screenshot with --virtual-time-budget only runs
# ~2 requestAnimationFrame callbacks (virtual time pumps timers, not frames), and --timeout does not wait after load.
# So we drive Chrome over the DevTools protocol through --remote-debugging-pipe from Node: navigate, wait real time
# while rAF runs at full speed, read console/exceptions, read #sr-selftest, then Page.captureScreenshot.
# Flags that matter: --headless=new (real compositor, so WebGL canvases appear), --use-angle=metal (GPU WebGL;
# swiftshader also works), --remote-debugging-pipe, a fresh --user-data-dir per call.

set -u
if [ $# -lt 2 ]; then
  echo "usage: $0 <page-relative-path-with-query> <out.png> [width] [height] [wait-ms]" >&2
  exit 1
fi
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
PAGE="$1"; OUT="$2"
case "$PAGE" in
  http://*|https://*|file://*) URL="$PAGE" ;;
  /*) URL="file://$PAGE" ;;
  *) URL="file://$ROOT/$PAGE" ;;
esac
case "$OUT" in /*) ;; *) OUT="$(pwd)/$OUT" ;; esac
mkdir -p "$(dirname "$OUT")"
rm -f "$OUT"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/srshot.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

export SHOT_URL="$URL" SHOT_OUT="$OUT" SHOT_W="${3:-1280}" SHOT_H="${4:-720}" SHOT_WAIT="${5:-3000}" SHOT_TMP="$TMP"
export SHOT_CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

node - <<'JS'
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const E = process.env;
const W = +E.SHOT_W, H = +E.SHOT_H, WAIT = +E.SHOT_WAIT, SCALE = +(E.SHOT_SCALE || 1), TOUCH = E.SHOT_TOUCH === '1';
const args = ['--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + E.SHOT_TMP + '/u',
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking',
  '--disable-component-update', '--disable-default-apps', '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
  '--allow-file-access-from-files', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--window-size=' + W + ',' + H];
if (E.SHOT_GL === 'swiftshader') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader'); else args.push('--use-angle=metal');
args.push('about:blank');
const chrome = spawn(E.SHOT_CHROME, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
let stderr = '';
chrome.stderr.on('data', d => { stderr += d; if (stderr.length > 200000) stderr = stderr.slice(-100000); });
const toChrome = chrome.stdio[3], fromChrome = chrome.stdio[4];
let seq = 0, buf = '', exitCode = 0, sessionId = null;
const pending = new Map(), listeners = [];
fromChrome.on('data', d => {
  buf += d.toString('utf8');
  let i;
  while ((i = buf.indexOf('\0')) >= 0) {
    const msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); }
    else if (msg.method) listeners.forEach(l => l(msg));
  }
});
function send(method, params, session) {
  const id = ++seq;
  const m = { id, method, params: params || {} };
  if (session) m.sessionId = session;
  toChrome.write(JSON.stringify(m) + '\0');
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}
const S = (method, params) => send(method, params, sessionId);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function fmtArg(a) {
  if (a.type === 'string') return a.value;
  if (a.value !== undefined) return JSON.stringify(a.value);
  if (a.unserializableValue) return a.unserializableValue;
  if (a.preview && a.preview.properties) {
    const inner = a.preview.properties.map(p => (a.subtype === 'array' ? '' : p.name + ': ') + p.value).join(', ');
    return a.subtype === 'array' ? '[' + inner + ']' : '{' + inner + (a.preview.overflow ? ', ...' : '') + '}';
  }
  return a.description || a.type;
}
let loaded = false, threw = false;
listeners.push(msg => {
  const p = msg.params || {};
  if (msg.method === 'Runtime.consoleAPICalled') {
    const f = p.stackTrace && p.stackTrace.callFrames[0];
    const where = f ? '  (' + f.url.split('/').pop() + ':' + (f.lineNumber + 1) + ')' : '';
    console.log('[console.' + p.type + '] ' + p.args.map(fmtArg).join(' ') + where);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    const d = p.exceptionDetails;
    const desc = (d.exception && d.exception.description) || d.text;
    console.log('[exception] ' + desc + (d.url ? '  (' + d.url.split('/').pop() + ':' + (d.lineNumber + 1) + ')' : ''));
    threw = true;
  } else if (msg.method === 'Log.entryAdded') {
    const e = p.entry;
    console.log('[log.' + e.level + '] ' + e.text + (e.url ? '  (' + e.url.split('/').pop() + (e.lineNumber != null ? ':' + (e.lineNumber + 1) : '') + ')' : ''));
  } else if (msg.method === 'Page.loadEventFired') loaded = true;
});
const kill = setTimeout(() => { console.log('[shot] FAILED: timed out'); try { chrome.kill('SIGKILL'); } catch (e) {} process.exit(1); }, WAIT + 60000);
(async () => {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
  await Promise.all([S('Runtime.enable'), S('Log.enable'), S('Page.enable')]);
  await S('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: SCALE, mobile: TOUCH });
  if (TOUCH) { await S('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await S('Emulation.setEmitTouchEventsForMouse', { enabled: true }); }
  const nav = await S('Page.navigate', { url: E.SHOT_URL });
  if (nav.errorText) { console.log('[shot] FAILED: navigate ' + nav.errorText); exitCode = 1; }
  for (let t = 0; !loaded && t < 20000; t += 50) await sleep(50);
  await sleep(WAIT);
  // selftest: wait (up to 10 s more) for a present-but-empty #sr-selftest to fill
  const getSelf = async () => (await S('Runtime.evaluate', { expression: '(function(){var e=document.getElementById("sr-selftest");return e?e.textContent:null})()', returnByValue: true })).result.value;
  let st = await getSelf();
  for (let t = 0; st === '' && t < 10000; t += 250) { await sleep(250); st = await getSelf(); }
  if (st !== null && st !== undefined) console.log('[selftest] ' + (st || '(empty)'));
  if (E.SHOT_EVAL) {
    const r = await S('Runtime.evaluate', { expression: E.SHOT_EVAL, returnByValue: true, awaitPromise: true });
    console.log('[eval] ' + (r.exceptionDetails ? 'ERROR ' + ((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text) : JSON.stringify(r.result.value)));
  }
  const shot = await S('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(E.SHOT_OUT, Buffer.from(shot.data, 'base64'));
  try { await Promise.race([send('Browser.close'), sleep(3000)]); } catch (e) {}
})().catch(e => { console.log('[shot] FAILED: ' + e.message); exitCode = 1; }).finally(() => {
  clearTimeout(kill);
  try { chrome.kill('SIGKILL'); } catch (e) {}
  fs.writeFileSync(E.SHOT_TMP + '/status', String(exitCode || (threw ? 3 : 0)));
  const gpu = stderr.split('\n').filter(l => /GL_INVALID|WebGL|context lost|GPU process/i.test(l) && !/CVDisplayLink/.test(l));
  gpu.slice(0, 20).forEach(l => console.log('[gpu] ' + l.replace(/^\[[^\]]*\]\s*/, '')));
  process.exit(0);
});
JS
STATUS="$(cat "$TMP/status" 2>/dev/null || echo 1)"

if [ ! -s "$OUT" ]; then
  echo "[shot] FAILED: no PNG written ($URL)"
  exit 1
fi

# blank-frame check: convert to BMP with sips and sample a grid of pixels
sips -s format bmp "$OUT" --out "$TMP/s.bmp" >/dev/null 2>&1
python3 -I - "$OUT" "$TMP/s.bmp" <<'PY'
import struct, sys, os
out, bmp = sys.argv[1], sys.argv[2]
try:
    b = open(bmp, 'rb').read()
    off = struct.unpack_from('<I', b, 10)[0]; w = struct.unpack_from('<i', b, 18)[0]; h = abs(struct.unpack_from('<i', b, 22)[0])
    bpp = struct.unpack_from('<H', b, 28)[0] // 8; row = (w * bpp + 3) & ~3
    cols = set(); tot = 0; n = 0
    for y in range(0, h, max(1, h // 60)):
        for x in range(0, w, max(1, w // 80)):
            i = off + y * row + x * bpp
            bl, g, r = b[i], b[i + 1], b[i + 2]
            cols.add((r >> 3, g >> 3, bl >> 3)); tot += r + g + bl; n += 1
    bright = tot / (3 * n) if n else 0
    flag = 'BLANK?' if len(cols) <= 2 else 'ok'
    print('[shot] %s %dx%d %d bytes | sampled colours %d | mean brightness %.0f | %s' % (out, w, h, os.path.getsize(out), len(cols), bright, flag))
    sys.exit(2 if flag != 'ok' else 0)
except SystemExit:
    raise
except Exception as e:
    print('[shot] %s written (%d bytes); blank check skipped: %s' % (out, os.path.getsize(out), e))
PY
BLANK=$?
if [ "$STATUS" != "0" ]; then exit "$STATUS"; fi
exit $BLANK
