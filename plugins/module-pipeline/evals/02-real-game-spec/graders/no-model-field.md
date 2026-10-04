---
type: regex
target: { source: file, path: tasks/task_manifest.yaml }
flags: m
match: not_contains
---
^\s*model:
