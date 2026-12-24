import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { isVaultFingerprint } from "../src/vault-crypto.js";
import type { AccountVault, RingBoxInput } from "../src/api.js";

/** FakeEditor and FakeRevision are the fake's in-memory shape of the server's editor and revision wire types. */
export interface FakeEditor { kind: string; key?: string; label?: string; display_name?: string }
export interface FakeRevision { rev: number; at: string; size: number; sha256: string; title: string; source: string; format: string; content: string; editor: FakeEditor }

export interface FakeDoc {
  id: string; owner: string; format: string; size: number; title?: string; removed?: boolean; encrypted?: boolean; sealed?: string; status?: string;
  /** rev, revisions and manageToken are absent on a doc a test constructs by hand; the fake treats that as rev 1 with no history and no manage token. */
  rev?: number;
  revisions?: FakeRevision[];
  manageToken?: string;
  /** Recovery is spent once into a manager role; it never confers deletion. */
  managers?: Set<string>;
  /** watchers maps a watching key to the revision it last saw. */
  watchers?: Map<string, number>;
  /** readers are agent keys the page's person is attached to: they see the page in their list and get its sealed record, under ring. */
  readers?: Set<string>;
  /** ring is the ring id the server names beside sealed for a reader: the person's ring the record is sealed under. */
  ring?: string;
  /** notes are the page's comments as the server stores them: the payload as written (JSON on a public page, sealed on a private one). */
  notes?: FakeNote[];
  /** newComments is what the inbox reports as new_comments to a key watching the page, even with no new revision. */
  newComments?: number;
  /** commentAccess is who may comment, where readers' comments are on: editors (absent) or viewers. */
  commentAccess?: "editors" | "viewers";
}
/** FakeNote is one stored comment or reply. */
export interface FakeNote { id: string; thread?: string; payload: string; name: string; agent: boolean; author: string; resolved: boolean; rev: number }
/** hangingFetch never answers, but honours the request's AbortSignal as fetch does: when the signal fires it rejects with a TimeoutError. A fake that ignored the signal would hide a timeout that works. */
export const hangingFetch = ((_url: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => {
  init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" })));
})) as typeof fetch;

export interface RequestLog { method: string; path: string; auth?: string; body?: unknown; manageToken?: string }

export interface FakeApi {
  baseUrl: string;
  keys: Set<string>;
  docs: Map<string, FakeDoc>;
  requests: RequestLog[];
  publishes: Map<string, number>;
  accountVaults: Map<string, AccountVault | null>;
  ringClaims: Map<string, Set<string>>;
  ringBatches: RingBoxInput[][];
  ringBoxes: Map<string, string>;
  // Refusal seam only: no full edit limiter or on-curve server conformance simulation.
  ringStatus?: number;
  ringCode?: string;
  /** linked holds the keys a browser has been linked to: publish stops carrying attach_url and me reports attached_at. */
  linked: Set<string>;
  /** labels holds each key's name (from mint's label or a later PATCH /me), "" until set. */
  labels: Map<string, string>;
  /** machines holds each attached key's machine name (PUT /me/machine); GET /me reports it as machine. */
  machines: Map<string, string>;
  /** machineStatus, when set, is what PUT /me/machine answers instead (404 plays an older server). */
  machineStatus?: number;
  /** inboxStatus, when set, is what GET /inbox answers instead. */
  inboxStatus?: number;
  /** readerComments plays a deployment that lets readers comment: docs carry comment_access, publish takes it, and POST /docs/{id}/comment-access exists. Off, that route is 404. */
  readerComments?: boolean;
  quota: number;
  /** privacyChanges logs each owner's privacy change the fake took, in order. */
  privacyChanges: Array<{ id: string; to: "public" | "private" }>;
  mintLimit: number;
  /** watchLimit is the per-key cap on pages watched at once; a PUT past it answers 409 watch_limit. */
  watchLimit: number;
  /** revoked holds keys revoked with DELETE /me or by the test: every call with one answers 401 key_revoked. */
  revoked: Set<string>;
  /** rotatedAt holds, by prefix, when a key's secret was last replaced; GET /me reports it as rotated_at. */
  rotatedAt: Map<string, string>;
  /** lends holds each attached key's lend link state (POST and GET /me/lend); lendAnswer plays the person answering it. */
  lends: Map<string, { status: "pending" | "lent" | "declined" | "expired"; url: string; expires_at: string }>;
  /** lentRings holds what GET /me/lent serves each key: ring ids and their boxes, sealed under the key's own ring. */
  lentRings: Map<string, Array<{ ring: string; box: string }>>;
  /** lendRefusal, when set, is what POST /me/lend answers instead. */
  lendRefusal?: { status: number; code: string; message?: string };
  /** noLend plays a server from before lending: every /me/lend and /me/lent route answers 404. */
  noLend?: boolean;
  lendAnswer(key: string, status: "lent" | "declined" | "expired"): void;
  /** handoff rotates key as the account page does and returns its key code, grouped in fours; POST /keys/redeem trades it for the new key once. */
  handoff(key: string): string;
  /** prefixOf is a key's prefix as the server reports it: the record's, which a rotation keeps while the secret is minted afresh. */
  prefixOf(key: string): string;
  /** foldersOn plays a deployment with agent folders: the folder routes, folder on publish, and a paged list naming each row's folder. Off, the routes are 404 and folder on publish a 400. */
  foldersOn?: boolean;
  /** folders is the one person's folders every linked key files into, in drawer order; filed maps a page id to its folder. */
  folders: Array<{ name: string; color: string; pinned: boolean }>;
  filed: Map<string, string>;
  /** foldersOff holds keys whose person turned folder access off for them. */
  foldersOff: Set<string>;
  /** folderRefusal, when set, is what every filing (and suggestion) answers instead. */
  folderRefusal?: { status: number; code: string; message: string };
  /** suggestions holds each key's waiting folder suggestion, as sent. */
  suggestions: Map<string, Array<{ name: string; pages: string[] }>>;
  /** pageSize is how many rows a paged list (foldersOn) answers at a time. */
  pageSize: number;
  /** keepsOn plays a deployment with agent keeps and fmrl Keeper: POST /docs/{id}/keep files a request. Off, the route is 404. */
  keepsOn?: boolean;
  /** noKeeper holds keys whose person has no fmrl Keeper; keepsOff, keys whose person set Keeps to Off for them; keepsAuto, keys set to Keep automatically. */
  noKeeper: Set<string>;
  keepsOff: Set<string>;
  keepsAuto: Set<string>;
  /** keepRefusal, when set, is what every keep request answers once the page checks pass. */
  keepRefusal?: { status: number; code: string; message: string };
  /** keepAsks maps a page id to the key whose request to keep it waits; keepsLeft is what the answer reports. */
  keepAsks: Map<string, string>;
  keepsLeft: number;
  close(): Promise<void>;
}

