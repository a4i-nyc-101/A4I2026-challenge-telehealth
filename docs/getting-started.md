# Getting Started & Team Runbook

## Step 0: Organize Your Team

1. **Pick a team lead** and **a repo owner**.
2. **Choose your state and track** in five minutes (see [`docs/bqml-and-data.md`](bqml-and-data.md#pre-staged-states-6-state-starter-pack) and [`docs/challenge-guide.md`](challenge-guide.md#three-tracks-one-architecture)).
3. **Split into four parallel lanes:**

### Data lane (2 to 3 people)
- Run [`notebooks/c_telehealth_01_load_explore.ipynb`](../notebooks/c_telehealth_01_load_explore.ipynb) (or `bash scripts/load.sh <STATE>`) to load and validate `a4i_telehealth`.
- Build your leakage-free, collinearity-free, race-free feature view (`Section 13`), train your BigQuery ML model (`CREATE OR REPLACE MODEL`), check `ML.EVALUATE`, and hand the exact `ML.EXPLAIN_PREDICT` SQL to the agent lane early.
- Compute spatial proximity to active safety-net clinics and 10-year closures (`ST_DISTANCE`).
- Run the post-output **Equity Audit** (`Section 11`) joining `audit_*` demographic shares to your prioritized tracts.

### Agent lane (2 to 3 people)
- Build the Python ADK agent in [`agent/`](../agent/README.md) consuming at least one Google-managed MCP server and at least one custom tool invoking `ML.EXPLAIN_PREDICT`.
- Encode intervention decision rules so the agent never recommends video-only solutions in double-jeopardy offline deserts without connectivity.
- Deploy early to **Cloud Run** or **Agent Runtime**.

### Front end lane (2 people)
Three interface routes — pick deliberately and be ready to explain who your target user is:

| Option | Strength | Trade-off |
|---|---|---|
| **`adk web`** | Fastest. Built in, works immediately, and where to start | Developer tool look and feel. Weak as a final product story unless justified |
| **Gemini Enterprise** | Clean internal staff UX over Agent Runtime with minimal front-end code | Serves **internal** staff rather than the public (fits a state analyst persona well if stated on purpose) |
| **Custom web / mobile UI** | Full control: an interactive tract allocation table or map displaying `ML.EXPLAIN_PREDICT` drivers beats a raw chat log | Most work. Scope tightly so it finishes on time |

- **Do not wait for a working agent.** Mock the response schema first and swap in the live endpoint once deployed.
- **Test end to end before recording the demo.**

### Story lane (1 to 2 people, starting at minute zero)
Upload **four required artifacts** to https://portal.angelhack.com/a4i-console before deadline:
1. **Public GitHub repository link**
2. **Google Skills project link** (with live deployed agent)
3. **Pitch deck** (problem, state & track, `ML.EVALUATE` honesty, plain-words data provenance, `audit_*` Equity Audit results, and limitations)
4. **Pitch video (maximum 3 minutes)**: narrated screen-share walkthrough of a live run of your deployed agent

Judges score asynchronously from those four artifacts alone, with no live table Q&A.

---

## Step 1: Create the Team Repository

**Repo owner only:**
1. Click **Use this template** -> **Create a new repository** *(or **Fork** if unavailable)*.
2. Name it after your team, choose **Public**, and click **Create repository**.
3. Go to **Settings -> Collaborators** and add every teammate's GitHub username.
4. Share the repository URL with the team.

---

## Step 2: Get Into Your Google Cloud Project

Follow your facilitator's instructions to open your shared Google Skills project (**one project per team**). Everyone shares Owner access and sees the same BigQuery datasets, so coordinate dataset, model, and Cloud Run service names.

---

## Step 3: Get Into Cloud Shell & Branching Workflow

**Cloud Shell** (or your venue's Antigravity workstation) comes preinstalled with `gcloud`, `bq`, Python, Node, `git`, Docker, and the Antigravity CLI (`agy`).

1. In the Google Cloud console, click the **terminal icon (`>_`)** in the top right.
2. Clone your team's repository and open it in Cloud Shell Editor:
   ```bash
   git clone https://github.com/YOUR-TEAM/YOUR-REPO.git
   cd YOUR-REPO
   cloudshell workspace .
   ```
3. Create one branch per lane so teammates don't collide on `main`:
   ```bash
   git checkout -b data        # or agent, frontend, story
   ```
   Merge into `main` whenever your lane produces an interface another lane needs (such as `ML.EXPLAIN_PREDICT` SQL or the deployed agent URL). Keep files inside `$HOME`, which persists across Cloud Shell restarts.

References: [Using Cloud Shell](https://docs.cloud.google.com/shell/docs/using-cloud-shell) · [Cloud Shell Editor overview](https://docs.cloud.google.com/shell/docs/editor-overview)

### Antigravity IDE & CLI (`agy`)

Antigravity is Google's agentic coding environment, available in two forms:
- **Antigravity IDE:** Launched from your Google Skills lab environment; reads your repo, proposes reviewable multi-file edits, runs terminal commands, and tests in a browser.
- **Antigravity CLI (`agy`):** Preinstalled in Cloud Shell:
  ```bash
  agy
  ```
  Useful for scaffolding ADK boilerplate, wrapping `ML.EXPLAIN_PREDICT` inside Python tools, iterating on SQL views/joins, and debugging tracebacks (use `/diff` to review edits and `/permissions` to control autonomy).

References: [Antigravity getting started](https://antigravity.google/docs/getting-started) · [IDE overview](https://antigravity.google/docs/ide/overview/) · [CLI install & auth](https://antigravity.google/docs/cli/install) · [CLI hands-on codelab](https://codelabs.developers.google.com/antigravity-cli-hands-on)

---

## Step 4: Load the Data

### Option A: Colab Enterprise (Interactive)
1. In the Google Cloud console, open **Colab Enterprise** and accept any **Enable APIs** prompts (seeing two prompts on a fresh project is expected).
2. Go to **My Notebooks -> Import -> Cloud Storage** and paste:
   ```text
   class-demo/a4i-2026/notebooks/challenge-telehealth/c_telehealth_01_load_explore.ipynb
   ```
   *(Fallback: download from https://storage.googleapis.com/class-demo/a4i-2026/notebooks/challenge-telehealth/c_telehealth_01_load_explore.ipynb or use [`notebooks/c_telehealth_01_load_explore.ipynb`](../notebooks/c_telehealth_01_load_explore.ipynb) via **Import -> Upload**.)*
3. Set `STATE` (`MS`, `AL`, `GA`, `TX`, `CA`, or `NY`) in the first code cell and run top to bottom. Section 2 demonstrates Simpson's paradox and `R^2 = 1.0` leakage, Section 12 validates every table, and Section 13 defines the BQML model.

### Option B: Headless CLI Fallback (`scripts/load.sh` / `scripts/load_all_states.sh`)
```bash
bash scripts/load.sh                 # defaults to MS (Mississippi) -> a4i_telehealth
bash scripts/load.sh CA              # or AL, GA, TX, NY
bash scripts/load.sh --list          # list all six pre-staged states

# Multi-state loader + Section 13 BigQuery ML pipeline
bash scripts/load_all_states.sh --with-bqml
bash scripts/load_all_states.sh --with-candidates
```
Invoke with `bash` so file permissions never block execution. Every run uses `--replace`, making re-runs and state switches safe. See [`scripts/README.md`](../scripts/README.md) for details.
