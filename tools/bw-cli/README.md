# bw: the Breakwater issuer CLI

`@breakwater/bw-cli`, trimmed scope (D3, Task C). An issuer uses it to compute their Breakwater fingerprint
offline, and to see exactly what publishing it to ENS would do.

**No keys, no network.** `bw` makes no network call, never reads the environment, and accepts no key or
account option. An unknown or key-shaped option is a usage error, and no error message echoes an argument
value, a file path or a value from the input file. `test/no-secrets.test.ts` checks this.

All encoding comes from `@breakwater/fingerprint`. `bw` re-implements none of it.

## Usage

```
bw fingerprint --from-fields <fields.json>
bw publish --name <token.issuer.eth> --from-fields <fields.json> --dry-run
bw --help
```

From the repo root, without installing anything globally:

```
node tools/bw-cli/bin/bw.mjs fingerprint --from-fields my-token.json
npm run bw -w @breakwater/bw-cli -- fingerprint --from-fields my-token.json
```

`bin/bw.mjs` registers `tsx` and runs `src/main.ts`, because Node does not strip TypeScript types inside
installed packages. There is no compiled build yet.

### The input file

One JSON object, `{ spec, raw, hook?, poolId?, policyHints? }`: the `FieldsRecordInput` shape of
`packages/fingerprint/src/canonical.ts`. Any other top-level key is rejected. `spec` and `raw` use the same
form as the cases in `packages/fingerprint/vectors.json`.

### `bw fingerprint`

Fully offline. stdout is one line of canonical JSON (keys in code-point order):

- `F0` … `F6`, `T1` … `T3`: the field hashes (labels from `FIELD_KEYS` / `FIELDS`);
- `swapHash`, `tripHash`, `specHash`;
- `manifest`: the 204-character `breakwater.manifest` value;
- `fields`: the canonical `breakwater.fields` JSON text, self-checked with `verifyFields(fields, manifest)`.

A spec that is not MVP-deployable or fails a validity rule, a C-F4 mismatch, or a failed self-check still
prints the output, with a warning on stderr, and exits 0. If the fields record is schema-invalid, `fields` is
left out of stdout and the reason is on stderr. `bw publish --dry-run` refuses all of these.

### `bw publish --dry-run`

Prints the calls a publish would make, and sends nothing:

```
DRY RUN: nothing sent
name: <name>
node: <namehash(name)>
target: resolver of <name> (looked up at live publish)
call 1: setText(node, "breakwater.fields", <json>)
call 2: setText(node, "breakwater.manifest", <manifest>)
```

`breakwater.fields` comes first so that, once a manifest is visible, the record it commits to already exists.
No calldata is printed.

The dry run refuses (exit 1, with every reason on stderr):

- a `--name` that is not a normalized ENS name (`normalize(name) === name`) of exactly 3 labels ending in `.eth`;
- `spec.mode` SNAPSHOT (1): a SNAPSHOT spec has no ENS manifest;
- a spec that is not MVP-deployable;
- a C-F4 mismatch;
- a schema-invalid fields record, or a failed `verifyFields` self-check;
- `namehash(name) !== spec.ensNode`.

Without `--dry-run`, `bw publish` exits 1 with
`bw publish: live publish not enabled in this build (use --dry-run)` and does not read the file. This build has
no live path.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | ok (including `fingerprint` with warnings) |
| 1 | refused or invalid input (unreadable file, bad JSON, malformed spec, a dry-run refusal, live publish) |
| 2 | usage error (no or unknown command, missing or repeated option, unknown option) |

## Development

```
npm run typecheck -w @breakwater/bw-cli
npm test -w @breakwater/bw-cli
```
