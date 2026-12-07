#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { getMcpConfig, RoamClient, tools as roamTools, routeToolCall } from "@roam-research/roam-tools-local";
import { RoamError } from "@roam-research/roam-tools-core";
import { createClient } from "./roam.js";
import {
  GetNodeTypesSchema, getNodeTypesDescription, handleGetNodeTypes,
} from "./tools/get-node-types.js";
import {
  GetAllDiscourseNodesSchema, getAllDiscourseNodesDescription, handleGetAllDiscourseNodes,
} from "./tools/get-all-discourse-nodes.js";
import {
  GetCandidateNodesSchema, getCandidateNodesDescription, handleGetCandidateNodes,
} from "./tools/get-candidate-nodes.js";
import {
  RunQuerySchema, runQueryDescription, handleRunQuery,
} from "./tools/run-query.js";
import {
  SearchNodesSchema, searchNodesDescription, handleSearchNodes,
} from "./tools/search-nodes.js";
import {
  GetNodeSchema, getNodeDescription, handleGetNode,
} from "./tools/get-node.js";
import {
  GetLinkedNodesSchema, getLinkedNodesDescription, handleGetLinkedNodes,
} from "./tools/get-linked-nodes.js";
import {
  GetRelationshipsSchema, getRelationshipsDescription, handleGetRelationships,
} from "./tools/get-relationships.js";
import {
  CreateRelationSchema, createRelationDescription, handleCreateRelation,
} from "./tools/create-relation.js";
import {
  GetNodeImagesSchema, getNodeImagesDescription, handleGetNodeImages,
} from "./tools/get-node-images.js";
import {
  GetNodeNeighborhoodSchema, getNodeNeighborhoodDescription, handleGetNodeNeighborhood,
} from "./tools/get-node-neighborhood.js";
import {
  GetResearcherContributionsSchema, getResearcherContributionsDescription, handleGetResearcherContributions,
} from "./tools/get-researcher-contributions.js";
import {
  GetNodeSectionSchema, getNodeSectionDescription, handleGetNodeSection,
} from "./tools/get-node-section.js";
import {
  CatchMeUpSchema, catchMeUpDescription, handleCatchMeUp,
} from "./tools/catch-me-up.js";
import {
  GetUsersSchema, getUsersDescription, handleGetUsers,
} from "./tools/get-users.js";
import {
  GetPilotUsersSchema, getPilotUsersDescription, handleGetPilotUsers,
} from "./tools/get-pilot-users.js";
import {
  GetPilotSupportSchema, getPilotSupportDescription, handleGetPilotSupport,
} from "./tools/get-pilot-support.js";
import {
  ExtractPilotDataSchema, extractPilotDataDescription, handleExtractPilotData,
} from "./tools/extract-pilot-data.js";
import {
  SavePilotIndexSchema, savePilotIndexDescription, handleSavePilotIndex,
} from "./tools/save-pilot-index.js";
import {
  QueryPilotInsightsSchema, queryPilotInsightsDescription, handleQueryPilotInsights,
} from "./tools/query-pilot-insights.js";
import {
  CheckIndexFreshnessSchema, checkIndexFreshnessDescription, handleCheckIndexFreshness,
} from "./tools/check-index-freshness.js";
import {
  DeepSearchSchema, deepSearchDescription, handleDeepSearch,
} from "./tools/deep-search.js";
import {
  IndexPilotPagesSchema, indexPilotPagesDescription, handleIndexPilotPages,
} from "./tools/index-pilot-pages.js";
import {
  ClearPendingWriteBatchSchema,
  GetPendingWriteBatchSchema,
  ProposeWriteBatchSchema,
  ProposeWriteSchema,
  clearPendingWriteBatchDescription,
  getPendingWriteBatchDescription,
  handleClearPendingWriteBatch,
  handleGetPendingWriteBatch,
  handleProposeWrite,
  handleProposeWriteBatch,
  proposeWriteBatchDescription,
  proposeWriteDescription,
} from "./tools/proposed-writes.js";
import { startWriteVisibilityBridge } from "./write-visibility.js";
import {
  CanvasListSchema, canvasListDescription, handleCanvasList,
  CanvasTypesSchema, canvasTypesDescription, handleCanvasTypes,
  CanvasReadSchema, canvasReadDescription, handleCanvasRead,
  CanvasCreateSchema, canvasCreateDescription, handleCanvasCreate,
  CanvasAddNodeSchema, canvasAddNodeDescription, handleCanvasAddNode,
  CanvasAddBlockSchema, canvasAddBlockDescription, handleCanvasAddBlock,
  CanvasConnectSchema, canvasConnectDescription, handleCanvasConnect,
  CanvasAddTextSchema, canvasAddTextDescription, handleCanvasAddText,
  CanvasCreateFrameSchema, canvasCreateFrameDescription, handleCanvasCreateFrame,
  CanvasMoveSchema, canvasMoveDescription, handleCanvasMove,
  CanvasDeleteSchema, canvasDeleteDescription, handleCanvasDelete,
  CanvasPageCreateSchema, canvasPageCreateDescription, handleCanvasPageCreate,
  CanvasPageRenameSchema, canvasPageRenameDescription, handleCanvasPageRename,
  CanvasPageDeleteSchema, canvasPageDeleteDescription, handleCanvasPageDelete,
  CanvasAddSubpageSchema, canvasAddSubpageDescription, handleCanvasAddSubpage,
  CanvasLinkSubpageSchema, canvasLinkSubpageDescription, handleCanvasLinkSubpage,
  CanvasAddGeoSchema, canvasAddGeoDescription, handleCanvasAddGeo,
  CanvasAddArrowSchema, canvasAddArrowDescription, handleCanvasAddArrow,
  CanvasAddImageSchema, canvasAddImageDescription, handleCanvasAddImage,
} from "./tools/canvas.js";

