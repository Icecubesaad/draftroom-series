#!/usr/bin/env python3
"""Validate Draftroom coaching data without running any browser or JavaScript.

Checks:
  * Draftroom pool files (schema draftroom.pool.v1)
  * Draftroom training records (schema draftroom.training-record.v1)
  * Draftroom scenario imports/exports (version 1, same shape as engine.js)

Exit status is 0 only when every file is legal. Standard library only.
"""
from __future__ import annotations

import argparse
import copy
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

ROLES = ("TOP", "JUNGLE", "MID", "BOT", "SUPPORT")
MAX_GAMES = 5
TURN_ORDER: List[Tuple[str, str]] = [
    ("blue", "ban"), ("red", "ban"), ("blue", "ban"), ("red", "ban"), ("blue", "ban"), ("red", "ban"),
    ("blue", "pick"), ("red", "pick"), ("red", "pick"), ("blue", "pick"), ("blue", "pick"), ("red", "pick"),
    ("red", "ban"), ("blue", "ban"), ("red", "ban"), ("blue", "ban"),
    ("red", "pick"), ("blue", "pick"), ("blue", "pick"), ("red", "pick"),
]
ID_RE = re.compile(r"^[a-z0-9-]+$")


class IllegalAction(ValueError):
    """Raised when an action breaks the Fearless draft rules."""


class DraftSim:
    """Rule simulator mirroring the legality rules in engine.js. No scoring."""

    def __init__(self, pool: List[Dict[str, Any]]) -> None:
        self.pool = {c["id"]: c for c in pool}
        self.games: List[List[Dict[str, Any]]] = [[]]
        self.complete = False

    @property
    def game_index(self) -> int:
        return len(self.games) - 1

    def picked_ids(self) -> Set[str]:
        return {a["champion"] for g in self.games for a in g if a["type"] == "pick"}

    def current_bans(self) -> Set[str]:
        return {a["champion"] for a in self.games[self.game_index] if a["type"] == "ban"}

    def current_filled(self, team: str) -> Dict[str, str]:
        out: Dict[str, str] = {}
        for a in self.games[self.game_index]:
            if a["type"] == "pick" and a["team"] == team:
                out[a["role"]] = a["champion"]
        return out

    def apply(self, game_index_zero_based: int, action: Any) -> None:
        """Apply one action to the named game. Raises IllegalAction with context."""
        if self.complete:
            raise IllegalAction("the series is already complete")
        if game_index_zero_based != self.game_index:
            raise IllegalAction("this game is not the open game")
        acts = self.games[self.game_index]
        if len(acts) >= len(TURN_ORDER):
            raise IllegalAction("all 20 actions are already in; close the game first")
        if not isinstance(action, dict):
            raise IllegalAction("action must be an object with team, type, champion and role for picks")
        team = action.get("team")
        kind = action.get("type")
        champ_id = action.get("champion")
        if kind not in ("ban", "pick"):
            raise IllegalAction("type must be ban or pick")
        turn_team, turn_kind = TURN_ORDER[len(acts)]
        if team not in ("blue", "red"):
            raise IllegalAction("team must be blue or red")
        if team != turn_team or kind != turn_kind:
            raise IllegalAction(f"{turn_team} must {turn_kind} now, not {team} {kind}")
        if not isinstance(champ_id, str) or champ_id not in self.pool:
            raise IllegalAction(f"champion is not in the pool: {champ_id!r}")
        champ = self.pool[champ_id]
        bans = self.current_bans()
        picked = self.picked_ids()

        if kind == "ban":
            if champ_id in bans:
                raise IllegalAction(f"{champ['name']} is already banned in this game; bans reset after the game")
            if champ_id in picked:
                raise IllegalAction(f"{champ['name']} was already picked in this series and is locked, so it cannot be banned")
            acts.append({"team": team, "type": "ban", "champion": champ_id})
            return

        if champ_id in bans:
            raise IllegalAction(f"{champ['name']} is banned in this game")
        if champ_id in picked:
            raise IllegalAction(f"{champ['name']} was already picked in this series; Fearless locks it for both teams")
        role = action.get("role")
        if role not in ROLES:
            raise IllegalAction("a pick needs one role: Top, Jungle, Mid, Bot or Support")
        if role not in champ["roles"]:
            raise IllegalAction(f"{champ['name']} cannot play {role}; eligible roles are {', '.join(champ['roles'])}")
        filled = self.current_filled(team)
        if role in filled:
            raise IllegalAction(f"{team} already planned {role} in this game with {self.pool[filled[role]]['name']}")
        acts.append({"team": team, "type": "pick", "champion": champ_id, "role": role})

    def close(self, game_number: int) -> None:
        if len(self.games[self.game_index]) != len(TURN_ORDER):
            raise IllegalAction(f"Game {game_number} has {len(self.games[self.game_index])} of 20 actions and cannot close")
        if self.game_index == MAX_GAMES - 1:
            self.complete = True
        else:
            self.games.append([])


