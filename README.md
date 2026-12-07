# Imagine Engine 0.1.1

[简体中文](README.zh-CN.md) · [Changelog](CHANGELOG.md) · [Architecture](docs/architecture/overview.md) · [Snapshot](SNAPSHOT.md)

Imagine Engine is a local web interface for an existing ComfyUI installation. It provides a generation queue, gallery and collections, LoRA inspection, and a Liquid Glass interface.

## First run

1. Install Node.js 24.12 or later with npm. Start your own ComfyUI on the same machine, listening on IPv4 loopback. Check that its model list contains a checkpoint compatible with the example graph.
2. Copy config/.env.example to .env at the project root. The default IMAGINE_COMFY_URL is http://localhost:8188. The server resolves the literal localhost to IPv4 loopback. Adjust the port if needed.
3. In .env, set IMAGINE_CHECKPOINT to the exact checkpoint name returned by ComfyUI, preserving case and any subfolder. For example, if the list contains studio/my-model.safetensors, use that value. Node 1 of workflows/initial-light.api.json supplies the fallback when the variable is unset. Replace the example filename before generating.
4. From the project root run npm ci, npm run build and npm start. Open http://localhost:3789 unless you changed IMAGINE_PORT.
5. On the machine running Imagine, open setup-key.txt inside IMAGINE_DATA_DIR (storage by default). Enter the one-time setup key in the local setup page, then set an administrator password of 12 to 128 characters. A successful setup invalidates the key. Sign in with the password on later visits. Keep the setup key, data directory and backups private.
6. Start with LoRA set to None. Confirm that ComfyUI is online in the system view, then try a small job using supported sampler settings.

## Models and workflows

The included ComfyUI API graph uses CheckpointLoaderSimple, CLIP text encoding, KSampler, VAE decoding and the standard SaveImage PNG output. The application fills prompts and parameters at submission time. An optional three-slot LoRA chain uses only known compatible presets. Existing API templates that use SaveImageAdvanced must provide a registered PNG output and valid PNG settings.

IMAGINE_LORA_DIRS accepts absolute model directories, separated by semicolons on Windows and colons on Unix. The Library can inspect discovered LoRAs and track allowlisted downloads. Generation accepts only fixed preset IDs whose files are registered in ComfyUI and verified against preset metadata. Downloading or discovering a new file does not make it a generation preset. Compatibility with a checkpoint you choose requires your own model and workflow validation. See [third-party models](docs/models.md).

## HTTPS access

Initialize the administrator on loopback first. To use a same-machine HTTPS reverse proxy, including a Cloudflare Tunnel pointing to the loopback service, set IMAGINE_PUBLIC_ORIGIN to the exact browser-facing origin, for example https://imagine.example.invalid. For multiple origins, use a comma-separated list. Supply the scheme and hostname and, for non-default ports, the port. Leave out paths, trailing slashes, credentials and wildcards. Preserve the public Host header, overwrite X-Forwarded-Proto with https at the trusted proxy, and forward WebSocket traffic. Keep the upstream listener on loopback. The configured origin still requires the application session and exact Origin on mutating API requests.

## Verify

Use npm run typecheck, npm test and npm run test:e2e. Playwright defaults to installed Microsoft Edge and uses mock ComfyUI with isolated data. For the release verification scope, see [Snapshot](SNAPSHOT.md).
