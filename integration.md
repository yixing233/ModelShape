# Magpie integration

## Plugin contract

The package is a Magpie page plugin. Its manifest declares `page.file` as
`page/index.html`, a local service on port `4398` (configurable through the
`port` option), and one provider-menu action named `magpie-fingerprint`. Magpie
sends the action as `{ id, provider: { id, name } }` to the page frame. The page
boot document captures this event before navigating to the service, so the
selected provider is preserved across the service navigation.

A current Magpie release with `page.service` support is required. The service is bound to loopback. In a
desktop window it is reached at `http://127.0.0.1:<port>`; in `magpie web`,
Magpie supplies `magpie.service`, a tokenized reverse-proxy URL. The service
does not expose the gateway listener. Its authenticated API accepts its local
page and the opaque `Origin: null` used by Magpie's sandbox, and rejects unrelated origins.
The page CSP names the validated local listener and, when proxied, the HTTP(S)
origin supplied by the page launcher in every fetch directive (default, script,
style, image and connect). Opaque sandbox frames cannot reliably match `'self'`:
WebKitGTK, magpie's Linux window, matches nothing to it there, so a policy of
`'self'` alone loads no script and the page stays blank. The launcher origin changes
only the document policy; the API bearer token and Host/Origin checks still apply.

On Windows, port 4398 can be in an excluded TCP range. Check
`netsh interface ipv4 show excludedportrange protocol=tcp` and the Magpie
plugin host log if the service cannot bind; configure the plugin's `port`
option to an available port, such as 4488. If the launcher remains on
"Connecting" after its handshake, it shows the local service address for
opening in a browser. Magpie's "page didn't answer" message instead means the
page did not complete the initial host handshake; inspect the host log and
page loading errors to identify its cause.

## Local installation

Magpie 0.1.6651's `magpie plugin --help` supports
`magpie plugin add <name | npm | git | path>`. Point the command at the
directory containing `package.json`, `dist/` and `page/`.

PowerShell:

```powershell
magpie plugin add (Resolve-Path .).Path
```

POSIX:

```sh
magpie plugin add "$PWD"
```

Magpie 0.1.6651 accepted the PowerShell form in an isolated XDG profile and
reported the resolved folder as added. The distributable
`magpie-fingerprint-0.1.3.zip` extracts to a `magpie-fingerprint/` directory;
enter it and run either command above.

In the v0.1.6651 host source, a path install is loaded where it is and saved as
an absolute path. It is not copied into the npm plugin directory. The manifest
declares the provider-menu action id `magpie-fingerprint` and default service
port `4398`. The default data directory is `magpie-fingerprint`.

The CLI also provides `magpie plugin options <name> '<json>'` for overrides.
With the defaults below, no options are required.

## UI integration

The service page reconnects to Magpie using the upstream page bridge, vendored
with its MIT notice. Magpie supplies live theme tokens and language through
`hello` and `theme` messages. The interface uses the upstream base control
styles and a small selection of Magpie's list, group and segmented-control CSS.
It adds no sidebar or duplicate application header inside the plugin frame.
Standalone mode keeps its own theme and language controls.

The iframe remains isolated: the bridge exchanges messages with its parent;
it does not access the parent DOM or load private host scripts. The pinned
upstream revision is documented in `THIRD_PARTY_NOTICES.md`.

## Gateway reads

The service reads `GET /v1/models` for the text model catalog and
`GET /v1/magpie/quotas?kept=1` for cached subscription account labels. The
`kept=1` form does not ask vendors for a fresh quota reading. Account rows are
projected to provider, user id, and display name (the account's alias, else
its user) only; upstream credentials, balances, and raw quota records are never
sent to the browser.

Gateway authentication uses `Authorization: Bearer <key>` when an API key is
configured. Loopback Magpie normally needs no key. A remote gateway must be
shared and requires its enabled gateway key. `X-Magpie-Account` can pin a
gateway request to one account id or signed-in user, but is only meaningful to
Magpie and is never forwarded upstream. A header value is ASCII, so a user that
isn't (`北冥`) is sent percent-encoded (`encodeURIComponent`), which Magpie
v0.1.2658 and later read back; an ASCII user is sent as it is.

## Job files

Each batch is saved as `jobs/<id>.json` under the data directory. A pinned
target keeps `account` (Magpie's id for the account: its user, an email or a
login, which routing matches and rests it by) and, when the catalog listed it,
`accountName`, in `config.targets[]` and `results[].target`. When every target
is pinned to the same account, `config.account` and `config.accountName` name
it too. Older jobs without these fields load as they were.

