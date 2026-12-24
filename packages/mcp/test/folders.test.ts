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
import { createServer, FILE_NOT_FOUND, FOLDER_KEY, FOLDER_NAME, FOLDERS_CLOSED, FOLDERS_FULL, FOLDERS_NOT_ATTACHED, FOLDERS_OFF, FOLDERS_UNAVAILABLE, LIST_MORE } from "../src/server.js";
import { startFakeApi, type FakeApi } from "./fake-api.js";

type ToolResult = { content: Array<{ type: string; text?: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };

let fake: FakeApi; let dir: string; let client: Client; let agentKey: string;
const call = async (name: string, args: Record<string, unknown> = {}): Promise<ToolResult> => (await client.callTool({ name, arguments: args })) as ToolResult;
const text = (r: ToolResult) => r.content.map((c) => c.text ?? "").join("\n");
const folderRequests = () => fake.requests.filter((q) => q.path.startsWith("/api/v1/folders") || /\/folder$/.test(q.path));
const publishes = () => fake.requests.filter((q) => q.path === "/api/v1/publish");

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
  fake.foldersOn = true;
  dir = await mkdtemp(path.join(tmpdir(), "fmrl-folders-"));
  process.env.FMRL_FILES_DIR = path.join(dir, "files");
});
afterEach(async () => { await client?.close(); await fake.close(); });

describe("fmrl_folders", () => {
  it("lists the person's folders, pinned first, with how many pages each holds", async () => {
    await connect();
    const a = await publicPage();
    fake.folders.push({ name: "Taxes", color: "teal", pinned: false }, { name: "Growth", color: "rose", pinned: true });
    fake.filed.set(a.id, "Taxes");
    const r = await call("fmrl_folders");
    expect(r.isError, text(r)).toBeFalsy();
    expect(r.structuredContent).toEqual({ folders: [
      { name: "Growth", color: "rose", pinned: true, pages: 0 },
      { name: "Taxes", color: "teal", pinned: false, pages: 1 },
    ] });
    expect(text(r)).toContain("- Growth — 0 pages, pinned");
    expect(text(r)).toContain("- Taxes — 1 page");
  });

  it("says when the person has none yet", async () => {
    await connect();
    const r = await call("fmrl_folders");
    expect(r.isError, text(r)).toBeFalsy();
    expect(r.structuredContent).toEqual({ folders: [] });
    expect(text(r)).toContain("no folders yet");
  });

  it("is read only", async () => {
    await connect();
    const tool = (await client.listTools()).tools.find((t) => t.name === "fmrl_folders")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
  });
});