const ID_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
function newId(): string {
  const b = randomBytes(12);
  return Array.from(b, (x) => ID_ALPHABET[x % 32]).join("");
}
const KEY_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function newKey(): string {
  const b = randomBytes(32);
  return "fmrl_" + Array.from(b, (x) => KEY_ALPHABET[x % 62]).join("");
}
/** newCode is keylife's key code: 16 random bytes as unpadded RFC 4648 base32, 26 characters. */
function newCode(): string {
  const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, out = "";
  for (const byte of randomBytes(16)) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

function json(res: ServerResponse, status: number, body?: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store, no-transform");
  res.end(body === undefined ? "" : JSON.stringify(body));
}
function fail(res: ServerResponse, status: number, code: string, message: string, extra: Record<string, unknown> = {}): void {
  json(res, status, { error: { code, message, ...extra } });
}

// The server's rule for sealed: crypto.ValidateSealed's shape, on an encrypted page only.
function validSealed(s: unknown): boolean {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]+$/.test(s)) return false;
  const n = Buffer.from(s, "base64url").length;
  return n >= 30 && n <= 1024;
}

// docRow is the server's docResponseFor: sealed only to the owning key, comment_access only where readers' comments are on and the page takes comments.
function docRow(d: FakeDoc, caller: string, readerComments = false): Record<string, unknown> {
  const pinned = d.title === "PINNED";
  return {
    id: d.id, url: `https://fmrl.test/${d.id}`, status: d.status ?? "live", format: d.format, size: d.size, rev: d.rev ?? 1,
    private: d.encrypted === true,
    owned: d.owner === caller,
    ...(d.sealed && (d.owner === caller || d.readers?.has(caller)) ? { sealed: d.sealed } : {}),
    ...(d.sealed && d.ring && d.owner !== caller && d.readers?.has(caller) ? { ring: d.ring } : {}),
    expires_at: pinned ? null : "2026-09-15T12:00:00Z",
    pinned,
    ...(pinned ? { cid: "bafytest" } : {}),
    ...(readerComments && (d.encrypted || d.format === "md") ? { comment_access: d.encrypted ? "editors" : d.commentAccess ?? "editors" } : {}),
  };
}

// isoAt is a deterministic timestamp for the nth revision (0-based), so tests never depend on wall clock time.
function isoAt(n: number): string {
  return new Date(Date.UTC(2026, 8, 8, 12, 0, 0) + n * 60000).toISOString();
}

function sha256hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

// detectFormat mirrors the server's format detection: an explicit format wins, an encrypted page is always html, otherwise a leading "<" means html.
function detectFormat(content: string, encrypted: boolean, explicit?: string): string {
  if (explicit) return explicit;
  if (encrypted) return "html";
  return content.trimStart().startsWith("<") ? "html" : "md";
}

function editorFor(api: FakeApi, key: string): FakeEditor {
  const name = api.labels.get(key);
  return { kind: "key", key: api.prefixOf(key), ...(name ? { label: name } : {}) };
}

// watchCount is how many pages this key is currently watching, across every doc.
function watchCount(api: FakeApi, key: string): number {
  let n = 0;
  for (const d of api.docs.values()) if (d.watchers?.has(key)) n++;
  return n;
}

