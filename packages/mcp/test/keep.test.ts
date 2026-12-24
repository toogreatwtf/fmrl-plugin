import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FmrlApi } from "../src/api.js";
import { writeCredentials } from "../src/credentials.js";
import { newRing } from "../src/crypto.js";
import { KeyStore } from "../src/keys.js";
import { PageStore } from "../src/pages.js";
import { createServer, KEEP_FORBIDDEN, KEEP_FULL, KEEP_HELD, KEEP_NO_KEEPER, KEEP_NOT_ATTACHED, KEEP_NOT_FOUND, KEEP_NOT_KEEPABLE, KEEP_OFF } from "../src/server.js";
import { startFakeApi, type FakeApi } from "./fake-api.js";

type ToolResult = { content: Array<{ type: string; text?: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };

let fake: FakeApi; let dir: string; let client: Client; let agentKey: string;
const call = async (name: string, args: Record<string, unknown> = {}): Promise<ToolResult> => (await client.callTool({ name, arguments: args })) as ToolResult;
const text = (r: ToolResult) => r.content.map((c) => c.text ?? "").join("\n");
const keepRequests = () => fake.requests.filter((q) => /\/keep$/.test(q.path));

/** connect starts a server on an agent key of its own, attached to its person unless told otherwise. */
const connect = async (opts: { attached?: boolean } = {}) => {
  const api = new FmrlApi(fake.baseUrl);
  const minted = await api.mint("agent");
  agentKey = minted.key;
  const file = path.join(dir, "credentials.json");
  await writeCredentials(file, { version: 1, keys: { [fake.baseUrl]: { ...minted, ring: newRing() } } });
  if (opts.attached !== false) fake.linked.add(agentKey);
  const keys = new KeyStore({ api, baseUrl: fake.baseUrl, file });
  const server = createServer({ api, keys, pages: new PageStore(fake.baseUrl, path.join(dir, "pages.json")) });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  client = new Client({ name: "test", version: "0" });
  await client.connect(ct);
};
const publicPage = async (content = "# Notes\n\nHello.\n") => {
  const r = await call("fmrl_publish", { visibility: "public", content, format: "md" });
  expect(r.isError, text(r)).toBeFalsy();
  return r.structuredContent as { id: string; url: string };
};

beforeEach(async () => {
  fake = await startFakeApi();
  fake.keepsOn = true;
  dir = await mkdtemp(path.join(tmpdir(), "fmrl-keep-"));
  process.env.FMRL_FILES_DIR = path.join(dir, "files");
});
afterEach(async () => { await client?.close(); await fake.close(); });

describe("fmrl_keep", () => {
  it("asks the person to keep a page, and says nothing is kept until they approve it", async () => {
    await connect();
    const { id, url } = await publicPage();
    const r = await call("fmrl_keep", { id: url });
    expect(r.isError, text(r)).toBeFalsy();
    expect(keepRequests()).toEqual([expect.objectContaining({ method: "POST", path: `/api/v1/docs/${id}/keep` })]);
    expect(keepRequests()[0].body).toBeUndefined();
    expect(r.structuredContent).toEqual({
      id, url: `https://fmrl.test/${id}`, status: "requested", keeps_left: 21, request_expires_at: "2026-09-15T12:00:00Z",
      note: "Not kept yet: the keep waits for your person to approve it.",
    });
    const t = text(r);
    expect(t.startsWith(`Not kept yet: asked your person to keep https://fmrl.test/${id}.`)).toBe(true);
    expect(t).toContain("approve it in their fmrl drawer, and nothing is spent until they do");
    expect(t).toContain("The request lapses 2026-09-15T12:00:00Z if they don't answer it. They have 21 keeps left this month.");
    expect(fake.keepAsks.get(id)).toBe(agentKey);
  });

  it("answers the same when the request is already waiting, and says when no keeps are left", async () => {
    await connect();
    const { id } = await publicPage();
    await call("fmrl_keep", { id });
    fake.keepsLeft = 0;
    const again = await call("fmrl_keep", { id });
    expect(again.isError, text(again)).toBeFalsy();
    expect(again.structuredContent).toMatchObject({ status: "requested", keeps_left: 0 });
    expect(text(again)).toContain("Not kept yet:");
    expect(text(again)).toContain("already waiting");
    expect(text(again)).toContain("no keeps left this month, so approving it fails until their keeps come back");
  });

  it("keeps the page now when the person lets this agent keep automatically", async () => {
    await connect();
    fake.keepsAuto.add(agentKey);
    const { id, url } = await publicPage();
    const r = await call("fmrl_keep", { id: url });
    expect(r.isError, text(r)).toBeFalsy();
    expect(r.structuredContent).toEqual({
      id, url: `https://fmrl.test/${id}`, status: "kept", keeps_left: 20, undo_until: "2026-09-09T12:00:00Z", note: "Kept: the page won't expire.",
    });
    const t = text(r);
    expect(t.startsWith(`Kept: https://fmrl.test/${id} won't expire.`)).toBe(true);
    expect(t).toContain("They can undo it from their fmrl drawer until 2026-09-09T12:00:00Z, which gives the keep back. They have 20 keeps left this month.");
    expect(t).not.toContain("Not kept yet");
    expect(fake.keepAsks.has(id)).toBe(false);
  });

  it("waits as a request when an automatic agent's person has no keeps left", async () => {
    await connect();
    fake.keepsAuto.add(agentKey);
    fake.keepsLeft = 0;
    const { id } = await publicPage();
    const r = await call("fmrl_keep", { id });
    expect(r.structuredContent).toMatchObject({ status: "requested", keeps_left: 0 });
    expect(text(r).startsWith("Not kept yet:")).toBe(true);
  });

  it("is neither read only nor destructive", async () => {
    await connect();
    const tool = (await client.listTools()).tools.find((t) => t.name === "fmrl_keep")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
    expect(tool.description).toContain("nothing is spent until they do");
  });

  it("says each refusal in plain words", async () => {
    await connect({ attached: false });
    const { id } = await publicPage();
    const notAttached = await call("fmrl_keep", { id });
    expect(notAttached.isError).toBe(true);
    expect(text(notAttached)).toBe(KEEP_NOT_ATTACHED);
    fake.linked.add(agentKey);
    fake.keepsOff.add(agentKey);
    expect(text(await call("fmrl_keep", { id }))).toBe(KEEP_OFF);
    fake.keepsOff.delete(agentKey);
    fake.noKeeper.add(agentKey);
    expect(text(await call("fmrl_keep", { id }))).toBe(KEEP_NO_KEEPER);
    fake.noKeeper.delete(agentKey);
    fake.keepRefusal = { status: 409, code: "requests_full", message: "full" };
    expect(text(await call("fmrl_keep", { id }))).toBe(KEEP_FULL);
    fake.keepRefusal = { status: 503, code: "held", message: "busy" };
    expect(text(await call("fmrl_keep", { id }))).toBe(KEEP_HELD);
    fake.keepRefusal = undefined;
    expect(fake.keepAsks.size).toBe(0);
  });

  it("refuses a page this key may not edit, and one that is already kept", async () => {
    await connect();
    fake.docs.set("abcdefghjkmn", { id: "abcdefghjkmn", owner: "someone-else", format: "md", size: 1 });
    const other = await call("fmrl_keep", { id: "abcdefghjkmn" });
    expect(other.isError).toBe(true);
    expect(text(other)).toBe(KEEP_FORBIDDEN);
    const kept = await call("fmrl_publish", { visibility: "public", content: "# Kept\n", format: "md", title: "PINNED" });
    const { id } = kept.structuredContent as { id: string };
    expect(text(await call("fmrl_keep", { id }))).toBe(KEEP_NOT_KEEPABLE);
    expect(fake.keepAsks.size).toBe(0);
  });

  it("says a missing page or a server without agent keeps plainly", async () => {
    await connect();
    const missing = await call("fmrl_keep", { id: "abcdefghjkmn" });
    expect(missing.isError).toBe(true);
    expect(text(missing)).toBe(KEEP_NOT_FOUND);
    const { id } = await publicPage();
    fake.keepsOn = false;
    expect(text(await call("fmrl_keep", { id }))).toBe(KEEP_NOT_FOUND);
  });

  it("refuses what isn't a page id or link before any request", async () => {
    await connect();
    const before = fake.requests.length;
    const r = await call("fmrl_keep", { id: "not a page" });
    expect(r.isError).toBe(true);
    expect(fake.requests.length).toBe(before);
  });
});

describe("private pages and fmrl_keep", () => {
  it("send only the page id: never the page key or its title", async () => {
    await connect();
    const title = "Quarterly secret plan";
    const pub = await call("fmrl_publish", { content: `# ${title}\n\nNumbers.\n`, title });
    expect(pub.isError, text(pub)).toBeFalsy();
    const { id, url } = pub.structuredContent as { id: string; url: string };
    const key = url.split("#p=")[1];
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const r = await call("fmrl_keep", { id: url });
    expect(r.isError, text(r)).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ id, status: "requested" });
    expect(keepRequests()).toHaveLength(1);
    const q = keepRequests()[0];
    expect(q).toMatchObject({ method: "POST", path: `/api/v1/docs/${id}/keep` });
    expect(q.body).toBeUndefined();
    const wire = `${q.path} ${JSON.stringify(q.body ?? null)}`;
    expect(wire).not.toContain(key);
    expect(wire).not.toContain(title);
    expect(wire).not.toContain("#p=");
    // The answer names the page by its plain link, never the keyed one.
    expect(text(r)).not.toContain(key);
  });
});