describe("fmrl_file", () => {
  it("files a page into a new folder, into one of the person's by any case, and out again", async () => {
    await connect();
    const { id, url } = await publicPage();
    const made = await call("fmrl_file", { id: url, folder: "  Design   reading " });
    expect(made.isError, text(made)).toBeFalsy();
    expect(made.structuredContent).toEqual({ id, url: `https://fmrl.test/${id}`, folder: "Design reading", created: true });
    expect(text(made)).toBe(`Filed https://fmrl.test/${id} in the folder "Design reading", which this made.`);
    expect(folderRequests().at(-1)).toMatchObject({ method: "PUT", path: `/api/v1/docs/${id}/folder`, body: { folder: "Design reading" } });

    const same = await call("fmrl_file", { id, folder: "design READING" });
    expect(same.structuredContent).toMatchObject({ folder: "Design reading", created: false });
    expect(text(same)).not.toContain("which this made");

    const out = await call("fmrl_file", { id, folder: "" });
    expect(out.structuredContent).toEqual({ id, url: `https://fmrl.test/${id}`, folder: "", created: false });
    expect(text(out)).toBe(`Took https://fmrl.test/${id} out of its folder.`);
    expect(fake.filed.has(id)).toBe(false);
  });

  it("refuses a name that is too long or carries a page key, before any request", async () => {
    await connect();
    const { id } = await publicPage();
    const before = fake.requests.length;
    const long = await call("fmrl_file", { id, folder: "x".repeat(33) });
    expect(long.isError).toBe(true);
    expect(text(long)).toBe(FOLDER_NAME);
    const keyed = await call("fmrl_file", { id, folder: "a#p=b" });
    expect(text(keyed)).toBe(FOLDER_KEY);
    expect(fake.requests.length).toBe(before);
  });

  it("says each refusal in plain words", async () => {
    await connect({ attached: false });
    const { id } = await publicPage();
    expect(text(await call("fmrl_file", { id, folder: "Taxes" }))).toBe(FOLDERS_NOT_ATTACHED);
    fake.linked.add(agentKey);
    fake.foldersOff.add(agentKey);
    expect(text(await call("fmrl_file", { id, folder: "Taxes" }))).toBe(FOLDERS_OFF);
    fake.foldersOff.delete(agentKey);
    fake.folderRefusal = { status: 409, code: "filing_full", message: "full" };
    expect(text(await call("fmrl_file", { id, folder: "Taxes" }))).toBe(FOLDERS_FULL);
    fake.folderRefusal = { status: 409, code: "filing_closed", message: "closed" };
    expect(text(await call("fmrl_file", { id, folder: "Taxes" }))).toBe(FOLDERS_CLOSED);
    fake.folderRefusal = undefined;
    const missing = await call("fmrl_file", { id: "abcdefghjkmn", folder: "Taxes" });
    expect(missing.isError).toBe(true);
    expect(text(missing)).toBe(FILE_NOT_FOUND);
    fake.foldersOn = false;
    expect(text(await call("fmrl_file", { id, folder: "Taxes" }))).toBe(FILE_NOT_FOUND);
  });

  it("refuses a page the person's list doesn't hold, in the server's words", async () => {
    await connect();
    fake.docs.set("abcdefghjkmn", { id: "abcdefghjkmn", owner: "someone-else", format: "md", size: 1 });
    const r = await call("fmrl_file", { id: "abcdefghjkmn", folder: "Taxes" });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe("You can file only a page your person's list holds.");
  });
});

describe("fmrl_suggest_folders", () => {
  it("saves a grouping for the person to review, pages by id or link", async () => {
    await connect();
    const a = await publicPage("# A\n");
    const b = await publicPage("# B\n");
    const c = await publicPage("# C\n");
    fake.folders.push({ name: "Growth", color: "rose", pinned: false });
    const r = await call("fmrl_suggest_folders", { folders: [
      { name: "growth", pages: [a.url, b.id] },
      { name: "Design reading", pages: [`https://fmrl.test/${c.id}`] },
    ] });
    expect(r.isError, text(r)).toBeFalsy();
    expect(folderRequests().at(-1)).toMatchObject({ method: "PUT", path: "/api/v1/folders/suggestion", body: { folders: [
      { name: "growth", pages: [a.id, b.id] },
      { name: "Design reading", pages: [c.id] },
    ] } });
    expect(r.structuredContent).toEqual({ folders: [{ name: "growth", pages: 2, new: false }, { name: "Design reading", pages: 1, new: true }], pages: 3, expires_at: "2026-09-15T12:00:00Z" });
    expect(text(r)).toContain("Saved a suggestion of 3 pages in 2 folders");
    expect(text(r)).toContain("- Design reading (new) — 1 page");
    expect(text(r)).toContain("review it in their drawer");
    // Nothing moved: the suggestion waits for the person.
    expect(fake.filed.size).toBe(0);
  });

  it("says each refusal in plain words", async () => {
    await connect({ attached: false });
    const { id } = await publicPage();
    const args = { folders: [{ name: "Taxes", pages: [id] }] };
    expect(text(await call("fmrl_suggest_folders", args))).toBe(FOLDERS_NOT_ATTACHED);
    fake.linked.add(agentKey);
    fake.foldersOff.add(agentKey);
    expect(text(await call("fmrl_suggest_folders", args))).toBe(FOLDERS_OFF);
    fake.foldersOff.delete(agentKey);
    fake.folderRefusal = { status: 409, code: "filing_full", message: "full" };
    expect(text(await call("fmrl_suggest_folders", args))).toBe(FOLDERS_FULL);
    fake.folderRefusal = { status: 409, code: "filing_closed", message: "closed" };
    expect(text(await call("fmrl_suggest_folders", args))).toBe(FOLDERS_CLOSED);
    fake.folderRefusal = undefined;
    const notListed = await call("fmrl_suggest_folders", { folders: [{ name: "Taxes", pages: ["abcdefghjkmn"] }] });
    expect(text(notListed)).toBe("Your person's list doesn't hold the page abcdefghjkmn.");
    fake.foldersOn = false;
    const off = await call("fmrl_suggest_folders", args);
    expect(off.isError).toBe(true);
    expect(text(off)).toBe(FOLDERS_UNAVAILABLE);
    expect(text(await call("fmrl_folders"))).toBe(FOLDERS_UNAVAILABLE);
  });

  it("refuses an empty name, a long one or one with a page key before any request", async () => {
    await connect();
    const { id } = await publicPage();
    const before = fake.requests.length;
    for (const name of ["   ", "y".repeat(40)]) expect(text(await call("fmrl_suggest_folders", { folders: [{ name, pages: [id] }] }))).toBe(FOLDER_NAME);
    expect(text(await call("fmrl_suggest_folders", { folders: [{ name: "x#p=y", pages: [id] }] }))).toBe(FOLDER_KEY);
    expect(fake.requests.length).toBe(before);
  });
});