export async function startFakeApi({ oneLiveAttach = false } = {}): Promise<FakeApi> {
  const attachExpiry = new Map<string, number>();
  const courtesy = (key: string): string | undefined => {
    const prefix = api.prefixOf(key);
    if (api.linked.has(key) || (oneLiveAttach && (attachExpiry.get(prefix) ?? 0) > Date.now())) return undefined;
    attachExpiry.set(prefix, Date.now() + 3600000);
    return `${api.baseUrl}/c/${randomBytes(16).toString("base64url")}`;
  };
  /** prefixes maps a rotated secret to its record's prefix; a minted key's prefix is its own first 9 characters. */
  const prefixes = new Map<string, string>();
  const api: FakeApi = {
    baseUrl: "",
    keys: new Set(),
    docs: new Map(),
    requests: [],
    privacyChanges: [],
    publishes: new Map(),
    accountVaults: new Map(),
    ringClaims: new Map(),
    ringBatches: [],
    ringBoxes: new Map(),
    linked: new Set(),
    labels: new Map(),
    machines: new Map(),
    quota: 25,
    mintLimit: 5,
    watchLimit: 200,
    revoked: new Set(),
    rotatedAt: new Map(),
    lends: new Map(),
    lentRings: new Map(),
    lendAnswer: (key, status) => {
      const l = api.lends.get(key);
      if (l) l.status = status;
      else api.lends.set(key, { status, url: "", expires_at: "" });
    },
    handoff: () => "",
    prefixOf: (key) => prefixes.get(key) ?? key.slice(0, 9),
    folders: [],
    filed: new Map(),
    foldersOff: new Set(),
    suggestions: new Map(),
    pageSize: 50,
    noKeeper: new Set(),
    keepsOff: new Set(),
    keepsAuto: new Set(),
    keepAsks: new Map(),
    keepsLeft: 21,
    close: async () => {},
  };
  /** folderName is the server's cleanFolder and name check: whitespace runs as one space, 1 to 32 characters, or "". */
  const folderName = (raw: unknown): string | undefined => {
    if (typeof raw !== "string") return undefined;
    const n = raw.split(/\s+/).filter(Boolean).join(" ");
    return [...n].length <= 32 ? n : undefined;
  };
  /** folderGate is who may see and file into the person's folders, as the server's folderAgent decides: undefined when key may. */
  const folderGate = (key: string): { status: number; code: string; message: string } | undefined => {
    if (!api.linked.has(key)) return { status: 409, code: "not_attached", message: "This key's agent isn't attached to a person, so it has no folders to see or file into." };
    if (api.foldersOff.has(key)) return { status: 403, code: "folders_off", message: "Your person turned off folder access for this agent in their fmrl account." };
    return undefined;
  };
  const listedBy = (key: string, id: string) => {
    const d = api.docs.get(id);
    return !!d && !d.removed && (d.owner === key || d.readers?.has(key) === true);
  };
  /** fileInto files id into name ("" for none) for key: the refusal, or the folder and whether it was made. */
  const fileInto = (key: string, id: string, name: string): { status: number; code: string; message: string } | { folder: string; created: boolean } => {
    const gate = folderGate(key);
    if (gate) return gate;
    if (api.folderRefusal) return api.folderRefusal;
    if (!api.docs.get(id) || api.docs.get(id)!.removed) return { status: 404, code: "not_found", message: "No page with that id." };
    if (!listedBy(key, id)) return { status: 403, code: "not_listed", message: "You can file only a page your person's list holds." };
    if (name === "") { api.filed.delete(id); return { folder: "", created: false }; }
    const have = api.folders.find((f) => f.name.toLowerCase() === name.toLowerCase());
    if (!have) api.folders.push({ name, color: "gray", pinned: false });
    api.filed.set(id, have?.name ?? name);
    return { folder: have?.name ?? name, created: !have };
  };
  let minted = 0;
  let rotations = 0;
  /** handoffs maps a normalized key code to the key it carries. */
  const handoffs = new Map<string, string>();
  /** rotate replaces key's secret, carrying everything the server keys on the key id: pages, name, quota, links and watches. */
  const rotate = (key: string): string => {
    // As apikey.Service.Rotate: the secret is minted afresh, and only the record keeps the prefix.
    const fresh = newKey();
    prefixes.set(fresh, api.prefixOf(key));
    api.keys.delete(key);
    api.keys.add(fresh);
    for (const m of [api.labels, api.publishes, api.accountVaults] as Map<string, unknown>[]) {
      if (m.has(key)) { m.set(fresh, m.get(key)); m.delete(key); }
    }
    if (api.linked.delete(key)) api.linked.add(fresh);
    for (const d of api.docs.values()) {
      if (d.owner === key) d.owner = fresh;
      if (d.watchers?.has(key)) { d.watchers.set(fresh, d.watchers.get(key)!); d.watchers.delete(key); }
    }
    api.rotatedAt.set(api.prefixOf(key), isoAt(1000 + rotations++));
    return fresh;
  };
  api.handoff = (key) => {
    const code = newCode();
    handoffs.set(code, rotate(key));
    return code.match(/.{1,4}/g)!.join("-");
  };
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const method = req.method ?? "GET";
    const raw = await readBody(req);
    let body: unknown;
    try { body = raw ? JSON.parse(raw) : undefined; } catch { body = "<unparseable>"; }
    const manageTokenHeader = req.headers["fmrl-manage-token"];
    const manageTokenSent = typeof manageTokenHeader === "string" ? manageTokenHeader : Array.isArray(manageTokenHeader) ? manageTokenHeader[0] : undefined;
    api.requests.push({ method, path: url.pathname, auth: req.headers.authorization, body, manageToken: manageTokenSent });
    const auth = (): string | undefined => {
      const h = req.headers.authorization ?? "";
      const key = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
      return api.keys.has(key) && !api.revoked.has(key) ? key : undefined;
    };
    const unauthorized = () => {
      res.setHeader("WWW-Authenticate", 'Bearer realm="fmrl"');
      const h = req.headers.authorization ?? "";
      if (api.revoked.has(h.startsWith("Bearer ") ? h.slice(7).trim() : "")) return fail(res, 401, "key_revoked", "This key was revoked. Make a new one, or ask its owner.");
      fail(res, 401, "invalid_key", "Send a valid key as Authorization: Bearer fmrl_…; mint one with POST /api/v1/keys.");
    };

    if (method === "POST" && url.pathname === "/api/v1/keys") {
      if (minted >= api.mintLimit) { res.setHeader("Retry-After", "3600"); return fail(res, 429, "rate_limited", "That's a lot of keys from one network. Try again later."); }
      minted++;
      const key = newKey();
      api.keys.add(key);
      const mb = (body ?? {}) as { label?: unknown };
      api.labels.set(key, typeof mb.label === "string" ? mb.label.trim() : "");
      return json(res, 201, { key, prefix: key.slice(0, 9), created_at: "2026-09-08T12:00:00Z", quota: { publishes: api.quota, period: "month" } });
    }
    if (method === "POST" && url.pathname === "/api/v1/publish") {
      const key = auth();
      if (!key) return unauthorized();
      if (raw.length > 3 * 2097152) return fail(res, 413, "too_large", "That's bigger than the 2 MiB limit.");
      const b = (body ?? {}) as { format?: string; content?: string; title?: string; encrypted?: boolean; sealed?: unknown; comment_access?: unknown; folder?: unknown };
      if (b.folder !== undefined && !api.foldersOn) return fail(res, 400, "bad_request", "folder isn't available on this server; leave it out.");
      const pubFolder = b.folder === undefined ? undefined : folderName(b.folder);
      if (b.folder !== undefined && pubFolder === undefined) return fail(res, 400, "bad_request", "folder must be a name of 1 to 32 characters.");
      if (b.format !== undefined && b.format !== "html" && b.format !== "md") return fail(res, 400, "bad_request", "format must be html or md, or left out to detect it.");
      if (b.encrypted === true && b.format === "md") return fail(res, 400, "bad_request", "An encrypted page is HTML.");
      if (b.encrypted === true && !String(b.content).startsWith("MARKYENC")) return fail(res, 422, "rejected", "That isn't a valid encrypted page: content must be a MARKYENC v2 envelope.");
      if (b.sealed !== undefined && (b.encrypted !== true || !validSealed(b.sealed))) return fail(res, 400, "bad_request", "sealed must be an unpadded base64url record of at most 1 KiB, and only on an encrypted page.");
      if (!b.content || b.content.trim() === "") return fail(res, 400, "bad_request", "content is required.");
      if (b.comment_access !== undefined) {
        if (!api.readerComments) return fail(res, 400, "bad_request", "comment_access isn't taken here: readers can't comment on this server.");
        if (b.comment_access !== "editors" && b.comment_access !== "viewers") return fail(res, 400, "bad_request", "comment_access must be editors or viewers.");
        if (b.comment_access === "viewers" && (b.encrypted === true || detectFormat(b.content, false, b.format) !== "md")) return fail(res, 400, "bad_request", "Readers can comment only on a public Markdown page.");
      }
      const used = api.publishes.get(key) ?? 0;
      if (used >= api.quota) return fail(res, 402, "quota_exhausted", "This key has used its free publishes for the month; it resets at 2026-10-01T00:00:00Z.", { resets_at: "2026-10-01T00:00:00Z" });
      if (Buffer.byteLength(b.content) > 2097152) return fail(res, 413, "too_large", "That's bigger than the 2 MiB limit.");
      if (b.content.includes("PHISH")) return fail(res, 422, "rejected", "That can't be shared: it looks like phishing: a well-known brand next to a sign-in prompt.");
      const id = newId();
      const format = detectFormat(b.content, b.encrypted === true, b.format);
      const size = Buffer.byteLength(b.content);
      const initialRevision: FakeRevision = {
        rev: 1, at: isoAt(0), size, sha256: sha256hex(b.content), title: b.title ?? "", source: "api", format, content: b.content,
        editor: editorFor(api, key),
      };
      // A real manage token is 22 base64url characters; parsePageRef drops any other shape.
      const manageToken = `tok${id}manage0`;
      api.docs.set(id, {
        id, owner: key, format, size, title: b.title, encrypted: b.encrypted === true, sealed: typeof b.sealed === "string" ? b.sealed : undefined,
        rev: 1, revisions: [initialRevision], manageToken,
        ...(b.comment_access === "viewers" ? { commentAccess: "viewers" as const } : {}),
      });
      api.publishes.set(key, used + 1);
      // Auto-watch the owner at the revision they just created. Silently
      // skipped over the cap: a publish must never fail because of watch
      // bookkeeping.
      if (watchCount(api, key) < api.watchLimit) {
        api.docs.get(id)!.watchers = new Map([[key, 1]]);
      }
      let filing: Record<string, unknown> = {};
      if (pubFolder) {
        const r = fileInto(key, id, pubFolder);
        filing = "folder" in r ? { folder: r.folder, ...(r.created ? { folder_created: true } : {}) } : { folder_refused: r.message };
      }
      return json(res, 201, { id, url: `https://fmrl.test/${id}`, raw_url: `https://fmrl.test/${id}/raw`, manage_url: `https://fmrl.test/c/${manageToken}`, expires_at: "2026-09-15T12:00:00Z", status: "live", recovery: "usable", attach_url: oneLiveAttach ? courtesy(key) : api.linked.has(key) ? undefined : `${api.baseUrl}/attach/code${id}`, ...filing });
    }
    const revisionsMatch = url.pathname.match(/^\/api\/v1\/docs\/([^/]+)\/revisions$/);
    if (method === "GET" && revisionsMatch) {
      const key = auth();
      if (!key) return unauthorized();
      const d = api.docs.get(revisionsMatch[1]);
      if (!d || d.removed) return fail(res, 404, "not_found", d ? "That page was removed." : "No page with that id.");
      const revisions = (d.revisions ?? []).map(({ rev, at, size, sha256, title, source, editor }) => ({ rev, at, size, sha256, title, source, editor }));
      const resp: Record<string, unknown> = { rev: d.rev ?? 1, revisions };
      if (d.title === "PINNED") resp.pinned_rev = 1;
      return json(res, 200, resp);
    }
    const revisionMatch = url.pathname.match(/^\/api\/v1\/docs\/([^/]+)\/revisions\/(\d+)$/);
    if (method === "GET" && revisionMatch) {
      const key = auth();
      if (!key) return unauthorized();
      const d = api.docs.get(revisionMatch[1]);
      if (!d || d.removed) return fail(res, 404, "not_found", d ? "That page was removed." : "No page with that id.");
      const n = parseInt(revisionMatch[2], 10);
      const rev = (d.revisions ?? []).find((r) => r.rev === n);
      if (!rev) return fail(res, 404, "not_found", "No such revision of that page.");
      // Seen-on-read: reading a revision of a page this key watches counts
      // as having seen up through it, the same way the server clears an
      // inbox entry without a separate POST /inbox/seen.
      const seenRev = d.watchers?.get(key);
      if (seenRev !== undefined && n > seenRev) d.watchers!.set(key, n);
      return json(res, 200, rev);
    }
    const watchMatch = url.pathname.match(/^\/api\/v1\/docs\/([^/]+)\/watch$/);
    if (watchMatch && (method === "PUT" || method === "DELETE")) {
      const key = auth();
      if (!key) return unauthorized();
      const d = api.docs.get(watchMatch[1]);
      if (method === "PUT") {
        if (!d || d.removed) return fail(res, 404, "not_found", d ? "That page was removed." : "No page with that id.");
        const alreadyWatching = d.watchers?.has(key) ?? false;
        if (!alreadyWatching && watchCount(api, key) >= api.watchLimit) {
          return fail(res, 409, "watch_limit", "That key is already watching 200 pages; unwatch one first.");
        }
        const wb = (body ?? {}) as { seen_rev?: unknown };
        const currentRev = d.rev ?? 1;
        // Idempotent: an explicit seen_rev always wins; otherwise a fresh
        // watch starts caught up at the current rev, and re-watching an
        // already-watched page leaves its seen_rev exactly where it was.
        const seenRev = typeof wb.seen_rev === "number" ? wb.seen_rev : (d.watchers?.get(key) ?? currentRev);
        d.watchers = d.watchers ?? new Map();
        d.watchers.set(key, seenRev);
        return json(res, 200, { id: d.id, url: `https://fmrl.test/${d.id}`, private: d.encrypted === true, rev: currentRev, seen_rev: seenRev });
      }
      // DELETE
      if (!d || !d.watchers?.has(key)) return fail(res, 404, "not_watching", "You aren't watching that page.");
      d.watchers.delete(key);
      res.statusCode = 204; res.setHeader("Cache-Control", "private, no-store, no-transform"); return res.end();
    }
    if (method === "GET" && url.pathname === "/api/v1/docs") {
      const key = auth();
      if (!key) return unauthorized();
      const all = [...api.docs.values()].filter((d) => (d.owner === key || d.readers?.has(key)) && !d.removed).reverse();
      if (!api.foldersOn) return json(res, 200, { docs: all.slice(0, 50).map((d) => docRow(d, key, api.readerComments)) });
      // The paged list: cursor is where the page before stopped, and each row names its folder for a key that may see them.
      const cursor = url.searchParams.get("cursor");
      const from = cursor === null ? 0 : Number(Buffer.from(cursor, "base64url").toString().replace(/^at:/, ""));
      if (!Number.isInteger(from) || from < 0 || (cursor !== null && !Buffer.from(cursor, "base64url").toString().startsWith("at:"))) return fail(res, 400, "bad_request", "cursor must be the next_cursor an earlier list answered; leave it out to start from the newest.");
      const slice = all.slice(from, from + api.pageSize);
      const named = folderGate(key) === undefined;
      const docs = slice.map((d) => ({ ...docRow(d, key, api.readerComments), ...(named && api.filed.has(d.id) ? { folder: api.filed.get(d.id) } : {}) }));
      const more = from + api.pageSize < all.length;
      return json(res, 200, { docs, ...(more ? { next_cursor: Buffer.from(`at:${from + api.pageSize}`).toString("base64url"), partial: true } : {}) });
    }
    const folderMatch = url.pathname.match(/^\/api\/v1\/docs\/([^/]+)\/folder$/);
    if (folderMatch || url.pathname === "/api/v1/folders" || url.pathname === "/api/v1/folders/suggestion") {
      const key = auth();
      if (!key) return unauthorized();
      if (!api.foldersOn) return fail(res, 404, "not_found", "Folders aren't available on this server.");
      const refuse = (r: { status: number; code: string; message: string }) => fail(res, r.status, r.code, r.message);
      if (folderMatch && method === "PUT") {
        const fb = (body ?? {}) as { folder?: unknown };
        const name = folderName(fb.folder);
        if (name === undefined || Object.keys(fb).length !== 1) return fail(res, 400, "bad_request", "folder must be a name of 1 to 32 characters, or \"\".");
        const r = fileInto(key, folderMatch[1], name);
        if (!("folder" in r)) return refuse(r);
        return json(res, 200, { id: folderMatch[1], url: `https://fmrl.test/${folderMatch[1]}`, folder: r.folder, created: r.created });
      }
      if (url.pathname === "/api/v1/folders" && method === "GET") {
        const gate = folderGate(key);
        if (gate) return refuse(gate);
        const count = (n: string) => [...api.filed.values()].filter((f) => f === n).length;
        const ordered = [...api.folders].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name));
        return json(res, 200, { folders: ordered.map((f) => ({ ...f, pages: count(f.name) })) });
      }
      if (url.pathname === "/api/v1/folders/suggestion" && method === "PUT") {
        const gate = folderGate(key);
        if (gate) return refuse(gate);
        if (api.folderRefusal) return refuse(api.folderRefusal);
        const sb = (body ?? {}) as { folders?: Array<{ name?: unknown; pages?: unknown }> };
        if (!Array.isArray(sb.folders) || sb.folders.length === 0 || Object.keys(sb).length !== 1) return fail(res, 400, "bad_request", "Send {\"folders\": [{\"name\": …, \"pages\": […]}]}.");
        const seen = new Set<string>();
        const saved: Array<{ name: string; pages: string[] }> = [];
        for (const f of sb.folders) {
          const name = folderName(f.name);
          if (!name || !Array.isArray(f.pages) || f.pages.length === 0 || Object.keys(f).length !== 2) return fail(res, 400, "bad_request", "Each folder has a name of 1 to 32 characters and at least one page.");
          for (const id of f.pages) {
            if (typeof id !== "string" || !/^[0-9abcdefghjkmnpqrstvwxyz]{12}$/.test(id) || seen.has(id)) return fail(res, 400, "bad_request", "A page id is malformed or named twice.");
            if (!listedBy(key, id)) return fail(res, 403, "not_listed", `Your person's list doesn't hold the page ${id}.`);
            seen.add(id);
          }
          saved.push({ name, pages: f.pages as string[] });
        }
        api.suggestions.set(key, saved);
        return json(res, 200, {
          folders: saved.map((f) => ({ name: f.name, pages: f.pages.length, new: !api.folders.some((h) => h.name.toLowerCase() === f.name.toLowerCase()) })),
          pages: seen.size, expires_at: "2026-09-15T12:00:00Z",
        });
      }
      return fail(res, 405, "method_not_allowed", "That method isn't allowed here.");
    }
    const keepMatch = url.pathname.match(/^\/api\/v1\/docs\/([^/]+)\/keep$/);
    if (keepMatch && method === "POST") {
      const key = auth();
      if (!key) return unauthorized();
      // As the server's keyKeep, cheapest check first: the switch, the attachment, the person's Keeper, the page, the edit right, then the request.
      if (!api.keepsOn) return fail(res, 404, "not_found", "Keeping isn't available on this server.");
      if (!api.linked.has(key)) return fail(res, 409, "not_attached", "This key's agent isn't attached to a person, so it has no Keeper keeps to use.");
      if (api.keepsOff.has(key)) return fail(res, 403, "keeps_off", "Your person turned off keeping for this agent in their fmrl account.");
      if (api.noKeeper.has(key)) return fail(res, 409, "no_keeper", "Your person doesn't have fmrl Keeper.");
      const id = keepMatch[1];
      const d = api.docs.get(id);
      if (!d || d.removed) return fail(res, 404, "not_found", "No page with that id.");
      if (d.owner !== key && !d.managers?.has(key) && !d.readers?.has(key)) return fail(res, 403, "forbidden", "You can keep only a page you may edit as your person.");
      if (api.keepRefusal) return fail(res, api.keepRefusal.status, api.keepRefusal.code, api.keepRefusal.message);
      if (d.title === "PINNED") return fail(res, 409, "not_keepable", "This page can't be kept right now.");
      if (api.keepsAuto.has(key) && api.keepsLeft > 0) {
        api.keepsLeft--;
        return json(res, 200, {
          id, url: `https://fmrl.test/${id}`, status: "kept", keeps_left: api.keepsLeft, undo_until: "2026-09-09T12:00:00Z",
          note: "Kept: the page won't expire.",
        });
      }
      const waiting = api.keepAsks.has(id);
      if (!waiting) api.keepAsks.set(id, key);
      return json(res, 202, {
        id, url: `https://fmrl.test/${id}`, status: "requested", keeps_left: api.keepsLeft, request_expires_at: "2026-09-15T12:00:00Z",
        note: waiting ? "Not kept yet: this page's keep request was already waiting." : "Not kept yet: the keep waits for your person to approve it.",
      });
    }
    const m = url.pathname.match(/^\/api\/v1\/docs\/([^/]+)$/);
    if (m && (method === "GET" || method === "DELETE")) {
      const key = auth();
      if (!key) return unauthorized();
      const d = api.docs.get(m[1]);
      if (method === "GET") {
        if (!d || d.removed) return fail(res, 404, "not_found", d ? "That page was removed." : "No page with that id.");
        return json(res, 200, docRow(d, key, api.readerComments));
      }
      if (!d || d.owner !== key) return fail(res, 404, "not_found", "No page with that id.");
      if (d.removed) return fail(res, 404, "not_found", "That page was already removed.");
      d.removed = true;
      res.statusCode = 204; res.setHeader("Cache-Control", "private, no-store, no-transform"); return res.end();
    }
    if (m && method === "PUT") {
      const key = auth();
      if (!key) return unauthorized();
      const d = api.docs.get(m[1]);
      // Owner key, or a matching Fmrl-Manage-Token: anything else gets the
      // same unknown-id 404 a foreign key gets on GET/DELETE, so a probe
      // can't tell "wrong token" from "not yours" from "doesn't exist".
      const owns = !!d && (d.owner === key || d.managers?.has(key) || (manageTokenSent !== undefined && manageTokenSent === d.manageToken));
      if (!d || !owns) return fail(res, 404, "not_found", "No page with that id.");
      if (d.removed) return fail(res, 404, "not_found", "That page was already removed.");
      const ub = (body ?? {}) as { format?: string; content?: string; title?: string; encrypted?: unknown; base_rev?: unknown; change_privacy?: unknown; sealed?: unknown };
      if (ub.format !== undefined && ub.format !== "html" && ub.format !== "md") return fail(res, 400, "bad_request", "format must be html or md, or left out to detect it.");
      let wasEncrypted = d.encrypted === true;
      // The owner's change of privacy: owner only, never on a kept page, and only to the other privacy.
      const changing = ub.change_privacy === true;
      if (changing) {
        if (d.owner !== key) return fail(res, 403, "forbidden", "Only the page's owner can change who can read it.");
        if (d.title === "PINNED") return fail(res, 409, "kept", "A kept page can't change who can read it: it has a lasting copy. Publish a new page instead.");
        if (Boolean(ub.encrypted) === wasEncrypted) return fail(res, 400, "bad_request", "The page already has that privacy.");
        if (ub.sealed !== undefined && (ub.encrypted !== true || !validSealed(ub.sealed))) return fail(res, 400, "bad_request", "sealed must be an unpadded base64url record of at most 1 KiB, and only on an encrypted page.");
        api.privacyChanges.push({ id: d.id, to: ub.encrypted === true ? "private" : "public" });
      } else if (ub.encrypted !== undefined && Boolean(ub.encrypted) !== wasEncrypted) {
        return fail(res, 400, "bad_request", "An edit keeps the page's privacy: send encrypted the way the page is now, or, as its owner, send change_privacy true to change it.");
      }
      if (changing) wasEncrypted = ub.encrypted === true;
      if (wasEncrypted && ub.format === "md") return fail(res, 400, "bad_request", "An encrypted page is HTML.");
      if (!ub.content || String(ub.content).trim() === "") return fail(res, 400, "bad_request", "content is required.");
      if (wasEncrypted && !String(ub.content).startsWith("MARKYENC")) return fail(res, 422, "rejected", "That isn't a valid encrypted page: content must be a MARKYENC v2 envelope.");
      const currentRev = d.rev ?? 1;
      if (ub.base_rev !== undefined && ub.base_rev !== currentRev) {
        return fail(res, 409, "conflict", "Someone edited this page already; re-read it and try again.", { rev: currentRev });
      }
      const format = detectFormat(ub.content, wasEncrypted, ub.format);
      const title = ub.title !== undefined ? String(ub.title) : (d.title ?? "");
      const nextRev = currentRev + 1;
      const size = Buffer.byteLength(ub.content);
      const revision: FakeRevision = {
        rev: nextRev, at: isoAt(nextRev - 1), size, sha256: sha256hex(ub.content), title, source: "api", format, content: ub.content,
        editor: editorFor(api, key),
      };
      if (d.owner !== key && manageTokenSent === d.manageToken && manageTokenSent !== undefined) {
        (d.managers ??= new Set()).add(key);
        delete d.manageToken;
      }
      d.revisions = d.revisions ?? [];
      d.revisions.push(revision);
      d.rev = nextRev;
      if (changing) {
        // The other privacy's versions are deleted, as the server does: only the new revision stays.
        d.encrypted = wasEncrypted;
        d.sealed = wasEncrypted && typeof ub.sealed === "string" ? ub.sealed : undefined;
        d.revisions = [revision];
      }
      d.format = format;
      d.size = size;
      if (ub.title !== undefined) d.title = ub.title;
      // An edit watches the page for the editing key at the revision it just
      // made, as the server does: a watch already there advances, a new one
      // is added unless the key is at its cap, and the edit stands either way.
      const watching = (d.watchers?.has(key) ?? false) || watchCount(api, key) < api.watchLimit;
      if (watching) (d.watchers = d.watchers ?? new Map()).set(key, nextRev);
      const pinned = d.title === "PINNED";
      return json(res, 200, { id: d.id, url: `https://fmrl.test/${d.id}`, rev: d.rev, expires_at: pinned ? null : "2026-09-15T12:00:00Z", status: d.status ?? "live", watching });
    }
    if (method === "PUT" && url.pathname === "/api/v1/me/rings") {
      const key = auth();
      if (!key) return unauthorized();
      if (!api.accountVaults.has(key)) return api.linked.has(key) ?
        fail(res, 409, "no_vault", "") : fail(res, 403, "not_claimed", "");
      if (api.ringStatus !== undefined) return fail(res, api.ringStatus, api.ringCode ?? ({ 403: "not_claimed", 409: "vault_changed", 404: "not_found" }[api.ringStatus] ?? `ring_${api.ringStatus}`), "");
      const fingerprint = body && typeof body === "object" && !Array.isArray(body) ?
        (body as { fingerprint?: unknown }).fingerprint : undefined;
      if (fingerprint !== undefined && !isVaultFingerprint(fingerprint)) return fail(res, 400, "bad_request", "");
      if (fingerprint !== undefined && fingerprint !== api.accountVaults.get(key)?.fingerprint) return fail(res, 409, "vault_changed", "");
      const boxes = body && typeof body === "object" && !Array.isArray(body) ?
        (body as { boxes?: unknown }).boxes : undefined;
      if (!Array.isArray(boxes) || boxes.length > 50) return fail(res, 400, "bad_request", "");
      const seen = new Set<string>();
      for (const row of boxes) {
        if (!row || typeof row !== "object" || Array.isArray(row) ||
            typeof row.prefix !== "string" || row.prefix.length !== 9 || !/^fmrl_[A-Za-z0-9]{4}$/.test(row.prefix) ||
            typeof row.box !== "string" || row.box.length !== 167 || !/^[A-Za-z0-9_-]+$/.test(row.box)) {
          return fail(res, 400, "bad_request", "");
        }
        const rawBox = Buffer.from(row.box, "base64url");
        if (rawBox.length !== 125 || rawBox[0] !== 4 || rawBox.toString("base64url") !== row.box || seen.has(row.prefix)) {
          return fail(res, 400, "bad_request", "");
        }
        const owned = api.ringClaims.get(key) ?? new Set([api.prefixOf(key)]);
        if (!owned.has(row.prefix)) return fail(res, 400, "ring_ownership", "");
        seen.add(row.prefix);
      }
      // Validation is atomic; a refused batch never changes last-writer rows.
      api.ringBatches.push(boxes);
      for (const { prefix, box } of boxes) api.ringBoxes.set(prefix, box);
      return json(res, 200, { stored: boxes.length });
    }
    // Lending: a ten-minute link the person opens to lend this agent their rings, its state, and the rings lent.
    if (url.pathname === "/api/v1/me/lend" || url.pathname === "/api/v1/me/lent") {
      const key = auth();
      if (!key) return unauthorized();
      if (api.noLend) return fail(res, 404, "not_found", "");
      // As fmrl.site does, the reads answer an agent attached to no one plainly; only minting a link refuses it.
      if (method === "GET" && url.pathname === "/api/v1/me/lent") return json(res, 200, { rings: api.lentRings.get(key) ?? [] });
      if (method === "GET") {
        const l = api.lends.get(key);
        return json(res, 200, { status: l?.status ?? "none", lent: (api.lentRings.get(key) ?? []).length > 0 });
      }
      if (method === "POST" && url.pathname === "/api/v1/me/lend") {
        if (!api.linked.has(key)) return fail(res, 403, "not_claimed", "This agent isn't attached to anyone.");
        if (api.lendRefusal) return fail(res, api.lendRefusal.status, api.lendRefusal.code, api.lendRefusal.message ?? "");
        if (!api.accountVaults.get(key)) return fail(res, 409, "no_vault", "Your person needs to turn on private pages in their fmrl account first.");
        if (!api.ringBoxes.has(api.prefixOf(key))) return fail(res, 409, "ring_missing", "Upload this key's ring first.");
        const n = (api.requests.filter((q) => q.method === "POST" && q.path === "/api/v1/me/lend").length);
        const link = { status: "pending" as const, url: `https://fmrl.test/lend/l${n}${api.prefixOf(key).slice(5)}`, expires_at: new Date(Date.now() + 600000).toISOString() };
        api.lends.set(key, link);
        return json(res, 201, { url: link.url, expires_at: link.expires_at });
      }
    }
    // The attach command: a ten-minute link naming the machine and its code, attached or not.
    if (method === "POST" && url.pathname === "/api/v1/me/attach") {
      const key = auth();
      if (!key) return unauthorized();
      const machine = body && typeof body === "object" && !Array.isArray(body) ? (body as { machine?: unknown }).machine : undefined;
      if (machine !== undefined && typeof machine !== "string") return fail(res, 400, "bad_request", "");
      const cleaned = typeof machine === "string" ? machine.trim().replace(/\s+/g, " ").slice(0, 40) : "";
      return json(res, 201, { url: `${api.baseUrl}/c/attachcmd${api.prefixOf(key).slice(5)}`, expires_at: new Date(Date.now() + 600000).toISOString(), code: "K7Q-4MZ", ...(cleaned ? { machine: cleaned } : {}) });
    }
    // Naming an attached agent's machine: cleaned as the attach link's, refused while unattached.
    if (method === "PUT" && url.pathname === "/api/v1/me/machine") {
      const key = auth();
      if (!key) return unauthorized();
      if (api.machineStatus) return fail(res, api.machineStatus, api.machineStatus === 404 ? "not_found" : "rate_limited", "");
      const machine = body && typeof body === "object" && !Array.isArray(body) ? (body as { machine?: unknown }).machine : undefined;
      const cleaned = typeof machine === "string" ? machine.trim().replace(/\s+/g, " ").slice(0, 40) : "";
      if (!cleaned) return fail(res, 400, "bad_request", "");
      if (!api.linked.has(key)) return fail(res, 409, "not_attached", "");
      api.machines.set(key, cleaned);
      return json(res, 200, { machine: cleaned });
    }
    if (method === "GET" && url.pathname === "/api/v1/me") {
      if (req.headers["x-fake-hang"] === "1") return; // never respond; test exercises client-side timeout
      const key = auth();
      if (!key) return unauthorized();
      const rotatedAt = api.rotatedAt.get(api.prefixOf(key));
      return json(res, 200, { prefix: api.prefixOf(key), created_at: "2026-09-08T12:00:00Z", label: api.labels.get(key) ?? "", quota: { publishes: { used: api.publishes.get(key) ?? 0, limit: api.quota, resets_at: "2026-10-01T00:00:00Z" } }, attached_at: api.linked.has(key) ? "2026-09-16T12:00:00Z" : null, ...(api.machines.has(key) ? { machine: api.machines.get(key) } : {}), ...(rotatedAt ? { rotated_at: rotatedAt } : {}), ...(api.accountVaults.has(key) ? { account_vault: api.accountVaults.get(key) } : {}), attach_url: oneLiveAttach ? courtesy(key) : `${api.baseUrl}/attach/fresh` });
    }
    if (method === "POST" && url.pathname === "/api/v1/me/rotate") {
      const key = auth();
      if (!key) return unauthorized();
      const fresh = rotate(key);
      return json(res, 200, { key: fresh, prefix: api.prefixOf(fresh), rotated_at: api.rotatedAt.get(api.prefixOf(fresh)) });
    }
    if (method === "DELETE" && url.pathname === "/api/v1/me") {
      const key = auth();
      if (!key) return unauthorized();
      api.revoked.add(key);
      res.statusCode = 204;
      return res.end();
    }
    if (method === "POST" && url.pathname === "/api/v1/keys/redeem") {
      const rb = (body ?? {}) as { code?: unknown };
      if (typeof rb.code !== "string" || raw.length > 1024) return fail(res, 400, "bad_request", "The body must be a JSON object: {\"code\": \"…\"}.");
      const code = rb.code.replace(/[-\s]/g, "").toUpperCase();
      const key = handoffs.get(code);
      handoffs.delete(code);
      // keylife.Redeem: a code whose secret is no longer the key's current one (rotated again, or revoked) is spent too.
      if (!key || !api.keys.has(key) || api.revoked.has(key)) return fail(res, 404, "handoff_spent", "That key code has expired or was already used. Rotate again from your keys page.");
      return json(res, 200, { key, prefix: api.prefixOf(key) });
    }
    if (method === "PATCH" && url.pathname === "/api/v1/me") {
      const key = auth();
      if (!key) return unauthorized();
      const pb = (body ?? {}) as { label?: unknown };
      if (typeof pb.label !== "string") return fail(res, 400, "bad_request", "The body must be a JSON object: {\"label\": \"…\"}.");
      const label = pb.label.trim();
      if ([...label].length > 64) return fail(res, 400, "bad_request", "label must be 64 characters or fewer.");
      api.labels.set(key, label);
      return json(res, 200, { prefix: api.prefixOf(key), created_at: "2026-09-08T12:00:00Z", label, quota: { publishes: { used: api.publishes.get(key) ?? 0, limit: api.quota, resets_at: "2026-10-01T00:00:00Z" } }, attached_at: api.linked.has(key) ? "2026-09-16T12:00:00Z" : null });
    }
    const accessMatch = url.pathname.match(/^\/api\/v1\/docs\/([^/]+)\/comment-access$/);
    if (accessMatch && method === "POST") {
      if (!api.readerComments) return fail(res, 404, "not_found", "No such API route.");
      const key = auth();
      if (!key) return unauthorized();
      const d = api.docs.get(accessMatch[1]);
      if (!d || d.removed) return fail(res, 404, "not_found", "No page with that id.");
      // May edit: the owner, a manager, or an agent its person is attached to.
      if (d.owner !== key && !d.managers?.has(key) && !d.readers?.has(key)) return fail(res, 403, "forbidden", "This key may not edit that page.");
      const who = (body as { comment_access?: unknown } | undefined)?.comment_access;
      if (who !== "editors" && who !== "viewers") return fail(res, 400, "bad_request", "The body must be {\"comment_access\": \"editors\"} or {\"comment_access\": \"viewers\"}.");
      if (who === "viewers" && d.encrypted) return fail(res, 409, "private", "A private page's comments stay with its editors.");
      d.commentAccess = who;
      return json(res, 200, { id: d.id, url: `https://fmrl.test/${d.id}`, comment_access: who });
    }
    const notesMatch = url.pathname.match(/^\/api\/v1\/docs\/([^/]+)\/notes(?:\/([^/]+)\/resolve)?$/);
    if (notesMatch && (method === "GET" || method === "POST")) {
      const key = auth();
      if (!key) return unauthorized();
      const d = api.docs.get(notesMatch[1]);
      if (!d || d.removed) return fail(res, 404, "not_found", "No page with that id.");
      // A key that may not edit still comments where the page is open to readers' comments and its agent is attached to a person (public Markdown pages only), but never resolves.
      const openToReaders = api.readerComments === true && !d.encrypted && d.format === "md" && d.commentAccess === "viewers" && api.linked.has(key) && !notesMatch[2];
      if (d.owner !== key && !d.readers?.has(key) && !openToReaders) return fail(res, 403, "forbidden", "Only people and agents who may edit a page see its comments, and this key may not edit that page.");
      if (!d.encrypted && d.format !== "md") return fail(res, 422, "not_markdown", "Comments work on Markdown pages only, and this page is HTML.");
      d.notes = d.notes ?? [];
      const url_ = `https://fmrl.test/${d.id}`;
      const rev = d.rev ?? 1;
      const sealedNote = (x: unknown) => typeof x === "string" && /^s1\.[A-Za-z0-9_-]{40,}$/.test(x);
      if (method === "GET") {
        const all = url.searchParams.get("include_resolved") === "true";
        const view = (n: FakeNote) => {
          const p = d.encrypted ? {} : (JSON.parse(n.payload) as { anchor?: { quote: string }; body?: string });
          return { id: n.id, body: p.body ?? "", ...(d.encrypted ? { payload: n.payload } : {}), name: n.name, agent: n.agent, mine: n.author === key, quote: p.anchor?.quote ?? "", rev: n.rev, resolved: n.resolved, anchored: !!p.anchor };
        };
        const threads = d.notes.filter((n) => !n.thread && (all || !n.resolved)).map((n) => {
          const v = view(n);
          return {
            id: v.id, quote: v.quote, heading: "", status: d.encrypted ? "sealed" : v.anchored ? "on_text" : "page", rev: v.rev, body: v.body,
            ...(v.payload ? { payload: v.payload } : {}), name: v.name, agent: v.agent, mine: v.mine, resolved: v.resolved,
            replies: d.notes!.filter((r) => r.thread === n.id).map((r) => { const rv = view(r); return { id: rv.id, body: rv.body, ...(rv.payload ? { payload: rv.payload } : {}), name: rv.name, agent: rv.agent, mine: rv.mine }; }),
          };
        });
        return json(res, 200, { id: d.id, url: url_, rev, ...(d.encrypted ? { private: true } : {}), threads });
      }
      if (notesMatch[2]) {
        const t = d.notes.find((n) => n.id === notesMatch[2] && !n.thread);
        if (!t) return fail(res, 404, "no_thread", "No comment thread with that id on this page.");
        t.resolved = (body as { resolved?: boolean } | undefined)?.resolved !== false;
        return json(res, 200, { thread: t.id, url: url_, resolved: t.resolved });
      }
      const b = (body ?? {}) as { thread?: string; quote?: string; body?: string; payload?: string; base_rev?: number };
      const note: FakeNote = { id: newId(), payload: "", name: api.labels.get(key) || "an agent", agent: true, author: key, resolved: false, rev };
      if (b.thread) {
        if (!d.notes.some((n) => n.id === b.thread && !n.thread)) return fail(res, 404, "no_thread", "No comment thread with that id on this page.");
        note.thread = b.thread;
      }
      if (d.encrypted) {
        if (b.quote !== undefined || b.body !== undefined) return fail(res, 400, "bad_request", "On a private page a comment is sealed.");
        if (!sealedNote(b.payload)) return fail(res, 400, "bad_request", "payload is not a sealed comment.");
        if (!b.thread && !b.base_rev) return fail(res, 400, "bad_request", "base_rev is required on a private page.");
        note.payload = b.payload!;
      } else {
        if (b.payload !== undefined) return fail(res, 400, "bad_request", "payload is for a private page's sealed comment.");
        note.payload = JSON.stringify(b.thread ? { body: b.body } : { anchor: { quote: b.quote, prefix: "", suffix: "", start: 0 }, body: b.body });
      }
      if (b.base_rev && b.base_rev !== rev) return fail(res, 409, "conflict", "The page changed since base_rev.", { rev });
      d.notes.push(note);
      const watching = d.watchers?.has(key) || watchCount(api, key) < api.watchLimit;
      if (watching && !d.watchers?.has(key)) (d.watchers ??= new Map()).set(key, rev);
      return json(res, 201, b.thread ? { id: note.id, thread: b.thread, url: url_, watching } : { id: note.id, url: url_, quote: d.encrypted ? "" : b.quote, heading: "", rev, watching });
    }
    if (method === "GET" && url.pathname === "/api/v1/inbox") {
      const key = auth();
      if (!key) return unauthorized();
      if (api.inboxStatus) return fail(res, api.inboxStatus, "unavailable", "");
      const items: Record<string, unknown>[] = [];
      for (const d of api.docs.values()) {
        if (d.removed) continue;
        const seenRev = d.watchers?.get(key);
        if (seenRev === undefined) continue;
        const rev = d.rev ?? 1;
        const revisions = (d.revisions ?? [])
          .filter((r) => r.rev > seenRev && r.editor.key !== api.prefixOf(key))
          .map((r) => ({ rev: r.rev, at: r.at, editor: r.editor }));
        if (revisions.length === 0 && !d.newComments) continue;
        items.push({ id: d.id, url: `https://fmrl.test/${d.id}`, private: d.encrypted === true, status: d.status ?? "live", rev, seen_rev: seenRev, revisions,
          ...(d.newComments ? { new_comments: d.newComments, comments_at: "2026-09-08T12:00:00Z" } : {}) });
      }
      return json(res, 200, { items });
    }
    if (method === "POST" && url.pathname === "/api/v1/inbox/seen") {
      const key = auth();
      if (!key) return unauthorized();
      const sb = (body ?? {}) as { id?: unknown; rev?: unknown };
      const d = typeof sb.id === "string" ? api.docs.get(sb.id) : undefined;
      if (!d || d.watchers?.has(key) !== true) return fail(res, 404, "not_watching", "You aren't watching that page.");
      const currentRev = d.rev ?? 1;
      const seenRev = typeof sb.rev === "number" ? sb.rev : currentRev;
      d.watchers!.set(key, seenRev);
      return json(res, 200, { id: d.id, url: `https://fmrl.test/${d.id}`, private: d.encrypted === true, rev: currentRev, seen_rev: seenRev });
    }
    if (url.pathname.startsWith("/api/v1/")) return fail(res, 404, "not_found", "No such API route.");
    res.statusCode = 404; res.end("not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("no address");
  api.baseUrl = `http://127.0.0.1:${addr.port}`;
  api.close = () => {
    server.closeAllConnections();
    return new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  };
  return api;
}
