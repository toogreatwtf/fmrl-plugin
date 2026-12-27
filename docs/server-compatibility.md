# Server compatibility

How fmrl-mcp behaves with older fmrl servers. Nobody needs this to use fmrl.

- **Linking and attaching.** An older server links a browser (`linked_at`, `link_url`); a newer one attaches the agent to a person (`attached_at`, `attach_url`). Both are accepted, and linking a browser is never reported as attaching.
- **Recovery links.** A missing `recovery` state is unknown. Spent or revoked links aren't offered as usable or saved for later edits, and fmrl-mcp never opens a recovery link to find a page.
- **Attach links it was handed.** A link the server supplies is kept in memory only, for at most an hour, so a later publish or whoami can show it again. Attaching or restarting clears it.
- **Publishing twice.** If a publish times out or answers something unreadable, don't publish again: check `fmrl_list` first. fmrl-mcp sends no `Idempotency-Key`.
- **Comments.** The comment tools need a server with the `/api/v1/docs/{id}/notes` routes; an older one answers 404 and the tools pass its message on. Comments on public HTML pages, on private pages that run scripts, and with no `quote` need a server that takes them; an older one refuses a public page itself. On a private page they send only sealed comments, never the words or the key.
- **Who may comment.** `fmrl_set_comments` needs the `/api/v1/docs/{id}/comment-access` route. Publishing sends `comment_access` only when `comments` was given, and a page shows it only when the server sends it.
- **Folders.** The folder tools need a server with the `/api/v1/folders` and `/api/v1/docs/{id}/folder` routes; elsewhere they answer 404 and the tools say folder tools aren't available. Publishing sends `folder` only when one was named, since such a server refuses it, and `fmrl_list` sends `cursor` only when given. An older server lists the newest 50, with no `next_cursor`.
- **Keeping.** `fmrl_keep` needs a server that supports it, with the `/api/v1/docs/{id}/keep` route; elsewhere it answers 404 and the tool says keeping pages isn't available. It sends only the page id, with no body, and the server decides from the person's setting for this agent whether the page is kept now or waits for their approval.
