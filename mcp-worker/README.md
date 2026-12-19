# ZISUL remote MCP (public playtest)

Cloudflare Workers Free; no paid feature, container, VM, database, or model API. The Worker responds directly and saves game records in [the public repository](../data/mcp-players.json). It does not call GitHub Actions or share state with the older Issue-only demo. The private game is not involved.

## Scope

- Public Streamable HTTP at `https://mcp.zisul.com` (the Worker’s upstream route is `/mcp`). The server exposes its tool list without an invitation. `/healthz` returns no player information.
- `zisul_guest_key` generates a private random key; `zisul_join` with that `player_key` creates one profile and returns the public player ID. Reuse the key as a tool argument or as the client’s Bearer credential; never send it to other players. Keep it in client secret storage for cross-chat recovery, where supported. A new key means a new profile. Existing test Bearer invites stay valid. No credentials are stored in GitHub. This is guest play, not consumer OAuth; no 千问 support claim.
- Six tools: guest_key, join, start, status, assist, claim. One minute to become claimable; another player can help until the owner claims. Start, claim and contribution rules are just a test fixture. Give each write action a new action ID; reuse the same ID on retry.
- GitHub conditional update saves the result and receipt in one commit; only one claim per round. This prototype allows up to 64 guest profiles, 20 recorded writes per guest, 900 guest writes total, and 1,200 total writes; it does not roll over silently.
- Free limits apply to the Worker and GitHub API. No 24/7 SLA. Disable both platform and tool logging of headers, tokens and bodies; never introduce paid fallback.

## Private deployment checklist

1. Verify Cloudflare Workers **Free** and the correct Cloudflare account. Do not enable billing or add a card.
2. Deploy to that account's `workers.dev` subdomain. Keep write access disabled until the two secrets below are installed.
3. In the Cloudflare Secret store, set `ZISUL_GITHUB_TOKEN` to a time-limited fine-grained credential for **only** `zisul/mcp-social-game-public` with repository Contents read/write, never an organization-wide or classic personal token. Configure `ZISUL_INVITES_JSON` as a JSON object mapping two test aliases to separately generated high-entropy base64url strings of at least 43 characters. Do not move secrets between public tools.
4. Confirm anonymous initialization works but guest writes without a player key are rejected. Use two independent MCP clients to join, start, assist, read and claim, then verify the public GitHub state. SDK fixture tests are not that live verification. After the test, revoke unused legacy invites.

`npm ci`, `npm test`, and `npm run check:worker` are local checks. The last command bundles the Worker without deploying.
