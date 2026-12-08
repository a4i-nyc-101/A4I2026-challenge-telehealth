# System Architecture & Cloud Run Deployment

The Digital Connectivity & Telehealth Access Equity platform implements the Section 13 BigQuery ML pipeline from [`notebooks/c_telehealth_01_load_explore.ipynb`](../notebooks/c_telehealth_01_load_explore.ipynb) and runs as a **3-service Google Cloud Run stack** serving Web, native iOS, native Android, and external Streamable HTTP MCP clients.

## Architecture Diagram

```mermaid
flowchart LR
  subgraph Ingest["1. Data Ingestion"]
    PQ["data/*.parquet<br/>(5 tables · 6 states)"]
    LD_ALL["scripts/load_all_states.sh<br/>(6 state datasets)"]
    LD_ONE["scripts/load.sh · Notebook 01<br/>(single-state a4i_telehealth)"]
    PQ --> LD_ALL
    PQ --> LD_ONE
  end

  subgraph BQ["2. BigQuery & BigQuery ML (US)"]
    TBL["5 Core Tables<br/>a4i_telehealth_&lt;state&gt;"]
    VIEW["v_tract_training_features<br/>(9 Section 13 features · ST_DISTANCE)"]
    MODEL["checkup_gap_model<br/>LINEAR_REG (L2=0.1)<br/>ML.EVALUATE · ML.EXPLAIN_PREDICT<br/>ML.GLOBAL_EXPLAIN · ML.FEATURE_INFO"]
    TBL --> VIEW --> MODEL
  end

  subgraph CloudRun["3. Google Cloud Run Services (us-central1)"]
    API["a4i-telehealth-viz (Node 22)<br/>Web UI + /api/v1/* REST API<br/>Allocation · Equity Audit · /api/v1/chat"]
    AGENT["a4i-telehealth-agent (Python 3.12)<br/>Google ADK api_server<br/>Gemini 2.5 Flash (Vertex AI)"]
    MCP["a4i-telehealth-mcp (Python 3.12)<br/>Streamable HTTP MCP (/mcp)<br/>8 Tools · 2 Resources"]
    BQMCP["Google-Managed BigQuery MCP<br/>bigquery.googleapis.com/mcp"]
  end

  subgraph Clients["4. Multi-Platform Clients"]
    WEBUI["Web Explorer (/) &amp;<br/>Budget &amp; Equity (/agent)<br/>Google Maps JS API"]
    IOS["iOS App (ios/)<br/>SwiftUI + MapKit + Agent Chat"]
    AND["Android App (android/)<br/>Kotlin + Jetpack Compose + Agent Chat"]
    EXT["External MCP Clients<br/>(Streamable HTTP /mcp)"]
  end

  LD_ALL --> TBL
  LD_ONE --> TBL
  LD_ALL -. "--with-bqml<br/>(sql/bqml_pipeline.sql)" .-> VIEW
  LD_ALL -. "--with-bqml" .-> MODEL
  TBL --> API
  VIEW --> API
  MODEL --> API
  API -- "POST /run<br/>(AGENT_API_URL)" --> AGENT
  AGENT -- "McpToolset<br/>(BUDGET_EQUITY_MCP_URL)" --> MCP
  AGENT -- "McpToolset<br/>(auto-refreshing ADC)" --> BQMCP
  MCP -- "REST (/api/v1/*)<br/>(TELEHEALTH_API_BASE_URL)" --> API
  BQMCP --> TBL
  API --> WEBUI
  API --> IOS
  API --> AND
  EXT --> MCP
```

## Live Cloud Run Deployment (`qwiklabs-gcp-00-1dc41a6f5026`, `us-central1`)

| Service | Live URL | Role |
|---|---|---|
| **Web + Mobile REST API** (`a4i-telehealth-viz`) | https://a4i-telehealth-viz-vxllwpvksq-uc.a.run.app | Serves `/` (Deep Dive Data Explorer) and `/agent` (Budget & Equity workspace, both powered by Google Maps JS API) plus `/api/v1/*` for Web, iOS, and Android; proxies `POST /api/v1/chat` to `a4i-telehealth-agent` (`agentSource: "adk-mcp"`) with automatic `bigquery-grounded` fallback |
| **Google ADK Agent** (`a4i-telehealth-agent`) | https://a4i-telehealth-agent-vxllwpvksq-uc.a.run.app | Runs `adk api_server` ([`agent/agent.py`](../agent/agent.py), Gemini 2.5 Flash via Vertex AI) connected to both `a4i-telehealth-mcp` and Google's managed BigQuery MCP (`https://bigquery.googleapis.com/mcp`) |
| **Standalone MCP Server** (`a4i-telehealth-mcp`) | https://a4i-telehealth-mcp-vxllwpvksq-uc.a.run.app/mcp (health: `/health`) | Stateless Streamable HTTP MCP server ([`agent/mcp_server.py`](../agent/mcp_server.py)) exposing 8 budget, equity, tract explainability, county decision, BQML, and Google Routes tools + 2 MCP resources |

## Deploy or Update the 3-Service Stack

```bash
# 1. Build shared Python image & deploy a4i-telehealth-mcp + a4i-telehealth-agent
bash agent/deploy-cloudrun.sh

# 2. Deploy Web + Mobile REST API wired to the live ADK + MCP agent
AGENT_API_URL=https://a4i-telehealth-agent-vxllwpvksq-uc.a.run.app \
  AGENT_APP_NAME=agent \
  bash web/deploy-cloudrun.sh
```

## Technology Stack

| Component | Role |
|---|---|
| **ADK** (Agent Development Kit) | Python planning agent (`agent/agent.py`) orchestrating tool calls and multi-turn policy reasoning |
| **Gemini** | Synthesizing `ML.EXPLAIN_PREDICT` attributions, weighing budget trade-offs, and drafting board grant memos |
| **BigQuery & BigQuery ML** | Hosts the five core tables (`a4i_telehealth_<state>`) and trains/serves `CREATE MODEL` + `ML.EXPLAIN_PREDICT` |
| **Google-managed MCP server** | BigQuery built-in MCP server (`https://bigquery.googleapis.com/mcp`, or MCP Toolbox for Databases) |
| **Custom MCP server & tools** | `agent/mcp_server.py` + `agent/bq_tools.py` wrapping `ML.EXPLAIN_PREDICT`, intervention matching, budget optimization, equity audits, and Google Routes drive-time evaluation |
| **Google Cloud Run** | Hosts `a4i-telehealth-viz`, `a4i-telehealth-agent`, and `a4i-telehealth-mcp` |

### MCP Server & Custom Tool Notes

- **BigQuery's built-in MCP server** handles quick schema inspection and ad-hoc tract queries cleanly.
- **[MCP Toolbox for Databases](https://github.com/googleapis/mcp-toolbox)** lets teams expose parameterized SQL tools over BigQuery (set `--min-instances=1` on Cloud Run to avoid demo cold starts).
- **Custom domain tools** go beyond generic table reads by calling `ML.EXPLAIN_PREDICT`, inspecting top local feature attributions per tract, combining them with spatial clinic/closure proximity (`ST_DISTANCE`), and enforcing Double-Jeopardy intervention guardrails.

See also: [`agent/README.md`](../agent/README.md) · [`web/README.md`](../web/README.md) · [`ios/README.md`](../ios/README.md) · [`android/README.md`](../android/README.md)
