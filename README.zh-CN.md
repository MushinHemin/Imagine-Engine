# 想象引擎 0.1.1

[English](README.md) · [更新日志](CHANGELOG.md) · [架构](docs/architecture/overview.md) · [快照清单](SNAPSHOT.md)

想象引擎为已有的 ComfyUI 提供本地网页界面，包含生成队列、图库与收藏、LoRA 检查和 Liquid Glass 界面。

## 首次设置

1. 安装包含 npm 的 Node.js 24.12 或更新版本。在同一台机器上启动自己的 ComfyUI，并绑定到 IPv4 回环。先确认 ComfyUI 有与示例工作流兼容的 checkpoint。
2. 将 config/.env.example 复制为项目根目录的 .env。IMAGINE_COMFY_URL 默认可使用 http://localhost:8188，服务会将 localhost 归一为 IPv4 回环。如果 ComfyUI 使用其他端口，请按实际情况修改。
3. 在 .env 中将 IMAGINE_CHECKPOINT 设置为 ComfyUI 模型清单中精确的 checkpoint 文件名，保留大小写和子目录。如清单显示 studio/my-model.safetensors，就填该值。未设置变量时使用 workflows/initial-light.api.json 中节点 1 的文件名。生成前请替换示例占位名。
4. 从项目根目录依次运行 npm ci、npm run build、npm start。使用默认端口时打开 http://localhost:3789。
5. 在运行想象引擎的机器上，从 IMAGINE_DATA_DIR（默认 storage）中打开 setup-key.txt。将一次性初始化密钥填入本机设置页，设置 12 至 128 个字符的管理员密码。初始化成功后密钥失效，之后使用管理员密码登录。请妥善保管密钥、数据目录和备份。
6. 首次生成建议将 LoRA 设为 None，先在系统页确认 ComfyUI 在线，再用支持的采样设置提交小任务。

## 模型与工作流

随包提供的 API 工作流使用 CheckpointLoaderSimple、CLIP 文本编码、KSampler、VAE 解码和标准 SaveImage PNG 输出。提交时由应用填入提示词及生成参数。最多可串联三个已验证的 LoRA 预设。既有 SaveImageAdvanced 模板需要 ComfyUI 注册相应节点，并使用有效的 PNG 设置。

IMAGINE_LORA_DIRS 接受 LoRA 目录的绝对路径，Windows 用分号分隔，Unix 用冒号分隔。模型库可检查发现的文件并跟踪批准的下载。生成只接受固定预设 ID，且文件必须在 ComfyUI 中注册并通过预设元数据校验。新发现或下载的 LoRA 目前无法自动加入可生成预设。使用自选 checkpoint 时，请自行验证模型家族和工作流的兼容性。请参阅[第三方模型](docs/models.md)。

## HTTPS 访问

请先在本机完成管理员初始化。使用本机 HTTPS 反向代理（包括指向回环服务的 Cloudflare Tunnel）时，将 IMAGINE_PUBLIC_ORIGIN 设为浏览器访问的精确来源，例如 https://imagine.example.invalid。多个来源用逗号分隔。填写 HTTPS 和域名，非默认端口需一并填写。省略路径、末尾斜线和凭据，禁止通配符。代理须保留公开 Host、将 X-Forwarded-Proto 覆盖为 https，并转发 WebSocket。上游继续监听回环地址。配置来源后仍需登录，修改数据的 API 请求也仍需匹配精确 Origin。

## 验证

可运行 npm run typecheck、npm test 和 npm run test:e2e。Playwright 默认使用已安装的 Microsoft Edge、mock ComfyUI 和隔离数据。此次发布核验见[快照清单](SNAPSHOT.md)。