describe("fmrl_publish with a folder", () => {
  it("files the page once it is published, making the folder if need be", async () => {
    await connect();
    const r = await call("fmrl_publish", { visibility: "public", content: "# Plan\n", format: "md", folder: "Plans" });
    expect(r.isError, text(r)).toBeFalsy();
    expect(publishes().at(-1)!.body).toMatchObject({ folder: "Plans" });
    expect(r.structuredContent).toMatchObject({ folder: "Plans", folder_created: true });
    expect(text(r)).toContain('Filed in the folder "Plans", which this made.');
    expect(fake.filed.get((r.structuredContent as { id: string }).id)).toBe("Plans");
  });

  it("leaves the page published when the filing is refused, and says why", async () => {
    await connect({ attached: false });
    const r = await call("fmrl_publish", { visibility: "public", content: "# Plan\n", format: "md", folder: "Plans" });
    expect(r.isError, text(r)).toBeFalsy();
    const { id, folder_refused } = r.structuredContent as { id: string; folder_refused: string };
    expect(fake.docs.has(id)).toBe(true);
    expect(folder_refused).toContain("isn't attached to a person");
    expect(text(r)).toContain(`Published: https://fmrl.test/${id}`);
    expect(text(r)).toContain('Not filed in "Plans":');
    expect(text(r)).toContain("The page is published either way.");
    expect(r.structuredContent).not.toHaveProperty("folder");
  });

  it("sends no folder when none or a blank one is named, and refuses a bad one before publishing", async () => {
    await connect();
    await call("fmrl_publish", { visibility: "public", content: "# A\n", format: "md" });
    expect(publishes().at(-1)!.body).not.toHaveProperty("folder");
    await call("fmrl_publish", { visibility: "public", content: "# A\n", format: "md", folder: "   " });
    expect(publishes().at(-1)!.body).not.toHaveProperty("folder");
    const n = publishes().length;
    expect(text(await call("fmrl_publish", { content: "# A\n", folder: "z".repeat(33) }))).toBe(FOLDER_NAME);
    expect(text(await call("fmrl_publish", { content: "# A\n", folder: "#p=" }))).toBe(FOLDER_KEY);
    expect(publishes().length).toBe(n);
  });

  it("passes on the refusal of a server without folders, which publishes nothing", async () => {
    await connect();
    fake.foldersOn = false;
    const before = fake.docs.size;
    const r = await call("fmrl_publish", { visibility: "public", content: "# A\n", format: "md", folder: "Plans" });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("folder isn't available on this server");
    expect(fake.docs.size).toBe(before);
  });
});

