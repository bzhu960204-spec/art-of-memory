# 闪电记忆大师 · Android App 设计方案

> 状态：设计稿 v1.1（2026-12-29，待确认事项已定稿，见第 11 节）
> 范围：个人自用、侧载安装的 Android APK
> 技术路线：Capacitor 打包现有 React 前端 + 手机本地 SQLite，完全离线运行

---

## 1. 目标与范围

### 1.1 目标

- 在手机上随时进行记忆训练：利用碎片时间复习编码、知识卡片和历史事件，也能完整练习比赛项目。
- **离线优先**：不依赖电脑端后端，也不需要服务器，所有数据保存在手机本地。
- **与电脑端互通**：通过 JSON 文件导入知识库（知识卡片、历史事件题库）和个人记忆配置（PAO / 物品 / 扑克编码、记忆宫殿），也可以导出备份。
- **最大化复用**现有 React 19 + Tailwind 前端代码，避免维护两套 UI 逻辑。

### 1.2 非目标（v1 不做）

- 上架应用商店、账号体系、云同步、多设备实时同步。
- 在手机上联网同步 Wikidata / 维基百科历史题库（改为从电脑端导出后导入）。
- iOS 版本（Capacitor 天然支持，可后续评估）。
- 桌面小组件（需要原生 Kotlin 代码，放到后续版本）。

### 1.3 首版模块范围

模块选择原则：适合触屏操作、适合 1–10 分钟的碎片时间，并且依赖间隔重复（手机端价值最高）。

| 优先级 | 模块 | 手机端形态 | 备注 |
| --- | --- | --- | --- |
| P0 | 今日 / 训练仪表盘 | 首页 Tab | 待复习汇总、连续天数、趋势 |
| P0 | 数字编码 PAO | 闪卡 + SM-2 | 复用 `PaoTrainer` |
| P0 | 物品编码 | 闪卡 + 加权抽题 | 复用 `ObjectTrainer` / `ObjectCrud` |
| P0 | 扑克编码 | 闪卡 + 加权抽题 | 复用 `CardCodeTrainer` / `CardCodeCrud` |
| P0 | 知识卡片 | SM-2 复习 + 导入 | 复用 `KnowledgeCards` |
| P0 | 历史重要事件 | 新学 / 复习 / 巩固练习 / 事件库 | 题库靠导入，去掉同步面板 |
| P1 | 数字记忆 | 快速数字 / 冲刺 | 竖屏重排，自定义数字键盘 |
| P1 | 扑克记忆 | 13/26/52 张 | 新增手机端选牌面板 |
| P1 | 二进制数字 | 练习 / 比赛 | 0/1 大按键 |
| P1 | 工作记忆热身 | N-back、Corsi | 天然适合触屏 |
| P1 | 记忆宫殿 | 地点管理 + 路线复习 | 支持拍照添加地点图片 |
| P1 | 挑战与成就 | 每日挑战、徽章 | 合入"我的" Tab |
| P1 | 随机词汇（精简版） | 仅列表模式 + 比赛模式 150 词 | 每日挑战轮换包含 `WORDS`，纳入首版以保证每日挑战完整（见 2.4） |
| 后续 | 抽象图形、听记数字、二进制编码；随机词汇的闪现模式 | — | 首版先隐藏入口 |
| 不做 | 人脸名字、文章段落 | — | 电脑端已经隐藏 |

---

## 2. 技术架构

### 2.1 总体结构

```text
┌─────────────────────────────── Android APK ───────────────────────────────┐
│  WebView (Capacitor)                                                       │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ React 19 UI（复用 modules/、components/、hooks/、utils/）             │  │
│  │      │  只依赖 api 接口（与现在的 api/index.js 签名一致）              │  │
│  │      ▼                                                               │  │
│  │ api/ ── remote.js  （电脑端：fetch /api/...，保持不变）               │  │
│  │      └─ local/     （手机端：领域服务 → Repository → SQLite）         │  │
│  │              ├─ services/  srs, pao, objects, cardCodes, knowledge,   │  │
│  │              │             history, palace, records, analytics,      │  │
│  │              │             challenge, streak, achievements, backup   │  │
│  │              ├─ db/        schema.sql, migrations, repository 封装    │  │
│  │              └─ seed/      默认 PAO / 物品编码 / 扑克编码 / 示例卡组    │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│  Capacitor 插件：SQLite · Filesystem · FilePicker · Share · Preferences ·   │
│  LocalNotifications · Haptics · Camera · KeepAwake · App · StatusBar        │
└────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 关键决策：数据访问层替换

现在所有页面都通过 [frontend/src/api/index.js](../frontend/src/api/index.js) 中的 `api` 对象访问后端（约 64 个方法），返回值是解包后的 `result.data`，出错时通过 `onApiError` 广播。手机端的做法如下：

1. 把现在的实现改名为 `api/remote.js`。
2. 新增 `api/local/index.js`，**导出同名、同签名、同返回结构**的 `api` 对象，内部调用本地服务和 SQLite。
3. `api/index.js` 在构建时根据 `import.meta.env.VITE_TARGET` 选择具体实现，UI 代码基本不用改：

   ```js
   // api/index.js
   export * from (import.meta.env.VITE_TARGET === 'mobile' ? './local' : './remote')
   ```

   实际实现时用 Vite `resolve.alias` 或两个静态导入加条件导出，保证打包时能 tree-shake。
4. 下载类接口（`backupExportUrl`）改为调用函数 `exportBackup()`。电脑端触发浏览器下载，手机端写入文件后弹出系统分享面板。
5. 手机端不提供的接口（`startHistorySync`、`getHistorySyncStatus`、代理设置相关），local 实现直接返回"不支持"。对应 UI 通过 `capabilities` 标志隐藏，例如 `capabilities.historySync = false`。

### 2.3 后端逻辑迁移

Java 服务层要移植成 JS（与现有前端一致用 JavaScript，复杂模块可以写 JSDoc 类型注释）。移植时以 Java 单元测试为准，逐条翻译成 Vitest 用例，保证算法结果一致。

| Java 服务 | 移植要点 |
| --- | --- |
| `SrsService` | SM-2：评分 1/2/3 分别映射质量 5/3/1；最低难度系数 1.3；同一轮只计首次评分；到期项按 `dueDate ASC, easeFactor ASC` 排序 |
| `PaoService` / `ObjectService` / `CardCodeService` | 先取到期卡片，再按熟练度权重抽题；权重更新、导入、重置 |
| `KnowledgeService` | 卡组和卡片 CRUD；txt/csv/json 解析复用 `utils/knowledge.js`；本轮忘记的卡片放到末尾再出一次 |
| `HistoryEventService` | 出题、乱序回忆、标记"不重要 / 数据有误"、巩固练习、事件库；**不含同步** |
| `MemoryPalaceService` / `PalaceService` | 地点排序、使用统计、"坏桩"统计；图片存到 App 私有目录 |
| `TrainRecordService` / `AnalyticsService` | 成绩记录、趋势、薄弱项、个人最佳（区分比赛模式） |
| `DailyChallengeService` / `StreakService` / `AchievementService` | 每日挑战轮换顺序必须与电脑端一致（见 2.4） |
| `BackupService` | 导出格式与电脑端 `formatVersion` 兼容，并新增导入能力 |

**日期**：一律用设备本地时区的 `LocalDate` 语义（`YYYY-MM-DD` 字符串），与后端 `LocalDate.now()` 行为一致。时间戳用 ISO 8601 字符串保存。

### 2.4 每日挑战兼容

后端的 `DAILY_CHALLENGE_ROTATION = [NUMBERS, WORDS, CARDS, PAO, OBJECT]`，按"一年中的第几天"对列表长度取模来选择项目。手机端必须使用**相同的顺序和公式**，保证同一天两端的挑战一致。轮换中的 5 个项目都在首版范围内（随机词汇以精简版纳入），因此手机端每天都能完成每日挑战，**不改变**轮换列表本身。

随机词汇精简版：词库来自后端 `seed/words-zh.txt`（1200+ 词，带分类），构建时打包成 JSON 种子数据；记忆阶段按列显示（每屏 1 列 / 20 词，左右滑动翻列）；回忆阶段逐格输入，使用系统中文输入法，计分复用电脑端按列计分规则。

### 2.5 主要依赖

| 用途 | 包 |
| --- | --- |
| 容器 | `@capacitor/core`、`@capacitor/cli`、`@capacitor/android` |
| 数据库 | `@capacitor-community/sqlite`（原生 SQLite，开启 WAL） |
| 文件 | `@capacitor/filesystem`、`@capawesome/capacitor-file-picker`、`@capacitor/share` |
| 设置 | `@capacitor/preferences`（替换 `usePersistentState` 中的 localStorage，详见 6.4） |
| 通知 | `@capacitor/local-notifications` |
| 交互 | `@capacitor/haptics`、`@capacitor-community/keep-awake`；状态栏 / 安全区由 `@capacitor/core` 内置的 `SystemBars` 在 `capacitor.config.json` 中配置（不再需要 `@capacitor/status-bar`） |
| 系统 | `@capacitor/app`（处理返回键、应用切回前台时刷新） |
| 相机 | `@capacitor/camera`（记忆宫殿拍照） |
| 后续 | `@capacitor-community/text-to-speech`（听记数字，WebView 的 speechSynthesis 在部分机型上不可用） |

### 2.6 代码组织

继续用单一代码库，Android 工程放在 `frontend/` 下：

```text
frontend/
  capacitor.config.json      appId: com.artofmemory.app，webDir: dist
  android/                   由 `npx cap add android` 生成，需提交到仓库（含图标、权限、签名配置模板）
  scripts/
    gen-mobile-seed.mjs      从后端 data.sql / words-zh.txt 生成手机端种子 JSON
    gradle.mjs               跨平台调用 android/gradlew
  src/
    api/
      index.js               导出 '#api-impl'（vite.config.js 按 VITE_TARGET 指向 remote.js 或 local/index.js）
      errors.js              onApiError 错误广播（两端共用）
      remote.js              现有 fetch 实现
      local/                 手机端实现（见 2.1）：db/、seed/、services/、index.js
    platform/
      target.js              IS_MOBILE_BUILD、capabilities（不依赖 Capacitor，桌面端可安全引用）
      index.js               isNative、返回键、震动、屏幕常亮等原生封装
    mobile/
      MobileShell.jsx        底部 Tab 导航、安全区、返回键处理
      mobileModules.js       各模块在手机端的上线计划（ready / M2 / M4 …）
      tabs/                  今日 / 训练 / 知识库 / 我的
      QuickPractice.jsx      碎片时间快速练习（M2）
      ImportCenter.jsx       导入/导出中心（M1）
      Keypads.jsx            数字键盘 / 选牌面板 / 二进制键盘（M4）
  .env.mobile                VITE_TARGET=mobile
