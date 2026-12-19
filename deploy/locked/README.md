# Gated Worker

An unlisted page can be mounted as a separate Worker on two exact route patterns, the bare path and its slash-prefixed subtree. Keep the page source, private Worker configuration and packaged files in the ignored local directory `deploy/.locked/`. Exclude them from the static build, public media and search indexes. The public site build and release procedure stay unchanged.

The Worker exports `Sessions` and calls `lockedSite`. Its entry point supplies a slash-terminated base, an HTML password prompt, a small public asset allowlist and a protected content callback. The callback receives the relative request path and server time. A missing file returns null. The content callback is never invoked for a locked request. The Worker needs a SQLite-backed Durable Object binding named `SESSIONS`, a rate limiter named `LOGIN_LIMIT` and the `READER_VERIFIER` secret. The test fixture demonstrates the bindings.

To rotate the password, run the following from the private Worker directory with Wrangler authenticated. The command prompts privately. Avoid recording credentials or the verifier in source control.

```sh
python3 ../locked/verifier.py | npx -y wrangler@4.171.0 secret put READER_VERIFIER
```

The cookie expires with the browser session. A 45-day server ceiling bounds restored sessions. Lock revokes the current session on the server. Existing sessions have their own lifetime when the password changes.

## Local check

From the repository root, use a disposable verifier and a fresh local Wrangler instance. The example password is for this fixture only. Keep the fixture local.

```sh
python3 -c 'from deploy.locked.verifier import verifier; print("READER_VERIFIER=" + verifier("local-fixture"))' > tests/locked/.dev.vars
npx -y wrangler@4.171.0 dev --local --config tests/locked/wrangler.jsonc --ip 127.0.0.1 --port 8794
```

In a second terminal, run `TEST_THROTTLE=1 node tests/locked.cjs http://127.0.0.1:8794/sample/ file.txt`. This also exercises the rate limiter. Wait for its one-minute window to reset before repeating the check.
