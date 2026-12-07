# Changelog

## 0.1.1 public snapshot updates

- Use standard ComfyUI SaveImage by default and validate the active image output against the live schema.
- Select a compatible checkpoint with IMAGINE_CHECKPOINT or the API graph. New installations start without a LoRA preset.
- Accept localhost for the ComfyUI URL and support exact HTTPS origins for trusted reverse proxies.
- Add bilingual first-run instructions, model provenance, fixture coverage and release verification notes.

## 0.1.1 — Liquid Crystal & LoRA Studio

- 浅色设计系统、底部玻璃胶囊导航、桌面／平板／手机布局和减少动画。
- 更新创作、队列和图库。设置中心整合原有页面与旧链接。
- 创作中心常驻图片数量与运行进度。保留原路由、单用户认证、Socket.IO 和 SQLite。
- 新增 LoRA Library 文件指纹与兼容性筛选。默认 FluffyStyleXL，支持 Basic 单选、Advanced 三槽及独立 Model / CLIP 权重。
- 按实际选择串联 MODEL 和 CLIP，保留 KSampler、VAE、保存节点和原始工作流。提供独立 Studio 画布。
- 模型下载管理显示批准和下载状态，验证 safetensors 的文件大小和 SHA256，安装后刷新 ComfyUI 注册列表。
- 健康与系统接口报告 0.1.1。RTX 5060 Ti 通过无 LoRA、三个单选、双槽和三槽的固定参数实际出图。

## 0.1.0

- 新增本机单用户 Imagine 工作区与独立 ComfyUI 官方 API 工作流。
- 新增提示词库、LoRA 独立权重、生成参数预设、顺序队列和图库。
- 新增实时进度、定向取消、异常任务恢复、原图回传和参数复用。
- 新增 SQLite 备份、配置恢复、系统监控、诊断、PWA 和 Windows 启停脚本。
- 提供私人 Tailscale Serve 接入说明。实际 GPU 和跨设备验收待完成。
