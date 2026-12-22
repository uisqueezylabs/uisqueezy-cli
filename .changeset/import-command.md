---
"@uisqueezy/cli": minor
---

`uisqueezy import <file or folder…> --branch <slug>` imports DTCG or Tokens Studio files into a branch with a token that has the `tokens:write` scope, and prints created, updated, unchanged and skipped tokens as a table. `--dry-run` writes nothing and may compare with main; a real import never goes to main and is not retried.