```

`package.json` 新增脚本：

```json
"dev:mobile": "vite --mode mobile",
"build:mobile": "vite build --mode mobile",
"seed:mobile": "node scripts/gen-mobile-seed.mjs",
"cap:sync": "npm run build:mobile && cap sync android",
"apk:debug": "npm run cap:sync && node scripts/gradle.mjs assembleDebug"
```

`apk:release` 没有加入：签名的正式版由仓库根目录的 `build-apk.cmd -Release` 构建（M6，见 8.3）。

---

## 3. 数据模型（SQLite）

表结构与后端 JPA 实体一一对应，字段名用 snake_case。这样导入导出时可以直接映射，以后改电脑端也方便同步修改。

| 表 | 关键字段 | 唯一键 / 索引 | 来源实体 |
| --- | --- | --- | --- |
| `pao_codes` | number_string, person, action, object | UNIQUE(number_string) | `PaoCode` |
| `object_codes` | number_string, object_name, hint, weight | UNIQUE(number_string) | `ObjectCode` |
| `card_codes` | card_key, image_name, hint, weight | UNIQUE(card_key) | `CardCode` |
| `srs_cards` | module_type, item_key, ease_factor, interval_days, repetitions, due_date, last_reviewed, created_time, known_before | UNIQUE(module_type, item_key)；INDEX(module_type, due_date) | `SrsCard` |
| `knowledge_decks` | id, name, topic, created_time | INDEX(name) | `KnowledgeDeck` |
| `knowledge_cards` | id, deck_id, question, answer, note, suspended, created_time | INDEX(deck_id) | `KnowledgeCard` |
| `history_events` | wikidata_id, title, description, event_year, event_month, event_day, importance, category, topics, source, parent_wikidata_id, status | UNIQUE(wikidata_id)；INDEX(status, importance) | `HistoryEvent` |
| `memory_palaces` / `palace_loci` | palace 名称；locus 的 position、name、image_path、统计字段 | INDEX(palace_id, position) | `MemoryPalace` / `Locus` |
| `palace_images` | file_path、caption | — | `PalaceImage` |
| `train_records` | module_type, mode, score, total, duration, created_time… | INDEX(module_type, created_time) | `TrainRecord` |
| `wrong_items` | module_type, item_key, count… | — | `WrongItem` |
| `daily_challenges` / `streak_record` / `achievements` | 与后端一致 | — | 同名实体 |
| `words` | word, category | UNIQUE(word) | `Word` |
| `app_meta` | key, value | PK(key) | 种子版本（`seed.words`）、device_id、最近导入时间等 |

> 具体列名和类型在实现阶段对照 `backend/src/main/java/com/memory/entity/` 生成 `schema.sql`，并配一个"实体字段 ↔ 表列"的对照测试，防止两端出现偏差。

- **ID 策略**：自增主键只在本地使用。导入导出和合并时一律用**自然键**：编码类用 `number_string` / `card_key`，SRS 用 `(module_type, item_key)`，历史事件用 `wikidata_id`。知识卡组和记忆宫殿没有自然键，新增 `uuid` 列，导入时按 uuid 匹配；电脑端旧数据没有 uuid 时，退化为按名称匹配。
- **SRS 与知识卡片的关联**：后端用卡片 ID 作为 `item_key`，两端的卡片 ID 各不相同。备份文件里的 ID 只在**同一个文件内部**有意义：导入时先按 (卡组, 问题) 合并卡片，得到"文件里的卡片 ID → 本地卡片 ID"的对应关系，再据此改写复习进度的 `item_key`。卡片→卡组、地点→宫殿也用同样的方法关联。所以不需要额外编码，v1 / v2 文件都适用。
- **迁移**：`api/local/db/migrations.js` 中按版本号排列的 `MIGRATIONS`，启动时依次执行未执行过的迁移，每个迁移单独一个事务，执行记录写入 `schema_migrations` 表。已发布的迁移不再修改，只追加新的迁移。
- **首次启动**：代码表为空时写入默认 PAO、物品编码（M2 起再写入扑克编码，数字牌沿用物品编码，规则与 `CardCodeSeeder` 一致；示例卡组随知识卡片在 M2 加入），并补齐随机词库。种子 JSON 由 `npm run seed:mobile` 从 `backend/src/main/resources/data.sql` 和 `seed/words-zh.txt` 生成后提交；`scripts/gen-mobile-seed.test.js` 会在两边不一致时失败，避免维护两份。

---

## 4. 导入 / 导出设计

### 4.1 支持的文件类型

| 类型 | 文件 | 用途 | 状态 |
| --- | --- | --- | --- |
| 完整备份 | `art-of-memory-backup-YYYYMMDD.json`：电脑端「⬇ 导出数据」或手机「导出完整备份」 | 两端之间搬运全部数据（含历史题库） | M1 ✅ 两端都能导入、导出 |
| 历史事件题库 | `history-bank-YYYYMMDD.json`：电脑端「⬇ 导出历史题库」 | 手机不联网同步，只更新题库 | M1 ✅ |
| 旧版完整备份 | `formatVersion: 1` 的旧导出文件 | 兼容以前导出的备份 | M1 ✅ |
| 知识卡组 | `.txt` / `.csv` / `.json` | 与电脑端"知识卡片 → 导入"格式相同，在知识卡片页面导入 | M2，随知识卡片模块提供 |
| 编码配置 | PAO / 物品 / 扑克编码 JSON | 与电脑端编码配置页的导入格式相同 | M2，随编码配置页提供 |
| 记忆宫殿包 | `art-of-memory-palaces-YYYYMMDD.json`（`kind: palace-pack`，图片以 base64 data URL 内嵌）：电脑端「⬇ 导出记忆宫殿」/ 手机「导出记忆宫殿（含图片）」 | 迁移带图片的记忆宫殿 | M5 ✅（原计划的 zip 改为 JSON，两端都不需要解压库） |

导入入口：

1. 手机：「我的 → 导入 / 导出」，用系统文件选择器选择文件（Capacitor WebView 支持 `<input type="file">`，不需要额外插件）。电脑：「训练仪表盘 → ⬆ 导入数据」。两端共用 `components/BackupImport.jsx`，都是先预览，再确认导入。
2. 在其他 App 里对文件选择"用闪电记忆大师打开"：M3 已实现，但还没有在真机上验证。
   - 在 `AndroidManifest.xml` 中注册 `ACTION_VIEW` 的 intent-filter，接收 `content://` 和 `file://` 两种地址，类型包括 `application/json`、`text/plain`、`application/octet-stream`（聊天软件常把 .json 文件标成后两种类型）。
   - `platform/openWith.js` 通过 Capacitor 本地服务器读取 content:// 文件，读取失败时改用 Filesystem 插件，然后跳转到导入页并自动预览。
   - `ACTION_SEND`（从其他 App"分享到"）需要额外插件，暂不支持。

