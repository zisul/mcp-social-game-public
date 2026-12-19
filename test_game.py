import base64
import json
import unittest
from urllib.error import HTTPError

from game import apply, command_from_event, empty_state
from runner import handle, STATE_PATH


class Playtest(unittest.TestCase):
    def setUp(self):
        self.state = empty_state()

    def move(self, event, who, at, verb, target=None):
        return apply(self.state, (str(event), str(who), ("Alice", "Bob")[who - 1], at, verb, target))

    def test_two_player_flow_and_replay(self):
        self.assertTrue(self.move(1, 1, 100, "join")[1])
        self.assertFalse(self.move(2, 1, 105, "join")[1])
        self.assertTrue(self.move(3, 2, 110, "join")[1])
        self.assertTrue(self.move(4, 1, 111, "start")[1])
        self.assertFalse(self.move(5, 1, 112, "assist", "Alice")[1])
        self.assertTrue(self.move(6, 2, 130, "assist", "alice")[1])
        self.assertFalse(self.move(7, 2, 140, "assist", "Alice")[1])
        self.assertFalse(self.move(8, 1, 169, "claim")[1])
        self.assertTrue(self.move(9, 1, 171, "claim")[1])
        self.assertEqual(self.state["players"]["1"]["points"], 2)
        self.assertEqual(self.state["players"]["1"]["last_result"]["helper"], "Bob")
        self.assertEqual(self.state["players"]["2"]["points"], 0)
        self.assertEqual(self.move(9, 1, 171, "claim"), (None, False))
        self.assertFalse(self.move(10, 1, 175, "claim")[1])
        self.assertEqual(self.move(4, 1, 111, "start"), (None, False))

    def test_stable_id_after_rename(self):
        self.move(1, 1, 100, "join")
        self.state["players"]["1"]["points"] = 3
        apply(self.state, ("2", "1", "NewName", 110, "join", None))
        self.assertEqual(len(self.state["players"]), 1)
        self.assertEqual(self.state["players"]["1"]["points"], 3)
        self.assertEqual(self.state["players"]["1"]["github"], "NewName")

    def test_read_does_not_register_or_settle(self):
        self.assertFalse(self.move(1, 1, 100, "status")[1])
        self.assertFalse(self.state["players"])
        self.move(2, 1, 101, "join")
        self.move(3, 1, 105, "start")
        self.assertFalse(self.move(4, 1, 200, "status")[1])
        self.assertEqual(self.state["players"]["1"]["points"], 0)
        self.assertTrue(self.move(5, 1, 200, "claim")[1])
        self.assertEqual(self.state["players"]["1"]["points"], 1)

    def test_command_trust_boundary(self):
        comment = {"body": "/zisul join", "id": 77, "created_at": "2026-12-19T07:00:00Z",
                   "user": {"id": 42, "type": "User", "login": "Alice"}}
        event = {"action": "created", "issue": {"number": 1}, "comment": comment}
        self.assertEqual(command_from_event(event)[:3], ("77", "42", "Alice"))
        for bad in ({"action": "edited"}, {"issue": {"number": 2}},
                    {"issue": {"number": 1, "pull_request": {}}}):
            self.assertIsNone(command_from_event({**event, **bad}))
        comment["body"] = "/zisul join extra"
        self.assertIsNone(command_from_event(event))
        comment["body"] = "/zisul join"
        comment["user"]["type"] = "Bot"
        self.assertIsNone(command_from_event(event))

    def test_storage_conflict_does_not_drop_another_player(self):
        writes = []
        state = empty_state()

        def request(path, method="GET", payload=None):
            nonlocal state
            if method == "GET":
                self.assertEqual(path, STATE_PATH + "?ref=main")
                return {"sha": str(len(writes)),
                        "content": base64.b64encode(json.dumps(state).encode()).decode()}
            writes.append(payload)
            if len(writes) == 1:
                apply(state, ("99", "2", "Bob", 100, "join", None))
                raise HTTPError(path, 409, "conflict", {}, None)
            self.assertEqual(payload["sha"], "1")
            state = json.loads(base64.b64decode(payload["content"]))

        handle(("10", "1", "Alice", 100, "join", None), request, lambda _: None)
        self.assertEqual(set(state["players"]), {"1", "2"})
        self.assertIsNone(handle(("10", "1", "Alice", 100, "join", None), request))
        self.assertEqual(len(writes), 2)


if __name__ == "__main__":
    unittest.main()

