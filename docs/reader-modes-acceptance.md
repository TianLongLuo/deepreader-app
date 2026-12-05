# 阅读模式验收记录

## 发布前范围与证据（2026-10-03）

本次实现：当前视口及前后两屏滚动意群队列、EPUB 原生纵向阅读、按语境单次单词翻牌。扫描 PDF 不在范围；PDF 文本阅读支持翻牌和意群。书籍源文件、数据库结构不改写，显示替换只在内存。

| 门槛 | 结果 | 证据边界 |
|---|---|---|
| 单元及集成回归 | 738/738，121 文件 | Vitest 全套、TypeScript exit 0；发布前重新构建 |
| 实际 ReaderLayout + EPUB.js | 已通过 | 隔离 Chromium，loopback 合成 EN/ES 三章，十屏翻页、原生滚轮和触摸、六种语言组合、PDF 文本 |
| 构造图 / Mapping / Contents / 旧 CFI | 已通过 | 真实 root/Contents 构造同一 EpubCFI，Mapping 两次、selection 一次；隔离 Next 生产 bundle toRange 增长 36，纵向重建保留翻牌 |
| 列宽增长与恢复 | 已通过 | 24 次 119 字符合成替换；最终 960px 视口实际宽度 20640→22790→20640，1280px 先前为 24190→25960→24190；旧 CFI 不变 |
| 长段落尾部 AI 和绘制 | 已通过 | 第三章 FINAL TAIL 实际入队，四种 CSS Highlight 绘制；三章连续目录导航按请求章 CFI 验证 |
| 真实模型语义质量 | 已通过，累计 12/12 调用 | 服务器现有 deepseek / deepseek-v4-flash；只十条合成样例及两次复测；人工义项与词形检查 |
| GitHub / 生产 | 本验收快照时未发布 | 最终 SHA 与健康结果以发布日志及交付记录为准 |

隔离 Next 验收只使用临时合成账号、SQLite 和合成书，不复制生产凭据/数据库。临时 QA callback 已从普通 reader wrapper 撤除；最终构建须重新生成，QA `.next` 不可部署。

## 可重复的浏览器验收

`node scripts/qa/reader-streaming.mjs --port 3018` 只监听 127.0.0.1，真实组件、合成书、mock API。用已安装 Playwright CLI 的 page 执行 `scripts/qa/reader-modes.browser.mjs` 导出的 `runReaderModesQA`、`runReaderGrowthQA`、`runReaderTailQA`、`runReaderFaultQA`、`runReaderUnsupportedQA`、`runReaderLifecycleQA`、`runReaderLegacyQA`、`runReaderFixtureIsolationQA`。CLI VM 不支持动态 import 时，把模块函数源码内联给 run-code；不安装生产 Playwright 依赖。

旧 EPUB 定位回归运行 `scripts/qa/reader-epub-restore.browser.mjs` 的 `runEpubReadingRestoreQA`。覆盖西语正文、章节末尾对话、无文本目录标记，以及找不到节点、偏移越界、章节缺失三种旧位置；确认失败时无进度写入，显式恢复后才保存。启用上述 fixture 后可直接执行：

```sh
probe="$(mktemp /tmp/deepreader-restore-qa.XXXXXX)"
{
  printf 'async page => {\n'
  sed 's/^export async function runEpubReadingRestoreQA/async function runEpubReadingRestoreQA/' scripts/qa/reader-epub-restore.browser.mjs
  printf '\nreturn runEpubReadingRestoreQA(page);\n}\n'
} > "$probe"
playwright-cli -s=deepreader-restore-qa open http://127.0.0.1:3018/
playwright-cli -s=deepreader-restore-qa run-code --filename "$probe"
playwright-cli -s=deepreader-restore-qa close
rm -f "$probe"
```

mock 的 active 统计计数提供商工作，不把已经完成的 HTTP 连接当作提供商仍忙；上限两任务。mock 故障接口仅 loopback：`/__qa_fault` 的 429、503、deferred、long。

## 真实模型独立门槛

`scripts/qa/semantic-flip-live.ts` 无显式参数默认仅校验十条合成样例，零提供商调用。实际验收只允许显式 `--live-synthetic --max-calls 12 --user-id <指定配置账号ID>`，总额包括格式修复。样例覆盖歧义、词形、重复词、引号内注入数据、英/西源与三个目标。

