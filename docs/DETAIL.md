# Requirements list

**dsh-meegle** adds a Feishu Project (Meegle) requirements list to DeepSeek Harness.

## Setup

1. Install and log in to the official Meegle CLI:

   ```sh
   npm install -g @lark-project/meegle
   meegle auth login --host project.feishu.cn
   ```

2. Open the **dsh-meegle** configuration on the DSH Plugins page and fill in `projectKey` (your Feishu Project space key or simpleName). Optionally set `viewId` to read a saved personal view; leave it empty to query requirements you participate in.
3. Optionally set `projectName`, `simpleName`, `cacheTtlMs`, `timeoutMs`, `nodePath`, `meegleEntry` or a custom `startPrompt`.

## Use

- Click the **Requirements** icon in the left sidebar.
- Search by requirement name or ID, filter by type / business line / stage, and sort by priority or update time.
- Click a requirement title to open it in Feishu Project.
- Click **Start** to open a blank DSH session in the current or most recent workspace with the requirement details prefilled in the composer. The draft is not sent automatically; an existing unsent draft in a reused blank session is replaced.

## Data and limits

Queries are read-only and run through the local `meegle` CLI; OAuth credentials stay in the CLI store. The plugin has no telemetry and caches the list in Host memory for 60 seconds. Only active-stage requirements are listed; completed items count toward the total. Related defects and in-progress state are not shown in this version.