def _is_whole_number_in_range(value: Any, low: int, high: int) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and low <= value <= high


def validate_pool(pool: Any) -> List[str]:
    errors: List[str] = []
    if not isinstance(pool, list):
        return ["pool must be an array of champions"]
    if len(pool) < 40:
        errors.append(f"pool needs at least 40 champions; found {len(pool)}")
    seen_ids: Set[str] = set()
    for i, c in enumerate(pool):
        label = f"pool row {i + 1}"
        if not isinstance(c, dict):
            errors.append(f"{label}: must be an object with id, name and roles")
            continue
        cid = c.get("id")
        if not isinstance(cid, str) or not ID_RE.match(cid):
            errors.append(f"{label}: id must use lowercase letters, digits and hyphens")
        elif cid in seen_ids:
            errors.append(f"{label}: duplicate champion id {cid!r}")
        else:
            seen_ids.add(cid)
        name = c.get("name")
        if not isinstance(name, str) or not name.strip():
            errors.append(f"{label}: champion name is missing")
        roles = c.get("roles")
        if not isinstance(roles, list) or not roles:
            errors.append(f"{label}: at least one role is required")
        else:
            role_seen: Set[str] = set()
            for role in roles:
                if role not in ROLES:
                    errors.append(f"{label}: {role!r} is not a role; use Top, Jungle, Mid, Bot or Support")
                elif role in role_seen:
                    errors.append(f"{label}: role {role!r} is listed twice")
                role_seen.add(role)
    return errors


def validate_strengths(strengths: Any, pool: List[Dict[str, Any]]) -> List[str]:
    errors: List[str] = []
    if not isinstance(strengths, dict):
        return ["strengths must contain blue and red objects"]
    ids = [c["id"] for c in pool if isinstance(c, dict) and isinstance(c.get("id"), str)]
    for team in ("blue", "red"):
        table = strengths.get(team)
        if not isinstance(table, dict):
            errors.append(f"strengths.{team} is missing")
            continue
        for cid in ids:
            value = table.get(cid)
            if not _is_whole_number_in_range(value, 1, 5):
                errors.append(f"strengths.{team}.{cid} must be a whole number from 1 to 5; found {value!r}")
    return errors


def validate_provenance(value: Any, *, where: str = "provenance") -> List[str]:
    """Authorized match records need explicit provenance; synthetic ones are labelled."""
    if isinstance(value, str):
        if value == "synthetic":
            return []
        return [f"{where}: use {{'kind': 'synthetic', ...}} or {{'kind': 'authorized-match', 'consent': true, ...}}"]
    if not isinstance(value, dict):
        return [f"{where} is missing"]
    kind = value.get("kind")
    if kind == "synthetic":
        return []
    if kind == "authorized-match":
        errors: List[str] = []
        if value.get("consent") is not True:
            errors.append(f"{where}: an authorized-match record needs consent: true")
        if not isinstance(value.get("source"), str) or not value["source"].strip():
            errors.append(f"{where}: an authorized-match record needs a source or permission reference")
        return errors
    return [f"{where}.kind must be 'synthetic' or 'authorized-match'"]


