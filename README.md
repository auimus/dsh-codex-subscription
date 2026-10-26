<p align="center">
  <img src="icon-subscription.webp" width="80" height="80" alt="DSH Codex Subscription 图标">
</p>

<h1 align="center">DSH Codex Subscription</h1>

<p align="center"><strong>在 DSH 继续使用你的 Codex 登录。</strong><br>管理多个工作区、看清订阅额度，在同一个界面里调整模型与工具。</p>

<p align="center">
  <a href="#开始使用">开始使用</a> ·
  <a href="#本地登录如何同步">本地登录同步</a> ·
  <a href="#功能与设置">功能与设置</a> ·
  <a href="docs/GUIDE.zh-CN.md">完整指南</a> ·
  <a href="https://github.com/WSL043/dsh-codex-subscription">上游项目</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/local-account-dark.png">
    <img src="docs/assets/local-account-light.png" width="100%" alt="Codex 订阅设置：顶部账号操作同排，邮箱旁显示 Plus 与 Team 套餐标签，账号右侧提供切换与移除，下方展示短周期和每周额度">
  </picture>
</p>

<p align="center"><sub>实际界面组件的预览；账号、模型与额度使用测试数据。点击图片可查看原图。</sub></p>

这是 [WSL043/dsh-codex-subscription](https://github.com/WSL043/dsh-codex-subscription) 的定制 fork，基于上游 3.1.7。保留订阅聊天、搜索、图片、草图与其他订阅能力，补充本机 Codex 登录同步，并重新整理账号与设置界面。

**本 fork 的重点：**

- **复用本机登录**：读取当前 `CODEX_HOME` 下的文件登录，或默认的 `~/.codex/auth.json`，无需为了导入已有登录再走一次 OAuth。
- **区分账号与工作区**：同一邮箱的 Plus、Team，以及不同用户或工作区分别保存；发现新工作区时保留 DSH 当前选择。
- **让状态保持一致**：可见页面定期同步本地状态；账号令牌刷新使用一致性检查，避免覆盖更新的本地登录。
- **整理高频操作**：顶部三个账号操作同排；切换与移除留在对应账号右侧；套餐以 tag 展示。
- **适配窄面板**：按设置面板实际宽度重排，支持明暗主题、长文本与键盘页签导航。

## 开始使用

### 安装本 fork

本 fork 的版本标识为 `3.1.8-dev.1`。它与上游 npm 的 `dsh-codex-subscription@3.1.7` 不同；只安装上游 npm 包不会获得这里的本地登录同步和界面调整。

从本仓库构建安装包：

```sh
git clone https://github.com/auimus/dsh-codex-subscription.git
cd dsh-codex-subscription
pnpm install --frozen-lockfile
pnpm run build
pnpm pack --pack-destination .artifacts
```

开发环境使用 Node.js `^22.19.0` 或 `>=24.0.0`，包管理器版本见 [package.json](package.json)。

在 DSH 的 **插件 → 添加插件** 中安装生成的 `.tgz`。如果使用 DSH 命令行，可从目标环境安装本地包，`/absolute/path` 替换为实际路径，profile 按目标 DSH 选择：

```sh
dsh plugin --profile desktop add /absolute/path/dsh-codex-subscription-3.1.8-dev.1.tgz
```

安装完成后按宿主提示重启。不要用上游 npm 包覆盖本 fork，除非你希望切回上游版本。

### 第一次接入

1. 在运行 DSH 的同一台电脑上登录 Codex，并使用文件凭据存储。
2. 打开 **设置 → Codex 订阅 → 开始**。可用的本地登录会自动发现，也可点击 **读取本地 Codex** 重新接入。
3. 确认账号、套餐与额度，在会话中选择账号可用的 Codex 模型。

没有可读取的本地文件登录时，仍可使用原有的浏览器登录或设备码登录。普通订阅聊天不要求安装 Codex CLI；本地同步入口需要已有的 Codex 文件登录。

## 本地登录如何同步

```text
本机 Codex 文件登录
        ↓ 读取当前工作区
DSH 管理的账号记录
        ↓ 选择账号
订阅模型、额度与工具
```

| 场景 | 行为 |
| --- | --- |
| 同一邮箱分别登录 Plus、Team | 按用户、工作区和套餐身份区分，不只根据邮箱合并 |
| 在 Codex 中切换工作区 | 重新读取登录文件，发现新工作区；不自动切走 DSH 已选账号 |
| 本地令牌发生轮换 | 后续读取会更新对应账号，保留其他账号 |
| DSH 刷新本地账号的令牌 | 一致性检查通过后写回本地文件；保留 Codex 文件的其他字段 |
| 用户已切换工作区，或文件里出现更新的令牌 | 不用旧快照覆盖新状态 |
| 在插件里移除本地账号 | 抑制该身份的自动重新导入 |
| 退出全部账号 | 停止自动导入；需要时点击“读取本地 Codex”重新接入 |

**读取的是 DSH 所在机器的文件。** 远程 DSH 不会读取你手机或浏览器所在设备的登录。当前实现只读取文件凭据，不从系统钥匙串读取；API Key、损坏文件和不完整的登录记录不会作为订阅登录导入。

插件管理的凭据记录使用合法的两段键名，避免本地同步状态写入后导致宿主下次启动失败。已发生旧版键名错误的环境需要先备份并迁移原记录，不应直接清空整个账号目录。

## 功能与设置

五个页签保留原有任务分工，界面调整不改变功能开关、默认值、接口或确认流程。

| 页签 | 主要内容 |
| --- | --- |
| **开始** | 本地登录、添加与切换账号、套餐 tag、额度、额度显示与提醒、功能入口 |
| **模型** | 默认模型、可见模型、回答风格、上下文、重试与连接等高级选项 |
| **联网与工具** | 搜索与网页读取来源、其他模型使用订阅能力的开关、连接器权限、可选子任务 |
| **创作** | 订阅生图、参考图编辑、图片查看、草图画板与 Agent 绘图 |
| **手机与更多** | 手机远程控制、语音、存储与诊断等可选能力 |

<details>
<summary>查看窄屏账号界面</summary>

<p align="center"><img src="docs/assets/local-account-mobile.png" width="360" alt="窄屏账号界面：三个顶部操作同排，套餐标签紧跟邮箱，切换和移除按钮位于账号右侧"></p>

</details>

订阅模型、额度窗口和功能资格以服务端实际返回为准，包括 Spark 等独立额度分组与各自的重置时间。请求失败会报告错误，不会静默切换到其他付费路由。实验功能按设置中的说明开启；完整使用方式见 [中文指南](docs/GUIDE.zh-CN.md)，英文资料可查看 [上游 README](https://github.com/WSL043/dsh-codex-subscription/blob/main/README.en.md)。

## 更新与卸载

更新本 fork 时，重新拉取代码、构建并打包，再通过 DSH 插件页面选择新的本地包。使用命令行时，在目标 profile 执行：

```sh
dsh plugin --profile desktop update /absolute/path/dsh-codex-subscription-3.1.8-dev.1.tgz
```

卸载时在插件页面移除本插件，或运行：

```sh
dsh plugin --profile desktop remove dsh-codex-subscription
```

完成后按宿主提示重启。更新后核对“读取本地 Codex”入口与套餐 tag；卸载不应通过删除整个 DSH profile 完成。

## 开发与验证

```sh
# 本地登录、工作区与凭据键名回归
node --test tests/local-codex-auth.test.mjs tests/local-codex-sync.test.mjs

# 全量测试与构建
pnpm test
pnpm run build
```

测试本地账号集成时，请把 `CODEX_HOME` 指向隔离测试目录，不使用开发者的真实登录文件。新增回归覆盖工作区发现、同邮箱不同套餐、并发去重、退出后的重新接入，以及刷新时不覆盖较新的文件状态。

界面已在隔离预览中检查多种面板宽度、明暗主题、中文与英文，另检查了 200% 放大和页签键盘导航。预览使用 RPC 与宿主基础控件替身，不能替代完整 DSH 环境及真实账号的端到端验收。

本 fork 的开发依赖以 DSH `0.2.1-rc.3` 为基线。上游的其他版本兼容记录见 [兼容性说明](docs/dsh-020-compatibility.md)；不要把上游的验收记录当作本 fork 全部改动的新验收。

## 常见问题

**没有自动读取到本地登录？** 先确认 DSH 与登录文件位于同一台机器，检查启动 DSH 时的 `CODEX_HOME`，并确认 Codex 使用文件凭据存储。也可以继续使用浏览器登录，无需把令牌复制到配置里。

**为什么退出后不会又自动登录？** 这是刻意保留的退出语义。点击“读取本地 Codex”才会重新启用导入。

**更新后界面没有变化？** 按 DSH 提示重启，并确认安装的是这个 fork 的构建包，而不是同名的上游 npm 版本。

**是否会上传本机其他账号文件？** 本地同步只解析目标登录文件中的订阅凭据，保存在 DSH 的凭据服务中；不把完整文件、登录令牌或账号标识放进界面诊断。令牌刷新可能写回本地登录文件，行为见上表及 [安全说明](SECURITY.md)。

## 来源与许可

原项目由 [WSL043](https://github.com/WSL043) 维护。本 fork 的改动集中在本地 Codex 登录同步、账号展示与响应式设置；上游已有功能、贡献者与许可均予以保留。

- [上游项目](https://github.com/WSL043/dsh-codex-subscription) · [完整指南](docs/GUIDE.zh-CN.md) · [贡献说明](CONTRIBUTING.md)
- 上游通用问题可使用[引导式问题表单](https://github.com/WSL043/dsh-codex-subscription/issues/new?template=install-problem.yml)；本 fork 的同步与界面改动请在[本仓库](https://github.com/auimus/dsh-codex-subscription)反馈，先说明使用的是定制版。
- [安全说明](SECURITY.md) · [第三方声明](THIRD_PARTY_NOTICES.md) · [MIT 许可证](LICENSE)

本项目为社区项目，与 DeepSeek、OpenAI 无隶属或背书关系。请勿在公开 issue、截图或日志中提交登录文件、授权码或访问令牌。