describe("fmrl_list pages", () => {
  it("walks the list with next_cursor and names each row's folder", async () => {
    await connect();
    fake.pageSize = 2;
    const ids: string[] = [];
    for (const n of [1, 2, 3, 4, 5]) ids.push((await publicPage(`# Page ${n}\n`)).id);
    fake.filed.set(ids[4], "Taxes");
    fake.folders.push({ name: "Taxes", color: "teal", pinned: false });

    const first = await call("fmrl_list");
    expect(first.isError, text(first)).toBeFalsy();
    const p1 = first.structuredContent as { docs: Array<{ id: string; folder?: string }>; next_cursor?: string };
    expect(p1.docs.map((d) => d.id)).toEqual([ids[4], ids[3]]);
    expect(p1.docs[0].folder).toBe("Taxes");
    expect(p1.docs[1]).not.toHaveProperty("folder");
    expect(p1.next_cursor).toBeTruthy();
    expect(text(first)).toContain(`— in folder "Taxes"`);
    expect(text(first)).toContain(LIST_MORE(p1.next_cursor!));

    const seen = [...p1.docs.map((d) => d.id)];
    let cursor = p1.next_cursor;
    while (cursor) {
      const r = await call("fmrl_list", { cursor });
      const page = r.structuredContent as { docs: Array<{ id: string }>; next_cursor?: string };
      seen.push(...page.docs.map((d) => d.id));
      expect(fake.requests.at(-1)!.path).toBe("/api/v1/docs");
      cursor = page.next_cursor;
      if (!cursor) {
        expect(r.structuredContent).not.toHaveProperty("next_cursor");
        expect(text(r)).not.toContain("More pages");
      }
    }
    expect(seen).toEqual([...ids].reverse());
  });

  it("names no folder to an agent whose person turned folders off", async () => {
    await connect();
    const { id } = await publicPage();
    fake.filed.set(id, "Taxes");
    fake.foldersOff.add(agentKey);
    const r = await call("fmrl_list");
    expect((r.structuredContent as { docs: Array<Record<string, unknown>> }).docs[0]).not.toHaveProperty("folder");
  });

  it("keeps a cursor out of what fmrl_status remembers", async () => {
    await connect();
    fake.pageSize = 1;
    await publicPage("# A\n");
    await publicPage("# B\n");
    const { next_cursor } = (await call("fmrl_list")).structuredContent as { next_cursor: string };
    await call("fmrl_list", { cursor: next_cursor });
    expect(text(await call("fmrl_status"))).not.toContain(next_cursor);
  });
});

describe("private pages and folders", () => {
  it("send only page ids and folder names: never the page key or its title", async () => {
    await connect();
    const title = "Quarterly secret plan";
    const pub = await call("fmrl_publish", { content: `# ${title}\n\nNumbers.\n`, title, folder: "Plans" });
    expect(pub.isError, text(pub)).toBeFalsy();
    const { id, url } = pub.structuredContent as { id: string; url: string };
    const key = url.split("#p=")[1];
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pub.structuredContent).toMatchObject({ folder: "Plans" });

    // fmrl_list opens the title here, from this machine's ring; the folder tools are handed the keyed link.
    const listed = await call("fmrl_list");
    expect((listed.structuredContent as { docs: Array<{ title?: string; url: string }> }).docs[0]).toMatchObject({ title, url });
    const other = await publicPage("# Other\n");
    expect((await call("fmrl_file", { id: url, folder: "Archive" })).isError).toBeFalsy();
    expect((await call("fmrl_suggest_folders", { folders: [{ name: "Plans", pages: [url, other.url] }] })).isError).toBeFalsy();

    const sent = [...folderRequests(), ...publishes()];
    expect(folderRequests().length).toBe(2);
    for (const q of sent) {
      const wire = `${q.path} ${JSON.stringify(q.body)}`;
      expect(wire).not.toContain(key);
      expect(wire).not.toContain(title);
      expect(wire).not.toContain("#p=");
    }
    expect(folderRequests()[0]).toMatchObject({ path: `/api/v1/docs/${id}/folder`, body: { folder: "Archive" } });
    expect(folderRequests()[1].body).toEqual({ folders: [{ name: "Plans", pages: [id, other.id] }] });
  });
});