const server = new McpServer({
  name: "discourse-graph-mcp",
  version: "0.1.0",
});

// ── Tool-group toggles ───────────────────────────────────────────────
// All groups default OFF, so the server exposes only the discourse-read
// cluster: get_discourse_node_types, get_all_discourse_nodes, get_candidate_nodes, search_nodes,
// get_node, get_linked_nodes, get_relationships, get_node_neighborhood,
// get_node_section. Opt a group back in by setting its env var to one of
// 1/true/on/yes in the MCP server config:
//   DG_MCP_BASE_TOOLS             — re-export the base Roam tools (you likely
//                                   already run @roam-research/roam-mcp)
//   DG_MCP_EXTRA_DISCOURSE_TOOLS  — run_discourse_query, get_node_images,
//                                   get_researcher_contributions, catch_me_up,
//                                   get_users
//   DG_MCP_PILOT_TOOLS            — pilot-feedback indexing/analysis
//   DG_MCP_WRITE_TOOLS            — buffered propose/approve writes (needs the
//                                   companion Roam plugin)
// The canvas tools (read/write discourse-graph canvases via the Local API) and
// create_discourse_relation (writes stored relation records; see ADR-018) are
// ON by default; opt out with DG_MCP_CANVAS_TOOLS / DG_MCP_RELATION_WRITE set
// to 0/false/off/no.
const envOn = (name: string): boolean =>
  /^(1|true|on|yes)$/i.test(process.env[name] ?? "");
const envOff = (name: string): boolean =>
  /^(0|false|off|no)$/i.test(process.env[name] ?? "");
const ENABLE_BASE_TOOLS = envOn("DG_MCP_BASE_TOOLS");
const ENABLE_EXTRA_DISCOURSE_TOOLS = envOn("DG_MCP_EXTRA_DISCOURSE_TOOLS");
const ENABLE_PILOT_TOOLS = envOn("DG_MCP_PILOT_TOOLS");
const ENABLE_WRITE_TOOLS = envOn("DG_MCP_WRITE_TOOLS");
const ENABLE_RELATION_WRITE = !envOff("DG_MCP_RELATION_WRITE");
const ENABLE_CANVAS_TOOLS = !envOff("DG_MCP_CANVAS_TOOLS");

