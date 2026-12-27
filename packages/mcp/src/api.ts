export interface MintResponse { key: string; prefix: string; created_at: string; quota: { publishes: number; period: string } }
/** sealed is the page's key and title under the key's ring (crypto.sealRecord); the server takes it on an encrypted page only. */
/** comment_access is who may comment, set as the page is created: sent only when the caller chose one, since a server where readers can't comment refuses it. */
/** folder is one of the attached person's folders to file the page in once it is published; sent only when the caller named one, since a server without folders refuses it. */
export interface PublishRequest { content: string; format?: "html" | "md"; title?: string; encrypted?: boolean; sealed?: string; comment_access?: CommentAccess; folder?: string }
/** CommentAccess is who may comment on a page: editors, only the people and agents who may edit it; or viewers, also anyone who reads it signed in to fmrl.site and any agent attached to a person. */
export type CommentAccess = "editors" | "viewers";
/** recovery is absent on legacy servers; absence never means usable.
 * attach_url is optional on a new publish while the agent is unattached; never present on an idempotent replay. */
/** folder, folder_created and folder_refused answer a publish that named a folder: where it was filed and whether that made the folder, or why it wasn't filed. The page is published either way. */
export interface PublishResponse { id: string; url: string; raw_url: string; manage_url: string; expires_at: string | null; status: string; recovery?: "usable" | "spent" | "revoked"; attach_url?: string; link_url?: string; folder?: string; folder_created?: boolean; folder_refused?: string }
/**
 * DocResponse is a page as GET /api/v1/docs/{id} and each GET /api/v1/docs row
 * describe it. rev and private come from servers with sealed records;
 * sealed is present only on a private page that has one, and
 * only to the key that owns the page. owned is true when the calling key is
 * the page's owner key (always, on a GET /api/v1/docs row).
 */
/** ring, beside sealed, names the ring the record opens under: this key's prefix, or the id of a ring its person lent it (GET /me/lent).
 * comment_access is present only where readers' comments are on, on a page that takes comments; a private page's is always editors. */
/** folder is on a list row of a key attached to a person: the folder the person filed the page in, when it is in one. */
export interface DocResponse { id: string; url: string; status: string; format: string; size: number; expires_at: string | null; pinned: boolean; cid?: string; rev?: number; private?: boolean; sealed?: string; owned?: boolean; ring?: string; comment_access?: CommentAccess; folder?: string }
/** CommentAccessResponse is POST /docs/{id}/comment-access. */
export interface CommentAccessResponse { id: string; url: string; comment_access: CommentAccess }
/** DocsResponse is GET /api/v1/docs: this key's pages (or, attached, its person's), newest first, 50 at a time, removed and expired left out. next_cursor, from a server with folders, is where the next 50 start. */
export interface DocsResponse { docs: DocResponse[]; next_cursor?: string; partial?: boolean }
/** Folder is one of the attached person's folders, as GET /api/v1/folders lists it. */
export interface Folder { name: string; color: string; pinned: boolean; pages: number }
/** FileResponse is PUT /api/v1/docs/{id}/folder: the folder the page is in now ("" for none) and whether filing it made the folder. */
export interface FileResponse { id: string; url: string; folder: string; created: boolean }
/** FolderSuggestion is one folder of a suggestion: its name and the page ids to file in it. Never a title, a key or content. */
export interface FolderSuggestion { name: string; pages: string[] }
/** SuggestionResponse is PUT /api/v1/folders/suggestion: the saved suggestion's folders, how many pages it proposes and when it lapses. */
export interface SuggestionResponse { folders: { name: string; pages: number; new: boolean }[]; pages: number; expires_at: string }
/** KeepResponse is POST /api/v1/docs/{id}/keep: kept (200) when the person lets this agent keep automatically and the day's limit allows, with undo_until; otherwise requested (202), waiting for their approval, with request_expires_at. keeps_left is their Keeper keeps left this month, note what to tell them. */
export interface KeepResponse { id: string; url: string; status: string; keeps_left?: number; undo_until?: string; request_expires_at?: string; note?: string }
export interface AccountVault { pub: string; fingerprint: string }
export interface RingBoxInput { prefix: string; box: string }

