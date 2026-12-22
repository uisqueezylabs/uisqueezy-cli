#!/usr/bin/env bash
# Copyright © 2026 UISqueezy Inc. Licensed under the MIT License. See LICENSE in the project root.
#
# The GitHub Action (action.yml). Inputs arrive as INPUT_* variables, never inside the script,
# so no input is run as shell code.
set -uo pipefail

output() {
	if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "$1" >> "$GITHUB_OUTPUT"; fi
}
fail() {
	echo "::error title=UISqueezy::$1"
	output "status=failed"
	exit 2
}

token="${INPUT_TOKEN:-}"
if [ -z "$token" ]; then
	fail "The token input is empty. Add an access token (scope export:read) as a repository secret, e.g. UISQUEEZY_TOKEN, and pass token: \${{ secrets.UISQUEEZY_TOKEN }}."
fi
echo "::add-mask::$token"

command="${INPUT_COMMAND:-check}"
if [ "$command" != check ] && [ "$command" != pull ]; then
	fail "command must be check or pull, got \"$command\"."
fi
# What `pull` needs to write the same files; `check` adds --check.
fix=(pull)
if [ -n "${INPUT_VERSION:-}" ]; then fix+=(--version "$INPUT_VERSION"); fi
if [ -n "${INPUT_BRANCH:-}" ]; then fix+=(--branch "$INPUT_BRANCH"); fi
if [ -n "${INPUT_CONFIG:-}" ]; then fix+=(--config "$INPUT_CONFIG"); fi
args=("${fix[@]}")
if [ "$command" = check ]; then args+=(--check); fi
if [ -n "${INPUT_API_URL:-}" ]; then args+=(--api-url "$INPUT_API_URL"); fi

version="${INPUT_CLI_VERSION:-}"
if [ -z "$version" ]; then
	if [[ "${ACTION_REF:-}" =~ ^v([0-9]+\.[0-9]+\.[0-9]+.*)$ ]]; then
		version="${BASH_REMATCH[1]}"
	else
		version=latest
	fi
fi

cd "${INPUT_WORKING_DIRECTORY:-.}" || fail "working-directory not found: ${INPUT_WORKING_DIRECTORY}"
UISQUEEZY_TOKEN="$token" npx --yes "@uisqueezy/cli@$version" "${args[@]}"
code=$?

case "$code" in
	0)
		if [ "$command" = pull ]; then output "status=pulled"; else output "status=up-to-date"; fi
		;;
	1)
		output "status=out-of-date"
		hint="Run \`npx uisqueezy ${fix[*]}\` and commit the result."
		echo "::error title=UISqueezy::Design token files are out of date. $hint"
		if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
			printf '### Design tokens are out of date\n\n%s\n' "$hint" >> "$GITHUB_STEP_SUMMARY"
		fi
		;;
	*) output "status=failed" ;;
esac
exit "$code"
