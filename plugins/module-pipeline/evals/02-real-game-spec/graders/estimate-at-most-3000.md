---
type: regex
target: { source: file, path: tasks/task_manifest.yaml }
flags: m
---
^\s*estimated_lines:\s*(?:3000|[12]\d{3}|[1-9]\d{0,2})\s*$
