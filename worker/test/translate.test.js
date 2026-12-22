import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:workers";
import { call, makeSession, resetDb } from "./helpers.js";

let calls;
let responder;
const gem = (o) => ({ choices: [{ message: { content: typeof o === "string" ? o : JSON.stringify(o) } }] });
const fail = (msg) => { throw new Error(msg); };

const entry = (over = {}) => ({
  kind: "entry", section: "work", current: false,
  input: { role: "Tehnician", employer: "SC Exemplu SRL", place: "Brașov, România", subtitle: "", lines: ["Montaj tablouri", "Punere în funcțiune"] },
  ...over,
});
const okEntry = { role: "Technician", employer: "SC Exemplu SRL", place: "Brasov, Romania", subtitle: "", lines: ["Installed panels.", "Commissioned systems."] };
const personalIn = { name: "A B", birth: "01.01.1990", nationality: "Română", phone: "0700", email: "a@b.ro", address: "Strada Florilor 10" };
const outText = (i) => calls[i].input.messages[0].content;

let s;
beforeEach(async () => {
  await resetDb();
  await env.DB.prepare("DELETE FROM translate_usage").run();
  s = await makeSession();
  calls = [];
  responder = () => gem(okEntry);
  env.AI = { run: async (model, input) => { calls.push({ model, input }); return responder(calls.length - 1); } };
});

describe("POST /translate", () => {
  it("no session -> 401, no outbound call", async () => {
    const r = await call("/translate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(entry()) });
    expect(r.status).toBe(401);
    expect(calls.length).toBe(0);
  });

  it("entry happy path on Workers AI", async () => {
    const r = await s.post("/translate", entry());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(okEntry);
    expect(calls[0].model).toContain("gemma");
    const row = await env.DB.prepare("SELECT * FROM audit WHERE event='translate'").first();
    expect(row.ok).toBe(1);
  });

  it("prompt reflects current/past/education", async () => {
    await s.post("/translate", entry({ current: false }));
    expect(outText(0)).toContain("PAST job");
    await s.post("/translate", entry({ current: true }));
    expect(outText(1)).toContain("CURRENT job");
    await s.post("/translate", entry({ section: "education" }));
    expect(outText(2)).toContain("EDUCATION");
  });

  it("personal happy path", async () => {
    responder = () => gem({ ...personalIn, nationality: "Romanian" });
    const r = await s.post("/translate", { kind: "personal", input: personalIn });
    expect(r.status).toBe(200);
    expect((await r.json()).nationality).toBe("Romanian");
    expect(outText(0)).toContain("personal-details");
  });

  it("to: English keeps the English rules, another language gets its own", async () => {
    expect((await s.post("/translate", entry({ to: "en" }))).status).toBe(200);
    expect(outText(0)).toContain("American spelling");
    expect(outText(0)).toContain("PAST job");
    expect((await s.post("/translate", entry({ to: "de", current: true }))).status).toBe(200);
    expect(outText(1)).toContain("professional German");
    expect(outText(1)).toContain("CURRENT job");
    expect(outText(1)).not.toContain("American spelling");
  });

  it("personal with to: only nationality and address, in and out", async () => {
    responder = () => gem({ nationality: "Rumänisch", address: "Rumänien", name: "x" });
    const r = await s.post("/translate", { to: "de", kind: "personal", input: { nationality: "Română", address: "România" } });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ nationality: "Rumänisch", address: "Rumänien" });
    expect(outText(0)).toContain("into German");
  });

  it("bad to -> 400, no outbound call", async () => {
    for (const to of ["xx", "ro", "", 5, null, "toString", "__proto__"]) {
      expect((await s.post("/translate", entry({ to }))).status).toBe(400);
    }
    expect((await s.post("/translate", { to: "de", kind: "personal", input: personalIn })).status).toBe(400);
    expect(calls.length).toBe(0);
  });

  it("bad input -> 400 bad_input, no outbound call, no count", async () => {
    const e = entry();
    const bad = [
      { ...e, extra: 1 },
      { ...e, input: { ...e.input, extra: "x" } },
      { ...e, input: { ...e.input, role: 5 } },
      { ...e, input: { ...e.input, lines: "x" } },
      { ...e, input: { ...e.input, lines: [1] } },
      { ...e, input: { ...e.input, lines: Array(51).fill("a") } },
      { ...e, input: { ...e.input, lines: ["a".repeat(9000)] } },
      { ...e, section: "other" },
      { ...e, current: "no" },
      { kind: "personal", input: { ...personalIn, extra: "x" } },
      { kind: "personal", input: { name: "x" } },
      { kind: "nope", input: {} },
      [], null, "str",
    ];
    for (const b of bad) {
      const r = await s.post("/translate", b);
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "bad_input" });
    }
    expect(calls.length).toBe(0);
    expect(await env.DB.prepare("SELECT * FROM translate_usage").first()).toBeNull();
  });

  it("first model fails, second answers", async () => {
    responder = (i) => (i === 0 ? fail("3040: capacity") : gem(okEntry));
    expect((await s.post("/translate", entry())).status).toBe(200);
    expect(calls.map((c) => c.model)).toEqual(["@cf/google/gemma-4-26b-a4b-it", "@cf/openai/gpt-oss-120b"]);
  });

  it("both models fail -> 503, no details leaked", async () => {
    responder = () => fail("secret-detail");
    const r = await s.post("/translate", entry());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "unavailable" });
    expect(calls.length).toBe(2);
    expect((await env.DB.prepare("SELECT * FROM audit WHERE event='translate'").first()).ok).toBe(0);
  });

  it("free quota used up -> 429 limit, second model not tried", async () => {
    responder = () => fail("4006: you have used up your daily free allocation of 10,000 neurons");
    const r = await s.post("/translate", entry());
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ error: "limit" });
    expect(calls.length).toBe(1);
  });

  it("an already parsed answer works; an empty one -> 502", async () => {
    responder = () => ({ response: okEntry });
    expect(await (await s.post("/translate", entry())).json()).toEqual(okEntry);
    for (const x of [null, {}, { response: null }]) {
      responder = () => x;
      expect((await s.post("/translate", entry())).status).toBe(502);
    }
  });

  it("fewer lines -> 502 bad_output immediately", async () => {
    responder = () => gem({ ...okEntry, lines: ["only one"] });
    const r = await s.post("/translate", entry());
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: "bad_output" });
    expect(calls.length).toBe(1);
  });

  it("unparseable output -> 502; fenced JSON accepted; missing keys -> empty strings", async () => {
    responder = () => gem("not json");
    expect((await s.post("/translate", entry())).status).toBe(502);
    responder = () => gem("```json\n" + JSON.stringify({ lines: ["a", "b"], role: "R" }) + "\n```");
    const r = await s.post("/translate", entry());
    expect(await r.json()).toEqual({ role: "R", employer: "", place: "", subtitle: "", lines: ["a", "b"] });
  });

  it("301st call of the day -> 429 limit", async () => {
    const day = new Date().toISOString().slice(0, 10);
    await env.DB.prepare("INSERT INTO translate_usage (day,count) VALUES (?,?)").bind(day, 299).run();
    expect((await s.post("/translate", entry())).status).toBe(200);
    const r = await s.post("/translate", entry());
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ error: "limit" });
    expect(calls.length).toBe(1);
    expect((await env.DB.prepare("SELECT count FROM translate_usage WHERE day=?").bind(day).first()).count).toBe(300);
  });

  it("failed model call still counts", async () => {
    responder = () => fail("x");
    await s.post("/translate", entry());
    const day = new Date().toISOString().slice(0, 10);
    expect((await env.DB.prepare("SELECT count FROM translate_usage WHERE day=?").bind(day).first()).count).toBe(1);
  });
});