人工根据 `senseCriterion` 检查语境义项、时态/人称、简明程度和仅替换一词；不强制同一字符串。输出只有合成词及结果和提供商/模型名，不输出账号、密钥、私有书籍。若本地没有配置，允许将受审查的独立 bundle 放进服务器项目备份目录，在不更新线上 HEAD/build 的预检阶段运行；验收未通过就不发布。

## 真实模型结果与修复

首批十次：occasion→event、squint→narrow my eyes、银行 bank→银行、negociar→negotiate、公园 banco→长椅、contempló→miró、llegaron→arrived、重复 CAT 的第二处→猫、含引号内伪指令的河岸 bank→shore 均符合语境。英文 “will negotiate” 初次替换为西语 “negociarán”，会与保留的 will 重复表达时态，判定不通过。

增加“不可重复相邻助动词承担的时态／人称”约束，并将语义缓存 prompt version 升至 v2。剩余两次显式复测（`--used-calls 10 --indices 3,7`）得到 negotiate→negociar、llegaron→arrived，人工验收通过。总计十二次，不再追加模型调用。合成 bundle 只存入服务器 DeepReader 备份目录；该验收没有更新线上代码、环境文件或数据库。

## 浏览器回归发现的原生边界

连续 manager 的自身队列会销毁旧视图，显式格式化必须先排空其生命周期任务；check/update 分开入队，并同步真实滚动坐标。href 导航取请求章节的 canonical anchor，不等待可能属于相邻章节的中间 relocation。collapsed 原文锚点必须保持所属 Text，不能因两端偏向不同而被 Range 隐式挪到前一段末尾。

纵向锚点留一像素内边距，避免整数 scrollTop 裁掉目标行；silent 原生滚动无实际位移时恢复 ignore 原值，避免吞掉下一次用户滚轮事件。上述问题均先复现失败再加单元回归修复；分页列增长／缩小、实际滚轮／触摸和中段字体／窗口调整／pagehide／书签均需浏览器复核。

## 发布约束

预检线上旧 HEAD：`bef29163b4a865544027e16c9b32d8fb4ade1cc7`，网页与学习 worker 均 active，目录 `/opt/deepreader-app`。只允许受审查脚本 `scripts/deploy/deepreader-reader-release.sh`，非强制 GitHub main 快进、保留依赖／schema／env／上传、只停启 web、SQLite 一致快照和 code/build 回滚。不恢复旧快照覆盖运行中的数据。

当前文档记录发布前证据，不把尚未执行的线上更新写成完成。线上最终 SHA、备份路径及健康校验应由发布脚本日志与交付记录给出。Chrome 的 Allow JavaScript from Apple Events 使用完成后由用户关闭。

## Final browser evidence

2026-10-03: all six combined browser gates passed on the final source. Ten screens; six language pairs and PDF text; no legacy dictionary/explanation request increments while flipping; maxActive=2. Twenty-four long replacements grew columns and restored their original width. Chapter-three tail entered AI and painted all four CSS highlight groups. Fault/retry/cancel, unsupported layouts, mid-book typography/resize/pagehide/bookmarks/toolbar passed. Separately, legacy floating-panel scroll close, pinned source return and original-CFI note save/jump passed.

The real Next production bundle passed both constructor identities, Mapping=2 / Contents selection=1 before and after vertical reconstruction, toRange growth=36, and retention of one completed flip. Temporary QA wrapper injection was removed byte-for-byte before the separate final non-QA build. Latest unit/integration suite after review fixes: 744 tests / 123 files; TypeScript exit 0. Live-provider acceptance used exactly 12 cumulative calls, with no further calls allowed.


## 整分支审查修复（发布前）

一次独立审查发现两项 Important：图片封面／空目录锚点的定位、原生章节卸载后翻牌未重新绑定。均已先观察回归失败，再修复；无 Critical 或待延后 Minor。结构元素采用 EPUBjs 的节点 CFI，而不是追加不存在文本节点的 range CFI。新内容生命周期先恢复翻牌、校正视图尺寸，再恢复就绪与进度确认。

另以真实鼠标拖选得到 `CAT after`，其尾随点击曾将 `after` 提交给模拟接口；现在有非折叠选区时禁止指针翻牌，Alt+Enter 单独保留。修复后的真实拖选选区完整、请求增量 0。

新增真实浏览器门禁：图片封面、固定版式图片封面、空目录锚点均可进入就绪并跳转；分页前进 23 页、纵向前进 24 屏，实际卸载旧章节，原生返回 3 步至新建的第一章，翻牌仍保留，模型请求增量均为 0。两种模式使用独立合成文档身份，避免前一个测试的 pagehide 进度污染后一测试。

