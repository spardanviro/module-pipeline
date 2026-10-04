# module-pipeline 基准测试（第一阶段）

同一份需求文档（`spec/spec.md`，《余烬幸存者》v1.1-bench），在完全相同的起点上由三组各自从零实现，
比较成本、时间、正确性、代码质量和改需求的成本。

| 组 | 文件夹 | 做法 | 提示词 |
| --- | --- | --- | --- |
| A | `arms/A-plugin` | module-pipeline 0.6.0：plan → run → integrate（→ rework） → finish | `prompts/A-plugin.md` |
| B | `arms/B-single` | 一个普通会话，不用子代理和工作流 | `prompts/B-single.md` |
| C | `arms/C-ultracode` | 一个会话，提示里带 ultracode，自己编排多代理 | `prompts/C-ultracode.md` |

三个仓库的第一个提交完全相同（`results/arms.json` 记录了提交号），权限设置也相同。
模型都是 Opus 5.5，思考强度默认，全局 CLAUDE.md 保持原样。

## 流程

1. **首轮构建**：按各组提示词，在该组文件夹里新开会话执行。建议一天跑一组，避开用量上限。
   中途提问只用 `prompts/answers.md` 的固定回答，每次介入都记在 `results/log.md`。
   每组做完告诉 Claude “X 组首轮完成”。
2. **计分**（Claude 做）：
   - `node tools/collect.mjs <组> --phase build`：token 和时间，读 Claude Code 的会话记录；
   - `node tools/score.mjs <组> --version 1.1 --label build`：自带测试、隐藏验收测试、静态指标；
   - 在内置浏览器里按试玩清单逐项检查；
   - 三组都完成后，`node tools/blind.mjs --label build` 导出去掉痕迹的副本，交给两个互不知情的新会话盲审。
3. **需求变更**：三组都计完首轮分后，依次做变更 1（数值调整）和变更 2（新敌人，跨模块），
   每次都用各组提示词里的变更消息，完成后按 `--version 1.2` / `--version 1.3` 再计分。
4. **报告**：汇总成一个网页报告。

## 规则

- 首轮开始后，`spec/`、`prompts/` 和隐藏测试都不再修改。
- 隐藏测试和变更单放在 `C:\Users\Nero\bench-private\`，不在基准测试目录里，避免被各组的代理读到。
- 若某条隐藏测试在三组都失败，先核对它和需求文档是否一致；只有确认测试本身写错了才修改，
  并且修改同时适用于三组、记入 `results/log.md`。
- A 组最多返工 2 轮；B、C 组以它们自己宣布完成为准。三组都不额外追加指令。

## 目录

```
spec/        需求文档（隐藏测试写好后，变更单移到 bench-private）
prompts/     各组固定提示词、答疑表
tools/       setup / collect / score / blind 脚本
arms/        三个实验仓库
results/     arms.json、log.md、phases.json、各组 tokens / score 结果
```