导入时**根据文件内容自动识别类型**：看 `formatVersion`、`kind` 字段，以及顶层有哪些 key。识别不了的文件会给出明确的错误提示，例如"不是闪电记忆大师的备份文件""版本过新""不支持导入这类文件"。

### 4.2 统一包格式（formatVersion 2）

两端导出都采用同一种外层结构，并兼容旧的完整备份格式：

```json
{
  "formatVersion": 2,
  "kind": "full-backup | history-bank",
  "exportedAt": "2026-12-29T11:40:00",
  "source": "desktop | mobile",
  "appVersion": "1.0.0",
  "data": { "trainRecords": [], "srsCards": [], "historyEvents": [], "historyTopics": [] }
}
```

- `data` 里各段的名称和字段与 v1 完全一致，就是后端实体的 JSON 形式：`trainRecords`、`wrongItems`、`paoCodes`、`objectCodes`、`cardCodes`、`words`、`srsCards`、`achievements`、`streak`、`dailyChallenges`、`palaceImages`、`memoryPalaces`、`palaceLoci`、`knowledgeDecks`、`knowledgeCards`。知识卡组和记忆宫殿多了 `uuid` 字段。
- `full-backup` 还包含**完整的历史题库**（`historyEvents`，带用户标记的状态）和 `historyTopics`，所以一个文件就能把全部数据搬到手机（约 1–3 MB）。v1 只有 `historyEventFlags`，导入时只把标记应用到本地已有的事件上。
- `history-bank` 只有 `historyEvents` 和 `historyTopics`。
- 读到 `formatVersion: 1` 时，把顶层的各段当作 `full-backup` 解析。
- 电脑端接口：
  - `GET /api/backup/export` 默认输出 v2，加 `?format=1` 输出旧格式。
  - `GET /api/backup/history-bank` 只导出题库。
  - `POST /api/backup/import/preview` 预览导入结果。
  - `POST /api/backup/import` 执行导入。
  - 后两个接口的请求体都是文件内容。

### 4.3 合并策略

导入**只合并、不删除**本地数据。导入前先显示预览：每一部分分别列出新增、更新、未变、跳过的条数，用户确认后才真正写入。

预览会把完整的合并在事务里跑一遍，然后回滚，所以预览显示的数字和正式导入的结果一定相同。原设计中的"覆盖此类数据"选项不提供，需要回到原状时，使用"导入前快照"恢复。

| 数据 | 匹配键 | 规则 |
| --- | --- | --- |
| 编码（PAO / 物品 / 扑克） | number_string / card_key | 文字以导入文件为准，权重取较大值 |
| 词库 | word | 补充缺少的词；本地词没有分类时补上分类 |
| SRS 进度 | (module_type, item_key)；知识卡片映射到本地卡片 ID | 保留 `last_reviewed` 较新的一方；首次学习时间取较早的一方 |
| 错题记录 | (module_type, item_content) | 错误次数取较大值，最近出错时间取较晚的一方 |
| 知识卡组 / 卡片 | 卡组按 uuid 匹配，没有匹配时按名称；卡片按 (卡组, 问题) | 名称、描述、答案、备注、暂停状态以导入文件为准 |
| 历史事件 | wikidata_id | 题目字段以导入文件为准，主题取并集；本地已标记"不重要 / 数据有误"的保持不变，否则采用文件里的标记 |
| 训练记录 | (module_type, created_time, duration_seconds, total_items) | 取并集；未知的模块类型跳过 |
| 每日挑战 | challenge_date | 尝试次数和最佳正确率取较大值，最佳用时取较小值 |
| 成就 | achievement_key | 进度取较大值，解锁时间取较早的一方；电脑端随后按训练数据再刷新一次 |
| 连续天数 | — | 根据合并后的训练日期重新计算，并和两端记录的天数比较，取较大值 |
| 记忆宫殿 | uuid，没有匹配时按名称 | 名称、备注和整条路线（含使用统计）以导入文件为准 |
| 宫殿图片 | 文件名（两端都用 `<uuid>.<扩展名>`，同一张图片在两端文件名相同） | 本机已有同名图片：直接关联；文件里带图片数据（宫殿包）：新增图片；都没有：跳过，地点不显示图片。完整备份只带图片的元数据，不带图片数据 |

- 所有合并都在**同一个事务**里完成，失败时整体回滚。同一个文件导入第二次，不会产生任何改动。
- **两端规则一致的保障**：两端各自有一套实现，但都用同一份样例文件 `backend/src/test/resources/backup/desktop-v1.json` 和同一份预期报告 `expected-reports.json` 测试（`BackupControllerTest`、`backup.test.js`），任何一端改了规则，测试都会失败。
- **导入前快照**：
  - 电脑端写到数据目录下的 `backups/before-import-*.json`，可以用「⬆ 导入数据」重新导入。
  - 手机端存在数据库的 `backup_snapshots` 表，可以在「导入 / 导出」页面一键恢复：先清空数据，再导入快照。
  - 两端都只保留最近 3 份。

### 4.4 导出

- 手机「导出完整备份」：生成 v2 JSON，用 `@capacitor/filesystem` 写到缓存目录，再通过 `@capacitor/share` 发到微信、网盘或「文件」。浏览器预览中改为直接下载。
- 电脑「⬇ 导出数据」/「⬇ 导出历史题库」：浏览器下载。
- 后续：
  - 知识卡组单独导出（M2）。
  - 记忆宫殿 zip（M5）。
  - 每周自动备份到 `Documents/ArtOfMemory/`，可选，默认关闭。推迟到 M6；M3 先在「我的」页提示"还没有导出过备份 / 距上次导出已 N 天"（超过 7 天提示）。

### 4.5 同步字段（为电脑 ⇄ 手机局域网同步准备）

双向同步需要知道"哪一边改得更晚"和"哪些东西被删了"，两端用相同的规则维护以下字段：

| 字段 | 所在表 | 规则 |
| --- | --- | --- |
| `updated_time` | `pao_codes`、`object_codes`、`card_codes`、`knowledge_decks`、`knowledge_cards`、`memory_palaces` | 内容真的改变时记为当前时间（精确到秒，格式 `YYYY-MM-DDTHH:mm:ss`）。编码只看文字，训练权重的变化不算；宫殿的路线（地点名称、备注、图片）改变时也更新宫殿的时间，使用统计的变化不算。新建的卡组、卡片、宫殿记为创建时间；内置编码从未改过，保持为空。 |
| `uuid` | `knowledge_cards`（新增） | 跨设备的稳定 id，问题被修改后仍能对应到同一张卡片。导入时卡片先按 uuid 匹配，再按（卡组，问题）匹配；按 uuid 匹配到时，问题和所属卡组也以导入文件为准。 |
| `sync_tombstones` | 新表：`entity_type`（deck / card / palace / image）、`sync_key`（uuid 或图片文件名）、`deleted_time` | 删除卡组（连同其中的卡片）、卡片、宫殿、宫殿图片时记录，用于把删除同步到另一端。手机端从快照恢复后，会清掉快照里那些数据对应的删除记录。 |

- 已有数据：电脑端启动时（`UuidBackfill`）、手机端数据库迁移 v4 时，为卡片补上 uuid，并把卡组、卡片、宫殿的 `updated_time` 设为创建时间。
- 导出文件会带上这些字段。导入新建记录时沿用文件里的 `updatedTime`；导入修改已有记录时记为导入的时间。
- 实现：电脑端在实体的 setter 里打时间戳（`SyncTime`、`SyncTombstones`）；手机端在 `services/syncFields.js` 里实现（`setWithStamp` 只在值改变时打时间戳，`recordDeletion` 写入删除记录）。两端由 `SyncFieldsTest` 和 `syncFields.test.js` 覆盖相同的用例。

### 4.6 双向同步规则（同步核心逻辑）

两端各有一套实现：电脑端 `SyncService`，手机端 `services/sync.js`。两套都用同一份样例测试：`backend/src/test/resources/sync/` 里的 `local.json` 和 `incoming.json`，先后应用后，统计结果和数据都必须与 `expected.json` 一致（`SyncServiceTest`、`sync.test.js`）。

**变更包**（`syncFormat: 1`）：`collect(since)` 生成，`apply(changes)` 应用。两个方向的格式相同；跨设备时，各项只按 uuid、编号或图片文件名对应，不用数据库 id。

| 部分 | 内容 | 发送范围 |
| --- | --- | --- |
| `paoCodes` / `objectCodes` / `cardCodes` | 文字、权重、`updatedTime` | 每次全部发送（数量少，权重也要合并） |
| `palaceImages` | 图片文件名和元数据；对方缺少的图片才附带 `data`（data URL） | 元数据每次全部发送 |
| `knowledgeDecks` | uuid、名称、描述、主题、时间 | 每次全部发送 |
| `knowledgeCards` | uuid、`deckUuid`、问题、答案、备注、暂停状态、时间 | 只发送 `updatedTime` 晚于 `since` 的 |
| `memoryPalaces` | uuid、名称、备注、时间，以及整条路线 `loci`（地点用 `imageFileName` 关联图片） | 每次全部发送 |
| `tombstones` | 删除记录 | 只发送 `deletedTime` 晚于 `since` 的 |
| `progress` | 复习进度、错题、训练记录、每日挑战、成就、连续天数、历史事件标记；`words` 只在全量同步时发送 | 有时间字段的只发送 `since` 之后的；知识卡片的复习进度以卡片 uuid 作为 `itemKey` |

**合并规则**：

- **内容以最后修改为准。** 编码文字、卡组、卡片、宫殿（含路线）取 `updatedTime` 较晚的一方。**时间相同（包括两边都没有时间，例如升级前就改过的编码）、内容不同时，以电脑的版本为准**：电脑保留自己的版本，手机接收电脑的版本（手机端 `applyChanges` 默认 `ties: 'incoming'`；样例测试模拟的是电脑一方，所以用 `ties: 'local'`）。只是时间不同、内容相同时，两端都记较晚的时间。
- **训练数据取较大值。** 编码权重取较大值。地点使用统计：同一位置、同名的地点取较大值；路线被对方替换时，同样按位置和名称保留较大的统计。
- **删除和修改：**
  - 对方删除了某项，而本地在删除之后没有再改过，就删除，并记下删除记录（删除时间取对方的）。
  - 本地在对方删除之后又改过，就保留，对方会在下次同步时收回这一项。
  - 本地删除的时间不早于对方修改的时间，就不接收这一项。
  - 删除卡组时，卡组里的卡片一起删除。
- **两边分别建立的同一项。** uuid 对不上时，同名的卡组或宫殿，以及同一卡组里问题相同的卡片，认作同一项，两端都改用较小的那个 uuid。这样，以前用文件迁移过、uuid 不一致的数据，第一次同步时也不会出现重复。
- **进度** 沿用第 4.3 节的导入规则（电脑端 `BackupImportService.mergeProgress`，手机端 `backup.mergeProgress`）。
- **图片：** 本地缺少、变更包里又没带 `data` 的图片，记在 `missingImages` 里，由调用方再取一次（`collect(since, withImages)`）。
- **快照：** 应用变更前先保存一份快照，原因记为 `before-sync`。电脑端写到 `backups/before-sync-*.json`，手机端存在 `backup_snapshots` 表。
- **统计：** 内容部分每类分别统计新增、更新、删除、未变、跳过的条数；进度部分的统计和导入报告相同。

### 4.7 配对与同步接口（电脑端）

**配对**（电脑端「工具 → 手机同步」，`PhoneSync.jsx` 和 `SyncPairingService`）：

1. 电脑生成一个 6 位配对码，5 分钟内有效，同一时间只有一个。页面同时显示二维码，内容是 `aom-sync://pair?v=1&id=<电脑 id>&name=<电脑名>&hosts=<局域网 IP，逗号分隔>&port=<端口>&code=<配对码>`。局域网 IP 只取真实网卡的 IPv4 地址，排除虚拟机、Docker、WSL、VPN 等虚拟网卡，Wi-Fi 网卡排在前面。
2. 手机调用 `POST /api/sync/pair {code, deviceId, deviceName}`。配对码只能用一次；连续错 5 次后作废，需要在电脑上重新生成。配对成功后返回一个长期令牌（32 字节随机数，base64url 编码），电脑端只保存它的 SHA-256 哈希（`paired_devices` 表）。同一台手机（同一个 `deviceId`）重新配对时，覆盖原来的记录。
3. 页面每 2 秒查询一次已配对设备，发现新设备就提示"已配对"。已配对的手机可以在页面上移除，移除后它的令牌立即失效。

**接口与访问控制**（`SyncAccessFilter`）：

| 接口 | 谁可以访问 | 用途 |
| --- | --- | --- |
| `GET /api/sync/hello` | 任何人 | 返回应用标识、电脑 id 和名称、`syncFormat`、电脑当前时间。手机用它找到电脑，并确认是配对过的那一台 |
| `POST /api/sync/pair` | 任何人（需要配对码） | 配对 |
| `GET /api/sync/status` | 已配对的手机（请求头 `X-Sync-Token`） | 电脑当前时间、电脑已有的图片文件名、历史题库版本（条数 + 最后更新时间） |
| `POST /api/sync/exchange` | 已配对的手机 | 请求体 `{since, haveImages, changes}`。电脑先应用手机的变更，再返回 `{report, changes, watermark}`：`changes` 是电脑在 `since` 之后的变更，并附带手机缺少的图片数据；`watermark` 是电脑时间减 1 秒，下次同步时作为 `since` 传回 |
| `GET /api/sync/history-bank` | 已配对的手机 | 历史题库文件（`kind: history-bank`），手机在题库版本变化时下载并导入 |
| `GET /api/sync/overview`、`POST/DELETE /api/sync/pairing`、`DELETE /api/sync/devices/{id}` | 只限本机 | 电脑端页面使用 |
| 其他 `/api/**` 和 `/h2-console` | 只限本机；设置 `APP_LAN_API_ACCESS=true` 后放开 | 网页版本身 |

- 手机应在 `status` 返回的图片列表基础上，把电脑缺少的图片数据放进 `changes`，这样地点引用的图片在同一次同步中就能对上。
- 时间都以各自设备的本地时间记录，依赖两端系统时间基本准确。手机端根据 `hello` 返回的电脑时间计算时钟偏差，相差超过 2 分钟时在同步页提示。

**手机端**（`src/mobile/desktopSync/`，页面在「我的 → 电脑同步」）：

- **配对**：
  - 三种方式：用 App 内的「扫码配对」（Google 扫码组件，`platform/scanner.js`，不需要相机权限）；用系统相机或微信扫码，`aom-sync://pair` 链接会直接打开 App 并开始配对（AndroidManifest 中注册了 intent-filter）；手动输入电脑地址和配对码。
  - 配对后立即做第一次同步。
  - 配对信息（令牌、地址、两端的同步时间点、题库版本、上次同步结果）保存在数据库的 `app_meta` 表里，从快照恢复时不受影响。
- **网络请求**：App 页面运行在 `https://localhost` 下，不能直接访问局域网的 http 地址，所以请求走 Capacitor 自带的原生 HTTP（CapacitorHttp，`http.js`）。`network_security_config.xml` 允许明文 http，因为电脑地址在运行时才知道，无法限定域名。
- **找电脑**（`discovery.js`）：先试上次成功的地址，再试配对时记下的全部地址，最后扫描这些地址所在的 /24 网段（每批 48 个，超时 0.9 秒），用 `hello` 返回的电脑 id 确认是同一台。
- **一次同步**（`engine.js`）：
  1. `status`：取得电脑已有的图片和题库版本。
  2. `collectChanges(phoneSince)`：收集手机上的变更，附带电脑缺少的图片。
  3. `exchange`：把变更发给电脑，收回电脑的变更。
  4. `applyChanges`：在手机上应用电脑的变更。
  5. 题库版本有变化时，下载 `history-bank` 并按导入合并。
  6. 保存两端新的同步时间点：电脑返回的 `watermark`，以及手机这一次的时间减 1 秒。
- **自动同步**（`autoSync.js`）：App 启动时和回到前台时自动同步，两次之间至少隔 5 分钟，可以在同步页关闭。同步后如果有改动：
  - 底部提示「已与电脑同步：…」。
  - 当前页面重新加载以显示新数据；正在训练时不重新加载。
  - 电脑移除了这台手机（返回 401）时，提示重新配对。
- **撤销**：同步页「恢复到上次同步前」只恢复手机上的数据（电脑不受影响），同时关闭自动同步，以免下次同步又被改回来。
- **快照**：同步前和导入前的快照各保留最近 3 份（手机端 `saveSnapshot` 按原因分别保留，电脑端按文件名前缀分别保留）。

### 4.8 防火墙拦截时：USB 数据线连接

**问题**：公司电脑连在「公用网络」时，组策略通常规定入站默认拦截，并且 `AllowLocalFirewallRules = False`（只认组策略/MDM 下发的规则，本机规则全部无效），也不会弹出「允许访问」的提示。这种情况下，即使有管理员权限，也无法为同步端口放行；普通用户也改不了网络类型。可以用 `Get-NetConnectionProfile` 和 `Get-NetFirewallProfile -PolicyStore ActiveStore` 确认，这两个命令都不需要管理员权限。

不借用组策略为其他用途开放的端口（例如远程桌面的 3389）：那样等于绕过公司的安全策略。

**方案**：USB 数据线 + `adb reverse`，连接完全不经过网卡和防火墙。

