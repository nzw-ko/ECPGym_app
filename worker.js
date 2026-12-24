// ブラウザの中で Python (Pyodide) と build123d を動かす。画面を止めないよう別スレッドで動く。
import { loadPyodide } from "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs";

let handle;
const say = text => postMessage({ status: text });

async function start(files) {
  say("Python を読み込んでいます… (1/3)");
  const py = await loadPyodide();
  await py.loadPackage("micropip");
  py.FS.mkdirTree("/app/params");
  for (const [name, text] of Object.entries(files)) py.FS.writeFile("/app/" + name, text);
  say("CAD ライブラリをダウンロードしています… (2/3)");
  // 3MF 出力と材質データは使わないので、空の部品に置き換えて読み込みを軽くする
  await py.runPythonAsync(`
import micropip
fake = "from unittest.mock import MagicMock\\ndef __getattr__(name):\\n    if name.startswith('__'): raise AttributeError(name)\\n    return MagicMock()\\n"
micropip.add_mock_package("lib3mf", "2.5.0", modules={"lib3mf": "from unittest.mock import MagicMock\\nLib3MF = MagicMock()\\n"})
micropip.add_mock_package("threejs-materials", "1.2.5", modules={"threejs_materials": fake})
await micropip.install(["build123d==0.15.0", "nanocct==8.0.2.2", "ocpsvg==0.8.0", "ocp_gordon==0.4.0"])
`);
  say("CAD を準備しています… (3/3)");
  handle = await py.runPythonAsync(`
import sys, json
sys.path.insert(0, "/app")
import cad_app
from pyodide.ffi import to_js
def web_handle(path, body):
    status, data, kind, headers = cad_app.handle(path, json.loads(body))
    if not isinstance(data, bytes):
        data = json.dumps(data, ensure_ascii=False).encode("utf-8")
    return to_js([status, data, json.dumps([["Content-Type", kind], *headers])])
web_handle
`);
  postMessage({ ready: true });
}

onmessage = async ({ data }) => {
  if (data.files) {
    try { await start(data.files); } catch (err) { console.error(err); postMessage({ fatal: String(err.message || err).trim().split("\n").pop() }); }
    return;
  }
  try {
    const [status, bytes, headers] = handle(data.path, JSON.stringify(data.body ?? null));
    postMessage({ id: data.id, status_code: status, bytes, headers: JSON.parse(headers) });
  } catch (err) {
    console.error(err);
    postMessage({ id: data.id, status_code: 500, bytes: new TextEncoder().encode(JSON.stringify({ error: "計算が止まりました。ページを再読み込みしてください。" })), headers: [] });
  }
};
