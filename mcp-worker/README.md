# ZISUL remote MCP (public playtest)

Cloudflare Workers Free; no paid feature, container, VM, database, or model API. The Worker responds directly and saves game records in [the public repository](../data/mcp-players.json). It does not call GitHub Actions or share state with the older Issue-only demo. The private game is not involved.

## Scope

- Remote Streamable HTTP at `/mcp`; accepts authenticated non-browser MCP clients with an Authorization header. `/healthz` is anonymous but returns no player information.
- Each tester has a separate random invite and a bound test alias. No account owner passwords, GitHub logins, personal identifiers or auth tokens in the state or in logs. **Invite-token test, not consumer OAuth, and no 千问 support claim.** Put session credentials in the client secret store, not in GitHub, a prompt, or a shared conversation.
- Five tools: join, start, status, assist, claim. One minute to become claimable; another player can help until the owner claims. Start, claim and contribution rules are just a test fixture. Give each write action a new action ID; reuse the same ID on retry.
- GitHub conditional update saves the result and receipt in one commit; only one claim per round. This prototype stops accepting new writes after 1,200 recorded writes; it does not roll over silently.
- Free limits apply to the Worker and GitHub API. No 24/7 SLA. Disable both platform and tool logging of headers, tokens and bodies; never introduce paid fallback.

## Private deployment checklist

1. Verify Cloudflare Workers **Free** and the correct Cloudflare account. Do not enable billing or add a card.
2. Deploy to that account's `workers.dev` subdomain. Keep write access disabled until the two secrets below are installed.
3. In the Cloudflare Secret store, set `ZISUL_GITHUB_TOKEN` to a time-limited fine-grained credential for **only** `zisul/mcp-social-game-public` with repository Contents read/write, never an organization-wide or classic personal token. Configure `ZISUL_INVITES_JSON` as a JSON object mapping two test aliases to separately generated high-entropy base64url strings of at least 43 characters. Do not move secrets between public tools.
4. Check no credential receives 401; use two independent configured MCP clients to join, start, assist, read and claim, then verify the public GitHub state. SDK fixture tests are not that live verification. After the test, revoke unused invites.

`npm ci`, `npm test`, and `npm run check:worker` are local checks. The last command bundles the Worker without deploying.