- **电脑端**（`UsbBridgeService`）：每 5 秒运行一次 `adb devices -l`，对每台已授权的手机检查 `adb reverse --list`，缺少映射时执行 `adb -s <序列号> reverse tcp:<端口> tcp:<端口>`。手机上访问 `127.0.0.1:<端口>`，就会经 USB 到达电脑的后端。
  - adb 的查找顺序：`APP_ADB_PATH` → `ANDROID_HOME` / `ANDROID_SDK_ROOT` → 常见的 SDK 安装目录 → PATH。
  - 设置 `APP_USB_BRIDGE=false` 可以关闭；测试配置中默认关闭。
- **鉴权**：经 USB 来的请求在电脑上显示为来自 127.0.0.1，同步接口照样需要令牌。
- **配对**：二维码的 `hosts` 里总会加上 `127.0.0.1`，所以插着线扫码就能配对。手动配对时地址填 `127.0.0.1:8080`。
- **找电脑**：手机端 `discovery.js` 每次都会试 `127.0.0.1`（`USB_HOST`），扫描网段时跳过它。经 Wi-Fi 配对过的手机，插上线也能直接同步，不用重新配对。
- **界面**：电脑端「手机同步」页显示 USB 状态：没有找到 adb、没有检测到手机、需要在手机上点允许 USB 调试，或者「已连通」。页面上还写了打开 USB 调试的步骤。
- **前提**：手机开启开发者选项和 USB 调试，并在手机上允许这台电脑调试。

---

## 5. 信息架构与导航

### 5.1 底部 Tab

```text
┌──────────┬──────────┬──────────┬──────────┐
│  今日     │  训练     │  知识库   │  我的     │
└──────────┴──────────┴──────────┴──────────┘
```

| Tab | 内容 |
| --- | --- |
| **今日** | 今日待复习总数（按模块分组）、"⚡ 快速练习"大按钮、每日挑战卡片、连续天数、近 7 天训练迷你趋势 |
| **训练** | 按"编码基础 / 比赛项目 / 脑力热身"分组的模块网格（复用 `constants/modules.js` 的分组，并增加 `mobile: true` 标志来过滤） |
| **知识库** | 知识卡组列表、历史事件（主题选择 + 新学 / 复习 / 巩固 / 事件库）、记忆宫殿 |
| **我的** | 训练仪表盘（完整版）、挑战与成就、导入 / 导出中心、提醒设置、外观、关于 / 版本 |

- 路由继续用现有 `useHashRoute`，例如 `#/pao`。Android 返回键先退出训练中的子状态（弹窗"放弃本轮？"），再返回上一级，在 Tab 根页面按两次才退出 App。
- 现有的侧边栏在手机端由 `MobileShell` 替换。`App.jsx` 根据 `isNative` 或屏幕宽度选择外壳，模块组件本身不改。

### 5.2 训练页通用布局（竖屏）

```text
┌───────────────────────────┐
│ ← 数字记忆   ⏱ 04:32  ⋮   │  顶栏：返回、倒计时、菜单（设置 / 放弃）
├───────────────────────────┤
│                           │
│      题目展示区（大字）      │  占屏幕约 55%
│                           │
├───────────────────────────┤
│  进度 37/80   📍 地点：书桌  │  进度 + 当前记忆宫殿地点
├───────────────────────────┤
│  [ 认识 ] [ 模糊 ] [ 不会 ] │  底部操作区：拇指热区
└───────────────────────────┘
```

- 操作按钮固定在屏幕下三分之一，最小触控尺寸 48dp。
- 闪卡支持手势：左滑表示"不会"，右滑表示"认识"，上滑表示"模糊"，同时保留按钮，方便新手使用。M3 先在快速练习中实现，各编码训练页沿用按钮和键盘操作。
- 训练过程中开启 `KeepAwake`，并锁定竖屏（Corsi 等少数页面允许横屏）。

---

## 6. 各模块手机端交互要点

### 6.1 编码训练（PAO / 物品 / 扑克）

- 沿用"到期优先 + 熟练度加权抽题"。每轮默认 20 张，碎片模式 10 张。
- 正面显示数字 / 牌面，点击翻面显示形象，再用三档评分（对应 SM-2 的 5/3/1）。
- 编码编辑页改为列表 + 底部抽屉式编辑。搜索支持数字和形象名称。

### 6.2 知识卡片

- 卡组列表显示每个卡组的到期数和总数。卡片编辑用全屏表单。
- 支持"粘贴表格导入"：从剪贴板读取制表符或逗号分隔的文本，复用 `utils/knowledge.js` 的解析逻辑。
- 本轮忘记的卡片会在本轮末尾再出现一次，逻辑与电脑端一致。

### 6.3 历史重要事件

- 顶部选择主题（世界史、中国史……），选择结果持久化保存。
- 回忆时用年份输入键盘：0–9 加上"公元前"切换键，精确到日时再增加月 / 日滚轮。
- 巩固练习中的"时间排序"改为长按拖动排序（复用 `@dnd-kit`，开启 TouchSensor）。
- 事件库：列表 + 筛选（状态 / 主题），左滑可以标记"不重要"或"数据有误"。
- 题库为空时显示引导："请在电脑端同步题库后导出 history-bank 文件，再在这里导入"。

### 6.4 比赛项目（P1）

| 模块 | 手机端适配 |
| --- | --- |
| 数字记忆 | 记忆阶段沿用逐行列表，点选高亮当前行，并显示当前地点；回忆阶段使用自定义数字键盘（避免系统键盘遮挡），逐行填写，可以跳行（M4 已实现） |
| 扑克记忆 | 记忆阶段一次显示 1–3 张，用按钮翻牌；回忆阶段使用选牌面板：先选 4 个花色标签，再选 13 张牌，已选的牌置灰，点已放置的牌可以撤销（M4 已实现） |
| 二进制数字 | 每行 30 位，每 3 位一组；回忆时用 0 / 1 / 退格大按键（M4 已实现） |
| 比赛模式 | 计分规则、时长与电脑端完全一致（复用 `utils/scoring.js`）；结果页按地点定位错误、显示错牌的形象，并能一键加入复习 |

### 6.5 工作记忆热身

- N-back：在屏幕上显示"位置匹配"和"字母匹配"两个大按钮，命中时给出震动反馈。
- Corsi：九宫格方块，点击时有震动和高亮效果。

### 6.6 记忆宫殿

- 地点列表支持长按拖动排序和批量添加（每行一个）。
- 图库提供「📷 拍照」和「从相册选择」。拍照用文件选择框的 `capture`，由 Capacitor WebView 调起相机，不需要相机插件。图片在手机上压缩成最长边 1280px 的 JPEG（`api/local/compressImage.js`），以 data URL 存在数据库的 `palace_images` 表中（迁移 3）。这样不依赖文件存储，浏览器预览也能使用，并且可以直接放进宫殿包。页面通过 `api.palaceImageUrl(image)` 显示图片：电脑端返回 `/api/palaces/image/<文件名>`，手机端返回 data URL。
- 路线复习支持顺序 / 倒序默写（沿用电脑端页面）。原计划的"显示上一个地点的图片作为提示"暂不提供。

### 6.7 设置持久化

`usePersistentState` 通过 `utils/storage.js` 读写设置：电脑端仍然使用 localStorage；手机端在启动时由 `platform/storage.js` 换成 Preferences（原生 SharedPreferences），因为 Android WebView 的 localStorage 在系统清理时可能丢失。

- 启动时把 Preferences 中所有 `aom:` 前缀的键一次性读进内存，Hook 照常同步读取，调用方式不变。
- 写入时同时更新内存缓存和 Preferences。
- 第一次使用时，把 localStorage 里已有的设置复制到 Preferences。

M3 已实现。

---

## 7. 手机专属功能

| 功能 | 设计 |
| --- | --- |
| **每日复习提醒** | 本地通知，默认 20:30，可以设置 1–2 个时间（「我的 → 复习提醒与训练反馈」）。不使用每天重复的通知，而是为未来 7 天每天、每个提醒时间各安排一条通知，内容为当天的到期数量，例如"今日待复习 N 项（数字编码 12 · 知识卡片 8）"。每次启动和切到后台时重新计算；某天没有到期项目（包括当天已复习完）就不提醒。点击通知会打开快速练习。开启时申请 Android 13+ 的通知权限，使用 `allowWhileIdle` 的非精确提醒，不额外申请精确闹钟权限。需要至少每 7 天打开一次 App，提醒才会持续 |
| **⚡ 快速练习** | 从所有模块的到期项目中按"最逾期、难度系数最低"的顺序混合抽取，可选 10 / 20 题或 3 分钟（M2 实现；原计划中的 1 / 5 分钟选项暂不提供）。时间到时做完当前题再结束。每次评分立即写入对应模块的复习进度，结束时每个模块各写一条训练记录 |
| **深色模式** | 不做浅色主题（M3 决定）：整个 App 按深色界面设计，所有页面直接使用深色的 Tailwind 色值；做浅色主题要改动全部页面，收益很小。状态栏通过 `SystemBars` 固定为深色样式 |
| **震动 / 音效** | `platform/session.js` 提供 `feedback`，电脑端为空操作，手机端由 `platform/feedback.js` 实现：评分、训练结束时振动；倒计时最后 10 秒每秒一声提示音（最后 3 秒音调更高），时间到时响两声并振动。声音用 Web Audio 合成，不需要音频文件。振动和声音可以分别关闭，修改后立即生效 |
| **屏幕常亮** | 训练进行中（`useTrainingGuard`：记忆 / 回忆阶段、闪卡翻牌中、知识卡片学习中）保持常亮；快速练习在进行中也保持常亮 |
| **拍照添加地点** | 见 6.6 |
| **后续版本** | 桌面小组件（今日待复习数）、听记数字的原生 TTS、横屏平板布局 |

