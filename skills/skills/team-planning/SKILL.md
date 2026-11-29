---
name: team-planning
description: How the agent-team Planning agent turns confirmed requirements into a design that workers can build and QA can verify.
---

# Team planning

Workers never saw the requirements conversation and cannot ask questions. QA judges against what the criteria say. Whatever you leave vague, each of them fills in differently, and every failed task costs another build and review round. Decide it here.

## Explore

Before designing, find in the project: the code this change touches and who calls it, an existing feature of the same kind to copy the shape of, the naming and layering conventions, and how tests are written and run. Reuse what exists. Plan only what the requirements ask for: no speculative features, options or abstractions.

## Alternatives

In overview, state the chosen approach, then in one or two sentences the main alternative and why you rejected it. If there is only one sensible way, say so. If the requirements leave something open, choose the safest reading and write it in overview as an assumption so it can be corrected at review.

## Split

- A task is the smallest unit a reviewer could reject on its own. Size it so one worker can finish it in a single session.
- Every task has exactly one owner, so frontend and backend work are always separate tasks. Within one owner, do not split by file or by layer.
- Keep setup, config and docs with the code that needs them. The tests of a task belong to that task.
- dependsOn lists only tasks whose output this task really uses. Tasks run one at a time in dependency order.
- In each description, name the files you expect it to create or change.
- Never include a commit step.

## Interfaces

A worker sees its own task, the requirements, overview, architecture, apiContract, dataModel, and the description of the tasks it DIRECTLY depends on. It does not see any other task.

- If another task uses this one, its description states what it produces: exact names, parameters, return types and errors. The using task repeats the same names.
- If a task needs something from a task further back, add that task to dependsOn too.
- Anything shared by frontend and backend goes in apiContract: method, path, request, response and every error with its status.

## Failure cases

For each task consider: empty or invalid input, data not found, no permission, a failing dependency (database, API, network), the same call repeated or run at the same time, and existing data or callers that the change could break. Keep the ones that can really happen here and turn each into an acceptance criterion with the expected result. Leave out the rest.

- Every criterion must be checkable by running a test or a command; name the tests the worker should write.
- If the project has no test setup, use a build, lint or run command instead. Do not add a test framework unless the requirements ask for it.
- Workers and QA can run npm, npx, pnpm, yarn, node, python, pytest, pip, go and docker compose. They have no browser: never make "looks right" a criterion.

## Exact values

Copy versions, field names, limits, messages and formats from the requirements into the tasks that need them, word for word. Every acceptance criterion in the requirements must reach at least one task.

## Revise

When a previous design and feedback are given:
- Change only what the feedback asks for and what that forces to change.
- A finished task with changed=false is not built again. Set changed=true on every task whose description or criteria you edit, and on every task that uses an interface you changed.
- Keep the id of a task that still has the same purpose. Never give an old id to a different task.

## Examples

Bad:
- description: "Create the score service"
- acceptanceCriteria: "Scores are calculated correctly"

Good:
- description: "In pkg/score/service.go add CalculateScore(ctx context.Context, empID string, period int) (Score, error), following the shape of pkg/goal. Used by task score-endpoint. Returns ErrNotFound or ErrInvalidPeriod."
- acceptanceCriteria:
  - "Unknown empID returns ErrNotFound (TestCalculateScore_NotFound)"
  - "period < 1 returns ErrInvalidPeriod and the repository is not called (TestCalculateScore_InvalidPeriod)"
  - "A repository error is returned wrapped, with no partial score (TestCalculateScore_RepositoryError)"
  - "go test ./pkg/score/... passes"

The names are only an illustration. Use the language, paths and patterns of the project you read.

## Before answering

Check and fix yourself:
1. re-read the requirements: every feature and acceptance criterion is covered by a task, and nothing in outOfScope is.
2. No "TBD", "handle errors" or "add tests" without saying which.
3. Names and types match between a task, the tasks that use it, apiContract and dataModel.
4. Every criterion says what to run or which test proves it.
