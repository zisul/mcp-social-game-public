"""Trusted GitHub adapter; actions are scoped to the public playtest repository."""
import base64
import json
import os
import re
import time
import urllib.error
import urllib.request

from game import apply, command_from_event

REPO_ID = "1502956646"
STATE_PATH = f"/repositories/{REPO_ID}/contents/data/players.json"
COMMENT_PATH = f"/repositories/{REPO_ID}/issues/1/comments"


def api(path, method="GET", payload=None):
    req = urllib.request.Request(
        "https://api.github.com" + path,
        headers={"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
                 "Accept": "application/vnd.github+json",
                 "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ZISUL-playtest"},
        method=method,
        data=None if payload is None else json.dumps(payload).encode(),
    )
    with urllib.request.urlopen(req, timeout=20) as response:
        return json.load(response)


def handle(command, request=api, sleep=time.sleep):
    # A conditional contents write makes profile and receipt one commit.
    for attempt in range(6):
        file = request(STATE_PATH + "?ref=main")
        state = json.loads(base64.b64decode(file["content"]))
        if state["schema"] != 1:
            raise RuntimeError("Unexpected state schema")
        reply, changed = apply(state, command)
        if not changed:
            return reply
        content = json.dumps(state, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
        try:
            request(STATE_PATH, "PUT", {
                "message": "game: apply public command " + command[0],
                "sha": file["sha"], "branch": "main",
                "content": base64.b64encode(content.encode()).decode(),
            })
            return reply
        except urllib.error.HTTPError as exc:
            if exc.code != 409 or attempt == 5:
                raise
            sleep(0.2 * (attempt + 1))
    raise RuntimeError("Public state busy")


def main():
    repo = os.environ.get("GITHUB_REPOSITORY", "").lower()
    if os.environ.get("GITHUB_REPOSITORY_ID") != REPO_ID or not re.fullmatch(r"zisul/[a-z0-9_.-]+", repo):
        raise RuntimeError("This game adapter is scoped to its own repository")
    with open(os.environ["GITHUB_EVENT_PATH"], encoding="utf-8") as stream:
        command = command_from_event(json.load(stream))
    if command is None:
        return
    reply = handle(command)
    if reply is not None:
        request = f"https://github.com/{repo}/issues/1#issuecomment-{command[0]}"
        profiles = f"https://github.com/{repo}/blob/main/data/players.json"
        api(COMMENT_PATH, "POST", {"body": f"[指令]({request})：{reply}\n\n[公开档案]({profiles})"})


if __name__ == "__main__":
    main()