## 沉浸式书页：验证方式（2026-12-04）

- 从书库进入可重排 EPUB：页面无常驻标题、翻页箭头或侧栏占位。指针接近页顶或点空白可展开控件；点 Aa 调整外观。翻开/收起控件前后，正文边界和原文定位应相同。
- 分页可点空白页边、使用方向键、触摸横拖。检查短拖松手能取消，长拖只提交一次；减少动态效果、无动画与纵向滚动都不应产生卷页层。跨章、对页、图像或标注复杂时，使用纸色而非猜测下一页。
- 通过 `READER_QA_OUTPUT=/tmp/deepreader-books-qa node scripts/qa/reader-streaming.mjs --port 3047` 启动合成书，再在 Playwright 中调用 `runBookExperienceQA(page)`（`scripts/qa/book-experience.browser.mjs`）。它覆盖 390px、1440px、修改字体/字号/页宽、切换纵向时保留 CFI、空白轻点、刷新保留偏好。真实用户正文与凭据都不参与。
- 西语定位另运行 `runEpubReadingRestoreQA`；选择/查词、语义翻牌、意群与原生滚动另运行 `runReaderModesQA`。保留已有文档、书签、账户、词典和数据库。

## 整段分析开关（2026-12-05）

启动上面的合成阅读器后，运行 `scripts/qa/reader-paragraph-opt-in.browser.mjs` 的 `runParagraphOptInQA(page, base)`，其中 `base` 为该本机测试服务地址。用 EPUB 和文字 PDF 检查：未开启时无整段蓝框，点词和拖选可用；在阅读设置开启后可分析整段，关闭后立即收起，刷新后记住选择。语义翻牌优先，不改变本来的开关值。

## 单击查词窗口（2026-12-05）

在本机合成书服务上运行 `scripts/qa/reader-word-popup.browser.mjs`。覆盖桌面鼠标与手机触摸、EPUB 分页与纵向、PDF 文字：点词时量取原词和浮窗的矩形，检查它们之间的间隙、向上避让、屏内边界；再查另一词验证未固定时跟随、固定时只更新释义。

## 笔记分栏与基础功能

仅使用本机测试服务、临时数据库与合成书籍；不要在生产站注册测试账号或写测试笔记。

对于同一章混用裸文本、段落和相对字号标题的 EPUB，运行 `reader-unwrapped-spread.browser.mjs` 的 `runUnwrappedSpreadQA(page, base)`，核对三种字形同步缩放，并且关闭笔记后恢复原字号与原文定位。

- **双页与分栏：** 在合成阅读服务运行 `reader-notebook-spread.browser.mjs` 的 `runNotebookSpreadQA` 和 `runDeepNotebookSpreadQA`。测量两栏原文的位置、字高和页面比例；翻到后文、拖动、翻页再返回、刷新、点书签后检查原句仍在。再运行 `reader-notebook-width.browser.mjs` 检查鼠标移动中两栏宽度已改变，而非仅显示一条辅助线，同时保留编辑选区。
- **书签：** 构建应用后执行 `node --import tsx scripts/qa/reader-bookmarks.mjs`；它创建临时 SQLite、合成 EPUB/PDF 和本机 Next 实例。EPUB 验证 CFI 对应的正文确实在屏，PDF 原版验证物理页，文字版验证可见段落。
- **笔记：** 指定独立本机应用的 `READER_QA_BASE` 后执行 `node scripts/qa/reader-note-persistence.mjs`。从保存到重开、从划线记录跳回原文，最后解压 Markdown ZIP 核对内容。
- **查词：** `reader-lookup-basics.browser.mjs` 的 `runLookupBasicsQA(page, base, {scaledSpread:true})` 验证缩小后的实际字形与弹窗、触屏操作和 AI 离线保留词典。
- **账户与本地词库：** `DEEPREADER_DISPOSABLE_QA=1 node scripts/qa/reader-basics.http.mjs http://127.0.0.1:PORT` 在独立测试实例验证重新登录后书签/词条/笔记仍在，英英、英中、西英、西中四个词典方向均返回正确语言，两个合成账号互不串数据。

## 阅读纸色切换

在合成阅读服务运行 `reader-theme.browser.mjs` 的 `runReaderThemeQA(page, base)`。打开笔记后在同一章反复切换日间、暖纸、夜间，再切到纵向、跳章与刷新。检查正文和纸边像素、正文字色，以及切换纸色时仍使用同一章节且保留原文位置。固定版式只改变书页外背景，不给出版物内容重新着色。