const CREATE_BLOCK_PREFERENCE_NOTE =
  "Direct graph mutation. For append-only child blocks where you want " +
  "Roam-side target visibility first, prefer propose_write_batch " +
  "(or propose_write for a single branch).";

type ToolResult = CallToolResult;

// ── Auto-loaded graph guidelines ──
// Fetched once per graph on first tool call, prepended to the response.

const guidelinesSent = new Set<string>();

// Mirrors response from data.ai.getGraphGuidelines (not exported by roam-tools-core)
type GuidelinesResponse = {
  guidelines: string | null;
  starredPages?: string[];
  todaysDailyNotePage?: string;
  aiUserDisplayName?: string;
  humanUserDisplayName?: string;
  accessLevel?: string;
};

async function getGuidelinesOnce(
  graph: string | undefined,
): Promise<string | null> {
  const { client, nickname } = await createClient(graph);
  if (guidelinesSent.has(nickname)) return null;
  guidelinesSent.add(nickname);

  const response = await client.call<GuidelinesResponse>(
    "data.ai.getGraphGuidelines",
    [],
  );
  const r = response.result;
  if (!r?.guidelines) return null;

  let text = `──── Graph guidelines auto-loaded ────\n`;
  text += `The following guidelines were fetched from the graph and will not be repeated on subsequent tool calls.\n\n`;
  text += r.guidelines;
  const meta: string[] = [];
  if (r.starredPages?.length)
    meta.push(`Starred pages: ${r.starredPages.join(", ")}`);
  if (r.todaysDailyNotePage)
    meta.push(`Today's daily note: ${r.todaysDailyNotePage}`);
  if (r.humanUserDisplayName)
    meta.push(`User: ${r.humanUserDisplayName}`);
  if (r.accessLevel)
    meta.push(`Access level: ${r.accessLevel}`);
  if (meta.length) text += `\n\n${meta.join("\n")}`;
  text += `\n──── End of graph guidelines ────`;

  return text;
}

const withClient = (
  handler: (
    client: RoamClient,
    nickname: string,
    args: Record<string, unknown>,
  ) => Promise<ToolResult>,
) => {
  return async (args: Record<string, unknown>) => {
    try {
      const graph =
        typeof args.graph === "string" ? args.graph : undefined;
      const { client, nickname } = await createClient(graph);
      const result = await handler(client, nickname, args);

      let guidelines: string | null = null;
      try { guidelines = await getGuidelinesOnce(graph); } catch { /* best-effort */ }

      const first = result.content[0];
      if (first && !result.isError && first.type === "text") {
        let prefix = `Roam graph: ${nickname}`;
        if (guidelines) prefix += `\n\n${guidelines}\n\n---`;
        first.text = `${prefix}\n\n${first.text}`;
      } else if (!result.isError) {
        let headerText = `Roam graph: ${nickname}`;
        if (guidelines) headerText += `\n\n${guidelines}\n\n---`;
        result.content.unshift({
          type: "text",
          text: headerText,
        });
      }

      return result;
    } catch (error) {
      const message =
        error instanceof RoamError
          ? JSON.stringify({ error: { code: error.code, message: error.message } }, null, 2)
          : error instanceof Error
            ? error.message
            : String(error);
      return {
        content: [{ type: "text" as const, text: message }],
        isError: true,
      };
    }
  };
};