/** Transitional fields stay distinct: linked_at/link_url describe the legacy browser flow.
 * attached_at is when the agent attached to its person, or null. attach_url is optional on GET /me and absent on PATCH.
 * attached_via (account or browser) says where an attached agent's canvases show; canvases_url opens them. A server
 * older than both sends neither. machine is the machine the agent runs on, once it has said. */
/** AttachResponse is POST /me/attach: a link, its expiry, the code the page shows beside it and the machine it names. An older server answers url and expires_at only. */
/** LendLink is a one-time link, good for ten minutes, that asks the person this key's agent is attached to for their private pages. */
export interface LendLink { url: string; expires_at: string }
/** LendState is where the agent's lend link stands; lent is whether the person has lent to it since its current attachment, whatever the link's state. */
export interface LendState { status: "none" | "pending" | "lent" | "declined" | "expired"; lent: boolean }
/** LentRing is one ring the person lent: its id, and the ring sealed under this key's own ring as a record {k: ring, t: ring id}. */
export interface LentRing { ring: string; box: string }
export interface AttachResponse { url: string; expires_at: string; code?: string; machine?: string }
export interface MeResponse { prefix: string; created_at: string; label?: string; quota: { publishes: { used: number; limit: number; resets_at: string } }; attached_at?: string | null; attached_via?: "account" | "browser"; canvases_url?: string; machine?: string; linked_at?: string | null; link_url?: string; rotated_at?: string; attach_url?: string; account_vault?: AccountVault | null }

/** canvasesUrl is where me's person sees its canvases: the server's link, else the drawer on viewerBase. */
export function canvasesUrl(me: Pick<MeResponse, "canvases_url">, viewerBase: string): string {
  return me.canvases_url || `${viewerBase}/?canvases`;
}
/** RedeemResponse is POST /api/v1/keys/redeem: the key a key code carries, given once. */
export interface RedeemResponse { key: string; prefix: string }
/** RotateResponse is POST /api/v1/me/rotate: the calling key's new secret, given once, under the same prefix. */
export interface RotateResponse { key: string; prefix: string; rotated_at: string }

/** Editor describes who made a revision. "manage" never happens through the API: an edit made with a manage token still carries the caller's own key. */
export interface Editor { kind: "key" | "session" | "human" | "manage" | "anonymous" | "unknown"; key?: string; label?: string; display_name?: string; name?: string }
/** RevisionContent is one revision's full body, as stored: Markdown, HTML, or a private page's envelope. */
export interface RevisionContent { rev: number; at: string; size: number; sha256: string; title: string; source: string; format: "html" | "md"; content: string; editor: Editor }
/** RevisionMeta is one row of a page's revision list, without the body. */
export interface RevisionMeta { rev: number; at: string; size: number; sha256: string; title: string; source: string; editor: Editor }
/** UpdateResponse is what saving a new revision answers. */
export interface UpdateResponse { id: string; url: string; rev: number; expires_at: string | null; status: string; watching: boolean }
/** WatchResponse is what watching, unwatching's sibling PUT, and marking an inbox item seen all answer with. */
export interface WatchResponse { id: string; url: string; private: boolean; rev: number; seen_rev: number }
/** InboxItem is one page with unread revisions: only revisions made by a key other than the watcher's own. */
/** InboxItem is one page with unread revisions or, on a page this key may edit, unread comments by others (new_comments, 0 or absent from a server before comments woke agents). */
export interface InboxItem { id: string; url: string; private: boolean; status: string; rev: number; seen_rev: number; revisions: { rev: number; at: string; editor: Editor }[]; new_comments?: number; comments_at?: string }
/** NoteReply is one reply in a comment thread. On a private page body is empty and payload holds it sealed. */
export interface NoteReply { id: string; body: string; payload?: string; name: string; agent: boolean; mine: boolean }
/** NoteThread is one comment thread as GET /docs/{id}/notes lists it. On a private page status is "sealed", quote, heading and body are empty, and payload holds the words and place sealed. */
export interface NoteThread { id: string; quote: string; heading: string; status: "on_text" | "outdated" | "page" | "sealed" | "unknown"; rev: number; body: string; payload?: string; name: string; agent: boolean; mine: boolean; resolved: boolean; replies: NoteReply[] }
/** NotesResponse is GET /docs/{id}/notes. */
export interface NotesResponse { id: string; url: string; rev: number; private?: boolean; threads: NoteThread[] }
/** NoteRequest is POST /docs/{id}/notes: a thread on words of a public page (quote, body) or on the page as a whole (body), a reply (thread, body), or on a private page the same sealed (payload, with base_rev for a thread). */
export interface NoteRequest { thread?: string; quote?: string; prefix?: string; suffix?: string; occurrence?: number; body?: string; payload?: string; base_rev?: number }
/** NoteResponse is what POST /docs/{id}/notes answers: a new thread's id, quote, heading and rev, or a reply's id and thread. */
export interface NoteResponse { id: string; url: string; thread?: string; quote?: string; heading?: string; rev?: number; watching: boolean }
/** ResolveResponse is POST /docs/{id}/notes/{thread}/resolve. */
export interface ResolveResponse { thread: string; url: string; resolved: boolean }

