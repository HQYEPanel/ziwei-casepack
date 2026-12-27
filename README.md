# ziwei-casepack · 紫微命例包工具

[![CI](https://github.com/HQYEPanel/ziwei-casepack/actions/workflows/ci.yml/badge.svg)](https://github.com/HQYEPanel/ziwei-casepack/actions/workflows/ci.yml)
[![在线试用](https://img.shields.io/badge/在线试用-GitHub%20Pages-2ea44f)](https://hqyepanel.github.io/ziwei-casepack/)

在本地解析文墨天机导出的 `.mlk` 命例库，整理成统一命主档案（出生资料 + 来源备注 + 论命笔记 + 标签），再导出为 **随缘测命例包**、CSV、JSON、Markdown。

**核心原则：文件只在本地解析，不上传。** 网页版纯前端在浏览器（Web Worker）里完成 LZMA + DES 解密，没有后端；桌面版与 CLI 同样零网络。

**在线试用（纯前端、本地解密）**：<https://hqyepanel.github.io/ziwei-casepack/> — 由 GitHub Pages 托管 `apps/web/dist`。

仓库名 `ziwei-casepack` 为中性名，不包含文墨天机的安装包、图标或二进制。

---

## 1. 仓库结构

```
wenmo-mlk/ (本仓库 ziwei-casepack)
├─ packages/core/        纯 TS 解析与导出库（浏览器 / Node / Deno 通用，零 Node 内置依赖）
│   ├─ src/ident.ts      .mlk 文件识别（magic 0x1000005d / 首字节 0x5d）
│   ├─ src/mlk.ts        LZMA → DES → 自定义 base64 → LZMA → JSON；行过滤、字段映射
│   ├─ src/birth.ts      公历 / 农历 / 四柱换算（lunar-javascript）
│   ├─ src/casepack.ts   suiyuan-casepack v1 构建与版本校验
│   ├─ src/exporters.ts  CSV / Markdown / JSON 导出
│   └─ test/             13 个单元测试 + 脱敏夹具（wenmo-2cases.mlk / wenmo-3cases.mlk）
├─ apps/web/             纯前端网页版（Vite + 原生 TS，无框架）
├─ apps/cli/             CLI：ziwei-casepack <file.mlk> -f casepack|json|csv|markdown
├─ apps/desktop/         Tauri 2 桌面壳（复用 apps/web 构建产物）
└─ THIRD_PARTY_NOTICES.md / LICENSE (MIT)
```

## 2. 快速开始

环境：Node ≥ 18（开发用 22）、pnpm ≥ 9（当前用 pnpm 11）。

```bash
pnpm install          # 安装依赖
pnpm test             # core 单元测试（13 项）
pnpm build            # 构建 core → cli → web（不触发桌面打包）
```

### 2.1 网页版

```bash
pnpm dev:web          # 开发模式 http://localhost:5188
pnpm build:web        # 产出 apps/web/dist，可部署到任意静态托管
pnpm --filter @ziwei-casepack/web preview   # 本地预览 dist
```

功能：

1. 拖入或选择 `.mlk`（可多选累加），Web Worker 内本地解密，不产生网络请求。
2. 左侧命主列表（可搜索姓名 / 标签 / 分类），右侧核对生辰、来源备注、原始字段。
3. **论命笔记 A+B 混合**：
   - 自由模式：一个 Markdown 文本框；
   - 小节模板：格局印象 / 性格 / 事业 / 婚姻感情 / 健康 / 用神建议 / 应验记录。
   - 两种模式共用 `notes.shared` 一个字段，模板内容以 `## 标题` 形式存成 Markdown，切换不丢内容；无法识别的旧内容自动保留在「其他」。
4. 编辑自动保存在浏览器 `localStorage`（`ziwei-casepack.workspace.v1`），可随时「清空」。
5. 导出：**随缘测命例包 JSON**、CSV（UTF-8 BOM）、JSON（完整命主数组）、Markdown 档案。

### 2.2 CLI

```bash
# 生成随缘测命例包
pnpm cli -- 命例库.mlk -f casepack -o 随缘测命例包.json

# 其他格式
pnpm cli -- 命例库.mlk -f csv --stdout > 命例.csv
pnpm cli -- 命例库.mlk -f json -o 命例.json
pnpm cli -- 命例库.mlk -f markdown -o 命例档案.md
pnpm cli -- *.mlk -f casepack -o exports/     # 多文件按源文件名输出到目录
```

构建后也可直接 `node apps/cli/dist/cli.js ...` 或 `npm link` 后使用 `ziwei-casepack` 命令。

### 2.3 桌面版（Tauri 2）

桌面壳复用 `apps/web/dist`，配置了窗口、`dragDropEnabled: false`（保证网页拖放导入可用）、限制性 CSP（`default-src 'self'`，仅放行 Vite 开发端口）与本地生成的图标。

前置条件：安装 Rust 工具链（`rustup`，Windows 还需 Visual Studio Build Tools 的 MSVC 与 Windows SDK 组件）与 Tauri 2 系统依赖。

```bash
pnpm --filter @ziwei-casepack/desktop gen:icons   # 生成 src-tauri/icons（已生成）
pnpm --filter @ziwei-casepack/desktop dev         # 开发运行
pnpm --filter @ziwei-casepack/desktop bundle      # 打包各平台安装包
```

> 状态说明：当前开发机已装 WebView2，但 `cargo` / `rustc` 与 MSVC Build Tools 缺失（`tauri info` 已确认），因此 `dev` / `bundle` **尚未在本机构建验证**；配置文件、Rust 入口、capabilities、图标已按 Tauri 2 标准写好。安装 Rust + VS Build Tools 后如遇 Tauri 版本升级导致的字段变化，以 `tauri info` 提示为准。

## 3. 随缘测命例包格式（`suiyuan-casepack` v1）

```json
{
  "format": "suiyuan-casepack",
  "formatVersion": 1,
  "schema": "subject-v1",
  "exportedAt": "2026-12-24T13:00:00.000Z",
  "producer": { "name": "ziwei-casepack", "version": "0.1.0" },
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
- `source.raw`、`source.warnings` 只用于追溯，不参与排盘。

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
| `no` | `remark` / `birth.note` | 备注原文保留；`无`、`-` 等占位值归一为空字符串 |
| `jd` | `birth.longitude` + `useSolarTime=true` | 经度（-180~180 才生效） |
| `tz` | `birth.timezone` | 识别 `+8.00 区（中国标准时间）` 等常见偏移，其余按 `Asia/Shanghai` 并提示 |
| `ct=1` + `bi` | 公历 `solarDate/solarHour/solarMinute`，并推算农历与四柱 | `bi` 形如 `1995-6-16 11:30` |
| `ct=2` + `bi` | 农历字段 + 换算公历 | 已按 10 条真实导出样本验证：`bi` 形如 `1995-4-27 4`（`年-月-日 时辰序号`，序号 `1=子` … `12=亥`），按 `lunar-javascript` 精确换算公历；只精确到时辰时，出生时刻按时辰中点（如序号 4 → 06:00）记录，并写入 warning；支持手工输入时的 `闰` 标记。**实测文墨导出不保留闰月标记**（农历 2025 闰六月十七与六月十七导出行逐字段相同：`bi="2025-6-17 7"`、`ct="2"`、`ry="2"`）：解析按 `bi` 字面月份换算，闰月如何排盘交给排盘端设置；仅当该农历年有闰月且等于 `bi` 月份时追加一条提示性 warning，不置 `needsReview` |
| `ct=3` + `bi` | 四柱 + 反查公历候选 | **experimental**：四柱 60 年一循环会有多个候选，默认取最近的候选，`needsReview=true` 并在 warnings 提示候选数。**实测文墨「四柱」录入在保存/导出前已反推为农历日期并以 `ct=2` 存储**（壬申 癸卯 庚寅 辛巳 → `1992-2-12 6` → 公历 1992-03-15 10:00），导出中不会出现 `ct=3` |
| `cat1..cat15` 配置行 | `structure.groups` | 不生成命主，计入 `skippedRows` |
| — | `notes.shared` | 命理师自己的总结（A+B 混合 Markdown） |
| — | `source.raw` | 原始解密行完整保留 |

## 5. 已实测验证

在本机执行并通过：

- `pnpm test`：core 13/13 通过（解密解析两份 `.mlk` 夹具、非法文件、解密失败降级、三类 `bi` 解析、公农历互转、四柱反查候选、闰月查询、闰月提示与四柱录入回流、非法公历日期拒绝、CSV 公式注入防护、命例包构建与版本校验、CSV/Markdown 导出）。
- 真实样本核验（2026-12-27，189 条命例的 `.mlk`）：189 条全部解析，`ct=1` 182 条、`ct=2` 7 条；含 1867、1887、1893 等 1900 年前生辰也可换算。与「太阳紫微」导入同一 `.mlk` 的 189 条逐字段对照：分组、性别、时辰全部一致，日期/时刻 186/189 一致（剩余 3 条为对方不支持的 1900 年前生辰），文字差异仅为姓名尾部空格与占位备注「无」的处理。
- `pnpm build`：core、cli、web 均构建成功。
- CLI：`wenmo-3cases.mlk` 输出 4 条命主（含 1 条 `ta=14` 自定义分组警告），`wenmo-2cases.mlk` 输出 1 条（跳过 1 行分组配置）。
- 网页版无头浏览器 E2E：上传 `.mlk` → 列表显示 4 条 → 改姓名/标签/备注 → 小节模板编辑 → 切回自由模式 Markdown 完整 → 导出命例包/CSV/Markdown 内容校验通过 → 刷新页面后编辑仍在。
- 跨项目联调：独立工具生成的命例包交给随缘测 `parseImportFile` 解析，得到 `format=suiyuan-casepack`、4 条草稿，备注、总结、标签、生辰字段完整；`formatVersion=2` 被 `newerFormatVersion` 拒绝；CSV 模板新增列解析正常。
- 随缘测：`apps/web` `tsc --noEmit` 通过；`normalizeZiweiChartCase` 保留 1600 字备注、去除重复标签、旧记录无 `summary/tags` 仍可读取，导出 payload 包含新字段。

## 6. 已知限制

1. **农历闰月不在解析端处理**：实测文墨导出农历记录时不保留闰月标记（闰六月十七与六月十七导出逐字段相同），`ry` 恒为 `"2"`。本工具按 `bi` 字面日期/月份换算，闰月排盘方式由排盘端设置决定（文墨自己在「设置 → 闰月本命盘」里有 视为本月 / 视为下月 / 月中分界 三种）；当年恰有同月闰月时只追加一条提示 warning，不标 `needsReview`。需要精确闰月命例时用公历日期录入即可。
2. **四柱 `ct=3` 仍为 experimental**：实测文墨「四柱」录入保存时已反推为农历日期（`ct=2`），导出中未出现 `ct=3`；该分支仅作兼容保留（四柱 60 年一循环，取最近候选并标 `needsReview`），待真实 `ct=3` 样本确认 `bi` 格式。
3. **DES 密钥硬编码**（`56965747`）：文墨改版后可能无法解密；此时返回明确的「加密/解密失败」结构而不是崩溃，可改用随缘测 CSV 模板或反馈样本。
4. **不写回 `.mlk`**：只做导入导出与档案整理，不生成 `.mlk`，避免写坏客户端命例库。
5. **自定义分组**：`ta=8~14` 目前归入「其他」，分组配置行里的自定义名称只被提取到 `structure.groups`，暂不映射为随缘测分类。
6. **桌面版**：本机缺 Rust 工具链，Tauri 壳未实际构建，见 §2.3。
7. 随缘测侧「分系统点评 `notes.bySystem`」暂未落库，只随命例包保留。

## 7. 反馈与贡献

- Bug / 新格式样本：请附上「文墨客户端版本、导出方式、能否解密、脱敏后的命例包或 `.mlk`」。
- 提交测试夹具前请务必脱敏或使用合成数据，不要提交真实客户姓名与生辰。
- 代码风格：TypeScript strict；core 不引入 Node 专属 API；提交前运行 `pnpm test && pnpm build`。

## 8. 许可

MIT，见 [LICENSE](./LICENSE)；第三方组件见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
