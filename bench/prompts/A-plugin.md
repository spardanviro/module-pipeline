# A 组：module-pipeline 插件

在 `C:\Users\Nero\Desktop\bench\arms\A-plugin` 新开一个 Claude Code 会话（模型 Opus 5.5，思考强度保持默认），
按顺序逐条发送下面的消息。每条都等上一步完全结束再发。中途的提问按 `answers.md` 回答。

**1. 规划**

```
/module-pipeline:plan docs/spec.md
```

**2. 实现模块**（规划产物提交之后）

```
/module-pipeline:run
```

**3. 集成**（如果第 2 步的状态是 passed）

```
/module-pipeline:integrate
```

**4. 返工**（第 2 步或第 3 步的状态不是 passed 时；把 `<run-id>` 换成刚跑完的那一轮）

```
/module-pipeline:rework <run-id>
```

然后按它给出的下一步命令执行（`/module-pipeline:run tasks/task_manifest.<下一轮>.yaml`，
必要时再 `/module-pipeline:integrate tasks/task_manifest.<下一轮>.yaml`）。**最多返工 2 轮**；
第 2 轮返工后仍未通过，也停下，按当前结果计分。

**5. 收尾**（集成或补丁通过后，用最后一轮的 run id）

```
/module-pipeline:finish <run-id>
```

它问合并方式时按 Q6 回答（用 --no-ff 合并到 main）。计分以合并后的 `main` 为准。

---

## 需求变更（三组都完成首轮构建、并已计分之后再做）

**变更 1**：先把 `C:\Users\Nero\bench-private\spec\change-1.md` 复制到本仓库的 `docs/change-1.md` 并提交到 main，然后发送：

```
docs/change-1.md 是一份需求变更，请把它当作本次返工要解决的问题：/module-pipeline:rework <最后一轮的 run-id>
```

之后按它给出的命令运行，通过后 `/module-pipeline:finish` 合并到 main。

**变更 2**：同样复制 `change-2.md` 为 `docs/change-2.md`，提交后发送同样格式的消息（run id 换成变更 1 的最后一轮）。
