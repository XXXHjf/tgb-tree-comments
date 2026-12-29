# 公开前清理与验收记录

2026-12-29 · 淘股吧增强阅读 0.5.7

## 范围与备份

清理对象为远端 main 可达的提交和文件。先用 `git bundle create ... --all` 在仓库外备份所有引用，再在隔离副本中选择发布内容。`git bundle verify` 确认历史完整，试恢复后 `git fsck --full` 通过，原 main 的 2 个提交均可读取。

| 本机备份 | 位置 |
| --- | --- |
| 首次操作前的完整 Git 历史 | `%USERPROFILE%\GitBackups\tgb-tree-comments\pre-public-20261229.bundle` |
| 按仅清理远端的方案重新备份 | `%USERPROFILE%\GitBackups\tgb-tree-comments\pre-remote-only-20261229.bundle` |
| 原忽略规则、原报告及本地文件校验清单 | `%USERPROFILE%\GitBackups\tgb-tree-comments\originals-20261229\` |

两份 bundle 的 SHA-256 均为 `6cf7173d23347f2f7a9b69375bea943b05606e99c1fb2b1b851386a5e3a7a533`。备份含原始资料，仅限本机保管。bundle 仅覆盖 Git 内容，原来已忽略的依赖、日志和缓存仍保留在原目录。

## 本地保留与公开版本

原有 64 个受控文件均在原位置。除本报告及 `.gitignore` 外，其余 62 个保留原内容，其中 13 个继续跟踪，以下 49 个改由忽略规则保护。仅调整索引和分支指向，新增公开文件使用独立路径。

| 本地保留范围 | 数量 | 仓库中的处理 |
| --- | ---: | --- |
| `docs/` 内的诊断、代理脚本与补丁、回执、旧版验证和引用研究笔记 | 10 | 仅保留经目视复核的两张虚构示例截图 |
| `experiments/*.json` | 4 | 排除页面样本、边界证据、匹配结果和未匹配审计，保留算法、单元测试及[虚构示例](experiments/README.md) |
| `prototype/` | 17 | 原型源码、内嵌数据、独立 HTML、截图和构建文件整体留在本地 |
| `extension/test/fixtures/` 和 `extension/test/reader.test.cjs` | 7 | 使用[合成页面](extension/test/synthetic/pc-page.cjs)和[离线测试](extension/test/synthetic.test.cjs)，运行时生成楼层、作者和内容 |
| 根目录旧说明、`extension/README.md`、`extension/build_package.py` 和 `dist/` | 11 | 旧说明及安装包涉及原帖或旧路径。新增[仓库首页](.github/README.md)、[使用说明](extension/USAGE.md)、[打包脚本](extension/build_public.py)和[安装包](packages/tgb-enhanced-reader.zip) |

公开构建只取扩展脚本、样式、清单和新说明。扩展运行代码、权限和版本保持不变。在保有原件的工作区执行 `npm test` 还会匹配旧测试。单独验证公开版可在 `extension/test` 执行 `node --test synthetic.test.cjs`。请勿使用 `git add -f` 纳入私有资料，也不要对保有原件的目录运行会删除忽略文件的清理命令。

## 验收

| 检查 | 结果 |
| --- | --- |
| 本机原件 | 按路径和 SHA-256 比对工作区原件。49 个本地专用路径全部命中 `git check-ignore`，未进入发布树。普通 `git status` 无待提交改动。 |
| 公开版测试 | 从独立文件树按锁文件离线安装依赖，`npm test` 通过 18/18，Python unittest 通过 7/7。覆盖分页、原版恢复、加载中断、引用歧义、缓存和对话树。未登录论坛或执行真实互动。 |
| 分发与文档 | 5 个 JavaScript 文件语法通过。ZIP 完整，6 个条目的 SHA-256 与清单、源码和解压目录一致，重新构建结果一致。文档相对链接及两张 PNG 解码通过。 |
| 内容复查 | 对照原样本编号、作者名、正文片段，检查本机路径、代理配置、原帖链接、旧提交邮箱及凭据特征，未发现原始资料残留。ZIP 逐项检查，截图另行目视复核。 |
| 历史 | 使用无父提交的初始版本，含本报告共 30 个文件。作者和提交者采用仓库所有者的 GitHub noreply 地址。以远端旧值为条件使用 `--force-with-lease`，只更新 main。 |

验收范围为 Git 对外提供的分支、标签和可达历史。旧克隆、本地 reflog 和托管平台可能保留的不可达对象不在清理范围内。未更改可见性，未创建 GitHub Release。