---

## 8. 构建与侧载

### 8.1 环境

- Node.js 24+（Capacitor 9 要求）、Android Studio（自带 JBR，用来运行 Gradle）和 Android SDK（compile / target API 37）。Capacitor 插件用 JDK 21 工具链编译：Gradle 会优先使用本机已装的 JDK 21（包括它以前下载到 `~/.gradle/jdks` 的那份），找不到时才通过 foojay 自动下载。
- `scripts/gradle.mjs` 会自动找到 SDK（`ANDROID_HOME` 或 `~/Android/Sdk`）和 Android Studio 的 JBR，并写入 `android/local.properties`，所以即使系统 `JAVA_HOME` 指向旧版 JDK 也能构建。也可以用 `ANDROID_HOME` / `AOM_JAVA_HOME` 手动指定。
- 本机的 Books-Core-Ideas、SteadySugar 和本项目共用同一套 SDK、JBR 和 Gradle 缓存，不需要重复安装。
- 由 Capacitor 9 模板决定：`minSdkVersion 26`（Android 8.0），`compileSdkVersion` / `targetSdkVersion 37`，见 `frontend/android/variables.gradle`。

### 8.2 首次初始化（M0 已完成）

Capacitor 工程已经初始化并提交（`frontend/capacitor.config.json`、`frontend/android/`）。后续里程碑按需追加插件，然后执行 `npx cap sync android`，例如：

```powershell
cd frontend
npm i @capacitor/filesystem @capacitor/share @capawesome/capacitor-file-picker   # M1 导入导出
npm i @capacitor/local-notifications @capacitor/preferences                     # M3 提醒、设置
npm i @capacitor/camera                                                         # M5 拍照添加地点
```

### 8.3 日常构建

在仓库根目录执行（本机禁止直接运行 .ps1 脚本，所以用 .cmd 包装）：

```powershell
.\build-apk.cmd                    # 调试版：前端构建 + cap sync + assembleDebug → release\art-of-memory-<版本>-debug.apk
.\build-apk.cmd -Install           # 同时通过 adb 安装到用 USB 连接的手机
.\build-apk.cmd -Release           # 签名的正式版 → release\art-of-memory-<版本>.apk；第一次会创建签名密钥
.\build-apk.cmd -Release -Install
```

- **发布签名**：第一次运行 `-Release` 时，脚本用 Android Studio 自带的 `keytool` 创建 `%USERPROFILE%\.android\aom-release.jks`（密码在命令行中输入，也可以用环境变量 `AOM_KEYSTORE_PASSWORD` 提供），并写入 `frontend/android/keystore.properties`。这两个文件都在仓库之外或已被 `.gitignore` 排除，**禁止提交**。**请把它们一起备份**：密钥丢失后，新版本只能先卸载再安装，手机上的数据会丢失（卸载前先导出备份）。
- **版本号**：`app/build.gradle` 从 `frontend/package.json` 读取。`versionName` 等于 package.json 的 version，`versionCode` = 主×10000 + 次×100 + 修订（例如 1.0.0 → 10000）。每次发布前提高 package.json 的版本号即可。
- **代码压缩**：正式版关闭 R8 压缩（`minifyEnabled false`）。App 主要是 Web 代码，压缩几乎没有收益，反而可能裁掉插件通过反射使用的类，这类问题只有在真机上才会暴露。
- **安装**：加 `-Install`，或者把 APK 发到手机上直接安装（需要允许"安装未知应用"）。
- **升级**：保持相同的 `applicationId` 和签名，覆盖安装不会丢数据。调试版和正式版的签名不同，不能互相覆盖安装：换用另一种之前要先导出备份、卸载，再安装。
- `npm run apk:debug` 仍然可用（输出在 `frontend/android/app/build/outputs/apk/debug/`）。删除或重命名 Android 资源后如果构建失败并提示找不到资源，先执行 `node scripts/gradle.mjs clean`。
- 可选（未做）：在 GitHub Actions 中增加调试 APK 的构建任务。

### 8.4 调试

- `npx cap run android -l --external`：在真机上热更新调试，WebView 加载开发机的 Vite 服务。
- Chrome 打开 `chrome://inspect` 调试 WebView。
- 本地 SQLite 文件可以通过 `adb exec-out run-as com.artofmemory.app ...` 导出查看（仅 debug 包可用）。

---

## 9. 分阶段计划

| 里程碑 | 内容 | 验收标准 |
| --- | --- | --- |
| **M0 基础设施** ✅ | 初始化 Capacitor；拆分 `api/remote.js` 和 `api/local/`；SQLite schema、迁移和种子数据；`platform/` 封装；`MobileShell` 底部 Tab | 空 App 可以安装启动；从种子数据读出 PAO 编码；电脑端构建和测试不受影响 |
| **M1 数据互通** ✅ | 移植 `BackupService`；导入中心（完整备份 v1/v2、历史题库）；合并预览和快照回滚；电脑端新增 history-bank 导出和备份导入接口 | 电脑端导出的备份导入手机后，各模块数量一致；手机导出的备份能再导回电脑端 |
| **M2 核心复习（P0）** ✅ | SRS、PAO / 物品 / 扑克编码训练、知识卡片、历史事件（无同步）、今日页、快速练习 | SM-2 移植测试与 Java 结果一致；完整一轮复习后，到期数正确减少 |
| **M3 手机体验** ✅ | 本地通知提醒、震动音效、屏幕常亮、返回键处理、手势评分、设置改用 Preferences、"用闪电记忆打开"（深色模式：决定只保留深色主题） | 连续 3 天真机使用，提醒准时且数量正确 |
| **M4 比赛与热身（P1）** ✅ | 数字记忆、扑克记忆、二进制数字（自定义键盘 / 选牌面板）、随机词汇、工作记忆热身、仪表盘、挑战与成就、每日挑战；提前完成记忆宫殿数据服务 | 计分与电脑端一致（复用 `utils/scoring.js` 的测试）；每日挑战两端同日一致 |
| **M5 记忆宫殿** ✅ | 记忆宫殿页面在手机上开放、地点图片（相册 / 拍照）、路线复习、记忆宫殿包（含图片）在两端导入导出（数据服务已在 M4 完成） | 带图片的宫殿可以在两端往返迁移 |
| **M6 打磨发布** ✅ | 大数据量性能（3000 条事件库）、图标和启动图、签名发布与 `build-apk.ps1`、每周自动备份、README 增加手机端章节 | release APK 覆盖安装后数据保留（需真机验证） |

**M0 完成情况（2026-12-29）**：
- 已完成：
  - 以上所有基础设施。
  - 本地实现了 PAO（出题、复习）、SRS、错题和训练记录，PAO 训练可以在手机端完整跑通。
  - SM-2 与错题逻辑逐条移植了后端 `SrsServiceTest` 的用例。
  - 有一个测试保证本地 `api` 和 `remote.js` 的方法名完全一致。
  - 已在浏览器预览（`npm run dev:mobile`，sql.js + IndexedDB）中验证：完成一轮训练后数据会写入，并且刷新页面后仍然保留。
- 尚未验证：在 Android 真机上安装运行。调试 APK（约 14 MB）已在本机构建成功，用的是机器上已有的工具链（Android Studio 的 JBR、`~/Android/Sdk`、Gradle 已缓存的 JDK 21），没有新下载任何组件。连接手机后执行 `adb install -r frontend/android/app/build/outputs/apk/debug/app-debug.apk`。
- 顺延到后续里程碑：
  - 训练记录保存后联动更新连续天数、每日挑战和成就（M4）。
  - `usePersistentState` 改用 Preferences（M3）。

**M1 完成情况（2026-12-29）**：
- 电脑端：
  - 知识卡组和记忆宫殿增加了 `uuid`，旧数据在启动时补上（`UuidBackfill`）。
  - 导出 v2（包含历史题库），新增题库单独导出接口、导入预览接口和导入接口（`BackupImportService`）。
  - 仪表盘新增「⬇ 导出历史题库」和「⬆ 导入数据」。
  - 修正：训练记录和错题记录保存时不再覆盖导入进来的原始时间。
