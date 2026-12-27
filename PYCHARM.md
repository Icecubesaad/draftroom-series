# Testing draft imports in PyCharm

This project uses the Python test runner bundled with PyCharm Community 2024.3.5. I used its _jb_unittest_runner.py to exercise the validator while adding a regression check for malformed UTF-8. An invalid record now reports the byte offset so the rest of a batch can be checked.

Open this directory with a Python 3.11+ interpreter, run the shared Validate draft records configuration, and run tests/test_validator.py as a unittest suite. No external dependencies are required. The separate JavaScript engine suite runs with node tests/engine.test.cjs.

The following test names were extracted from the actual PyCharm runner output. All 15 passed. No IDE inspection result is claimed.

- test_bad_encoding_reports_offset_instead_of_crashing_the_batch
- test_ban_then_pick_in_same_game_is_illegal
- test_duplicate_pick_is_rejected
- test_flex_champion_cannot_stretch_across_two_roles_in_one_game
- test_future_result_is_removed_from_suggestion_prefix
- test_malformed_json_file_reports_reason
- test_pick_is_locked_across_games_but_ban_resets
- test_role_eligibility
- test_authorized_match_needs_consent_and_source
- test_bad_scenario_action_has_context
- test_invalid_pool_imports
- test_sample_pool_is_valid
- test_scenario_round_trip_and_game_five_holdout
- test_strength_must_be_whole_number_between_one_and_five
- test_training_example_is_valid