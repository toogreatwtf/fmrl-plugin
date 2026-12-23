# Server compatibility

How fmrl-mcp behaves with older fmrl servers. Nobody needs this to use fmrl.

- **Linking and attaching.** An older server links a browser (`linked_at`, `link_url`); a newer one attaches the agent to a person (`attached_at`, `attach_url`). Both are accepted, and linking a browser is never reported as attaching.
- **Recovery links.** A missing `recovery` state is unknown. Spent or revoked links aren't offered as usable or saved for later edits, and fmrl-mcp never opens a recovery link to find a page.
- **Attach links it was handed.** A link the server supplies is kept in memory only, for at most an hour, so a later publish or whoami can show it again. Attaching or restarting clears it.
- **Publishing twice.** If a publish times out or answers something unreadable, don't publish again: check `fmrl_list` first. fmrl-mcp sends no `Idempotency-Key`.
- **Comments.** The comment tools need a server with the `/api/v1/docs/{id}/notes` routes; an older one answers 404 and the tools pass its message on. On a private page they send only sealed comments, never the words or the key.
- **Who may comment.** `fmrl_set_comments` needs the `/api/v1/docs/{id}/comment-access` route. Publishing sends `comment_access` only when `comments` was given, and a page shows it only when the server sends it.
