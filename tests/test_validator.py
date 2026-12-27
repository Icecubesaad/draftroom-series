"""Unit tests for tools/validate_dataset.py. Run from the project root:

    python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import validate_dataset as vd  # noqa: E402

TRAINING_PATH = ROOT / "data" / "training_example.json"
POOL_PATH = ROOT / "data" / "sample_pool.json"


class InputEncodingTests(unittest.TestCase):
    def test_bad_encoding_reports_offset_instead_of_crashing_the_batch(self):
        with tempfile.TemporaryDirectory() as folder:
            invalid = Path(folder) / "bad.json"
            invalid.write_bytes(bytes([123, 255, 125]))
            ok, errors = vd.validate_file(invalid)
            self.assertFalse(ok)
            self.assertIn("offset 1", errors[0])
            self.assertTrue(vd.validate_file(POOL_PATH)[0])


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


class PoolAndRecordTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.training = load(TRAINING_PATH)
        cls.pool_doc = load(POOL_PATH)

    def test_sample_pool_is_valid(self):
        self.assertEqual(vd.validate_file(POOL_PATH), (True, []))
        self.assertGreaterEqual(len(self.pool_doc["champions"]), 40)

    def test_training_example_is_valid(self):
        self.assertEqual(vd.validate_file(TRAINING_PATH), (True, []))
        self.assertEqual(len(self.training["priorGames"]), 4)
        self.assertEqual(len(self.training["replayActions"]), 14)
        self.assertEqual(len(self.training["holdoutActions"]), 6)

    def test_invalid_pool_imports(self):
        bad = copy.deepcopy(self.pool_doc)
        bad["champions"] = bad["champions"][:12]
        errors = vd.validate_pool_document(bad)
        self.assertTrue(any("at least 40" in e for e in errors), errors)

        duplicate = copy.deepcopy(self.pool_doc)
        duplicate["champions"][1]["id"] = duplicate["champions"][0]["id"]
        self.assertTrue(any("duplicate champion id" in e for e in vd.validate_pool_document(duplicate)))

        unknown_role = copy.deepcopy(self.pool_doc)
        unknown_role["champions"][0]["roles"] = ["TOP", "CARRY"]
        self.assertTrue(any("not a role" in e for e in vd.validate_pool_document(unknown_role)))

        missing_pool = copy.deepcopy(self.training)
        missing_pool.pop("pool")
        self.assertTrue(vd.validate_training_record(missing_pool))

    def test_strength_must_be_whole_number_between_one_and_five(self):
        bad = copy.deepcopy(self.training)
        bad["strengths"]["blue"]["aatrox"] = 6
        self.assertTrue(any("strengths.blue.aatrox" in e for e in vd.validate_training_record(bad)))
        bad["strengths"]["blue"]["aatrox"] = 4.5
        self.assertTrue(any("strengths.blue.aatrox" in e for e in vd.validate_training_record(bad)))

    def test_authorized_match_needs_consent_and_source(self):
        bad = copy.deepcopy(self.training)
        bad["provenance"] = {"kind": "authorized-match"}
        errors = vd.validate_training_record(bad)
        self.assertTrue(any("consent" in e for e in errors))
        self.assertTrue(any("source" in e for e in errors))
        good = copy.deepcopy(self.training)
        good["provenance"] = {"kind": "authorized-match", "consent": True, "source": "Team permission ticket #12"}
        self.assertEqual(vd.validate_training_record(good), [])

    def test_scenario_round_trip_and_game_five_holdout(self):
        scenario = {
            "version": 1,
            "label": "Replay scenario",
            "blue": self.training["rosters"]["blue"],
            "red": self.training["rosters"]["red"],
            "pool": self.training["pool"],
            "strengths": self.training["strengths"],
            "games": [copy.deepcopy(g) for g in self.training["priorGames"]],
            "complete": False,
        }
        scenario["games"].append({
            "actions": copy.deepcopy(self.training["replayActions"] + self.training["holdoutActions"]),
            "complete": False,
        })
        self.assertEqual(vd.validate_scenario(scenario), [])
        self.assertTrue(any("still open" in e for e in vd.validate_scenario(dict(scenario, complete=True))))

    def test_bad_scenario_action_has_context(self):
        scenario = {
            "version": 1, "label": "Bad action",
            "blue": self.training["rosters"]["blue"], "red": self.training["rosters"]["red"],
            "pool": self.training["pool"], "strengths": self.training["strengths"],
            "games": [copy.deepcopy(g) for g in self.training["priorGames"]], "complete": False,
        }
        broken = copy.deepcopy(self.training["replayActions"] + self.training["holdoutActions"])
        broken[7]["role"] = "SUPPORT"
        scenario["games"].append({"actions": broken, "complete": False})
        errors = vd.validate_scenario(scenario)
        self.assertTrue(errors and errors[0].startswith("Game 5, action 8:"), errors)


class LegalityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.training = load(TRAINING_PATH)
        cls.pool = cls.training["pool"]
        cls.prior = cls.training["priorGames"]
        cls.replay = cls.training["replayActions"]

    def sim_after_prior_games(self) -> vd.DraftSim:
        sim = vd.DraftSim(self.pool)
        for gi, game in enumerate(self.prior):
            for action in game["actions"]:
                sim.apply(gi, action)
            sim.close(gi + 1)
        return sim

    def test_duplicate_pick_is_rejected(self):
        sim = self.sim_after_prior_games()
        for action in self.replay[:6]:
            sim.apply(4, action)
        # Red's first pick: Wukong is already taken? It picks Wukong now and then a second Wukong later fails.
        sim.apply(4, self.replay[6])       # Blue picks Darius
        sim.apply(4, self.replay[7])       # Red picks Wukong
        with self.assertRaises(vd.IllegalAction) as ctx:
            sim.apply(4, {"team": "red", "type": "pick", "champion": "wukong", "role": "TOP"})
        self.assertIn("already picked", str(ctx.exception))

    def test_pick_is_locked_across_games_but_ban_resets(self):
        sim = vd.DraftSim(self.pool)
        for action in self.prior[0]["actions"]:
            sim.apply(0, action)
        sim.close(1)
        # Advance through Game 2's first six bans to Blue's first pick turn.
        for action in self.prior[1]["actions"][:6]:
            sim.apply(1, action)
        # Karma was picked by Blue in Game 1; it stays locked in Game 2.
        with self.assertRaises(vd.IllegalAction) as ctx:
            sim.apply(1, {"team": "blue", "type": "pick", "champion": "karma", "role": "SUPPORT"})
        self.assertIn("Fearless locks it", str(ctx.exception))

        # Camille was banned in Game 1, where bans reset after the game. It is legal for a Game 2 ban.
        bans = vd.DraftSim(self.pool)
        for action in self.prior[0]["actions"]:
            bans.apply(0, action)
        bans.close(1)
        bans.apply(1, {"team": "blue", "type": "ban", "champion": "camille"})
        bans.apply(1, {"team": "red", "type": "ban", "champion": "fiora"})
        # The same champion cannot be banned twice inside Game 2.
        with self.assertRaises(vd.IllegalAction) as ctx:
            bans.apply(1, {"team": "blue", "type": "ban", "champion": "camille"})
        self.assertIn("already banned in this game", str(ctx.exception))

    def test_ban_then_pick_in_same_game_is_illegal(self):
        sim = self.sim_after_prior_games()
        sim.apply(4, self.replay[0])  # Blue bans Gnar
        # Advance to Red's first pick with legal actions, then try to pick Gnar.
        for action in self.replay[1:7]:
            sim.apply(4, action)
        # At action index 7 it is Red's pick. Gnar is banned this game.
        with self.assertRaises(vd.IllegalAction) as ctx:
            sim.apply(4, {"team": "red", "type": "pick", "champion": "gnar", "role": "JUNGLE"})
        self.assertIn("banned in this game", str(ctx.exception))

    def test_flex_champion_cannot_stretch_across_two_roles_in_one_game(self):
        actions = self.prior[0]["actions"]
        sim = vd.DraftSim(self.pool)
        for action in actions[:18]:
            sim.apply(0, action)
        # Blue has picked Zeri (BOT), Karma (SUPPORT), Lillia (JUNGLE), Azir (MID). It needs TOP.
        # Try a Bot-only champion in the Bot slot that is already planned.
        with self.assertRaises(vd.IllegalAction) as ctx:
            sim.apply(0, {"team": "blue", "type": "pick", "champion": "jinx", "role": "BOT"})
        self.assertIn("already planned BOT", str(ctx.exception))
        # A flex champion can still fill the open role.
        sim.apply(0, {"team": "blue", "type": "pick", "champion": "ksante", "role": "TOP"})
        self.assertEqual(len(sim.games[0]), 19)

    def test_role_eligibility(self):
        sim = vd.DraftSim(self.pool)
        for action in self.prior[0]["actions"][:6]:
            sim.apply(0, action)
        with self.assertRaises(vd.IllegalAction) as ctx:
            sim.apply(0, {"team": "blue", "type": "pick", "champion": "zeri", "role": "SUPPORT"})
        self.assertIn("cannot play SUPPORT", str(ctx.exception))

    def test_future_result_is_removed_from_suggestion_prefix(self):
        safe = vd.suggestion_prefix(self.training)
        for key in ("holdoutActions", "outcome", "winner", "result"):
            self.assertNotIn(key, safe)
        self.assertEqual(len(safe["replayActions"]), 14)
        # Mutating the held-out actions cannot change the suggestion input.
        changed = copy.deepcopy(self.training)
        changed["holdoutActions"][0]["champion"] = "camille"
        self.assertEqual(vd.suggestion_prefix(changed), safe)
        leaky = copy.deepcopy(self.training)
        leaky["outcome"] = "blue"
        self.assertTrue(any("not allowed in a training record" in e for e in vd.validate_training_record(leaky)))

    def test_malformed_json_file_reports_reason(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "broken.json"
            path.write_text("{not json", encoding="utf-8")
            ok, errors = vd.validate_file(path)
        self.assertFalse(ok)
        self.assertIn("Not valid JSON", errors[0])


if __name__ == "__main__":
    unittest.main(verbosity=2)
