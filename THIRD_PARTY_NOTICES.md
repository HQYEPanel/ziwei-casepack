# 第三方组件声明

本项目以 MIT 协议开源，运行时依赖以下第三方组件：

| 组件 | 用途 | 许可证 |
|---|---|---|
| [lunar-javascript](https://github.com/6tail/lunar-javascript) | 公历/农历/四柱换算与反查 | MIT |
| [crypto-js](https://github.com/brix/crypto-js) | .mlk 内层 DES-ECB 解密 | MIT |
| [lzma-purejs](https://github.com/nmrugg/LZMA-JS) | CLI / Node 端 LZMA 解压 | BSD |
| [lzma](https://github.com/nmrugg/LZMA-JS) | 网页端 LZMA 解压（`apps/web/src/vendor/lzma-decompress.js` 取自其 `src/lzma-d-min.js`，仅改为 ESM 导出） | MIT |
| [Vite](https://github.com/vitejs/vite) | 网页版构建 | MIT |
| [TypeScript](https://github.com/microsoft/TypeScript) | 类型系统 | Apache-2.0 |
| [Tauri](https://github.com/tauri-apps/tauri) | 桌面壳（可选） | MIT / Apache-2.0 |

说明：

- `.mlk` 的 DES 密钥 `56965747` 来自与文墨天机导出文件的格式互操作实现，不包含任何文墨天机的安装包、可执行文件、图标或商标资源。
- 本项目是独立的第三方互操作 / 格式转换工具，与文墨天机、随缘测的开发者无隶属或背书关系；名称仅用于说明兼容的数据格式。