- 手机端：
  - 迁移 2 增加了备份涉及的全部表。
  - `services/backup.js` 实现了与后端规则一致的合并、导出和快照恢复。
  - 「我的 → 导入 / 导出」页面上线。
  - 新增 `@capacitor/filesystem`、`@capacitor/share` 两个插件。
- 已验证：
  - 两端用同一份样例文件得到完全相同的导入报告，并且重复导入不产生任何改动。
  - 用真实后端做了端到端往返：电脑端导出 → 手机预览导入 → 手机导出 → 电脑端预览 / 导入。来自电脑端的数据全部识别为"未变"，手机上新产生的训练和复习记录被正确加入。
  - 新版调试 APK 构建成功。
- 调整与顺延：
  - "覆盖此类数据"选项改为通过快照恢复。
  - 知识卡组和编码配置的单独导入随 M2 的对应页面提供。
  - "用闪电记忆大师打开"移到 M3（见 4.1）。

**M2 完成情况（2026-12-29）**：
- 本地服务：
  - `services/codes.js`：物品编码和扑克编码共用一套实现，包括编辑、权重、导入、复习，以及首次启动时按物品编码补齐 52 张扑克编码。
  - `services/knowledge.js`：知识卡片。
  - `services/history.js`：历史事件的出题、复习、标记、事件库和巩固练习，不含同步。
  - `services/quick.js`：快速练习。
  - 以上都逐条移植了后端 `ObjectServiceTest`、`CardCodeServiceTest`、`KnowledgeControllerTest`、`HistoryEventServiceTest` 及 `HistoryControllerTest` 中与同步无关的用例。
  - 本地 `api` 中只剩 M4 / M5 的方法和仅电脑端提供的方法尚未实现。
- 页面：
  - 物品编码、扑克编码（训练和编码配置）、知识卡片、历史重要事件直接复用电脑端页面。
  - 历史页在手机上隐藏同步面板，改为提示"在电脑端导出历史题库后导入"。没有导入主题列表时，使用后端固定的 7 个主题。
  - 编码配置和知识卡组的"导出"改用 `utils/download.js`：电脑端下载文件，手机端调起分享面板。知识卡组、编码配置的单独导入因此也可以在手机上使用（M1 中顺延的部分已完成）。
- 今日页：
  - 显示所有模块的待复习总数和各模块的数量，点击某个模块可以直接进入。
  - 计数与快速练习采用同一套规则：已删除、暂停或标记隐藏的内容不计入。
- 快速练习（`mobile/QuickPractice.jsx`）：
  - 混合五个模块（PAO、物品编码、扑克编码、知识卡片、历史事件）的到期复习，最逾期、难度系数最低的先出。
  - 长度可选 10 题、20 题或 3 分钟。限时模式到时间后，会做完当前这张卡再结束。
  - 每次评分立即写入对应模块的复习进度（历史事件中"不会"记为答错），结束时每个模块各写一条训练记录。
- 已在浏览器预览中实测：物品 / 扑克编码各练一轮、添加示例卡组并学习、导入题库后查看事件库、快速练习 10 题后待复习数从 52 降到 42。调试 APK 构建成功。

**M3 完成情况（2026-12-29）**：
- 训练状态与反馈：
  - `platform/session.js`：`useTrainingGuard` 标记"训练进行中"，`feedback` 负责振动和提示音。它不依赖 Capacitor，电脑端也能引用，但在电脑端不起作用。
  - `useTrainingSession`（9 个先记忆、后回忆的训练页）和 `useCountdown` 已统一接入。PAO、编码训练和知识卡片的学习过程也单独标记了训练状态。
  - 手机外壳在训练进行中保持屏幕常亮，按返回键或左上角 ← 时先弹窗确认。
- 新增「我的 → 复习提醒与训练反馈」设置页：提醒开关和时间、振动开关、提示音开关。所有设置改存 Preferences。
- 新增 `@capacitor/local-notifications`、`@capacitor/preferences` 两个插件。合并后的 Manifest 已包含 `POST_NOTIFICATIONS` 权限和"用闪电记忆打开"的 intent-filter。
- 快速练习支持滑动评分；「我的」页增加导出备份提醒。
- 已验证：
  - 单元 / 组件测试覆盖提醒计划生成（跳过已过的时间、跳过没有到期项目的日期、通知文案）、训练状态计数、存储后端切换、滑动评分、返回确认、备份提醒，共 159 个测试通过。
  - 在浏览器预览中实测：设置刷新后仍然保留；PAO 训练中按返回，取消则留在原页，确认则返回。
  - 调试 APK 构建成功。
- 需要在真机上验证的（浏览器预览无法模拟）：通知按时弹出、点击通知进入快速练习、振动和提示音、屏幕常亮、从微信或文件管理器"用闪电记忆打开"备份文件、Preferences 跨重启保存。
- 调整：
  - 不做浅色主题。
  - 每周自动备份推迟到 M6。
  - 编码训练页的滑动手势暂不提供（仍用按钮和键盘）。
  - 暂不支持 `ACTION_SEND`（从其他 App"分享到"）。

**M4 完成情况（2026-12-29）**：
- 本地服务：
  - `services/progress.js`：连续训练天数、每日挑战（轮换顺序和日期算法与后端一致）、成就。保存训练记录时在同一个事务里联动更新，与后端 `TrainRecordService.save` 相同。导入备份后也会像电脑端一样刷新成就。
  - `services/stats.js`：仪表盘统计（趋势、汇总、薄弱项、个人最佳）、随机词汇（混合比例为具体名词 80%、抽象名词 10%、动词 10%）、洗牌。
  - `services/palaces.js`：记忆宫殿和地点的管理、使用统计。原计划放在 M5，但所有比赛项目打开时都会读取宫殿列表，所以提前移植，地点图片仍然留给 M5。
  - 以上逐条移植了后端 `TrainRecordServiceTest`、`MemoryPalaceControllerTest` 的用例，并补充了统计、词汇、洗牌的测试。
  - 本地 `api` 中只剩宫殿图片上传和删除（M5），以及仅电脑端提供的同步和代理设置没有实现。
- 手机端输入：
  - `DigitSheet` 的回忆输入在手机构建中改为屏幕数字键盘 `KeypadRecallRows`：点某一行即选中，写满一行自动跳到下一行，退格可以退回上一行；二进制只显示 0 和 1。快速数字、马拉松、二进制数字都使用它。
  - 扑克记忆的回忆在手机上使用底部固定的选牌面板：4 个花色标签，每个标签显示剩余张数，下面是 13 张牌。
  - 电脑端的输入方式保持不变。
- 页面：数字记忆、扑克记忆、二进制数字、随机词汇、工作记忆热身、训练仪表盘、挑战与成就都已在手机上开放。仪表盘在手机上隐藏电脑端的下载链接。「今日」页增加今日挑战卡片和连续天数。
- 已在浏览器预览中按手机尺寸（390×844）实测：7 个页面打开时没有报错、没有横向滚动；二进制 1 行用数字键盘全对，得 30 分；扑克记忆 13 张用选牌面板全对；训练后连续天数和成就进度自动更新。调试 APK 构建成功。
- 与原设计的差异：
  - 数字记忆、二进制数字的记忆阶段仍然沿用电脑端的逐行列表，原计划中的"每屏 1–3 组左右滑动"没有做：在 390px 宽度下一行能完整显示，并且可以点选高亮当前行。
  - 随机词汇按原样提供，包括闪现模式，回忆时使用系统中文输入法。
  - 数字冲刺沿用自己的输入框（系统数字键盘）。

**M5 完成情况（2026-12-29）**：
- 手机端：
  - 新增 `services/palaceImages.js`（图库的增删查，删除图片时把引用它的地点改为不显示图片）。地点保存时会校验图片是否存在。
  - 图库可以拍照、从相册选择，图片在手机上压缩后存入数据库。
  - 记忆宫殿页面（地点、路线复习、图库）开放，所有模块都已在手机上可用；本地 `api` 中只剩仅电脑端提供的同步和代理设置。
- 宫殿包（`kind: palace-pack`）：
  - 包含宫殿、地点，以及地点用到的图片数据（base64）。
  - 两端都能导出（电脑「⬇ 导出记忆宫殿」、手机「🏛️ 导出记忆宫殿（含图片）」），也都能通过各自的导入入口导入。
  - 电脑端导入时把图片写入上传目录；预览时只在回滚的事务里登记图片、不写文件。图片同样检查文件头，大小上限 10MB。
- 规则一致性：新增共用样例 `palace-pack.json`，并在 `expected-reports.json` 中加入对应的预期报告，后端和手机端的测试都必须得到同样的导入报告。
- 已验证：
  - 测试：后端 111 个、前端 182 个全部通过。
  - 浏览器预览（390×844）实测：拍照（2400×1600 的 JPEG）后压缩为 1280×853；给地点关联图片并保存，刷新后仍在；路线复习可用。
  - 把手机导出的宫殿包导入真实运行的电脑端后端：图片文件写入成功（16.5 KB JPEG），可以正常访问，地点关联正确；电脑端还能再把它导出成宫殿包。
  - 调试 APK 构建成功。
