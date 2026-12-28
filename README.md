# ziwei-casepack · 紫微命例包工具（本地解析文墨天机 .mlk 与太阳紫微 .tyzw）

[![CI](https://github.com/HQYEPanel/ziwei-casepack/actions/workflows/ci.yml/badge.svg)](https://github.com/HQYEPanel/ziwei-casepack/actions/workflows/ci.yml)
[![在线试用](https://img.shields.io/badge/在线试用-GitHub%20Pages-2ea44f)](https://hqyepanel.github.io/ziwei-casepack/)

在本地解析**文墨天机**导出的 `.mlk` 命例库与**太阳紫微**导出的 `.tyzw` 加密命例备份，整理成统一命主档案（出生资料 + 来源备注 + 论命笔记 + 标签），再导出为 **随缘测命例包**、CSV、JSON、Markdown。

**核心原则：文件与口令只在本地使用，不上传。** 网页版纯前端在浏览器（Web Worker）里完成 `.mlk` 的 LZMA + DES 解密，以及 `.tyzw` 的 PBKDF2 + AES-256-GCM 解密，没有后端；桌面版与 CLI 同样零网络。

**在线试用（纯前端、本地解密）**：<https://hqyepanel.github.io/ziwei-casepack/> — 由 GitHub Pages 托管 `apps/web/dist`。**⚠ 演示站数据不持久，用完请立刻用「导出 ▾」保存备份。**

> [!WARNING]
> **在线演示站不保存你的数据**：命例与笔记只存在当前浏览器的 `localStorage`（键 `ziwei-casepack.workspace.v1`），清理浏览器缓存、无痕窗口、换浏览器或换设备都会丢失，且没有云同步。请用完立刻用「导出 ▾」保存命例包 / CSV / JSON / Markdown 备份；长期使用建议下载[桌面版](#23-桌面版windows--tauri-2)，并同样定期导出备份。

> [!IMPORTANT]
> **下载 Windows 桌面版前必读（SmartScreen 提示）**：桌面安装包**未做代码签名**，首次运行 `setup.exe` / `portable.exe` 会弹出「Windows 已保护你的电脑 · 发布者未知」，这是未签名程序的正常拦截，不是报错。操作两步：
> 1. 第一屏点击蓝色 **「更多信息」**；
> 2. 展开后点击 **「仍要运行」**。
>
> 三个安装文件（NSIS setup、MSI、portable）都会遇到；**不想处理提示可直接用[在线网页版](https://hqyepanel.github.io/ziwei-casepack/)**（无需安装、不触发 SmartScreen，数据记得用「导出 ▾」备份）。安全自证：源码公开可审、由 GitHub Actions `windows-latest` 构建、Release 附 `SHA256SUMS.txt` 可校验，也可按 §2.3 自行构建。详见[为什么会出现 SmartScreen 提示](#为什么会出现-smartscreen-提示)。

仓库名 `ziwei-casepack` 为中性名，不包含文墨天机或太阳紫微的安装包、图标或二进制。

---

## 1. 仓库结构

```
wenmo-mlk/ (本仓库 ziwei-casepack)
├─ packages/core/        纯 TS 解析与导出库（浏览器 / Node / Deno 通用，零 Node 内置依赖）
│   ├─ src/ident.ts      .mlk 文件识别（magic 0x1000005d / 首字节 0x5d）
│   ├─ src/mlk.ts        .mlk：LZMA → DES → 自定义 base64 → LZMA → JSON；行过滤、字段映射
│   ├─ src/tyzw.ts       .tyzw：PBKDF2-HMAC-SHA256 + AES-256-GCM 解密；太阳紫微备份字段映射
│   ├─ src/birth.ts      公历 / 农历 / 四柱换算（lunar-javascript）
│   ├─ src/casepack.ts   suiyuan-casepack v1 构建与版本校验
│   ├─ src/exporters.ts  CSV / Markdown / JSON 导出
│   └─ test/             17 个单元测试 + 脱敏夹具（wenmo-2cases.mlk / wenmo-3cases.mlk；.tyzw 用合成数据现场加密）
├─ apps/web/             纯前端网页版（Vite + 原生 TS，无框架）
├─ apps/cli/             CLI：ziwei-casepack <file.mlk|file.tyzw> -f casepack|json|csv|markdown
├─ apps/desktop/         Tauri 2 桌面壳（复用 apps/web 构建产物）
└─ THIRD_PARTY_NOTICES.md / LICENSE (MIT)
```

## 2. 快速开始

环境：Node ≥ 18（开发用 22）、pnpm ≥ 9（当前用 pnpm 11）。

```bash
pnpm install          # 安装依赖
pnpm test             # core 单元测试（17 项）
pnpm build            # 构建 core → cli → web（不触发桌面打包）
```

### 2.1 网页版

```bash
pnpm dev:web          # 开发模式 http://localhost:5188
pnpm build:web        # 产出 apps/web/dist，可部署到任意静态托管
pnpm --filter @ziwei-casepack/web preview   # 本地预览 dist
```

功能：

1. 拖入或选择 `.mlk` / `.tyzw`（可多选累加），Web Worker 内本地解密，不产生网络请求。`.tyzw` 会弹出备份口令输入框（口令只用于当次解密，不保存；输错会带着错误提示重新输入，最多 3 次）。
2. **分类目录与折叠**：左侧栏是常驻分类目录（`全部` + `家人 / 朋友 / 同学 / 同事 / 客户 / 名人 / 紫占 / 其他` 中有命例的分类及数量）。**点分组（分类名或行尾箭头）即可折叠 / 展开**：已展开 → 折叠（若正筛选该分类则同时回到「全部」）；已折叠 → 展开并把筛选切到该分类（右侧自动切到该分类第一条）；筛选别的分类时点它直接切换并展开；点「全部」回到全部且不改折叠状态。目录头「全部折叠」一键收拢所有分组。默认只展开当前选中命例所在分类，其余折叠；状态随工作区保存为 `collapsedGroups`（v0.4.1 起带 `collapseVersion: 2`，旧版遗留的「全部展开」空状态会按默认重建一次）。搜索时命中分组自动展开并隐藏箭头，清空搜索后恢复；批量模式的全选复选框独立，不触发折叠。组头滚动吸顶。命例卡片压成两行：姓名 + 性别/生辰，已有笔记用小红点提示。
3. **批量改分类**：点搜索框旁的「批量」进入多选，可勾选单个命例或分类行「全选本组」，选择目标分类后点「移动」；提示条提供「撤销」一次性恢复原分类。单条修改分类（详情页「分类」下拉）会实时移动到新分组并保持选中。
4. **论命笔记 A+B 混合**：
   - 自由模式：一个 Markdown 文本框；
   - 小节模板：格局印象 / 性格 / 事业 / 婚姻感情 / 健康 / 用神建议 / 应验记录。
   - 两种模式共用 `notes.shared` 一个字段，模板内容以 `## 标题` 形式存成 Markdown，切换不丢内容；无法识别的旧内容自动保留在「其他」。
5. **详情布局与保存反馈**：宽屏（≥1040px）左右双列——左列「生辰资料 + 来源备注」，右列「论命笔记」并撑满高度；窄屏单列时论命笔记排在生辰资料之后、来源备注之前。**所有修改自动保存**（250ms 防抖写入 `localStorage`）：详情头部显示保存状态（`自动保存已开启` → 输入时 `保存中…` → `✓ 已自动保存 · HH:MM`），来源备注与论命笔记卡片头也各有同步状态位；旁边有显式 **「保存」** 按钮（或按 `Ctrl+S`）立即写入并提示「✓ 已保存到本机浏览器」，不重绘页面、不丢输入焦点。页脚显示版本号与构建日期（如 `v0.4.3 · 构建 2026-12-28`），可用来确认是否最新版。
6. **数据保存（请务必看）**：编辑内容只保存在当前浏览器 / 本机 WebView 的 `localStorage`（键 `ziwei-casepack.workspace.v1`），不会上传，**也不会自动备份**，且没有云同步。清理浏览器缓存、使用无痕窗口、换浏览器 / 换设备、卸载应用或清理 WebView 数据都会丢失；请随时用「导出 ▾」保存备份，也可随时「清空」。网页版顶部有常驻数据保存提醒（演示站写「在线演示站 · 数据只存在当前浏览器」，桌面版 / 自托管写「数据只保存在本机」），可点「知道了」关闭，页脚「数据保存说明」可重新显示；导入 / 导出成功提示也会提醒保存备份。
7. **固定视口布局（整页不滚动）**：桌面 / 宽屏下应用高度固定为窗口高度（`100dvh`），顶栏、提醒条、提示条与页脚固定，**只有侧栏目录和详情内容区各自内部滚动**，整页不再出现滚动条；矮窗口（高度 ≤720px）自动压缩顶栏与间距，860×560 最小窗口下也能完整显示顶栏、侧栏、详情与页脚。窗口宽度 <800px（手机 / 极窄窗口）时回退为单列整页滚动。
8. 顶部「导出 ▾」下拉：**随缘测命例包 JSON**、CSV（UTF-8 BOM）、JSON（完整命主数组）、Markdown 档案；点空白处或按 `Esc` 关闭。命例包的 `source.parser` 记录来源（`wenmo-mlk` / `taiyang-tyzw` / 混合导入时为 `mixed`）。

### 2.2 CLI

```bash
# 生成随缘测命例包
pnpm cli -- 命例库.mlk -f casepack -o 随缘测命例包.json

# 其他格式
pnpm cli -- 命例库.mlk -f csv --stdout > 命例.csv
pnpm cli -- 命例库.mlk -f json -o 命例.json
pnpm cli -- 命例库.mlk -f markdown -o 命例档案.md
pnpm cli -- *.mlk -f casepack -o exports/     # 多文件按源文件名输出到目录

# 太阳紫微加密命例备份 .tyzw（需要导出时设置的备份口令）
pnpm cli -- 太阳紫微命例-2026-12-27.tyzw --password 备份口令 -f casepack -o 随缘测命例包.json
ZIWEI_TYZW_PASSWORD=备份口令 pnpm cli -- 太阳紫微命例-2026-12-27.tyzw -f csv --stdout > 命例.csv
pnpm cli -- 太阳紫微命例-2026-12-27.tyzw --password-file pwd.txt -f markdown -o 命例档案.md
```

`.tyzw` 的口令来源优先级：`--password` → `--password-file`（读取文件首行）→ 环境变量 `ZIWEI_TYZW_PASSWORD`；都没有时报错退出（退出码 1）。`--password` 会进入 shell 历史，介意的话请用 `--password-file` 或环境变量。文件类型按扩展名或首行 `TYZW-CASEBOOK/` 标识自动识别，`.mlk` 与 `.tyzw` 可以在同一条命令里混合处理。

构建后也可直接 `node apps/cli/dist/cli.js ...` 或 `npm link` 后使用 `ziwei-casepack` 命令。

### 2.3 桌面版（Windows / Tauri 2）

**普通用户（推荐）**：到 [Releases](https://github.com/HQYEPanel/ziwei-casepack/releases) 下载 Windows 桌面版：

| 文件 | 说明 | 首次运行提示 |
|---|---|---|
| `Ziwei.Casepack_<版本>_x64-setup.exe` | NSIS 安装包，双击安装后从开始菜单启动 | SmartScreen 两屏提示（更多信息 → 仍要运行） |
| `Ziwei.Casepack_<版本>_x64_en-US.msi` | MSI 安装包（企业分发 / 静默安装） | 部分环境提示，企业静默安装可绕过 |
| `Ziwei-Casepack-<版本>-portable.exe` | 免安装单文件，双击即用（可放 U 盘） | SmartScreen 两屏提示（更多信息 → 仍要运行） |

桌面版权重与网页版完全一致，数据保存在本机 WebView2 用户目录的 `localStorage` 中，不联网、不需要安装 Node/浏览器插件。**数据同样只在本机、不会自动备份**：卸载应用或清理 WebView2 数据都会丢失，请定期用「导出 ▾」保存备份。需要系统已安装 **WebView2 Runtime**（Windows 11 自带；Windows 10 一般随 Edge 已安装，安装包也会在缺失时引导安装）。

**窗口尺寸**：默认 `1100×720`，启动时由 `apps/desktop/src-tauri/src/lib.rs` 读取当前显示器工作区（按 `scale_factor` 换算逻辑像素，取不超过「可用尺寸 − 80px」的值，最小 `860×560`）并居中显示。1366×768 笔记本或 150% 缩放的屏幕首次打开也不会超出屏幕底部，无需手动调整窗口。

#### 为什么会出现 SmartScreen 提示

安装包目前**未做代码签名**（代码签名证书需付费或开源审核，如 SignPath Foundation / Certum 开源版），Windows 无法识别发行者，因此首次运行会显示蓝色全屏的「Windows 已保护你的电脑」，发行者为「发布者未知」。这不是报错，也不是文件损坏。

操作步骤（`setup.exe` 与 `portable.exe` 相同，共两屏）：

1. 第一屏只显示「Windows 已保护你的电脑」和蓝色 **「更多信息」** 链接，点击 **「更多信息」**；
2. 展开后显示应用名与「发行者：发布者未知」，点击 **「仍要运行」** 即可启动。

MSI 在部分环境也会提示，企业批量部署可用 `msiexec /i Ziwei.Casepack_<版本>_x64_en-US.msi /qn` 静默安装绕过。

如仍不放心，可任选一种方式自证：

- **核对哈希**：Release 附有 `SHA256SUMS.txt`，下载后执行 `certutil -hashfile Ziwei-Casepack-v<版本>-portable.exe SHA256`（或 `sha256sum <文件>`），与文件中的值比对，一致说明下载完整且未被替换；
- **自行构建**：源码公开可审，按下方命令在本机构建，或查看 GitHub Actions `windows-latest` 的构建日志；
- **改用网页版**：在线网页版无需安装、不触发 SmartScreen，功能完全一致（记得用「导出 ▾」保存备份）。

桌面壳复用 `apps/web/dist`，配置了窗口、`dragDropEnabled: false`（保证网页拖放导入可用）、限制性 CSP（`default-src 'self'`，仅放行 Vite 开发端口）与本地生成的图标。构建与发布由 GitHub Actions 工作流 [`.github/workflows/desktop.yml`](.github/workflows/desktop.yml) 在 `windows-latest` 上完成（`v*` 标签触发并自动附加到 Release，也可手动 `workflow_dispatch`）。

自行构建（前置条件：Rust 工具链 `rustup` + Visual Studio Build Tools 的 MSVC 与 Windows SDK 组件，或使用 CI）：

```bash
pnpm --filter @ziwei-casepack/desktop gen:icons   # 生成 src-tauri/icons（已生成）
pnpm --filter @ziwei-casepack/desktop dev         # 开发运行
pnpm --filter @ziwei-casepack/desktop bundle      # 打包各平台安装包
```

> 状态说明：开发机（Windows）已装 WebView2，但缺少 `cargo` / `rustc` 与 MSVC Build Tools，本机不执行 `dev` / `bundle`；桌面版由 CI 的 `windows-latest` 构建（v0.3.0 首次构建成功，NSIS 安装包 2.25 MB、MSI 3.18 MB、免安装 exe 8.9 MB 已自动附加到 Release）。若需要在本机开发，请先安装 Rust + VS Build Tools 后按上面命令运行。

## 3. 随缘测命例包格式（`suiyuan-casepack` v1）

```json
{
  "format": "suiyuan-casepack",
  "formatVersion": 1,
  "schema": "subject-v1",
  "exportedAt": "2026-12-24T13:00:00.000Z",
  "producer": { "name": "ziwei-casepack", "version": "0.4.0" },
  "source": { "fileName": "wenmo-3cases.mlk", "parser": "wenmo-mlk" },
  "counts": { "subjects": 4, "needsReview": 0 },
  "subjects": [
    {
      "id": "subj_…",
      "name": "张三",
      "gender": "male",
      "category": "client",
      "tags": ["老客户", "已应验"],
      "remark": "文墨『备注』原文，不截断",
      "notes": { "shared": "## 格局印象\n\n……", "bySystem": { "ziwei": "可选分系统点评" } },
      "birth": { "…与随缘测 ZiweiBirthFormState 同名字段…": "" },
      "birthSummary": "1990年6月16日 11:30（午时）",
      "needsReview": false,
      "source": { "format": "wenmo-mlk", "fileName": "…", "raw": { "原始 mlk 行……": "" }, "warnings": [] },
      "createdAt": "…",
      "updatedAt": "…"
    }
  ]
}
```

版本校验规则（随缘测与独立工具共用常量）：

- `format` 必须为 `suiyuan-casepack`，否则按普通 JSON / 拒绝处理；
- `formatVersion` 高于读取方支持版本（当前 `1`）时拒绝导入并提示升级随缘测；
- `schema` 必须为 `subject-v1`；
- `source.raw`、`source.warnings`、`source.extras` 只用于追溯，不参与排盘；`source.format` 为 `wenmo-mlk` 或 `taiyang-tyzw`，`source.extras` 目前仅在 `.tyzw` 附件存在时携带 `attachments` 原始数据。

### 随缘测侧如何导入

命例库 → 导入 → 选择 `随缘测命例包-YYYYMMDD-HHmm.json` → 预览显示格式「随缘测命例包」、条数、含笔记/标签条数 → 确认导入。

写入位置：

| 命例包字段 | 随缘测字段 |
|---|---|
| `name` | `subjectName`（同时写入 `birthForm.subjectName`） |
| `category` | `category`（8 类标准分类） |
| `remark` / `birth.note` | `note`（备注上限已由 50 字放宽为 2000 字） |
| `notes.shared` | `summary`（新增字段，最长 5000 字，与来源备注分开） |
| `tags` | `tags`（新增字段，最多 12 个，去重） |
| `birth` | `birthForm`（公历/农历/四柱、经度、时区、真太阳时、出生地） |
| `notes.bySystem` / `source` | 保留在命例包中；随缘测当前导入只读取 `notes.shared`，其余字段不落库 |

随缘测同时支持：旧版 JSON 备份（`{cases:[]}`）、数组 JSON、CSV（新增「标签」「总结」列）以及原有 `.mlk` 直接导入。字段显示：命例库列表显示标签与总结摘要，搜索关键字会匹配 `summary` / `tags`。

## 4. 文墨 .mlk → 统一命主字段映射

| 文墨字段 | 命主档案 `Subject` | 说明 |
|---|---|---|
| `na` | `name` / `birth.subjectName` | 姓名 |
| `se` | `gender` | `2`=女，其他=男 |
| `ta` | `category` | 0~7 对应 家人/朋友/同学/同事/客户/名人/其他/紫占；`8~14` 等自定义分组归入「其他」并给出警告 |
| `no` | `remark` / `birth.note` | 备注原文保留（清理不可见的 C0 控制字符，如个别真实记录开头的 `\u0002`）；`无`、`-` 等占位值归一为空字符串 |
| `jd` | `birth.longitude` + `useSolarTime=true` | 经度（-180~180 才生效）；**`jd` 为空时 `longitude` 留空（`undefined`），不再填默认北京经度** |
| `tz` | `birth.timezone` | 识别常见 UTC 偏移（-11 ~ +14，含半小时/15 分钟时区，如 `+8.00`→`Asia/Shanghai`、`-5.00`→`America/New_York`、`+10.00`→`Australia/Sydney`），其余按 `Asia/Shanghai` 并提示 |
| `ct=1` + `bi` | 公历 `solarDate/solarHour/solarMinute`，并推算农历与四柱 | `bi` 形如 `1995-6-16 11:30` |
| `ct=2` + `bi` | 农历字段 + 换算公历 | 已按 10 条真实导出样本验证：`bi` 形如 `1995-4-27 4`（`年-月-日 时辰序号`，序号 `1=子` … `12=亥`），按 `lunar-javascript` 精确换算公历；只精确到时辰时，出生时刻按时辰中点（如序号 4 → 06:00）记录，并写入 warning；支持手工输入时的 `闰` 标记。**实测文墨导出不保留闰月标记**（农历 2025 闰六月十七与六月十七导出行逐字段相同：`bi="2025-6-17 7"`、`ct="2"`、`ry="2"`）：解析按 `bi` 字面月份换算，闰月如何排盘交给排盘端设置；仅当该农历年有闰月且等于 `bi` 月份时追加一条提示性 warning，不置 `needsReview` |
| `ct=3` + `bi` | 四柱 + 反查公历候选 | **experimental**：四柱 60 年一循环会有多个候选，默认取最近的候选，`needsReview=true` 并在 warnings 提示候选数。**实测文墨「四柱」录入在保存/导出前已反推为农历日期并以 `ct=2` 存储**（壬申 癸卯 庚寅 辛巳 → `1992-2-12 6` → 公历 1992-03-15 10:00），导出中不会出现 `ct=3` |
| `cat1..cat15` 配置行 | `structure.groups` | 不生成命主，计入 `skippedRows` |
| — | `notes.shared` | 命理师自己的总结（A+B 混合 Markdown） |
| — | `source.raw` | 原始解密行完整保留 |

## 5. 太阳紫微 .tyzw 加密备份 → 统一命主字段映射

太阳紫微「导出加密命例」生成 `.tyzw`（本工具只读，不写回）。容器格式从客户端自身的备份模块确认，并用真实导出验证：

```
第 1 行：TYZW-CASEBOOK/1
第 2 行：base64( salt[16] || iv[12] || AES-256-GCM 密文 || tag[16] )
密钥   ：PBKDF2-HMAC-SHA256(口令.normalize('NFC'), salt, 600000, 32 字节)
AAD    ：TYZW-CASEBOOK/1（UTF-8）
明文   ：UTF-8 JSON { version: 1, groups, cases, mine, auto, attachments? }
```

口令是导出时自己设置的（至少 8 个字符）。这是 AES-256-GCM 认证加密，没有口令无法解密也不存在后门；本工具不保存口令，网页版只在当前浏览器 Worker 内存中使用。

| 太阳紫微记录字段 | 命主档案 `Subject` | 说明 |
|---|---|---|
| `name` / `gender` | `name` / `gender` | `女`=female，否则 male |
| `group` | `category` + 可选 `tags` | 家人/朋友/同学/同事/客户/名人/占卜/紫占/其他/学习 映射到标准分类；其余自定义分组归「其他」并保留原名到 `tags` + warning |
| `note` | `remark` / `birth.note` | 与 `.mlk` 同一归一规则：`无` 等占位值归一为空，去首尾空格，清理 C0 控制字符 |
| `date` + `time` | 公历 `solarDate/solarHour/solarMinute` + 农历/四柱 | 备份里的 `date/time` 是钟表时间（真太阳时/夏令时是排盘时才应用的开关），直接作为公历生辰；`date` 接受 `YYYY-MM-DD` 与 `YYYY-M-D`（输出补零），`time` 支持 `HH:mm` / `HH:mm:ss` |
| `ziweiInput`（`mode='lunar'` 且 `date` 与 `date` 相同） | 农历字段 + 换算公历 | 保留用户的农历输入（含 `leap` 闰月标记），换算后若与备份 `date` 不一致，则按公历 `date/time` 读取并提示；`leap` 缺失且该农历年同月恰有闰月时追加与 `.mlk` 相同的提示性 warning（不标待核验）；`mode='lunar'` 但输入不完整也按公历读取并提示 |
| `longitude` / `timezone` / `trueSolar` | `birth.longitude` / `birth.timezone` / `birth.useSolarTime` | 时区偏移映射为 IANA 名（常见 -11 ~ +14 偏移，如 8→Asia/Shanghai、-5→America/New_York、10→Australia/Sydney），其余提示后按 Asia/Shanghai；`null` / 空值不会被当成 0（时区不会误判为 UTC、经度不会误判为 0°，`longitude` 留空）；非法经度写提示并忽略 |
| `wenmoHourOnly` | — | 原文墨记录只精确到时辰时，太阳紫微保存为「时辰中点:00」（如 06:00）；本工具按同一时刻读取并写 warning |
| `unknownTime` / `date=''` + `wenmoArchive` | 恢复生辰 | 太阳紫微不接受 1900 年前生辰（如 1867/1887/1893），备份用 `wenmoPendingBirth` 说明原因并保留文墨原始行；本工具按 §4 规则恢复并写 warning（不标待核验） |
| `unknownTime` / `date=''` 且无可用 `wenmoArchive` | `needsReview=true` | `birthSummary` 显示「生辰待核验（原因）」或「时辰未知（公历 YYYY-MM-DD）」 |
| `attachments[].values.note` | `notes.shared` | 太阳紫微的笔记文本；只剩自动生成的 `〔时间 · 模式 · 盘型〕` 标题时视为空笔记 |
| `attachments[].values.*` 其他 | `source.extras.attachment` | 手写批注（`*.ink` / `*.markers`）、笔记版本 `noteVersions`、截图元数据 `noteChart` 仅保留追溯，不参与排盘 |
| `mine` | 追加为命主 + 标签「本人」 | 备份里的「我的命盘」如存在且为对象会一并导出并计入 `caseCount`；非对象（如字符串）忽略且不计入，对象缺少姓名时跳过并写出带「我的命盘」标识的警告 |
| 原始记录 | `source.raw` | 完整保留，`source.format='taiyang-tyzw'` |

**v0.2.1 审计修复（.tyzw 与公共解析）**

- `longitude` / `timezone` 为 `null`、空字符串时不再被 `Number()` 误转为 `0`；缺失经度时 `birth.longitude` 留空（`.mlk` 无 `jd` 的行同样留空，不再填默认北京经度）。
- 太阳紫微 `date` 支持非补零格式（`1995-6-16`）并规范化为 `YYYY-MM-DD`；`ziweiInput.date` 比较同样规范化。
- 农历录入：`leap` 缺失且当月为闰月时追加提示性 warning（与 `.mlk` 一致，不标待核验）；`mode='lunar'` 但日期/农历值不完整或与公历不对应时改为按公历读取并提示。
- 备注清理 C0 控制字符（个别真实备份记录的 `note` 以 `\u0002` 开头，清理后不再带控制字符进入 CSV/命例包）。
- `mine` 为对象时 `caseCount` 才 +1，修正 `skippedCases` 与「第 N 条命例」/「我的命盘」警告标识；字符串输入时 `structure.fileSize` 按 UTF-8 字节数上报。
- 常见时区偏移映射扩展至 -11 ~ +14（含半小时/15 分钟时区），`.mlk` 与 `.tyzw` 共用。

**v0.3.0 网页版更新（分类显示与批量改分类）**

- 侧栏分类 chips（`全部` + 有命例的分类及数量，固定分类顺序）+ 按分类折叠分组（组头吸顶、显示数量）；默认只展开当前选中命例所在组，其余折叠，手动折叠状态随工作区保存（`collapsedGroups`，旧工作区缺该字段时自动按默认处理）。
- 选择某分类 chip 只显示该组并自动展开，再次点击已选 chip 回到「全部」；搜索与 chip 叠加（AND），搜索时自动展开匹配组且不改写保存的折叠状态，清空搜索后恢复。
- 批量改分类：搜索框旁「批量」进入多选，可勾选单条或组头「全选本组」，选择目标分类后「移动」；chips 与分组实时更新，目标组自动展开，提示条提供「撤销」一次性恢复原分类。未改变任何命例时提示无需移动。
- 详情页修改单条分类同样实时移动分组并保持选中；导入新文件后重置筛选到「全部」并展开新选中命例所在组。
- 新增 Windows 桌面版 CI 构建（`.github/workflows/desktop.yml`）：在 `windows-latest` 上打包 Tauri 应用，发布 NSIS 安装包、MSI 与免安装 exe 到 Release。

**v0.4.0 网页版重排（目录式分类 + 详情双列）**

- 修复「点分类看起来没反应」：点击分类名筛选时，若右侧当前命例不属于该分类，自动选中该分类第一条并滚动侧栏回顶部，右侧详情立即联动；已选中的分类再点一次回到「全部」。
- 顶栏精简为「导入 …」主按钮 + 「导出 ▾」下拉（随缘测命例包 / CSV / JSON / Markdown，支持点空白与 `Esc` 关闭）+ 「清空」；详情头部去掉与下拉重复的分类徽章。
- 侧栏 330px：分类改为常驻目录（`全部` + 各分类行，行内即折叠箭头、分类名、数量、批量全选），筛选时其余分类仍留在目录中可直接切换（淡显）；命例卡片压成两行（姓名 + 性别/生辰，笔记用小红点），190 条时密度明显提高。
- 详情宽屏（≥1180px）双列：左「生辰资料 + 来源备注」，右「论命笔记」撑满高度；窄屏单列时顺序为 生辰资料 → 论命笔记 → 来源备注。
- 页脚显示版本号与构建日期（构建日期由 `vite.config.ts` 的 `define.__BUILD_TIME__` 注入），便于确认页面是否为最新构建。
- 版本号统一升级至 `0.4.0`（core / cli / web / desktop / Tauri / Cargo）。

**v0.4.1 折叠交互修正（默认折叠 + 行尾 chevron + 全部折叠）**

- 修复旧工作区被当作「默认全部展开」的问题：工作区新增 `collapseVersion: 2`，此前保存的 `collapsedGroups: []`（旧版默认全展开）视为无有效偏好，首次加载按「只展开当前选中命例所在分类」重建一次；此后包括空数组在内的折叠状态都如实信任。切换筛选、回到「全部」不再改写折叠状态，只保留用户手动操作的结果。
- 折叠箭头从行首 24×28 文本 `▸/▾` 改为行尾 28×28 的 SVG chevron（展开时旋转 90°）。箭头只折叠 / 展开本组，不再切换筛选，也不再出现禁用状态；筛选时只有当前分组行显示箭头（其他分类行淡显、点击分类名直接切换并展开），搜索命中自动展开并隐藏箭头，清空搜索后恢复原折叠状态。批量模式行内顺序为 分类名 → 全选 → chevron。
- 目录头新增「全部折叠」按钮（仅「全部」视图显示，全部折叠后自动置灰），一键收拢所有分组；点击分类名仍会筛选并展开该分类。
- E2E 覆盖默认折叠、旧工作区（无 `collapseVersion`）迁移、v2 显式空数组信任、箭头位置 / 热区 / 不禁用、筛选时折叠不改筛选与详情、全部折叠与持久化、搜索与窄屏回归。

**v0.4.2 数据保存提醒 + 分组点击折叠**

- **网页版数据保存提醒**：顶栏下方新增常驻琥珀色提醒条（演示站构建写「在线演示站 · 数据只存在当前浏览器」，桌面版 / 自托管写「数据只保存在本机（localStorage）」），写明清缓存 / 无痕 / 换设备 / 没有云同步，并引导用「导出 ▾」备份；「知道了」可关闭（独立键 `ziwei-casepack.storage-notice-dismissed.v1`，清空工作区不会重置），页脚「数据保存说明」可重新显示。空状态卡片新增黄色「数据保存」块（不会上传 ≠ 会自动备份）；页脚文案改为「本地解析、不上传、不云同步；数据只存在当前设备，请及时用「导出 ▾」保存备份」；导入成功提示与四种导出成功提示都追加备份提醒。
- **演示站与桌面版文案区分**：`apps/web/vite.config.ts` 注入 `__DEMO_SITE__`，`.github/workflows/pages.yml` 构建时设 `DEMO_SITE=1`；桌面版与 web zip 用默认（非演示）文案。
- **分组点击即折叠 / 展开**：点击分类名或行尾箭头走同一逻辑——已展开 → 折叠（若正筛选该分类则同时回到「全部」）；已折叠 → 展开并把筛选切到该分类（右侧切到该分类第一条）；筛选别的分类时点它直接切换并展开；点「全部」回全部不改折叠；搜索中点击分组名仍按搜索筛选；批量模式全选复选框独立，不触发折叠。行尾 SVG chevron 保留为折叠状态指示，目录头「全部折叠」保留。
- 版本号统一升级至 `0.4.2`（core / cli / web / desktop / Tauri / Cargo）。

**v0.4.3 保存反馈 + 固定视口布局 + 桌面窗口自适应 + SmartScreen 说明**

- **保存反馈**：详情头部新增保存状态位（`自动保存已开启` → 输入时 `保存中…` → `✓ 已自动保存 · HH:MM`）与显式「保存」按钮（`Ctrl+S` 同效）：立即写入 `localStorage`、状态变 `✓ 已保存 · HH:MM` 并弹出「✓ 已保存到本机浏览器」轻提示，不触发全页重绘、不丢输入焦点；来源备注与论命笔记卡片头各有同步状态位。
- **整页固定视口布局**：`#app` 固定为 `100dvh` 且 `body` 不再整页滚动；顶栏、数据保存提醒条、提示条与页脚为固定项，只有侧栏目录与详情内容区各自内部滚动，去掉 `calc(100vh - 63px - 34px)` 与 `sticky top: 63px` 魔法数字；组头吸顶相对侧栏滚动容器。矮窗口（高度 ≤720px）自动压缩顶栏、提醒条、卡片与页脚间距，≤640px 隐藏顶栏副标题；宽度 <800px 回退为单列整页滚动。宽屏双列断点由 1180px 调整为 1040px（默认 1100×720 窗口即可左右双列）。
- **桌面窗口自适应**：`tauri.conf.json` 默认窗口降为 `1100×720`、最小 `860×560` 并居中；`src/lib.rs` 启动时读取显示器尺寸（按 `scale_factor` 换算逻辑像素，取不超过「可用尺寸 − 80px」并夹在最小尺寸内），`set_size` + `center`，小屏 / 高缩放电脑首次打开不再超出屏幕。
- **SmartScreen 与仓库说明**：README 顶部新增「下载 Windows 桌面版前必读」块；§2.3 文件表格新增「首次运行提示」列与独立小节「为什么会出现 SmartScreen 提示」（两屏操作、未签名原因、SHA256 校验命令、自行构建与网页版替代）；GitHub About 描述追加未签名提示；每次 Release 说明固定加「Windows 首次运行提示」段并附 `SHA256SUMS.txt`。
- 版本号统一升级至 `0.4.3`（core / cli / web / desktop / Tauri / Cargo）。

## 6. 已实测验证

在本机执行并通过：

- `pnpm test`：core 17/17 通过（解密解析两份 `.mlk` 夹具、非法文件、解密失败降级、三类 `bi` 解析、公农历互转、四柱反查候选、闰月查询、闰月提示与四柱录入回流、非法公历日期拒绝、CSV 公式注入防护、命例包构建与版本校验、CSV/Markdown 导出；`.tyzw` 合成加密往返、字段映射、1900 年前文墨原字段恢复、笔记附件、错误口令/坏头/截断拒绝、字符串输入字节数；v0.2.1 新增：`null`/空经度与时区不误转 0、非补零日期、非法 `mine` 计数、农历 `leap` 缺失闰月提示、农历与公历不一致回退、`.mlk` 无 `jd` 经度留空、备注控制字符清理、扩展时区映射）。
- 真实样本核验（2026-12-27，189 条命例的 `.mlk`）：189 条全部解析，`ct=1` 182 条、`ct=2` 7 条；含 1867、1887、1893 等 1900 年前生辰也可换算。与「太阳紫微」导入同一 `.mlk` 的 189 条逐字段对照：分组、性别、时辰全部一致，日期/时刻 186/189 一致（剩余 3 条为对方不支持的 1900 年前生辰），文字差异仅为姓名尾部空格与占位备注「无」的处理。
- 真实 `.tyzw` 核验（2026-12-27，口令解密，190 条命例 + 17 个分组 + 1 条笔记附件）：`190` 条全部解析（公历 182、农历 8），`needsReview=0`；太阳紫微未保存日期的 3 条 1900 年前记录（1867、1887、1893）全部由 `wenmoArchive` 恢复（`recoveredFromArchive=3`、`unresolvedBirthCount=0`）；6 条 `wenmoHourOnly` 记录按保存的时辰中点读取并写 warning；仅有自动时间标题的附件笔记正确视为空。按文墨原始行 id 与同一 `.mlk` 的 189 条逐字段比对（姓名、性别、公历时刻、历法、农历、四柱）：**189/189 完全一致**；备份另含 1 条太阳紫微本地新建命例。
- v0.2.1 真实 `.tyzw` 复测（2026-12-27）：190/190 与备份明文逐条复核（姓名、性别、公历日期/时刻、经度、时区、真太阳时、农历字段、`leap` 标记、分类计数 家人 16/朋友 29/名人 48/其他 97）一致，`needsReview=0`；2 条含 `\u0002` 控制字符的备注清理后无残留；CLI 用带 UTF-8 BOM 且含第二行的口令文件（仅首行生效）解密成功；错误路径验证：`--password` 缺值报「参数 --password 缺少值」（退出码 1）、伪造 `.tyzw` 报缺少 `TYZW-CASEBOOK/1` 标识（不再索要口令）、无口令/错误口令均给出明确中文错误且退出码 1。
- `pnpm build`：core、cli、web 均构建成功。
- CLI：`wenmo-3cases.mlk` 输出 4 条命主（含 1 条 `ta=14` 自定义分组警告），`wenmo-2cases.mlk` 输出 1 条（跳过 1 行分组配置）；v0.2.1 修复了 `-o/--out`、`--password`、`--password-file`、`-f/--format` 位于参数末尾缺乏值时的静默处理，`--password-file` 按文档只取首行并去除 UTF-8 BOM。
- 网页版无头浏览器 E2E：上传 `.mlk` → 列表显示 4 条 → 改姓名/标签/备注 → 小节模板编辑 → 切回自由模式 Markdown 完整 → 导出命例包/CSV/Markdown 内容校验通过 → 刷新页面后编辑仍在。`.tyzw` E2E（合成样本）：上传 → 弹出备份口令框 → 错误口令提示并重新弹窗 → 正确口令后列表显示 3 条 → 恢复条与笔记附件展示正确 → 导出命例包 `source.parser=taiyang-tyzw` → 刷新后仍可导出。
- v0.3.0 分类显示 E2E（无头 Chromium，夹具 4 条：家人 2 / 朋友 1 / 其他 1，27/27 通过）：chips 计数与顺序、默认仅展开当前选中组、手动展开持久化 `collapsedGroups`、分类 chip 单选与再次点击回到「全部」、搜索自动展开折叠的匹配组且清空后恢复折叠、批量模式下组头全选、移动 1 条到「同学」后 chips/分组实时更新且目标组展开、点「撤销」恢复原分类与分组、详情页改分类实时移动卡片并保持选中、刷新后保留折叠状态并重置 chip 筛选、760px 窄屏正常渲染；页面无报错。旧版 `.mlk` / `.tyzw` E2E 回归通过。
- v0.4.0 布局与分类联动 E2E（无头 Chromium，夹具 4 条，**43/43 通过**）：页脚版本号与构建日期、顶栏仅保留导入/导出下拉/清空、导出下拉打开/点空白关闭/`Esc` 关闭/选中格式导出成功并自动收起、目录行计数与顺序、默认仅展开当前组、点分类后其余目录行保留且淡显、点击分类自动把右侧详情切到该分类第一条（`家人→朋友→家人` 切换均验证）、再点已选分类回到「全部」、搜索叠加且箭头禁用、批量全选/移动/撤销、详情改分类实时换组、刷新保留折叠状态并重置筛选、宽屏详情两列（左资料右笔记并排）与 760px 窄屏单列（笔记排在备注之前）；页面无报错。
- v0.4.0 真实 190 条复核（本地构建 + 真实 `.tyzw` 工作区注入）：目录为 `全部 190 / 家人 16 / 朋友 29 / 名人 48 / 其他 97`，默认仅展开当前命例所在组；点击「其他」约 64ms 完成筛选并自动把详情切到该分类命例（`分类=other`），页面无报错。旧版 `.mlk` / `.tyzw` 网页 E2E 回归通过（导出改走「导出 ▾」下拉）。
- v0.4.1 折叠交互 E2E（无头 Chromium，夹具 4 条，**56/56 通过**）：默认只展开当前组；chevron 位于行尾、28×28 热区、SVG 图标、可用；展开持久化；筛选视图仅当前组有箭头且折叠当前组不改变筛选与详情；回「全部」保持折叠状态；搜索隐藏箭头并在清空后恢复；全部折叠按钮可用 / 置灰 / 持久化（`collapseVersion: 2`）；从全折叠点分类名展开并筛选；旧工作区（无 `collapseVersion` 且 `collapsedGroups: []`）加载后回落默认折叠；v2 显式空数组展开全部组；双列 / 窄屏与既有批量、导出、刷新持久化回归。页面无报错。
- v0.4.1 回归：旧 `.mlk` / 合成 `.tyzw` E2E 通过；真实 `.tyzw` 190 条注入复核（目录 `190 / 16 / 29 / 48 / 97`，默认仅展开当前组、点「其他」约 91ms 完成筛选并切详情、回「全部」保留已展开组），页面无报错。
- v0.4.2 数据保存提醒 + 分组点击折叠 E2E（无头 Chromium，夹具 4 条，**68/68 通过**）：提醒条首次可见 / 文案含「数据只保存在本机」「没有云同步」「导出 ▾」/「知道了」关闭后独立键持久化 / 刷新仍隐藏 / 页脚「数据保存说明」重新显示；空状态隐私说明与数据保存块并存；导入与导出提示含备份提醒；点击折叠分组 → 展开 + 筛选 + 详情切第一条；点击展开中的当前筛选分组 → 折叠 + 回全部并保留选中；点已展开的非筛选分组 → 仅折叠不筛选；chevron 与分组名行为一致；筛选其他分类直接切换；「全部」不改折叠；全部折叠 / 置灰 / 持久化（`collapseVersion: 2`）；从全折叠点分类名展开并筛选；再次点击当前筛选分组折叠回全部；搜索隐藏箭头并清空后恢复；批量模式全选不触发折叠、移动与撤销；详情改分类实时换组；刷新保留折叠；旧工作区迁移与 v2 空数组信任；双列 / 窄屏回归；页面无报错。
- v0.4.2 演示站文案复核（`DEMO_SITE=1` 构建）：提醒条为「在线演示站 · 数据只存在当前浏览器：清理浏览器缓存、使用无痕窗口、换浏览器或换设备都会丢失，且没有云同步。请用「导出 ▾」保存命例包 / CSV / JSON / Markdown 备份。」，空状态为「编辑内容只保存在当前浏览器本地…」；默认构建为「数据只保存在本机（localStorage）…」。旧 `.mlk` / 合成 `.tyzw` / 真实 190 条回归通过。
- v0.4.3 保存反馈 + 固定布局 E2E（无头 Chromium，夹具 4 条，**35/35 通过**）：1100×720 / 860×560 / 1024×600 下整页无滚动（`body overflow: hidden`、`docScrollH <= innerH`）、页脚与顶栏在视口内、侧栏与详情各自内部滚动；760×900 移动端回退整页滚动；导入后显示 `✓ 已自动保存 · HH:MM` 且三个状态位同步；自由笔记与来源备注输入时先显示 `保存中…` 再自动保存并保持输入焦点；点击「保存」/ `Ctrl+S` 变 `✓ 已保存 · HH:MM` 并弹出 toast、立即写入 `localStorage`；小节模板编辑同样触发保存状态；暗色模式无整页滚动；页面无报错。侧栏 E2E 68/68 回归通过。
- v0.4.3 桌面窗口自适应：由 GitHub Actions `windows-latest` 编译 `src/lib.rs`（`current_monitor` / `primary_monitor` → `set_size` + `center`）验证，本机无 Rust 工具链未本地执行。
- v0.3.0 Windows 桌面版构建（2026-12-27）：GitHub Actions `windows-latest` 工作流成功，产出 `Ziwei.Casepack_0.3.0_x64-setup.exe`（2,253,767 字节）、`Ziwei.Casepack_0.3.0_x64_en-US.msi`（3,182,592 字节）、`Ziwei-Casepack-v0.3.0-portable.exe`（8,907,776 字节），已随构建自动附加到 Release `v0.3.0`；CI 与 Pages 工作流均成功，Pages 线上资源更新为 `index-BgBkahxM.js`。桌面 exe 尚未在本机实际运行验证（本机下载链路慢且无 Rust 工具链）。
- 跨项目联调：独立工具生成的命例包交给随缘测 `parseImportFile` 解析，得到 `format=suiyuan-casepack`、4 条草稿，备注、总结、标签、生辰字段完整；`formatVersion=2` 被 `newerFormatVersion` 拒绝；CSV 模板新增列解析正常。
- 随缘测：`apps/web` `tsc --noEmit` 通过；`normalizeZiweiChartCase` 保留 1600 字备注、去除重复标签、旧记录无 `summary/tags` 仍可读取，导出 payload 包含新字段。

## 7. 已知限制

1. **农历闰月不在解析端处理**：实测文墨导出农历记录时不保留闰月标记（闰六月十七与六月十七导出逐字段相同），`ry` 恒为 `"2"`。本工具按 `bi` 字面日期/月份换算，闰月排盘方式由排盘端设置决定（文墨自己在「设置 → 闰月本命盘」里有 视为本月 / 视为下月 / 月中分界 三种）；当年恰有同月闰月时只追加一条提示 warning，不标 `needsReview`。需要精确闰月命例时用公历日期录入即可。
2. **四柱 `ct=3` 仍为 experimental**：实测文墨「四柱」录入保存时已反推为农历日期（`ct=2`），导出中未出现 `ct=3`；该分支仅作兼容保留（四柱 60 年一循环，取最近候选并标 `needsReview`），待真实 `ct=3` 样本确认 `bi` 格式。
3. **DES 密钥硬编码**（`56965747`）：文墨改版后可能无法解密；此时返回明确的「加密/解密失败」结构而不是崩溃，可改用随缘测 CSV 模板或反馈样本。
4. **不写回 `.mlk`**：只做导入导出与档案整理，不生成 `.mlk`，避免写坏客户端命例库。
5. **自定义分组**：`ta=8~14` 目前归入「其他」，分组配置行里的自定义名称只被提取到 `structure.groups`，暂不映射为随缘测分类。
6. **桌面版**：开发机缺 Rust / MSVC 工具链，本机未执行 `dev` / `bundle`；Windows 安装包由 GitHub Actions `windows-latest` 构建并发布到 Release（见 §2.3），未做代码签名，首次运行会出现 SmartScreen 提示（操作步骤与原因见[为什么会出现 SmartScreen 提示](#为什么会出现-smartscreen-提示)）。
7. 随缘测侧「分系统点评 `notes.bySystem`」暂未落库，只随命例包保留。
8. **`.tyzw` 需要备份口令**：PBKDF2-HMAC-SHA256 600,000 次 + AES-256-GCM，口令丢失无法恢复；本工具不保存口令。PBKDF2 在浏览器 Worker 中约 0.3–1 秒完成。
9. **`.tyzw` 仅支持 `TYZW-CASEBOOK/1`**：高版本头直接拒绝并提示；备份里的 `auto`、`zoneCountry`、`manualLon`、`dst`、`saveRecord` 不映射，保留在 `source.raw`；`dst=true` 只写提示（BirthProfile 无夏令时字段）；`timezone` 仅识别常见 UTC 偏移（-11 ~ +14，见 `timezoneLabelForOffset`），罕见偏移提示后按 `Asia/Shanghai` 保存（原值仍在 `source.raw`）。
10. **太阳紫微 1900–2100 以外的生辰**：备份里这类记录的 `date/time` 为空，本工具靠备份内的文墨原始行 `wenmoArchive` 恢复；如果记录不是从文墨导入（没有 `wenmoArchive`），只能保持待核验。
11. **太阳紫微四柱录入（`ziweiInput.mode='pillars'`）与 `cycleYear=true` 未实测**：遇到时按备份保存的公历 `date/time` 读取；`mine`（我的命盘）若存在会一并导出并加标签「本人」。
12. **数据保存与备份**：本工具不是云同步 / 备份服务。网页版、在线演示站与桌面版的数据都只存在当前浏览器 / 本机 WebView 的 `localStorage`（`ziwei-casepack.workspace.v1`），清理浏览器缓存、无痕窗口、换浏览器或换设备、卸载应用或清理 WebView 数据都会丢失；没有账号，也没有任何服务端副本。**唯一可靠的备份方式是用「导出 ▾」把命例包 / CSV / JSON / Markdown 另存到网盘或移动硬盘。** 在线演示站（GitHub Pages）尤其只是试用环境，页面顶部会常驻提醒。

## 8. 反馈与贡献

- Bug / 新格式样本：请附上「客户端版本、导出方式、能否解密、脱敏后的命例包、`.mlk` 或合成口令的 `.tyzw`」。**不要**在 issue 里贴真实口令或未脱敏的命例备份。
- 提交测试夹具前请务必脱敏或使用合成数据，不要提交真实客户姓名与生辰；`.tyzw` 单测用现场生成的合成加密数据，不提交真实备份。
- 代码风格：TypeScript strict；core 不引入 Node 专属 API；提交前运行 `pnpm test && pnpm build`。

## 9. 许可

MIT，见 [LICENSE](./LICENSE)；第三方组件见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