// ── Roam base tools (re-exported from @roam-research/roam-tools-core) ──
// Off by default — enable with DG_MCP_BASE_TOOLS only if you are NOT already
// running the official @roam-research/roam-mcp (which ships these, newer).
if (ENABLE_BASE_TOOLS) for (const tool of roamTools) {
  server.registerTool(tool.name, {
    description:
      tool.name === "create_block"
        ? `${tool.description}\n\nPreference: ${CREATE_BLOCK_PREFERENCE_NOTE}`
        : tool.description,
    inputSchema: tool.schema,
  }, async (args) => {
    try {
      const result = await routeToolCall(tool.name, args);
      const graph = typeof args.graph === "string" ? args.graph : undefined;

      // get_graph_guidelines already returns the data — just mark as sent
      if (tool.name === "get_graph_guidelines") {
        try {
          const { nickname } = await createClient(graph);
          guidelinesSent.add(nickname);
        } catch { /* ignore */ }
        return result;
      }

      // Auto-load guidelines on first tool call for this graph.
      // Standalone tools (list_graphs, setup_new_graph) have no graph — createClient fails harmlessly.
      try {
        const guidelines = await getGuidelinesOnce(graph);

        if (guidelines && !result.isError) {
          const first = result.content?.[0];
          if (first?.type === "text") {
            first.text = `${guidelines}\n\n---\n\n${first.text}`;
          } else {
            result.content = [
              { type: "text" as const, text: guidelines },
              ...(result.content || []),
            ];
          }
        }
      } catch { /* best-effort */ }

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: message }],
        isError: true,
      };
    }
  });
}

// ── Discourse Graph tools ──

// Tool 1: Get discourse node type definitions
server.tool("get_discourse_node_types", getNodeTypesDescription,
  GetNodeTypesSchema.shape,
  withClient(async (client) => handleGetNodeTypes(client)),
);

// Tool 2: Get all discourse node instances
server.tool("get_all_discourse_nodes", getAllDiscourseNodesDescription,
  GetAllDiscourseNodesSchema.shape,
  withClient(async (client, _n, args) => {
    const since = typeof args.since === "string" ? args.since : undefined;
    return handleGetAllDiscourseNodes(client, since);
  }),
);

// Candidate nodes: blocks staged with a type's candidate tag, not yet
// promoted to formal node pages (get_all_discourse_nodes misses these).
server.tool("get_candidate_nodes", getCandidateNodesDescription,
  GetCandidateNodesSchema.shape,
  withClient(async (client, _n, args) => handleGetCandidateNodes(client, args)),
);

// Tool 3: Run a discourse query by block UID (extra; off by default)
if (ENABLE_EXTRA_DISCOURSE_TOOLS) server.tool("run_discourse_query", runQueryDescription,
  RunQuerySchema.shape,
  withClient(async (client, _n, args) =>
    handleRunQuery(
      client,
      args.query_uid as string,
      typeof args.inputs === "object" && args.inputs !== null
        ? (args.inputs as Record<string, string | number>)
        : undefined,
    ),
  ),
);

// Tool 4: Search nodes by keyword
server.tool("search_nodes", searchNodesDescription,
  SearchNodesSchema.shape,
  withClient(async (client, _n, args) =>
    handleSearchNodes(
      client,
      args.query as string,
      typeof args.node_type_format === "string" ? args.node_type_format : undefined,
      typeof args.limit === "number" ? args.limit : 50,
      typeof args.offset === "number" ? args.offset : 0,
    ),
  ),
);

// Tool 5: Get node details by UID
server.tool("get_node", getNodeDescription,
  GetNodeSchema.shape,
  withClient(async (client, _n, args) =>
    handleGetNode(
      client,
      args.uid as string,
      typeof args.max_depth === "number" ? args.max_depth : undefined,
    ),
  ),
);

// Tool 6: Get linked nodes (references + backlinks)
server.tool("get_linked_nodes", getLinkedNodesDescription,
  GetLinkedNodesSchema.shape,
  withClient(async (client, _n, args) =>
    handleGetLinkedNodes(
      client,
      args.uid as string,
      typeof args.direction === "string" ? args.direction : "both",
    ),
  ),
);

