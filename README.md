# TFramework Studio V2.1 — 铁路电力远动箱变培训配置工作台

面向铁路供电技术人员、培训策划与职业院校教师的可视化故障配置与学练考模块生成 Web 原型（纯前端，零后端依赖）。

> **说明**：本项目内的电气求解与数值均为**虚构教学演示逻辑**，用于展示拓扑传播、双电源备自投（ATS）、远动遥信（RTU）与多视图联动，不代表真实工业求解器或现场操作规程。对外导出产物为标准配置包（`ModulePack .zip`），网页端不执行 EXE/APK 编译。

## 核心能力

- **门户首页 ↔ 画布优先工作台**：默认进入门户首页选任务起点，工作台采用四步流程引导（`选故障 → 试运行 → 学练考 → 出包`）、左树默认折叠、右检查器按需滑出、底栏折叠为摘要条。
- **铁路电力远动箱变（一级贯通）五区拓扑与同源求解**（`RIG-RAIL-BOXSUB-10KV@2.1.0`）：23 个标准设备、24 条只读连线，覆盖 `10kV高压室`（101/102/103 环网柜）、`10/0.4kV变压器室`、`ATS双电源切换区`、`0.4kV低压室` 与 `RTU远动区`。
- **只读双逻辑关系图**：支持切换查看 `ATS 双电源自动投切（OR）` 与 `远动全站综合正常判据（AND）`，含真值表当前行高亮与不满足条件提示。
- **三维箱变联动预览与电压等级安全互锁**：Three.js 程序化三舱箱变（左低压/ATS/RTU、中主变、右 101/102/103 三面 10kV 环网柜）；内置 `绝缘手套`、`10kV验电器` 与 `0.4kV万用表`（低压万用表误测 10kV 测点触发安全规程拦截）；无 WebGL 时自动降级 SVG。
- **三层状态隔离**：基础模板、正式故障配置草稿态、独立试运行会话严格分离，试运行操作不污染正式配置。
- **六步模板化培训模块向导 & 独立学员端预览**：支持学习 / 练习 / 考核预览（含巡检测量记录单、空卷 0 分、防重复刷分、交卷冻结）。
- **四项干净会话自检与 `ModulePack .zip` 导出/回导入**：浏览器端校验结构与引用、故障触发、故障复归、考核计分，真实打包下载并支持导入校验 SHA-256 `fileDigests`。

## 环境要求

- **Node.js**：`^20.19.0` 或 `>=22.12.0`（Vite 8 要求；本地测试环境为 Node `v24.0.0` / npm `11.3.0`）
- 现代桌面浏览器（推荐 Chrome / Edge，用于 Three.js WebGL 渲染）

## 本地运行

```bash
git clone https://github.com/Tenkinoko-Hen/tframework-studio.git
cd tframework-studio
npm install
npm run dev
```

启动后访问：<http://127.0.0.1:5173/>

### 常用命令

| 命令 | 说明 |
|---|---|
| `npm run dev` | 启动本地 Vite 开发服务器（`127.0.0.1:5173`） |
| `npm run build` | TypeScript 类型检查 + 生产构建（输出到 `dist/`） |
| `npm run preview` | 本地预览 `dist/` 生产构建结果 |

## 目录结构

```text
├── docs/
│   └── TFramework_Studio_V2.1_完整项目生成方案.md   # 完整规格与设计方案
├── src/
│   ├── components/
│   │   ├── PortalHome.tsx            # 门户首页（含微缩一次单线图）
│   │   ├── MenuBar.tsx               # 顶部菜单与门户/工作台切换
│   │   ├── Toolbar.tsx               # 四步主流程引导栏
│   │   ├── LeftSidebar.tsx           # 五区折叠工程树、故障与模块列表
│   │   ├── SchematicCanvas.tsx       # 2D 一次电气线路图（只读拓扑）
│   │   ├── LogicGraphCanvas.tsx      # 只读双规则逻辑关系图（ATS/READY）
│   │   ├── Substation3D.tsx          # Three.js 三舱箱变与验电安全互锁
│   │   ├── InspectorPanel.tsx        # 右侧按需滑出属性检查器
│   │   ├── BottomPanel.tsx           # 底部分析工作台（变化/路径/逻辑/检查）
│   │   ├── StatusBar.tsx             # 底部状态栏
│   │   ├── Modals.tsx                # 故障对比、保存、导出配置包等弹窗
│   │   ├── ModuleWizardModal.tsx     # 六步模板化培训模块向导
│   │   └── ModulePreviewModal.tsx    # 独立学员端学练考预览
│   ├── data/defaultProject.ts        # 铁路电力远动箱变模板与 F01–F04 故障
│   ├── engine/
│   │   ├── solver.ts                 # 纯函数同源拓扑与传播求解核
│   │   ├── validator.ts              # 导出前四项干净会话自检
│   │   ├── modulePack.ts             # ModulePack .zip 打包与 SHA-256 校验
│   │   └── exporters.ts              # SVG / Markdown 等导出辅助
│   ├── types/studio.ts               # 核心数据协议类型定义
│   ├── App.tsx                       # 主状态管理与视图编排
│   ├── main.tsx                      # React 入口
│   └── styles.css                    # 浅色工业主题样式
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## 提 PR 协作流程

1. **Fork** 本仓库（或获取协作者权限后直接基于 `main` 拉取分支）：
   ```bash
   git checkout -b feat/your-change
   ```
2. 开发修改后，请先本地确认构建通过且页面无 Console 报错：
   ```bash
   npm run build
   ```
3. 提交并推送分支：
   ```bash
   git add <改动文件>
   git commit -m "feat: 简短描述改动"
   git push -u origin feat/your-change
   ```
4. 在 GitHub 上向 `main` 分支发起 **Pull Request**，说明改动内容、复现/验证方式（如涉及 UI 改动可附截图）。

## 技术栈

- React 19 + TypeScript 5
- Vite 8
- Three.js（程序化 3D 模型）
- Lucide React（工业线性图标）
- 原生 SVG（2D 一次电气线路图与逻辑图）
