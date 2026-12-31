# dsh-meegle

飞书项目（Meegle）需求单列表，DeepSeek Harness（DSH）插件。

在 DSH 左侧栏打开「需求单列表」面板，读取当前用户在飞书项目里参与的需求；支持搜索、按需求类型/业务线/阶段筛选、按优先级/更新时间排序，并可一键打开 DSH 会话处理某条需求。

## 功能

- **需求列表**：只展示活跃阶段的需求（需求池 / 待排期 / 规划中 / 待评审 / 技术方案评审 / UI设计 / 实现中 / 开发测试支持 / UAT验收 / 待上线），总数包含已完成需求。
- **搜索与筛选**：按需求名称或 ID 搜索，按需求类型、业务线、阶段筛选。
- **排序**：按优先级（Top → High → Middle → Low）或更新时间。
- **开始处理**：点「开始」会打开当前或最近工作区的空白会话，把需求标题、飞书项目链接、阶段、业务线、优先级预填到输入框；不会自动发送。复用已有空白会话时，会替换该会话里尚未发送的草稿。
- **可选个人视图**：配置 `viewId` 时读取指定视图；留空时用 MQL 查询「我参与的需求」（`array_contains(all_participate_persons(), current_login_user())`）。
- **双语界面**：中文 / English。

## 环境要求

- DeepSeek Harness `^0.4.0-rc.2`（本插件在该版本验证）。
- Node.js 22+。
- 官方 [Meegle CLI](https://github.com/larksuite/meegle-cli)（`@lark-project/meegle`）已安装并完成登录：

```sh
npm install -g @lark-project/meegle
meegle auth login --host project.feishu.cn
meegle auth status
```

## 安装

DSH Desktop：在 **Plugins → Add plugin** 输入 `dsh-meegle` 安装并启用。

DSH CLI：

```sh
dsh plugin --profile web add dsh-meegle
```

（把 `web` 换成你实际使用的 profile；桌面端通常是 `desktop`。）

安装后刷新 DSH 窗口，左侧栏会出现「需求单列表」图标。首次打开时如果还没配置飞书项目空间，页面会显示配置引导。

## 配置

推荐在 DSH 的插件页面打开 `dsh-meegle` 的配置表单填写：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `projectKey` | 空（必填） | 飞书项目空间 key 或 simpleName，例如项目地址 `https://project.feishu.cn/<simple_name>/...` 里的空间标识 |
| `projectName` | `飞书项目` | 页面副标题展示的项目名称 |
| `simpleName` | 同 `projectKey` | 拼接需求链接用的 simple_name |
| `host` | `project.feishu.cn` | 飞书项目域名 |
| `viewId` | 空 | 可选：飞书项目视图 ID；留空则按 MQL 查询我参与的需求 |
| `cacheTtlMs` | `60000` | 列表缓存时长（毫秒） |
| `timeoutMs` | `120000` | 单次 meegle 查询超时（毫秒） |
| `nodePath` | `node` | 运行 meegle.js 的 Node 可执行文件 |
| `meegleEntry` | 空 | 可选：meegle.js 的绝对路径；留空时从 npm 全局目录自动查找 |
| `startPrompt` | 见 `src/index.js` | 「开始」预填到新会话的提示词模板，支持 `{title}` `{url}` `{stage}` `{businessLine}` `{priority}` `{id}` |

也可以直接编辑 profile 的 `cordis.patch.yml`（覆盖该插件的 config）：

```yaml
- id: dsh-meegle
  name: dsh-meegle
  config:
    projectKey: your-project-simple-name
    projectName: 我的飞书项目
    # viewId: optional-view-id
```

## 数据与隐私

- 插件只读调用本机 `meegle` CLI 访问飞书项目；不读取、不保存、不转发 OAuth 凭证，凭证由 Meegle CLI 自己管理。
- 插件没有遥测，也不向其他服务发送数据。
- 需求列表只缓存在 Host 进程内存中（默认 60 秒）；点「刷新」会绕过缓存重新读取。
- 插件不会主动创建或写入飞书数据；「开始」只影响 DSH 本机会话的输入框草稿。

## 已知边界

- 只列出活跃阶段的需求；已完成、已上线、已终止等只计入总数。
- 首版不展示每条需求关联的缺陷。
- 不持久化「进行中/已开始」状态。
- 「开始」不自动发送消息，也不切换工作区；没有可用工作区时由 DSH 自己给出提示。
- 需要本机 `meegle` CLI 的登录态；token 过期时重新执行 `meegle auth login`。
- 界面文案支持中文/English；来自 `meegle` CLI 的原始错误信息按原样展示。

## 开发

```sh
npm install
npm run check
npm test
npm run pack:check
```

测试使用离线 fake meegle CLI，不需要真实飞书项目账号。

## 许可证

本项目采用 **MITNA-1.0（MIT + NO ANTHROPIC License）**，完整条款见 [LICENSE](LICENSE)；SPDX 标识为 `LicenseRef-MITNA-1.0`。

它对 Anthropic 及其关联实体和 Claude/Anthropic 处理管线做了排除；对其他人保留 MIT 风格的宽松授权。该协议不是 OSI 认可的开源许可证。

## 发布前待办

- 发布 npm 包并创建 GitHub 仓库后，补充仓库主页/screenshots 等信息。