// Tool 7: Get typed discourse relations for a node
server.tool("get_relationships", getRelationshipsDescription,
  GetRelationshipsSchema.shape,
  withClient(async (client, _n, args) =>
    handleGetRelationships(client, args.uid as string),
  ),
);

// Tool 7b: Create a stored discourse relation (write; on by default — ADR-018)
if (ENABLE_RELATION_WRITE) server.tool("create_discourse_relation", createRelationDescription,
  CreateRelationSchema.shape,
  withClient(async (client, _n, args) =>
    handleCreateRelation(client, args as Parameters<typeof handleCreateRelation>[1]),
  ),
);

// Tool 8: Get images from a node's content (extra; off by default)
if (ENABLE_EXTRA_DISCOURSE_TOOLS) server.tool("get_node_images", getNodeImagesDescription,
  GetNodeImagesSchema.shape,
  withClient(async (client, _n, args) =>
    handleGetNodeImages(
      client,
      args.uid as string,
      typeof args.max_depth === "number" ? args.max_depth : undefined,
      args.include_image_content === true,
      typeof args.image_limit === "number" ? args.image_limit : undefined,
      typeof args.max_image_bytes === "number" ? args.max_image_bytes : undefined,
    ),
  ),
);

// Tool 9: K-hop neighborhood traversal
server.tool("get_node_neighborhood", getNodeNeighborhoodDescription,
  GetNodeNeighborhoodSchema.shape,
  withClient(async (client, _n, args) =>
    handleGetNodeNeighborhood(
      client,
      args.uid as string,
      typeof args.depth === "number" ? args.depth : 1,
      typeof args.direction === "string" ? args.direction : "both",
    ),
  ),
);

// Tool 10: Researcher contributions (extra; off by default)
if (ENABLE_EXTRA_DISCOURSE_TOOLS) server.tool("get_researcher_contributions", getResearcherContributionsDescription,
  GetResearcherContributionsSchema.shape,
  withClient(async (client, _n, args) =>
    handleGetResearcherContributions(
      client,
      typeof args.author === "string" ? args.author : undefined,
      typeof args.node_type_format === "string" ? args.node_type_format : undefined,
      typeof args.limit === "number" ? args.limit : 100,
    ),
  ),
);

// Tool 11: Get a specific section from a discourse node's template
server.tool("get_node_section", getNodeSectionDescription,
  GetNodeSectionSchema.shape,
  withClient(async (client, _n, args) =>
    handleGetNodeSection(
      client,
      args.uid as string,
      args.section as string,
      typeof args.max_depth === "number" ? args.max_depth : undefined,
    ),
  ),
);

// Tool 12: Catch me up on a user's recent activity (extra; off by default)
if (ENABLE_EXTRA_DISCOURSE_TOOLS) server.tool("catch_me_up", catchMeUpDescription,
  CatchMeUpSchema.shape,
  withClient(async (client, _n, args) =>
    handleCatchMeUp(
      client,
      args.author as string,
      typeof args.days === "number" ? args.days : 7,
    ),
  ),
);

// Tool 13: List all graph users (extra; off by default)
if (ENABLE_EXTRA_DISCOURSE_TOOLS) server.tool("get_users", getUsersDescription,
  GetUsersSchema.shape,
  withClient(async (client) => handleGetUsers(client)),
);

