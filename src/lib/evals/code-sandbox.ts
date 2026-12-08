/**
 * Attentra — Sandbox for code_tests checks
 *
 * Runs an answer's JavaScript function against unit tests in a separate
 * Node child process:
 *   - node:vm context with a null-prototype global, no host objects passed
 *     in (test cases are embedded as JSON literals), string code generation
 *     and WebAssembly compilation disabled → no require, process, fetch,
 *     eval or new Function inside the context;
 *   - child started with --permission (no file system, child processes,
 *     workers or native addons), --max-old-space-size=64, an empty
 *     environment (no secrets) and a hard kill after CODE_TIMEOUT_MS;
 *   - vm timeout of CODE_TIMEOUT_MS for the code and the tests together.
 *
 * Network: Node's permission model only restricts network access from
 * Node 25 on. On older Node (this repository runs 24 on Windows) the only
 * network barrier is that the vm context has no network API and no path to
 * the host realm, which is a defence in depth but not an OS guarantee. So
 * on Node < 25 the runner refuses ("needs manual review") unless
 * EVAL_CODE_SANDBOX=vm is set explicitly.
 */

import { spawnSync } from "child_process";

import type { CodeRunner, CodeTest } from "./checkers";

export const CODE_TIMEOUT_MS = 2000;
export const CODE_MEMORY_MB = 64;

/** Runs inside the child. Reads {code, fn, tests} from stdin. */
const RUNNER = String.raw`
const vm = require("vm");
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  const { code, fn, tests, timeout } = JSON.parse(input);
  for (const k of ["fetch", "WebSocket", "EventSource", "XMLHttpRequest"]) { try { delete globalThis[k]; } catch {} }
  try { process.getBuiltinModule = undefined; process.binding = undefined; process.dlopen = undefined; } catch {}
  const ctx = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
  const harness = "(function(){" +
    "var T=" + JSON.stringify(JSON.stringify(tests)) + ";T=JSON.parse(T);" +
    "function eq(a,b){if(a===b)return true;if(typeof a==='number'&&typeof b==='number')return (a!==a&&b!==b)||Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(b));" +
    "if(a&&b&&typeof a==='object'&&typeof b==='object'){if(Array.isArray(a)!==Array.isArray(b))return false;var ka=Object.keys(a),kb=Object.keys(b);if(ka.length!==kb.length)return false;" +
    "for(var i=0;i<ka.length;i++){if(!eq(a[ka[i]],b[ka[i]]))return false}return true}return false}" +
    "if(typeof " + fn + "!=='function')return JSON.stringify({ok:false,passed:0,total:T.length,reason:'function " + fn + " not defined'});" +
    "var p=0,f=[];for(var j=0;j<T.length;j++){try{var out=" + fn + ".apply(null,JSON.parse(JSON.stringify(T[j].args)));" +
    "if(eq(JSON.parse(JSON.stringify(out===undefined?null:out)),T[j].expected===undefined?null:T[j].expected))p++;else f.push(j)}catch(e){f.push(j)}}" +
    "return JSON.stringify({ok:true,passed:p,total:T.length,reason:f.length?'failed tests '+f.slice(0,5).join(','):''})})()";
  try {
    const out = vm.runInContext(code + "\n;\n" + harness, ctx, { timeout, displayErrors: false });
    process.stdout.write(String(out));
  } catch (e) {
    const msg = String(e && e.message || e).slice(0, 160);
    process.stdout.write(JSON.stringify({ ok: false, passed: 0, total: tests.length, reason: /timed out/i.test(msg) ? "timeout" : "error: " + msg }));
  }
});
`;

export function nodeMajor(version = process.versions.node): number {
  return Number(version.split(".")[0]);
}

/** Whether code may run here, and why not. */
export function sandboxAvailability(env: Record<string, string | undefined> = process.env, major = nodeMajor()): { ok: boolean; reason: string } {
  if ((env.EVAL_CODE_SANDBOX ?? "").toLowerCase() === "off") return { ok: false, reason: "EVAL_CODE_SANDBOX=off" };
  if (major >= 25) return { ok: true, reason: "Node permission model (fs, child process, worker, net)" };
  if ((env.EVAL_CODE_SANDBOX ?? "").toLowerCase() === "vm") return { ok: true, reason: "vm-only network isolation (EVAL_CODE_SANDBOX=vm)" };
  return { ok: false, reason: `Node ${major} cannot block network access for the child; set EVAL_CODE_SANDBOX=vm to accept vm-only isolation` };
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** Default runner: child process + vm. Never throws. */
export const runCodeTests: CodeRunner = (code: string, functionName: string, tests: CodeTest[]) => {
  const avail = sandboxAvailability();
  if (!avail.ok) return { ok: false, passed: 0, total: tests.length, reason: avail.reason, unavailable: true };
  if (!IDENTIFIER.test(functionName)) return { ok: false, passed: 0, total: tests.length, reason: "invalid function name" };
  // On Node ≥ 25, --permission without --allow-net also denies network.
  const args = ["--permission", `--max-old-space-size=${CODE_MEMORY_MB}`];
  const res = spawnSync(process.execPath, [...args, "-e", RUNNER], {
    input: JSON.stringify({ code, fn: functionName, tests, timeout: CODE_TIMEOUT_MS }),
    timeout: CODE_TIMEOUT_MS + 1500,
    env: {} as NodeJS.ProcessEnv,
    windowsHide: true,
    maxBuffer: 256 * 1024,
    encoding: "utf8",
  });
  if (res.error || res.signal) return { ok: false, passed: 0, total: tests.length, reason: res.signal ? "killed (timeout or memory)" : "runner failed" };
  try {
    const out = JSON.parse(res.stdout);
    return { ok: Boolean(out.ok), passed: Number(out.passed) || 0, total: Number(out.total) || tests.length, reason: String(out.reason ?? "") };
  } catch {
    return { ok: false, passed: 0, total: tests.length, reason: res.status !== 0 ? "crashed (memory or error)" : "no result" };
  }
};
