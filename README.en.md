# dsh-meegle

A Feishu Project (Meegle) requirements list for DeepSeek Harness (DSH).

Open the **Requirements** panel from the DSH left sidebar to browse the requirements you participate in on Feishu Project. Search, filter by type/business line/stage, sort by priority or update time, and start a DSH session from a requirement.

## Features

- **Requirements list**: shows requirements in active stages only (需求池 / 待排期 / 规划中 / 待评审 / 技术方案评审 / UI设计 / 实现中 / 开发测试支持 / UAT验收 / 待上线); the total count includes completed requirements.
- **Search and filters**: search by requirement name or ID; filter by requirement type, business line and stage.
- **Sorting**: by priority (Top → High → Middle → Low) or update time.
- **Start**: opens a blank session in the current or most recent workspace and prefills the composer with the requirement title, Feishu Project link, stage, business line and priority. It does not send the message automatically. When an existing blank session is reused, its unsent draft is replaced.
- **Optional personal view**: set `viewId` to read a specific view; when empty, an MQL query returns requirements you participate in (`array_contains(all_participate_persons(), current_login_user())`).
- **Bilingual UI**: 中文 / English.

## Requirements

- DeepSeek Harness `^0.4.0-rc.2` (tested against this version).
- Node.js 22+.
- The official [Meegle CLI](https://github.com/larksuite/meegle-cli) (`@lark-project/meegle`) installed and logged in:

```sh
npm install -g @lark-project/meegle
meegle auth login --host project.feishu.cn
meegle auth status
```

## Install

DSH Desktop: open **Plugins → Add plugin**, enter `dsh-meegle`, install and enable it.

DSH CLI:

```sh
dsh plugin --profile web add dsh-meegle
```

Replace `web` with your profile name (desktop usually uses `desktop`).

Refresh the DSH window after installation; a **Requirements** icon appears in the left sidebar. On first open, if no Feishu Project space is configured yet, the panel shows a setup hint.

## Configuration

Prefer the `dsh-meegle` configuration form on the DSH Plugins page:

| Key | Default | Meaning |
| --- | --- | --- |
| `projectKey` | empty (required) | Feishu Project space key or simpleName, e.g. the space segment in `https://project.feishu.cn/<simple_name>/...` |
| `projectName` | `飞书项目` | Project name shown in the panel subtitle |
| `simpleName` | same as `projectKey` | Space simple_name used to build requirement links |
| `host` | `project.feishu.cn` | Feishu Project host |
| `viewId` | empty | Optional Feishu Project view ID; when empty, requirements you participate in are queried via MQL |
| `cacheTtlMs` | `60000` | List cache lifetime in milliseconds |
| `timeoutMs` | `120000` | Per-query timeout in milliseconds |
| `nodePath` | `node` | Node executable used to run meegle.js |
| `meegleEntry` | empty | Optional absolute path to meegle.js; auto-detected from the npm global directory when empty |
| `startPrompt` | see `src/index.js` | Prompt template used by **Start**; supports `{title}` `{url}` `{stage}` `{businessLine}` `{priority}` `{id}` |

You can also override the plugin config in the profile's `cordis.patch.yml`:

```yaml
- id: dsh-meegle
  name: dsh-meegle
  config:
    projectKey: your-project-simple-name
    projectName: My Feishu Project
    # viewId: optional-view-id
```

## Data and privacy

- The plugin performs read-only queries through the local `meegle` CLI. It never reads, stores or forwards OAuth credentials; the CLI manages them itself.
- No telemetry and no other network destinations.
- The requirement list is cached in Host process memory only (60 seconds by default); **Refresh** bypasses the cache.
- The plugin does not create or modify Feishu data; **Start** only affects the local DSH session composer draft.

## Known limitations

- Only active-stage requirements are listed; completed, released or terminated items only contribute to the total count.
- Related defects are not shown in this first version.
- In-progress/started state is not persisted.
- **Start** neither sends the message nor switches workspaces; DSH reports the error when no workspace is available.
- Requires a logged-in local `meegle` CLI; run `meegle auth login` again when the token expires.
- UI copy supports Chinese and English; raw error messages from the `meegle` CLI are shown as returned.

## Development

```sh
npm install
npm run check
npm test
npm run pack:check
```

Tests use an offline fake meegle CLI and do not require a real Feishu Project account.

## License

This project is licensed under **MITNA-1.0 (MIT + NO ANTHROPIC License)**. See [LICENSE](LICENSE) for the full terms; the SPDX identifier is `LicenseRef-MITNA-1.0`.

It is a permissive MIT-style license with an exclusion for Anthropic, its affiliates, and Claude/Anthropic processing pipelines. It is not an OSI-approved open source license.

## Before publishing

- After publishing to npm and creating the GitHub repository, add repository/homepage and screenshots metadata.