// ── Pilot-analysis tools (off by default; enable with DG_MCP_PILOT_TOOLS) ──
if (ENABLE_PILOT_TOOLS) {

// Tool 14: Get all pilot users
server.tool("get_pilot_users", getPilotUsersDescription,
  GetPilotUsersSchema.shape,
  withClient(async (client) => handleGetPilotUsers(client)),
);

// ── Pilot Analysis — User-facing ──

// Search pilot pages live for a specific feature
server.tool("search_pilots_live", getPilotSupportDescription,
  GetPilotSupportSchema.shape,
  withClient(async (client, _n, args) =>
    handleGetPilotSupport(
      client,
      args.feature as string,
      Array.isArray(args.search_terms) ? args.search_terms as string[] : undefined,
      typeof args.max_depth === "number" ? args.max_depth : undefined,
    ),
  ),
);

// Build/update the pilot knowledge index (auto-paginated)
server.tool("index_pilot_pages", indexPilotPagesDescription,
  IndexPilotPagesSchema.shape,
  withClient(async (client, _n, args) =>
    handleIndexPilotPages(
      client,
      typeof args.batch_size === "number" ? args.batch_size : undefined,
      typeof args.offset === "number" ? args.offset : undefined,
      typeof args.max_depth === "number" ? args.max_depth : undefined,
    ),
  ),
);

// Query pilot insights from the knowledge index
server.tool("query_pilot_insights", queryPilotInsightsDescription,
  QueryPilotInsightsSchema.shape,
  async (args) => {
    try {
      return await handleQueryPilotInsights(args as Record<string, unknown>);
    } catch (error) {
      return {
        content: [{ type: "text" as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  },
);

// Check if the knowledge index is up to date
server.tool("check_index_freshness", checkIndexFreshnessDescription,
  CheckIndexFreshnessSchema.shape,
  withClient(async (client) => handleCheckIndexFreshness(client)),
);

// Combined index + live search in one call
server.tool("deep_pilot_search", deepSearchDescription,
  DeepSearchSchema.shape,
  withClient(async (client, _n, args) =>
    handleDeepSearch(
      client,
      args.query as string,
      Array.isArray(args.search_terms) ? args.search_terms as string[] : undefined,
      typeof args.skip_live_search === "boolean" ? args.skip_live_search : undefined,
    ),
  ),
);

// ── Pilot Analysis — Indexing pipeline internals ──
// These are used by Claude during the indexing workflow, not invoked directly by users.

// Extract specific pilot pages (used internally by index_pilot_pages flow)
server.tool("extract_pilot_data", extractPilotDataDescription,
  ExtractPilotDataSchema.shape,
  withClient(async (client, _n, args) =>
    handleExtractPilotData(
      client,
      Array.isArray(args.pilot_uids) ? args.pilot_uids as string[] : undefined,
      typeof args.max_depth === "number" ? args.max_depth : undefined,
    ),
  ),
);

// Save classified data to the index file (called by Claude after classifying)
server.tool("save_pilot_index", savePilotIndexDescription,
  SavePilotIndexSchema.shape,
  async (args) => {
    try {
      return await handleSavePilotIndex(args as Record<string, unknown>);
    } catch (error) {
      return {
        content: [{ type: "text" as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  },
);

} // end pilot-analysis tools (DG_MCP_PILOT_TOOLS)

// ── Buffered write-visibility tools (off by default; DG_MCP_WRITE_TOOLS) ──
if (ENABLE_WRITE_TOOLS) {

server.tool("propose_write_batch", proposeWriteBatchDescription,
  ProposeWriteBatchSchema.shape,
  async (args) => {
    try {
      const graph =
        typeof args.graph === "string" ? args.graph : undefined;
      const { nickname } = await createClient(graph);

      return await handleProposeWriteBatch({
        graph,
        graphNickname: nickname,
        parentUid: args.parentUid as string,
        writes: args.writes as Array<{ label?: string; markdown: string }>,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: message }],
        isError: true,
      };
    }
  },
);

server.tool("propose_write", proposeWriteDescription,
  ProposeWriteSchema.shape,
  async (args) => {
    try {
      const graph =
        typeof args.graph === "string" ? args.graph : undefined;
      const { nickname } = await createClient(graph);

      return await handleProposeWrite({
        graph,
        graphNickname: nickname,
        parentUid: args.parentUid as string,
        markdown: args.markdown as string,
        label: typeof args.label === "string" ? args.label : undefined,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text" as const, text: message }],
        isError: true,
      };
    }
  },
);

server.tool("get_pending_write_batch", getPendingWriteBatchDescription,
  GetPendingWriteBatchSchema.shape,
  async (args) =>
    await handleGetPendingWriteBatch({
      batchId: typeof args.batchId === "string" ? args.batchId : undefined,
    }),
);

server.tool("clear_pending_write_batch", clearPendingWriteBatchDescription,
  ClearPendingWriteBatchSchema.shape,
  async (args) =>
    await handleClearPendingWriteBatch({
      batchId: typeof args.batchId === "string" ? args.batchId : undefined,
    }),
);

} // end buffered write-visibility tools (DG_MCP_WRITE_TOOLS)

// ── Canvas tools (on by default; disable with DG_MCP_CANVAS_TOOLS=0) ──
// Read/write discourse-graph canvases (tldraw boards in Roam page props).
// Writes go directly through data.page.update (page-level props), not the
// markdown-branch write-visibility bridge.
if (ENABLE_CANVAS_TOOLS) {

server.tool("canvas_list", canvasListDescription, CanvasListSchema.shape,
  withClient(async (client, nickname) => handleCanvasList(client, nickname)),
);

server.tool("canvas_types", canvasTypesDescription, CanvasTypesSchema.shape,
  withClient(async (client, nickname) => handleCanvasTypes(client, nickname)),
);

server.tool("canvas_read", canvasReadDescription, CanvasReadSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasRead(client, nickname, args)),
);

server.tool("canvas_create", canvasCreateDescription, CanvasCreateSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasCreate(client, nickname, args)),
);

server.tool("canvas_add_node", canvasAddNodeDescription, CanvasAddNodeSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasAddNode(client, nickname, args)),
);

server.tool("canvas_add_block", canvasAddBlockDescription, CanvasAddBlockSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasAddBlock(client, nickname, args)),
);

server.tool("canvas_connect", canvasConnectDescription, CanvasConnectSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasConnect(client, nickname, args)),
);

server.tool("canvas_add_text", canvasAddTextDescription, CanvasAddTextSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasAddText(client, nickname, args)),
);

server.tool("canvas_create_frame", canvasCreateFrameDescription, CanvasCreateFrameSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasCreateFrame(client, nickname, args)),
);

server.tool("canvas_move", canvasMoveDescription, CanvasMoveSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasMove(client, nickname, args)),
);

server.tool("canvas_delete", canvasDeleteDescription, CanvasDeleteSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasDelete(client, nickname, args)),
);

