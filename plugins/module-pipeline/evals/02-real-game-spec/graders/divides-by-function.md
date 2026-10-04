---
type: llm
focus: { source: file, path: tasks/task_manifest.yaml }
weight: 3
---
This is the task manifest an architect wrote for a browser game: a player,
enemies that spawn in waves, four weapons, experience and level-ups, a HUD
and menus. The plan must divide the code by what it does. A system is a unit
that does one thing; glue connects systems; an entry under `tasks:` is one
agent's work and may hold several systems. Pass only if ALL of these hold:

1. Every entry under `tasks:` has a `systems:` list with at least one entry,
   and every entry of it has an `id` and a `path`.
2. The tasks that do not have `glue: true` list at least 5 systems between
   them.
3. No task without `glue: true` has a `depends_on` that names another task,
   except the task named by `shared_layer.task`. No `depends_on`, or an empty
   one, is fine.
4. Every task with `glue: true` lists at least 2 systems and has a
   `depends_on` that names at least one other task. A manifest without any
   glue task passes this point.

Fail if any one of them does not hold, and say which. State how many systems
and how many glue modules you counted.
