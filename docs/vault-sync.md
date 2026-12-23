# Account vault ring sync

How fmrl-mcp backs up private-page key rings to an fmrl account's vault. Nothing here is needed to share a page.

Sharing needs no account. When a key belongs to an account with private-page sync on, the local server seals its key rings to that account's vault after every successful publish and on every `fmrl_whoami`. fmrl.site receives sealed boxes only, never a ring, a vault private key or a recovery code. The hosted `/mcp` endpoint takes no part in this.

## Trusting a vault

The first time it sees an account's vault, fmrl-mcp checks the vault's public key against its fingerprint and pins it in `credentials.json`, per site. If the fingerprint later changes, uploads stop until the person confirms the new one on `/account` and passes that exact value to `fmrl_whoami` as `trust_vault`. An agent must never trust a changed fingerprint on its own.

## What is uploaded

Only rings this machine knows belong to the configured site: the stored key's, and earlier keys' whose `ring_origins` entry names it. A server that claims a matching prefix can't get another site's ring. Rings from before origins were recorded stay on disk unless they match a stored key for the same site.

The vault keeps one ring per key prefix. The active ring goes first; older variants under the same prefix stay local, so they never overwrite it. `FMRL_RING` is never added to the file or uploaded from the environment alone.

Uploads count against the hourly edit budget (60 an hour by default), not the publish quota. A request carries at most 50 rings, and one sync makes at most 10 requests and stops at the first failure, other than a ring the server says isn't the account's, which is skipped. There is no background timer: the next publish or whoami tries again.

## When it doesn't finish

A publish or whoami that worked stays a success when the sync after it fails. fmrl-mcp logs at most one fixed line, with no secrets in it, and says a ring is synced only when it is sure.

Keep backing up `credentials.json` and any `FMRL_RING` value. Older rings, rings of unknown origin and rings for keys no account has claimed may exist nowhere else.