server.tool("canvas_page_create", canvasPageCreateDescription, CanvasPageCreateSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasPageCreate(client, nickname, args)),
);

server.tool("canvas_page_rename", canvasPageRenameDescription, CanvasPageRenameSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasPageRename(client, nickname, args)),
);

server.tool("canvas_page_delete", canvasPageDeleteDescription, CanvasPageDeleteSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasPageDelete(client, nickname, args)),
);

server.tool("canvas_add_subpage", canvasAddSubpageDescription, CanvasAddSubpageSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasAddSubpage(client, nickname, args)),
);

server.tool("canvas_link_subpage", canvasLinkSubpageDescription, CanvasLinkSubpageSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasLinkSubpage(client, nickname, args)),
);

server.tool("canvas_add_geo", canvasAddGeoDescription, CanvasAddGeoSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasAddGeo(client, nickname, args)),
);

server.tool("canvas_add_arrow", canvasAddArrowDescription, CanvasAddArrowSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasAddArrow(client, nickname, args)),
);

server.tool("canvas_add_image", canvasAddImageDescription, CanvasAddImageSchema.shape,
  withClient(async (client, nickname, args) => handleCanvasAddImage(client, nickname, args)),
);

} // end canvas tools (DG_MCP_CANVAS_TOOLS)

async function main() {
  try {
    await getMcpConfig();
  } catch (error) {
    if (error instanceof RoamError && error.code === "CONFIG_TOO_NEW") {
      console.error(error.message);
      process.exit(1);
    }
  }

  if (ENABLE_WRITE_TOOLS) await startWriteVisibilityBridge();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Discourse Graph MCP server running");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
