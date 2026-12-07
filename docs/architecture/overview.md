# Imagine Engine architecture · 想象引擎架构

The React app and Express API share an origin. The server listens on IPv4 loopback and uses Socket.IO to notify authenticated clients about queue and gallery changes. An optional reverse proxy forwards the configured HTTPS origin to that listener. The server checks Host, validates the exact Origin for mutating API requests, and requires a session. Administration is initialized from loopback using a one-time local key. Passwords are hashed with scrypt and session cookies are HttpOnly and SameSite Strict.

SQLite stores settings, queue state, gallery references and session hashes. Workers assign a stable ComfyUI prompt ID and persist the chosen checkpoint with each job. Queue submission checks the live checkpoint inventory, LoRA verification and node parameters. Recovery reconciles the persisted ID with ComfyUI queue or job history. The gallery reads permitted PNG outputs through the authenticated API. A database backup contains references and metadata rather than the image files.

React 界面与 Express API 同源。服务仅监听 IPv4 回环，并通过 Socket.IO 向已登录客户端通知队列和图库变化。可选的 HTTPS 代理须匹配精确来源。写操作检查 Host、Origin 和会话。管理员通过本机一次性密钥初始化。

SQLite 保存设置、队列状态、图库引用和会话哈希。队列为每项任务保存 ComfyUI 提示词 ID 与 checkpoint，并在提交前校验模型与节点。重启后通过 ComfyUI 队列和历史恢复任务状态。图库的 PNG 原图由授权接口读取，数据库备份只包含引用和元数据。