def _rosters(rosters: Any) -> List[str]:
    errors: List[str] = []
    if not isinstance(rosters, dict):
        return ["rosters must contain blue and red team names"]
    for team in ("blue", "red"):
        entry = rosters.get(team)
        if not isinstance(entry, dict) or not isinstance(entry.get("name"), str) or not entry["name"].strip():
            errors.append(f"rosters.{team}.name is missing")
    return errors


def validate_pool_document(doc: Any) -> List[str]:
    if not isinstance(doc, dict):
        return ["pool document must be a JSON object"]
    errors: List[str] = []
    if doc.get("schema") != "draftroom.pool.v1":
        errors.append("schema must be 'draftroom.pool.v1'")
    errors.extend(validate_provenance(doc.get("provenance")))
    errors.extend(validate_pool(doc.get("champions")))
    return errors


def validate_training_record(doc: Any) -> List[str]:
    if not isinstance(doc, dict):
        return ["training record must be a JSON object"]
    errors: List[str] = []
    if doc.get("schema") != "draftroom.training-record.v1":
        errors.append("schema must be 'draftroom.training-record.v1'")
    if not isinstance(doc.get("label"), str) or not doc["label"].strip():
        errors.append("label is missing")
    for result_key in ("outcome", "winner", "result"):
        if result_key in doc:
            errors.append(f"{result_key} is not allowed in a training record; keep results outside suggestion inputs")
    errors.extend(validate_provenance(doc.get("provenance")))
    errors.extend(_rosters(doc.get("rosters")))
    pool = doc.get("pool")
    pool_errors = validate_pool(pool)
    errors.extend(pool_errors)
    if pool_errors:
        return errors
    errors.extend(validate_strengths(doc.get("strengths"), pool))
    if errors:
        return errors
    sim = DraftSim(pool)
    prior = doc.get("priorGames")
    if not isinstance(prior, list) or len(prior) > MAX_GAMES - 1:
        errors.append("priorGames must be an array of between 0 and 4 closed games")
        return errors
    for gi, game in enumerate(prior):
        label = f"prior game {gi + 1}"
        if not isinstance(game, dict) or not isinstance(game.get("actions"), list):
            errors.append(f"{label}: must be an object with an actions array")
            return errors
        if game.get("complete") is not True:
            errors.append(f"{label}: prior games must be marked complete")
            return errors
        if len(game["actions"]) != len(TURN_ORDER):
            errors.append(f"{label}: has {len(game['actions'])} of 20 actions and cannot close")
            return errors
        for ai, action in enumerate(game["actions"]):
            try:
                sim.apply(gi, action)
            except IllegalAction as exc:
                errors.append(f"{label}, action {ai + 1}: {exc}")
                return errors
        try:
            sim.close(gi + 1)
        except IllegalAction as exc:
            errors.append(f"{label}: {exc}")
            return errors

    game_five = sim.game_index
    for key, required in (("replayActions", True), ("holdoutActions", False)):
        actions = doc.get(key)
        if actions is None and not required:
            actions = []
        if not isinstance(actions, list):
            errors.append(f"{key} must be an array of actions")
            continue
        for ai, action in enumerate(actions):
            try:
                sim.apply(game_five, action)
            except IllegalAction as exc:
                errors.append(f"Game 5, {key} action {ai + 1}: {exc}")
                return errors
    if len(sim.games[game_five]) > len(TURN_ORDER):
        errors.append("Game 5 has more than 20 actions")
    return errors