- 需要在真机上验证：拍照按钮能否调起相机，以及从相册多选图片。

**M6 完成情况（2026-12-29）**：
- 性能：
  - 手机上每次 SQL 调用都要经过 WebView 和原生之间的桥（每次约 1–3ms），所以优化的重点是减少调用次数。
  - 用 3000 条事件实测，查询类操作（统计、出题、事件库、到期汇总）都只需 2–6 次调用，没有问题。
  - 写入类操作改为批量：
    - 导入 3000 条题库：3020 次 → 64 次。
    - 保存 600 个答案：753 次 → 10 次（`srs.recordRatings` 改为多行 UPSERT，历史事件的 `known_before` 按值分组更新，导入时新增的事件和复习记录批量插入）。
  - Android 系统 SQLite 可能限制每条语句最多 999 个参数，而 sql.js 没有这个限制。之前的 `insertMany`（每批 200 行，历史事件有 13 列）和多处不分批的 `IN (...)` 在真机上可能出错。现在统一用 `chunks()` 按参数个数分批，最多 900 个。
  - 新增 `device.test.js`：用一个强制 999 参数上限、并统计调用次数的测试驱动，覆盖导入完整题库、一轮 1500 个答案、合并完整备份，以及删除 1500 张已学卡片的卡组。
- 图标和启动图：见 11.1。在浏览器中检查了 SVG 预览，确认图形在安全区内。
- 签名发布：
  - 新增 `build-apk.ps1` / `build-apk.cmd`。`app/build.gradle` 从 package.json 读取版本号，从 `keystore.properties` 读取签名配置，并关闭 R8 压缩（见 8.3）。
  - 用临时密钥实测了完整的正式版流程：APK 12.3 MB，`apksigner` 校验 v2 签名通过；`aapt` 显示版本 1.0.0 / 10000、名称「闪电记忆」，图标为带单色层的自适应图标。测试后临时密钥和 `keystore.properties` 已删除，所以没有留下签名密钥：第一次正式构建时脚本会提示设置密码。
- 每周自动备份：
  - 「设置」中可以开启，默认关闭。开启后，在启动或切到后台时检查，如果距上次自动备份已满 7 天，就把完整备份写到 `Documents/ArtOfMemory/art-of-memory-auto-YYYYMMDD.json`，只保留最近 4 份，不会删除其他文件。
  - 权限：Android 11+ 不需要权限；Android 8–9 申请存储权限（`maxSdkVersion 28`）；Android 10 使用 `requestLegacyExternalStorage`。
  - 写入失败时，设置页显示失败原因，并提示手动导出。浏览器预览中实测会显示这个失败提示。
- 已验证：
  - 测试：前端 186 个全部通过（新增大数据量和自动备份的测试），lint 通过；后端 111 个测试通过（M5 时运行）。
  - 构建：电脑端构建不含手机端代码；调试版 APK 13.8 MB，正式版 APK 12.3 MB。
- 需要在真机上验证：
  - 新图标和启动画面的显示效果。
  - 用同一密钥构建的正式版覆盖安装后数据是否保留。
  - 自动备份文件是否出现在「文件 → 文档 → ArtOfMemory」中。
  - 前面各里程碑列出的待验证项（提醒、振动、拍照等）。

### 测试策略

- **领域逻辑**：`api/local` 的测试（`local.test.js`）在 Node 环境用 Vitest 运行，数据库换成 `sql.js` 内存库，测试时注入。重点覆盖 SM-2、加权抽题、合并导入、每日挑战轮换和计分。
- **UI**：现有的组件测试保持不变（仍然对 `api` 做 mock）。
- **真机冒烟清单**：安装、导入备份、完成一轮复习、杀掉进程后数据仍在、提醒、覆盖升级。

---

## 10. 风险与待定事项

| 风险 / 问题 | 应对 |
| --- | --- |
| Java 服务移植工作量大（约 20 个服务） | 按里程碑只移植当前需要的服务；以 Java 测试为基准逐条翻译；长期可以考虑让电脑端也改为使用这套 JS 服务（不在本方案范围内） |
| 两端算法、格式随时间出现偏差 | 导入导出格式带 `formatVersion`；在 `docs/` 中维护一份共享的格式规范；做跨端往返测试 |
| 历史题库体积（约 3000 条，JSON 约 1–2 MB） | 导入时分批插入（每批 500 条）并显示进度；事件库列表使用虚拟滚动 |
| WebView 性能（长列表、拖动排序） | 虚拟列表；比赛项目页面避免频繁整页重渲染 |
| Android 后台限制导致提醒不准 | 使用精确闹钟，未授权时退化为非精确提醒；设置页提示把 App 加入电池优化白名单 |
| 数据只存在手机上，换机或卸载会丢失 | 首页提示"距上次备份已 N 天"；提供每周自动备份 |
| 知识卡片的 SRS `item_key` 依赖本地 ID | 导出时转换为 uuid / 内容哈希（见第 3 节） |
| 电脑端改造影响现有数据 | uuid 列可为空，启动时为旧数据补齐；新接口只增不改，原有导出（v1）继续可用 |

---

## 11. 已定决策

### 11.1 App 名称与图标

- **名称**：中文「闪电记忆大师」（与电脑端一致），英文名 "Art of Memory"；桌面图标下方显示「闪电记忆」（4 个字，避免在启动器中被截断）。
- **包名**：`com.artofmemory.app`，以后不再修改（修改包名会导致无法覆盖安装）。
- **图标**：Android 自适应图标（adaptive icon）。
  - 前景：一道金色闪电（#F5B700）穿过一座极简的线条宫殿拱门，象征"记忆宫殿 + 闪电速记"。
  - 背景：深靛蓝纯色（#1E1B4B），与深色模式的主色一致。
  - 单色图标（Android 13+ 主题图标）：用闪电和拱门的线稿。
  - 源文件是 `frontend/resources/icon.svg`。因为 `minSdkVersion` 是 26，所有能安装的设备都使用自适应图标，所以图标直接写成矢量 XML（`res/drawable/ic_launcher_foreground.xml`、`ic_launcher_monochrome.xml`），不需要生成各种尺寸的 PNG，也没有使用 `@capacitor/assets`（M6）。
  - 启动图：Android 12+ 使用系统启动画面（`windowSplashScreenBackground` 用背景色，`windowSplashScreenAnimatedIcon` 用前景图标）；更早的版本用 `res/drawable/splash.xml`（背景色 + 居中图标）。Capacitor 默认的 PNG 已删除。
- **主题色**：主色靛蓝 #4F46E5，强调色金色 #F5B700；正确用绿色 #16A34A，错误用红色 #DC2626，与电脑端 Tailwind 色板保持一致。

### 11.2 首版纳入随机词汇（精简版）

- **决定**：纳入首版（P1，M4 交付），只做列表模式和比赛模式，不做闪现模式。
- **理由**：每日挑战轮换的 5 个项目中有 `WORDS`，缺少它会让每 5 天就有 1 天无法在手机上完成挑战，影响连续天数和成就的体验；而精简版的工作量小（词库是静态种子数据，计分逻辑可以复用）。

### 11.3 同步改造电脑端

- **决定**：改造，作为 M1 的一部分，与手机端导入中心一起交付。改动范围控制在"只增不改"：
  1. `KnowledgeDeck`、`MemoryPalace` 新增可空的 `uuid` 列，启动时为空值补齐（参照 `HistoryTopicMigration` 的做法）。
  2. `BackupService` 输出 `formatVersion: 2`（带 `kind`、`source`、`appVersion`、`data` 包裹），知识卡片的 SRS `item_key` 导出为"卡组 uuid / 内容哈希"。原 `GET /api/backup/export` 增加参数 `?format=1` 以保留旧格式。
  3. 新增 `GET /api/backup/history-bank`：导出完整历史题库和主题定义。
  4. 新增 `POST /api/backup/import/preview` 和 `POST /api/backup/import`：先预览，再按第 4.3 节的规则合并；导入前自动导出一份备份到数据目录 `backups/`。
  5. 前端仪表盘的"⬇ 导出数据"旁边增加"⬆ 导入数据"和"导出历史题库"按钮。
  - 实际实现与上面的计划有两处出入（M1 已完成，详见第 4 节）：
    - 知识卡片的复习进度不做 key 转换，而是在导入时通过文件内部的 ID 映射到本地卡片。
    - v2 完整备份直接包含历史题库。
- **理由**：没有这些改动，历史题库无法搬到手机上（现有备份只含用户标记），手机端的学习进度也回不到电脑，数据会单向积累在手机里，换机或卸载时风险很高。