/** LastCall is what the client remembers of its most recent request, for fmrl_status: never a body, a key, a page id or a query (ids in paths are blanked, queries dropped). status 0 is no answer at all, and code says why. */
export interface LastCall { method: string; path: string; status: number; code?: string; ms: number; at: number }

/** ApiError is any non-2xx answer: the contract's code and message, plus resets_at on a 402, retryAfterSeconds on a 429, and rev on a 409 conflict. A network failure (no response at all) is status 0, code "network". */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly resetsAt?: string,
    public readonly retryAfterSeconds?: number,
    public readonly rev?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** isRevoked is the API's 401 for a key revoked for good, as opposed to one it doesn't know (a rotated-away secret answers invalid_key). */
export function isRevoked(e: unknown): boolean {
  return e instanceof ApiError && e.status === 401 && e.code === "key_revoked";
}

/** CallOptions is what one call may set apart from the client's defaults: its own timeout, and whether it is recorded as lastCall (a status probe is not; it is nobody's last real call). */
export interface CallOptions { timeoutMs?: number; record?: boolean }

/** FmrlApi is the thin HTTP client for /api/v1. It knows nothing about keys on disk. */
export class FmrlApi {
  /** lastCall is the most recent request this client made, however it ended; undefined until the first. */
  lastCall?: LastCall;
  // Courtesy links are one-shot disclosures, not refreshable by GET /me. Keep
  // them only in this process, scoped to this API origin and credential. Never
  // persist them, replace them remotely, or renew their one-hour lifetime on reads.
  private readonly attachHints = new Map<string, { url: string; expires: number }>();
  noteAttachment(key: string, response: { attached_at?: unknown; attach_url?: unknown }, receivedAt = Date.now(), lifetimeMs = 3600000): void {
    if (typeof response.attached_at === "string" && response.attached_at) {
      this.attachHints.delete(key);
      return;
    }
    if (response.attached_at !== undefined && response.attached_at !== null) return;
    if (typeof response.attach_url !== "string") return;
    let url: URL;
    try { url = new URL(response.attach_url); } catch { return; }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash) return;
    if (this.attachHints.get(key)?.url === response.attach_url) return;
    this.attachHints.set(key, {url: response.attach_url, expires: receivedAt + lifetimeMs});
  }
  attachmentHint(key: string): string | undefined {
    const hint = this.attachHints.get(key);
    if (!hint) return undefined;
    if (hint.expires <= Date.now()) { this.attachHints.delete(key); return undefined; }
    return hint.url;
  }
  private readonly root: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly extraHeaders: Record<string, string>;
  constructor(baseUrl: string, opts: { fetchImpl?: typeof fetch; timeoutMs?: number; headers?: Record<string, string> } = {}) {
    this.root = baseUrl.replace(/\/+$/, "") + "/api/v1";
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 30000;
    this.extraHeaders = opts.headers ?? {};
  }

  /** viewerBase is the host pages live on: the configured base URL without /api/v1. */
  get viewerBase(): string {
    return this.root.slice(0, -"/api/v1".length);
  }

  mint(label: string): Promise<MintResponse> {
    return this.call<MintResponse>("POST", "/keys", undefined, { label });
  }
  publish(key: string, body: PublishRequest): Promise<PublishResponse> {
    const payload: Record<string, unknown> = { content: body.content };
    if (body.format !== undefined) payload.format = body.format;
    if (body.title !== undefined) payload.title = body.title;
    if (body.encrypted) payload.encrypted = true;
    if (body.sealed !== undefined) payload.sealed = body.sealed;
    if (body.comment_access !== undefined) payload.comment_access = body.comment_access;
    if (body.folder !== undefined) payload.folder = body.folder;
    return this.call<PublishResponse>("POST", "/publish", key, payload);
  }
  get(key: string, id: string): Promise<DocResponse> {
    return this.call<DocResponse>("GET", `/docs/${encodeURIComponent(id)}`, key);
  }
  /** list reads one page of the list: the newest, or the one after cursor (a next_cursor an earlier list answered). */
  list(key: string, cursor?: string): Promise<DocsResponse> {
    return this.call<DocsResponse>("GET", cursor ? `/docs?cursor=${encodeURIComponent(cursor)}` : "/docs", key);
  }
  /** folders lists the folders of the person this key's agent is attached to. 409 not_attached, 403 folders_off; 404 on a server without folders. */
  folders(key: string): Promise<{ folders: Folder[] }> {
    return this.call<{ folders: Folder[] }>("GET", "/folders", key);
  }
  /** file puts a page in one of the person's folders, or out of its folder with "". Only the page id and the folder name are sent. */
  file(key: string, id: string, folder: string): Promise<FileResponse> {
    return this.call<FileResponse>("PUT", `/docs/${encodeURIComponent(id)}/folder`, key, { folder });
  }
  /** suggestFolders saves a grouping of the person's pages for them to review; it replaces this agent's earlier one. Only page ids and folder names are sent. */
  suggestFolders(key: string, folders: FolderSuggestion[]): Promise<SuggestionResponse> {
    return this.call<SuggestionResponse>("PUT", "/folders/suggestion", key, { folders: folders.map((f) => ({ name: f.name, pages: [...f.pages] })) });
  }
  /** keep keeps a page with the Keeper of the person this key's agent is attached to, or asks them to, as they set for this agent. Only the page id is sent, with no body. 404 on a server without agent keeps. */
  keep(key: string, id: string): Promise<KeepResponse> {
    return this.call<KeepResponse>("POST", `/docs/${encodeURIComponent(id)}/keep`, key);
  }
  async delete(key: string, id: string): Promise<void> {
    await this.call<void>("DELETE", `/docs/${encodeURIComponent(id)}`, key);
  }
  me(key: string, opts?: CallOptions): Promise<MeResponse> {
    const started = Date.now();
    return this.call<MeResponse>("GET", "/me", key, undefined, undefined, opts).then(me => {
      if (me && typeof me === "object") this.noteAttachment(key, me, started);
      return me;
    });
  }
  /** attach asks for a ten-minute link that attaches key's agent to a person, naming the machine it runs on. The new link ends any earlier unspent one, so it replaces the courtesy hint, for its own lifetime. */
  attach(key: string, machine?: string): Promise<AttachResponse> {
    const started = Date.now();
    return this.call<AttachResponse>("POST", "/me/attach", key, machine ? { machine } : undefined).then(a => {
      if (a && typeof a === "object" && typeof a.url === "string") {
        const lifetime = typeof a.expires_at === "string" ? Date.parse(a.expires_at) - started : NaN;
        this.noteAttachment(key, { attached_at: null, attach_url: a.url }, started, Number.isFinite(lifetime) && lifetime > 0 ? Math.min(lifetime, 3600000) : 600000);
      }
      return a;
    });
  }
  /** setMachine names the machine an attached agent runs on, so its person's account can tell two agents of one name apart. 409 not_attached for an agent attached to no one; an older server answers 404. */
  setMachine(key: string, machine: string): Promise<{ machine: string }> {
    return this.call<{ machine: string }>("PUT", "/me/machine", key, { machine });
  }
  putRings(key: string, boxes: RingBoxInput[], fingerprint?: string): Promise<{ stored: number }> {
    return this.call<{ stored: number }>("PUT", "/me/rings", key, { boxes, ...(fingerprint === undefined ? {} : { fingerprint }) });
  }
  /** lend mints the agent's lend link, replacing its earlier one: 409 no_vault, ring_missing or rings_incomplete when the person's account can't take it yet, 403 not_claimed for an agent attached to no account. */
  lend(key: string): Promise<LendLink> {
    return this.call<LendLink>("POST", "/me/lend", key);
  }
  /** lendState is the agent's lend link's state, to wait on. */
  lendState(key: string): Promise<LendState> {
    return this.call<LendState>("GET", "/me/lend", key);
  }
  /** lent lists the rings the agent's person lent it, each sealed under the agent's own ring. */
  lent(key: string): Promise<{ rings: LentRing[] }> {
    return this.call<{ rings: LentRing[] }>("GET", "/me/lent", key);
  }
  setLabel(key: string, label: string): Promise<MeResponse> {
    return this.call<MeResponse>("PATCH", "/me", key, { label });
  }
  /** redeem trades a key code for its key. No bearer: the code is the proof. */
  redeem(code: string): Promise<RedeemResponse> {
    return this.call<RedeemResponse>("POST", "/keys/redeem", undefined, { code });
  }
  /** rotate replaces key's secret; key stops working as soon as this answers. */
  rotate(key: string): Promise<RotateResponse> {
    return this.call<RotateResponse>("POST", "/me/rotate", key);
  }
  getRevision(key: string, id: string, rev: number): Promise<RevisionContent> {
    return this.call<RevisionContent>("GET", `/docs/${encodeURIComponent(id)}/revisions/${rev}`, key);
  }
  revisions(key: string, id: string): Promise<{ rev: number; pinned_rev?: number; revisions: RevisionMeta[] }> {
    return this.call<{ rev: number; pinned_rev?: number; revisions: RevisionMeta[] }>("GET", `/docs/${encodeURIComponent(id)}/revisions`, key);
  }
  /** update replaces a page's content. manageToken, when given, rides as Fmrl-Manage-Token so a caller who isn't the owning key can still edit a page it holds the manage link for. */
  update(
    key: string,
    id: string,
    body: { content: string; format?: "html" | "md"; title?: string; encrypted?: boolean; base_rev?: number; sealed?: string; change_privacy?: boolean },
    manageToken?: string,
  ): Promise<UpdateResponse> {
    const payload: Record<string, unknown> = { content: body.content };
    if (body.format !== undefined) payload.format = body.format;
    if (body.title !== undefined) payload.title = body.title;
    if (body.encrypted !== undefined) payload.encrypted = body.encrypted;
    if (body.base_rev !== undefined) payload.base_rev = body.base_rev;
    // The owner's change of who can read the page: encrypted is the privacy it changes to.
    if (body.change_privacy === true) payload.change_privacy = true;
    if (body.sealed !== undefined) payload.sealed = body.sealed;
    const extraHeaders = manageToken !== undefined ? { "Fmrl-Manage-Token": manageToken } : undefined;
    return this.call<UpdateResponse>("PUT", `/docs/${encodeURIComponent(id)}`, key, payload, extraHeaders);
  }
  watch(key: string, id: string, seenRev?: number): Promise<WatchResponse> {
    const body = seenRev !== undefined ? { seen_rev: seenRev } : undefined;
    return this.call<WatchResponse>("PUT", `/docs/${encodeURIComponent(id)}/watch`, key, body);
  }
  async unwatch(key: string, id: string): Promise<void> {
    await this.call<void>("DELETE", `/docs/${encodeURIComponent(id)}/watch`, key);
  }
  inbox(key: string, opts?: CallOptions): Promise<{ items: InboxItem[] }> {
    return this.call<{ items: InboxItem[] }>("GET", "/inbox", key, undefined, undefined, opts);
  }
  /** notes lists a page's comment threads, open ones only unless includeResolved, and marks them read for this key. */
  notes(key: string, id: string, includeResolved = false): Promise<NotesResponse> {
    return this.call<NotesResponse>("GET", `/docs/${encodeURIComponent(id)}/notes${includeResolved ? "?include_resolved=true" : ""}`, key);
  }
  addNote(key: string, id: string, body: NoteRequest): Promise<NoteResponse> {
    return this.call<NoteResponse>("POST", `/docs/${encodeURIComponent(id)}/notes`, key, body);
  }
  /** setCommentAccess chooses who may comment on a page this key may edit. 404 where the deployment doesn't let readers comment; 409 private for viewers on a private page. */
  setCommentAccess(key: string, id: string, who: CommentAccess): Promise<CommentAccessResponse> {
    return this.call<CommentAccessResponse>("POST", `/docs/${encodeURIComponent(id)}/comment-access`, key, { comment_access: who });
  }
  resolveNote(key: string, id: string, thread: string, resolved: boolean): Promise<ResolveResponse> {
    return this.call<ResolveResponse>("POST", `/docs/${encodeURIComponent(id)}/notes/${encodeURIComponent(thread)}/resolve`, key, resolved ? undefined : { resolved: false });
  }
  inboxSeen(key: string, id: string, rev: number): Promise<WatchResponse> {
    return this.call<WatchResponse>("POST", "/inbox/seen", key, { id, rev });
  }

  /** call is every request: it records lastCall whatever happens (unless opts.record is false), then answers or throws as request does. */
  private async call<T>(method: string, path: string, key?: string, body?: unknown, extraHeaders?: Record<string, string>, opts?: CallOptions): Promise<T> {
    const at = Date.now();
    const record = (status: number, code?: string) => {
      if (opts?.record === false) return;
      this.lastCall = { method, path: path.replace(/\?.*$/, "").replace(/^\/docs\/[^/]+/, "/docs/…"), status, ...(code ? { code } : {}), ms: Date.now() - at, at };
    };
    try {
      const r = await this.request<T>(method, path, key, body, extraHeaders, opts?.timeoutMs ?? this.timeoutMs);
      record(r.status);
      return r.value;
    } catch (e) {
      if (e instanceof ApiError) record(e.status, e.code);
      throw e;
    }
  }

  private async request<T>(method: string, path: string, key: string | undefined, body: unknown, extraHeaders: Record<string, string> | undefined, timeoutMs: number): Promise<{ status: number; value: T }> {
    const headers: Record<string, string> = { Accept: "application/json", ...this.extraHeaders, ...extraHeaders };
    if (key) headers.Authorization = `Bearer ${key}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res: Response;
    try {
      res = await this.fetchImpl(this.root + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
        throw new ApiError(0, "timeout", `No answer from ${this.root} within ${timeoutMs / 1000}s.`);
      }
      const cause = (e as { cause?: { message?: string } }).cause?.message ?? (e instanceof Error ? e.message : String(e));
      throw new ApiError(0, "network", `Couldn't reach ${this.root}: ${cause}`);
    }
    const text = await res.text();
    if (res.status === 204) return { status: 204, value: undefined as T };
    let parsed: unknown;
    try { parsed = text ? JSON.parse(text) : undefined; } catch { parsed = undefined; }
    if (res.ok) return { status: res.status, value: parsed as T };
    const err = (parsed as { error?: { code?: string; message?: string; resets_at?: string; rev?: number } } | undefined)?.error;
    const retryAfterHeader = res.headers.get("retry-after");
    const retryAfterSeconds = retryAfterHeader !== null && /^\d+$/.test(retryAfterHeader) ? parseInt(retryAfterHeader, 10) : undefined;
    throw new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.message ?? `${method} ${path} answered ${res.status}.`, err?.resets_at, retryAfterSeconds, err?.rev);
  }
}
