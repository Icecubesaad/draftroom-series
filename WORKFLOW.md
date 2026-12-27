# Find the picks you cannot lose

[Launch Draftroom](https://icecubesaad.github.io/draftroom-series/) and choose **Try game five** in a fresh browser.

Open a fresh notebook and compare the final bans. Look at the shared pool, which counts each eligible champion only once across both teams.

Banning Nocturne forces Milio and Alistar into the remaining four slots. Banning Xayah leaves a legal assignment even if any one additional champion disappears. Save the comparison with its draft history.

![Find the picks you cannot lose](workflow.png)

[Phone screenshot](workflow-mobile.png)

## Scope

Training data is synthetic. The solver tests legal assignments given the current bans. It does not predict the opponent’s next move.

## Reproduce this check

Use Python 3.11 or later with Playwright. The test opens an ephemeral loopback server, checks the workflow at 1440 and 390 pixels and reports any failures.

```sh
python -m pip install playwright
python -m playwright install chromium
python verify_workflow.py
```

To test the published version, add `--live`. The original narrated walkthrough covers the base workflow.