## Local development

```sh
bun run rebuild
bun start
```

There is no `--demo` mode in development or production. `bun run check` runs
type checking, builds the UI and runs tests; `bun run rebuild` performs the same
check in an isolated copy before replacing `dist/`.

The default gateway is `http://127.0.0.1:3425`. Set
`MAGPIE_FINGERPRINT_GATEWAY` (or `MAGPIE_ADDR`) when Magpie listens elsewhere.
Set `MAGPIE_FINGERPRINT_API_KEY` only when that gateway requires a key. The
service port is controlled by `MAGPIE_FINGERPRINT_PORT` and defaults to `4398`;
data defaults to `<XDG_CONFIG_HOME or ~/.config>/magpie/magpie-fingerprint`.
Running `bun start` while the Magpie plugin is enabled uses the same default
port; set a different port when running both.

Detection settings offer Dubias numeric fingerprints and ModelPrism HuePrint.
Numeric jobs use the vendored `lmfpd-sdk` 0.4.0 request/analyze flow and three
common challenges. HuePrint jobs use the bundled ModelPrism prompt battery,
reference library and thresholds. Quick sends 30 English requests; Standard
sends 60 English and Chinese requests. Both methods use the selected OpenAI
Responses, OpenAI Chat Completions, Anthropic Messages, or Google Gemini
`generateContent` protocol. Numeric jobs retain the loaded Dubias reference
snapshot and record `builtAt`; HuePrint records the bundled library version.
Jobs use bounded concurrency and explicit cancellation/limits. Reports provide
candidate evidence and do not authenticate model identity.

## Options and persistence

Plugin options accept `port`, `gateway`, `apiKey`, `dataDir`, and `bankSource`.
Keep the API key in the service environment when possible. `MAGPIE_FINGERPRINT_DATA_DIR`
overrides persistence; `MAGPIE_FINGERPRINT_BANK_SOURCE` can point to a local bank
directory for fully offline scoring. Each batch retains its loaded detector instance.
The default port is `4398` and the default data directory is
`<XDG_CONFIG_HOME or ~/.config>/magpie/magpie-fingerprint`. The action/server id
`magpie-fingerprint`, `MAGPIE_FINGERPRINT_*` environment variables and export
schema remain compatibility keys.

Opening/refreshing the page reads only the configured gateway and local history.
`POST /api/bank/download` is the only reference-data download/refresh action.
Numeric `POST /api/jobs` requests require a usable existing snapshot and never
check or refresh a remote source. HuePrint jobs use bundled data and do not
depend on that snapshot. Cached snapshots have no background refresh.
Downloads use
`https://lm.ikale.io/data/`, falling back to
`https://cdn.jsdmirror.com/npm/lmfpd-data@latest/`. These hosts see the client IP
but receive no provider credentials, model ids, prompts or replies. A custom
`bankSource` replaces these defaults.

Jobs are stored as atomic JSON files with owner-only permissions. The current limit
is 200 batches, one target per new batch and up to three concurrent
samples. Historical batches retain all of their targets. The batch deadline is 10–900 seconds. Restarted unfinished jobs
become `interrupted`; already received raw replies remain available.

The SDK's `requestSample` does not accept a transport or external abort signal.
A second loopback-only listener provides one-shot, authenticated, job-bound sample
URLs. It forwards only the prescribed model/protocol to the configured gateway,
adds session/account headers, records provenance, and binds upstream fetches to
the job controller. It cannot be reached through the page service proxy.

The page's relative asset/API URLs also work under Magpie's remote proxy prefix.
Exports provide JSON text and clipboard/manual-copy fallback because Magpie's
iframe sandbox can block downloads. Standalone browser users can download a file.

## Multiple Magpie hosts

Desktop and `magpie web` can share a listener when their service protocol and
configuration match. The remaining host takes over if the owner exits. Different
configurations or unrelated applications on the port are rejected. The public
health digest uses HMAC-SHA256 with an owner-only, random per-install key; the
gateway API key still participates in matching. If the install cannot persist
that key, processes refuse to share a listener. After upgrading this plugin,
turn it off and back on once to release an older listener.

For OpenAI-compatible chat streams, a clean EOF after an explicit `stop` is
normalized with `[DONE]` when the gateway omitted that sentinel. The raw response
text is unchanged, and provenance records `streamNormalization: chat-done-after-stop`.
Incomplete finishes, errors, and disconnected streams are never repaired.
