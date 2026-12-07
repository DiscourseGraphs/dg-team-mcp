> ⚠️ **Proof of Concept** - This is a prototype implementation for exploring how discourse graphs can be integrated with AI assistants through the Model Context Protocol (MCP). It is intended for prototyping and experimental purposes only.

# Discourse Graph MCP Server

An AI bridge to your Roam Research graph. Ask questions about your discourse graph, explore relationships between research nodes, analyze pilot user feedback, and read/write pages and blocks — including buffered append proposals for Roam-side target visibility — all through natural conversation with Claude.

## What Can I Do With This?

- "Show me all the evidence that supports this claim"
- "What did the team do this week?"
- "Search for anything related to CRISPR"
- "Which pilots mention Canvas?" (live search, works immediately)
- "What should we build next according to our pilots?" (needs the [knowledge index](#pilot-knowledge-index) built first)
- Full read/write access to Roam pages and blocks
- Multi-batch write proposals with Roam-native approval — virtual blocks render inline at the target parent (`propose_write` / `propose_write_batch`)
- Raw Datalog queries, typed discourse relations, query builder execution, K-hop graph traversal

No code required. You talk to Claude; Claude talks to your graph.

---

## Setup

### Prerequisites

- **Roam Desktop** running with the Local API enabled
- **Node.js** 18+

### 1. Connect to your Roam graph (one-time)

```bash
npx @roam-research/roam-mcp connect
```

Follow the prompts to authenticate. Your token is saved to `~/.roam-tools.json`.

### 2. Clone and install

```bash
git clone <repo-url>
cd discourse-graph-mcp
npm install
```

### 3. Add the MCP server

**Claude Code:**

```bash
claude mcp add -s user discourse-graph -- /path/to/discourse-graph-mcp/node_modules/.bin/tsx /path/to/discourse-graph-mcp/src/index.ts
```

> **Why the absolute path?** Using `npx tsx` is cwd-sensitive — it fails when Claude Code is opened in a project that doesn't have `tsx` installed locally.

**Claude Desktop** — add to your MCP config:

<details>
<summary>Config file locations</summary>

- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
- **Linux:** `~/.config/Claude/claude_desktop_config.json`

</details>

**Codex CLI:**

Use the built version for the most reliable setup:

```bash
npm run build
codex mcp add discourse-graph -- node /path/to/discourse-graph-mcp/dist/index.js
```

If you are actively developing the server, you can also run it directly from source:

```bash
codex mcp add discourse-graph -- /path/to/discourse-graph-mcp/node_modules/.bin/tsx /path/to/discourse-graph-mcp/src/index.ts
```

### Updating an existing install

If you already have the MCP server configured from a local checkout:

```bash
git pull
npm install
npm run build
```

Then restart the CLI sessions that use the `discourse-graph` MCP server. If a
stale MCP process is still holding the Roam write visibility bridge port, stop
that MCP child process and let a fresh session start it again:

```bash
ss -ltnp 'sport = :3597'
kill <pid>
```

A current bridge reports owner/client diagnostics:

```bash
curl -s http://127.0.0.1:3597/write-visibility/health
```

```json
{
  "ok": true,
  "role": "owner",
  "service": "dg-team-mcp-write-visibility",
  "pid": 12345,
  "cwd": "/path/to/project",
  "pendingCount": 0,
  "port": 3597
}
```

Verify it was added:

```bash
codex mcp list
```

```json
{
  "mcpServers": {
    "discourse-graph": {
      "command": "npx",
      "args": ["tsx", "/path/to/discourse-graph-mcp/src/index.ts"]
    }
  }
}
```

### 4. Set up permissions (Claude Code)

The server makes many API calls during operations like deep search and indexing. To avoid approving each one individually, allow the MCP tools upfront.

In your Claude Code settings (`~/.claude/settings.json`), add:

```json
{
  "permissions": {
    "allow": [
      "mcp__discourse-graph__*"
    ]
  }
}
```

This allows all discourse-graph tools to run without per-call approval. For more control, allow only read operations:

```json
{
  "permissions": {
    "allow": [
      "mcp__discourse-graph__search_*",
      "mcp__discourse-graph__get_*",
      "mcp__discourse-graph__query_*",
      "mcp__discourse-graph__deep_*",
      "mcp__discourse-graph__check_*",
      "mcp__discourse-graph__index_*",
      "mcp__discourse-graph__catch_*",
      "mcp__discourse-graph__run_*",
      "mcp__discourse-graph__save_*"
    ]
  }
}
```

This still prompts for writes (`create_*`, `update_*`, `delete_*`).

### 5. Verify it works

Open a new Claude session and try:

```
"What discourse node types are in my graph?"
```

> **Note:** By default this server exposes the **discourse-read tools** and the **canvas tools** — the base Roam tools are **off** (see [Tool groups](#tool-groups)). That makes it safe to run alongside the official `@roam-research/roam-mcp`. To use this server as a standalone drop-in that also provides the base Roam tools, set `DG_MCP_BASE_TOOLS=on` (then remove `@roam-research/roam-mcp` to avoid duplicate tools).

---

## Tool groups

By default the server registers the **9-tool discourse-read cluster**:
`get_discourse_node_types`, `get_all_discourse_nodes`, `get_candidate_nodes`,
`search_nodes`, `get_node`, `get_linked_nodes`, `get_relationships`,
`get_node_neighborhood`, `get_node_section` — plus the **11 canvas tools** (see below).

Every other group is **off by default** and re-enabled with an environment
variable (set to `1`/`true`/`on`/`yes`) in your MCP server config:

| Env var | Enables |
|---------|---------|
| `DG_MCP_BASE_TOOLS` | the 23 base Roam tools (re-exported from `@roam-research/roam-tools-core`) |
| `DG_MCP_EXTRA_DISCOURSE_TOOLS` | `run_discourse_query`, `get_node_images`, `get_researcher_contributions`, `catch_me_up`, `get_users` |
| `DG_MCP_PILOT_TOOLS` | pilot-analysis tools (`get_pilot_users`, `search_pilots_live`, `index_pilot_pages`, …) |
| `DG_MCP_WRITE_TOOLS` | buffered write-visibility tools (`propose_write_batch`, …) + the write-visibility bridge |

The 11 **canvas** tools (read/write discourse-graph canvases — `canvas_list`, `canvas_types`, `canvas_read`, `canvas_create`, `canvas_add_node`, `canvas_add_block`, `canvas_connect`, `canvas_add_text`, `canvas_create_frame`, `canvas_move`, `canvas_delete`; see [`src/canvas/README.md`](src/canvas/README.md)) are **on by default**; disable them with `DG_MCP_CANVAS_TOOLS=0`/`false`/`off`/`no`.

`create_discourse_relation` (writes stored relation records directly; see [ADR-018](ADR.md)) is likewise **on by default** — disable it with `DG_MCP_RELATION_WRITE=0`/`false`/`off`/`no`. It validates the type pairing, refuses ambiguous labels rather than guessing, is idempotent, and supports `dry_run`.

Example (Claude Code) — lean discourse-read add-on alongside `@roam-research/roam-mcp` (the default; no env needed):

```bash
claude mcp add -s user discourse-graph -- node /path/to/discourse-graph-mcp/dist/index.js
```

Example — standalone, with the base and pilot groups enabled:

```bash
claude mcp add -s user discourse-graph \
  -e DG_MCP_BASE_TOOLS=on -e DG_MCP_PILOT_TOOLS=on \
  -- node /path/to/discourse-graph-mcp/dist/index.js
```

---

## Workflows

### Understanding Your Graph

| You say... | What happens |
|------------|-------------|
| "What types of nodes are in my graph?" | Returns all node type definitions (Claim, Evidence, Question, etc.) and how they relate |
| "Find all claims created this month" | Searches for discourse node instances filtered by date |
| "Search for anything about mitochondria" | Keyword search across all node titles |
| "Show me node abc123" | Full content tree, creator, and dates for a specific node |

### Exploring Connections

| You say... | What happens |
|------------|-------------|
| "What evidence supports this claim?" | Follows typed discourse relations (Supports, Opposes, Informs) |
| "What links to and from this node?" | All outgoing references and incoming backlinks |
| "Explore 2 hops out from this node" | Graph traversal — the neighborhood around a node |
| "Run the query on block xyz789" | Executes a query builder query that someone built in Roam |

### Research Activity

| You say... | What happens |
|------------|-------------|
| "What did [username] do this week?" | Nodes created/edited, daily log entries, pages touched |
| "Who are the top contributors?" | Authors ranked by node count |
| "Show me the Summary section of this claim" | One template section without the whole tree |

### Reading and Writing

| You say... | What happens |
|------------|-------------|
| "Read the page about our experiment" | Fetches the page content tree |
| "Create a new claim: X causes Y" | Creates a new page in the graph |
| "Add a block under this node" | Creates a child block |
| "Propose these blocks under this node" | Buffers a batch via `propose_write_batch`. Virtual blocks appear inline in Roam at the target parent. You approve or reject in Roam. |
| "Add blocks to three different parents" | Multiple batches coexist. Each renders at its parent in Roam with its own approve/reject buttons. |
| "Move this block under that parent" | Restructures content |

For writes where you want to see and approve the target in Roam before anything is created, use `propose_write_batch` (or `propose_write` for a single branch). The [Write Visibility Plugin](#write-visibility-plugin) renders virtual blocks at each parent with approve/reject controls. Direct `create_block` remains available and executes immediately.

### Pilot Users — Live Search

Works immediately, no setup needed. Scans pilot pages in real time.

| You say... | What happens |
|------------|-------------|
| "List all our pilot users" | Returns every pilot page with UIDs |
| "Which pilots mention Canvas?" | Live layered search — wikilinks, text matches, sentiment signals |

### Pilot Users — With Knowledge Index

Requires building the index first (see [next section](#pilot-knowledge-index)). Once built, queries are instant.

| You say... | What happens |
|------------|-------------|
| "What should we build next?" | Cross-pilot rollup rankings |
| "What are [pilot name]'s pain points?" | Single pilot's classified topics |
| "Top feature requests across all pilots?" | Aggregated rankings |
| "Deep search for left sidebar feedback" | Searches both the index and live data in one call |
| "Is my pilot index up to date?" | Compares index timestamps to live edit times |

---

## Pilot Knowledge Index

The knowledge index is a structured summary of your pilot user pages — feedback, feature requests, pain points, workflows, and more. Once built, queries against it are instant.

### Where it lives

`~/.discourse-graph-mcp/pilot-index.json` — local to your machine. **Never committed to the repo, never shared.** It contains your graph's data. If you lose it, rebuild it.

### How it works

The MCP server extracts raw data from pilot pages. Claude reads the content, classifies it into topics, and saves the results. No separate API key needed.

```
"Index all pilot pages"
        |
   index_pilot_pages --> extracts batch of 5 pilots
        |
   Claude reads and classifies into topics
        |
   save_pilot_index --> writes to disk
        |
   index_pilot_pages (next batch) --> repeats
        |
   ... until all pilots are done ...
        |
   Claude generates cross-pilot rollups
        |
   save_pilot_index --> writes rollups
        |
   Done. Future queries are instant.
```

### Building the index

Say:

> "Index all my pilot pages"

Claude handles the rest — discovers all pilots, processes them in batches, classifies each pilot's content into topics like feature_requests, pain_points, workflow, feedback, challenges. Categories aren't fixed — Claude adapts them to what it finds.

After all pilots are processed, Claude generates cross-pilot rollups: ranked feature requests, common pain points, and what to build next.

### Keeping it fresh

> "Check if the pilot index is up to date"

Compares your index against the live graph. If pilots changed since last index:

> "Re-index the stale pilots"

Only changed pages get re-processed.

---

## Write Visibility Plugin

A Roam extension that renders proposed writes inline in your graph so you can approve or reject them without leaving Roam.

### What it does

When an agent calls `propose_write_batch`, the plugin picks up the proposal and renders virtual DOM blocks at the target parent's location. Each batch shows:
- Virtual blocks with a green left border, previewing the content that would be created
- **Approve** and **Reject** buttons per batch
- A fixed pill bar (bottom-right) showing batch count and total block count, with arrow navigation between batches and bulk approve/reject-all actions

Multiple proposals to different parents coexist simultaneously. The plugin auto-scrolls new batches into view and expands collapsed ancestor chains in place (never zooms into a single block).

### Install

1. Build from the repo root:
   ```bash
   npx tsx apps/roam/scripts/build.ts
   ```
2. In Roam, open **Developer Tools** (Ctrl+Shift+I or Cmd+Opt+I)
3. Load `apps/roam/dist/extension.js` as a custom extension

The plugin polls `http://127.0.0.1:3597/write-visibility/current` every 1.2 seconds. No configuration needed if the MCP server is running.

### Debug

```js
window.dgMcpWriteLocator.getState()   // current plugin state
window.dgMcpWriteLocator.refresh()    // force an immediate poll
```

---

## Tools Reference

Up to 59 tools: 23 Roam base + 22 Discourse Graph + 10 Canvas + 4 Buffered Write Visibility. **By default only the 8-tool discourse-read cluster is registered** — see [Tool groups](#tool-groups) to enable the rest.

<details>
<summary><strong>Graph Management</strong> — connect and inspect your Roam graph</summary>

| Tool | Description |
|------|-------------|
| `list_graphs` | List all connected Roam graphs |
| `setup_new_graph` | Connect to a new Roam graph |
| `get_graph_guidelines` | Get the graph's custom guidelines/conventions |

</details>

<details>
<summary><strong>Pages</strong> — create, read, update, and delete pages</summary>

| Tool | Description |
|------|-------------|
| `create_page` | Create a new page with a title |
| `get_page` | Get a page's content tree by title or UID |
| `update_page` | Update a page's title |
| `delete_page` | Delete a page |

</details>

<details>
<summary><strong>Blocks</strong> — create, read, update, delete, and move blocks</summary>

| Tool | Description |
|------|-------------|
| `create_block` | Create a new block under a parent |
| `get_block` | Get a block's content and path |
| `update_block` | Update a block's text |
| `delete_block` | Delete a block |
| `move_block` | Move a block to a new parent/position |
| `get_backlinks` | Get all pages/blocks that reference a given page |

</details>

<details>
<summary><strong>Search & Query</strong> — find content across the graph</summary>

| Tool | Description |
|------|-------------|
| `search` | Full-text search across pages and blocks |
| `search_templates` | Search for Roam templates |
| `roam_query` | Execute a raw Datalog query |

</details>

<details>
<summary><strong>Files</strong> — manage file attachments</summary>

| Tool | Description |
|------|-------------|
| `file_get` | Download a file from the graph |
| `file_upload` | Upload a file to the graph |
| `file_delete` | Delete a file from the graph |

</details>

<details>
<summary><strong>UI Control</strong> — interact with the Roam Desktop window</summary>

| Tool | Description |
|------|-------------|
| `get_open_windows` | List open pages in main window and sidebar |
| `get_selection` | Get the currently selected block(s) |
| `open_main_window` | Open a page in the main window |
| `open_sidebar` | Open a page in the right sidebar |

</details>

<details>
<summary><strong>Discourse Node Types</strong> — understand the graph's schema</summary>

| Tool | Description |
|------|-------------|
| `get_discourse_node_types` | All node type and relation definitions |
| `get_users` | List all graph contributors |

</details>

<details>
<summary><strong>Discourse Node Discovery</strong> — find and inspect nodes</summary>

| Tool | Description |
|------|-------------|
| `get_all_discourse_nodes` | Find all instances of a node type, optionally filter by date |
| `get_candidate_nodes` | Blocks staged with a type's candidate tag (e.g. `#evd-candidate`), not yet promoted to node pages |
| `search_nodes` | Keyword search across discourse node titles, ranked by BM25 relevance; page through matches with `limit`/`offset` |
| `get_node` | Full node details: title, content tree, creator, dates |

**Paging `search_nodes`.** `limit` (default 50) and `offset` (default 0) are non-negative integers, applied after BM25 ranking. Alongside `count` (results in this page) and `results`, the response reports `total_matches` (all matches, before `limit`/`offset`), the `offset` used, and `next_offset` — pass it back as `offset` to fetch the next page. `next_offset` is `null` when there is nothing further (last page, an `offset` at or past the end, or an empty query) and when `limit` is `0`, which returns the counts with no results. Every call re-queries and re-ranks the live graph, so if nodes are added, removed or renamed between calls, later pages can repeat or skip entries.

</details>

<details>
<summary><strong>Discourse Graph Exploration</strong> — traverse relationships</summary>

| Tool | Description |
|------|-------------|
| `get_linked_nodes` | Outgoing references + incoming backlinks |
| `get_relationships` | Typed discourse relations (Supports, Opposes, Informs, etc.), both inferred from the grammar and stored as explicit records; each result tagged `origin: inferred｜stored｜both` |
| `create_discourse_relation` | Assert a typed relation between two nodes (on by default; disable with `DG_MCP_RELATION_WRITE=0`) |
| `get_node_neighborhood` | K-hop BFS traversal around a node |
| `get_node_images` | Extract image URLs from a node's content |

</details>

<details>
<summary><strong>Discourse Content & Analysis</strong> — sections, contributions, activity</summary>

| Tool | Description |
|------|-------------|
| `get_node_section` | Extract a specific template section (Summary, Evidence, etc.) |
| `get_researcher_contributions` | Nodes by author, or contributor stats |
| `catch_me_up` | User's recent activity: nodes, daily logs, pages touched |

</details>

<details>
<summary><strong>Discourse Query Builder</strong> — run structured queries</summary>

| Tool | Description |
|------|-------------|
| `run_discourse_query` | Execute a query builder query by block UID, with optional inputs and explicit reporting for unsupported selections |

</details>

<details>
<summary><strong>Pilot Analysis</strong> — understand pilot user feedback</summary>

| Tool | Description |
|------|-------------|
| `get_pilot_users` | List all pilot user pages with names and UIDs |
| `search_pilots_live` | Live layered search for a feature across pilot pages |
| `index_pilot_pages` | Build/update the knowledge index (auto-paginated) |
| `query_pilot_insights` | Query the index by pilot, topic, or both (instant) |
| `check_index_freshness` | Compare index to live data, find stale pilots |
| `deep_pilot_search` | Combined index + live search in one call |

</details>

<details>
<summary><strong>Indexing Pipeline (internal)</strong> — used by Claude during indexing, not called directly</summary>

| Tool | Description |
|------|-------------|
| `extract_pilot_data` | Fetch specific pilot pages chunked by section |
| `save_pilot_index` | Write classified data and rollups to the index file |

These are part of the indexing workflow. When you say "index all pilot pages", Claude orchestrates these automatically. You don't need to call them directly.

</details>

<details>
<summary><strong>Buffered Write Visibility</strong> — multi-batch Roam-native write approval</summary>

| Tool | Description |
|------|-------------|
| `propose_write_batch` | Buffer a same-parent append batch. Multiple batches to different parents coexist. |
| `propose_write` | Convenience wrapper: propose a single branch as a one-branch batch. |
| `get_pending_write_batch` | Poll a batch by ID. Returns `pending` while waiting, or `resolved` with `approved`/`rejected` after the user acts in Roam. |
| `clear_pending_write_batch` | Manually clear a batch (the Roam plugin handles this normally). |

Agents should propose ALL writes before polling for resolutions. After proposing, call `get_pending_write_batch(batchId)` to check the outcome.

</details>

---

## Architecture

```
Claude (any MCP client)
    |
    | stdio (JSON-RPC 2.0)
    v
discourse-graph-mcp
    |-- 23 Roam base tools (from @roam-research/roam-tools-core)
    |-- 22 Discourse Graph tools
    |-- 10 Canvas tools (on by default; DG_MCP_CANVAS_TOOLS=0 to disable)
    |-- 4 Buffered write-visibility tools
    |-- Write-visibility bridge (127.0.0.1:3597)
    |
    | HTTP to localhost
    v
Roam Desktop (Local API)        Roam Plugin (apps/roam/)
    v                               |
Your Roam Graph                     polls bridge, renders virtual blocks,
                                    approve/reject per batch

Local data:
    ~/.discourse-graph-mcp/pilot-index.json (knowledge index, never shared)
```

- Discourse graph tools are **read-only**. Writes use the Roam base tools.
- Auth reuses `~/.roam-tools.json` from `roam-mcp connect`. No separate setup.
- The knowledge index is local to your machine. It's a cache — rebuild anytime.
- The write-visibility bridge and Roam plugin enable in-graph approval for proposed writes.

---

## Known Limitations

- **Roam Desktop must be running.** Connects to the Local API on localhost.
- **Tree fetching is slow for large pages.** One API call per tree level per block. The knowledge index exists to do this work once. Tree-based tools now surface depth metadata when a page hits the traversal cap.
- **Some Datalog features don't work via Local API.** `pull`, `:keys`, and several `clojure.string` functions are unsafe or silently fail. The server works around this with tuple queries, regex-based matching, and JS-side filtering.
- **Query builder is not full browser parity.** Date conditions and context-dependent targets (`{current}`, `{this page}`, `{current user}`) are still unsupported.
- **Some query-builder selections are intentionally partial.** Unsupported selections are reported in the tool output instead of being silently dropped.

---

## Development

```bash
npm install

# Type check
npx tsc --noEmit --skipLibCheck

# Verify tools register
printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"test","version":"1.0.0"}}}\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}\n' | timeout 5 npx tsx src/index.ts 2>/dev/null
```

## License

MIT
