---
"@uisqueezy/cli": patch
---

The repository is now a GitHub Action (`uses: uisqueezylabs/uisqueezy-cli@v0.4.0`) that runs `pull --check` (or `pull`), and `templates/uisqueezy.gitlab-ci.yml` is a GitLab CI template to include. Both take a release or a branch and are described under CI in the README.
