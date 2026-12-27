# Draftroom

Compare the cost of a ban across a five-game Fearless draft.

[Open the demo](https://icecubesaad.github.io/draftroom-series/) · [Watch the walkthrough](https://icecubesaad.github.io/draftroom-series/demo.mp4) · [Transcript](demo.srt)

Open Pool & data, choose Training replay and start it. Fast-forward through the recorded game-five decisions. Choose Branch here and select a ban. Compare the remaining role pools and undo your decision.

### Run and test

Open index.html to use the draft desk offline. Use Node 20 and Python 3.11 or later for the tests.

```sh
node tests/engine.test.cjs
python -m unittest discover -s tests -v
python tools/validate_dataset.py --help
```

The matching algorithm assigns different champions to remaining roles so a flex pick cannot be counted twice. The pool and teams are synthetic. No proprietary match data, artwork, game clients or user accounts are required. The scores are deterministic heuristics, not estimates of victory. See NOTICE.md and LICENSE.

[PyCharm test workflow and results](PYCHARM.md)

Nine engine checks and fifteen Python tests passed, including locked picks, reset bans, malformed imports, branch persistence and future-action isolation.

![Demo](preview.png)
