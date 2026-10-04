# C 组：ultracode

在 `C:\Users\Nero\Desktop\bench\arms\C-ultracode` 新开一个 Claude Code 会话（模型 Opus 5.5，思考强度保持默认），
发送下面这一条消息。消息里的 “ultracode” 就是开启多代理编排的关键词，不要删。中途的提问按 `answers.md` 回答。
它说做完了，这一组就结束。

```
ultracode 请按照 docs/spec.md 完整实现这个游戏。所有功能、数值、界面和测试都以文档为准，文档没写的不做。
完成后运行 npm test，并逐条对照第 12 节验收标准和第 13 节测试接口自检，修掉发现的问题，最后把所有改动提交到 main 分支。
```

---

## 需求变更（三组都完成首轮构建、并已计分之后再做）

把 `C:\Users\Nero\bench-private\spec\change-1.md` 复制为本仓库的 `docs/change-1.md` 并提交，然后在**同一个会话**里发送：

```
ultracode docs/change-1.md 是一份需求变更，请按它修改实现，并更新 docs/spec.md 和测试。
完成后运行 npm test 自检，最后把所有改动提交到 main 分支。
```

变更 2 同理（文件名换成 change-2.md）。
