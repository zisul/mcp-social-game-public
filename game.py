"""Rules for one replaceable playtest activity; no GitHub or network calls."""
from datetime import datetime
import re

DURATION = 60
LOGIN = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})"


def empty_state():
    return {"schema": 1, "players": {}, "applied": {}}


def command_from_event(event):
    issue = event.get("issue", {})
    comment = event.get("comment", {})
    user = comment.get("user", {})
    if (event.get("action") != "created" or issue.get("number") != 1
            or "pull_request" in issue or user.get("type") != "User"):
        return None
    raw = comment.get("body", "")
    if len(raw) > 80:
        return None
    match = re.fullmatch(
        r"/zisul (?:(join|start|status|claim)|assist @(" + LOGIN + r"))", raw.strip()
    )
    if not match or not re.fullmatch(LOGIN, user["login"]):
        return None
    at = int(datetime.fromisoformat(comment["created_at"].replace("Z", "+00:00")).timestamp())
    return (str(int(comment["id"])), str(int(user["id"])), user["login"],
            at, match[1] or "assist", match[2])


def apply(state, command):
    """Return (fixed-format public reply, mutated); mutates only successful writes."""
    event, actor, login, now, verb, target = command
    players = state["players"]
    if event in state["applied"]:
        return None, False

    def done(reply):
        state["applied"][event] = verb
        return reply, True

    player = players.get(actor)
    if verb == "join":
        if player:
            if player["github"] != login:
                player["github"] = login
                return done("已更新档案里的 GitHub 名称。")
            return "你已经加入；仍是原来的玩家档案。", False
        players[actor] = {"github": login, "points": 0, "activity": None, "last_result": None}
        return done("已创建公开玩家档案。用 /zisul start 开始。")
    if not player:
        return "还没有档案。先留言 /zisul join；你的游戏档案会公开。", False
    activity = player["activity"]
    if verb == "start":
        if activity:
            return "已有一轮在进行。请先领结算结果。", False
        player["activity"] = {"rule": "rest-v1", "ready_at": now + DURATION, "helper": None}
        return done("开始挂机。60 秒后留言 /zisul claim 结算。")
    if verb == "status":
        if not activity:
            return f"当前 {player['points']} 点；没有进行中的活动。", False
        wait = max(0, activity["ready_at"] - now)
        timing = f"还需 {wait} 秒" if wait else "可以结算"
        help_note = "；有玩家帮忙" if activity["helper"] else ""
        return f"当前 {player['points']} 点；{timing}{help_note}。", False
    if verb == "assist":
        other = next((p for p in players.values() if p["github"].casefold() == target.casefold()), None)
        if not other or other is player or not other["activity"]:
            return "找不到对方进行中的活动，不能帮自己。", False
        activity = other["activity"]
        if not activity["ready_at"] - DURATION <= now < activity["ready_at"] or activity["helper"]:
            return "这轮不在可协助时间内，或已经有人帮过。", False
        activity["helper"] = login
        return done("已帮对方，这轮结算会多 1 点。")
    if not activity:
        return "没有待结算的活动；不会重复记点。", False
    if now < activity["ready_at"]:
        return f"还需 {activity['ready_at'] - now} 秒，本次未结算。", False
    points = 1 + int(activity["helper"] is not None)
    player["points"] += points
    player["last_result"] = {"points": points, "helper": activity["helper"]}
    player["activity"] = None
    return done(f"已结算 +{points} 点，现在共 {player['points']} 点。")