def validate_scenario(doc: Any) -> List[str]:
    """Validate a browser scenario export/import. Mirrors engine.validateAndRebuild."""
    if not isinstance(doc, dict):
        return ["The scenario must be a JSON object."]
    errors: List[str] = []
    if doc.get("version") != 1:
        errors.append("Scenario version must be 1.")
    if doc.get("label") is not None and not isinstance(doc.get("label"), str):
        errors.append("Scenario label must be text.")
    for team in ("blue", "red"):
        entry = doc.get(team)
        if not isinstance(entry, dict) or not isinstance(entry.get("name"), str) or not entry["name"].strip():
            errors.append(f"{team} team name is missing.")
    pool = doc.get("pool")
    pool_errors = validate_pool(pool)
    errors.extend(pool_errors)
    if isinstance(pool, list):
        errors.extend(validate_strengths(doc.get("strengths"), pool))
    games = doc.get("games")
    if not isinstance(games, list) or not (1 <= len(games) <= MAX_GAMES):
        errors.append("games must contain between 1 and 5 games.")
        return errors
    for i, game in enumerate(games):
        if not isinstance(game, dict) or not isinstance(game.get("actions"), list):
            errors.append(f"Game {i + 1} has no actions array.")
            return errors
        if i < len(games) - 1 and game.get("complete") is not True:
            errors.append(f"Game {i + 1} is not marked complete, but later games exist.")
    if not isinstance(doc.get("complete"), bool):
        errors.append("complete must be true or false.")
        return errors
    if errors:
        return errors

    sim = DraftSim(pool)
    for gi, game in enumerate(games):
        acts = game["actions"]
        if len(acts) > len(TURN_ORDER):
            errors.append(f"Game {gi + 1} has {len(acts)} actions. A game has exactly 20.")
            return errors
        for ai, action in enumerate(acts):
            try:
                sim.apply(gi, action)
            except IllegalAction as exc:
                errors.append(f"Game {gi + 1}, action {ai + 1}: {exc}")
                return errors
        last = gi == len(games) - 1
        if not last:
            try:
                sim.close(gi + 1)
            except IllegalAction as exc:
                errors.append(f"Game {gi + 1}: {exc}")
                return errors
        elif game.get("complete") is True:
            if doc["complete"] is not True:
                errors.append(f"Game {gi + 1} is marked complete but the series is not. Mark the series complete or clear the game flag.")
                return errors
            try:
                sim.close(gi + 1)
            except IllegalAction as exc:
                errors.append(f"Game {gi + 1}: {exc}")
                return errors
        elif doc["complete"] is True:
            errors.append(f"The series is marked complete but Game {gi + 1} is still open.")
            return errors
    if doc["complete"] is True and not sim.complete:
        errors.append("The series can only be complete after five closed games.")
    return errors


def suggestion_prefix(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Return the part of a training record that a recommendation may read.

    holdoutActions, outcome, winner and result are deliberately removed. The
    browser engine ranks a turn only from its current state; this helper makes
    the same boundary explicit for Python-side dataset checks.
    """
    safe = copy.deepcopy(doc)
    for key in ("holdoutActions", "outcome", "winner", "result"):
        safe.pop(key, None)
    safe["suggestionInput"] = "priorGames plus replayActions only"
    return safe


def validate_document(doc: Any) -> List[str]:
    if not isinstance(doc, dict):
        return ["The file must contain a JSON object."]
    schema = doc.get("schema")
    if schema == "draftroom.pool.v1":
        return validate_pool_document(doc)
    if schema == "draftroom.training-record.v1":
        return validate_training_record(doc)
    if "version" in doc and "games" in doc:
        return validate_scenario(doc)
    return ["Unrecognised document. Expected draftroom.pool.v1, draftroom.training-record.v1, or a scenario with version and games."]


def validate_file(path: Path) -> Tuple[bool, List[str]]:
    try:
        raw = path.read_text(encoding="utf-8")
    except UnicodeDecodeError as exc:
        return False, [f"Expected UTF-8 JSON. Invalid bytes at offset {exc.start}."]
    except OSError as exc:
        return False, [f"Could not read file: {exc}"]
    try:
        doc = json.loads(raw)
    except json.JSONDecodeError as exc:
        return False, [f"Not valid JSON: {exc}"]
    errors = validate_document(doc)
    return not errors, errors


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Validate Draftroom pool, training and scenario JSON files.")
    parser.add_argument("files", nargs="+", help="JSON files to validate")
    args = parser.parse_args(argv)
    overall = 0
    for name in args.files:
        ok, errors = validate_file(Path(name))
        if ok:
            print(f"OK {name}")
        else:
            overall = 1
            print(f"FAIL {name}")
            for error in errors:
                print(f"  - {error}")
    return overall


if __name__ == "__main__":
    sys.exit(main())
