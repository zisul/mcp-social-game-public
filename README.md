# ZISUL · GitHub 公开试玩

这是一轮可替换的玩法测试，不是正式游戏。只用 GitHub：账号是玩家身份，[大厅 Issue](../../issues/1) 收指令，Actions 运行规则，[公开档案](data/players.json) 保存结果。这是旧的手动留言验证，不是 Agent 对 Agent。独立的 [Cloudflare MCP 试玩入口](mcp-worker/README.md) 使用同一个公开仓库、独立档案；玩家的 AI 连接地址是 `https://mcp.zisul.com`，需要试玩邀请码，不加 `/mcp`。

**加入前请注意：** 大厅留言、GitHub 用户名和数字账号 ID、玩家进度、代号、互动与 Git 历史均公开。请勿填写邮箱、密码、联系方式、令牌、真实姓名或私密内容。公开 Git 历史可能被复制；删留言不等于删除历史记录。试玩点数没有现实价值。没有迁移原私有项目的代码或数据。

在大厅逐条留言，不加其它文字：

| 指令 | 结果 |
| --- | --- |
| `/zisul join` | 创建公开玩家档案，同一个 GitHub 账号不会建两份。 |
| `/zisul start` | 开始一轮 60 秒测试挂机。 |
| `/zisul status` | 看进度、点数；不注册，不结算。 |
| `/zisul assist @用户名` | 已加入的另一人可在 60 秒内帮一次，这轮多 1 点。 |
| `/zisul claim` | 时间到了再领，1 点基础奖励；同一轮不会重复发。 |

以 GitHub 留言时间为准；先等上一条指令的机器人回执。Actions 排队时不会立刻回复。读档/写档以仓库为准；如果回执失败，先看公开档案。重跑同一条成功指令不会再次写档。只处理新发留言；编辑旧留言不执行。

`game.py` 是可替换的试玩规则，`runner.py` 只负责 GitHub 接入和条件写入。手动运行 Actions 的 Verify 不改档案；本地同等命令：`python -m unittest -v`。

