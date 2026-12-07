
# Imagine Engine 0.1.1 public release snapshot

This snapshot starts from the audited public source export of main at 3bac845 and includes release fixes made in an isolated Windows directory. It contains 64 source, test, documentation and configuration-example files. The normal npm entries are documented in the bilingual README. The project license remains undecided.

The bundled workflow uses standard SaveImage, blank text inputs and a checkpoint filename placeholder. New installations start with LoRA disabled. Choose a compatible checkpoint in your own ComfyUI installation and review each third-party model's provenance and terms in [docs/models.md](docs/models.md).

## Verification on Windows

| Command | Result |
| --- | --- |
| npm ci | Passed with the included lock file. |
| npm run typecheck | Passed. |
| npm run build | Passed. |
| npm test | 14 passed across four Vitest files. |
| npm run test:e2e | 18 passed across Edge desktop, tablet and mobile viewport profiles. |
| npm start | Passed with an independent loopback port, temporary data directory, explicit checkpoint and mock ComfyUI. The homepage returned HTTP 200 for localhost and IPv4 loopback. The compiled JavaScript and health endpoint returned 200. An unauthenticated job request returned 401. Local administrator initialization and authenticated dashboard requests returned 200. The process then shut down normally. |

The first browser pass found a LoRA mode regression and a stale character-count assertion after prompt fixture sanitization. Both were corrected before the full passing rerun. Browser and service tests used synthetic fixtures and a mock backend. No real ComfyUI inference, external HTTPS proxy deployment, or physical mobile device was tested.

## Archive content

Packaging used an explicit list of reviewed text files and rechecked filenames, identifiers, addresses, credential patterns, prompts, JSON, and documentation links. ZIP membership and every decompressed file were matched to the staged SHA-256 manifest. Git history, live configuration, user databases and backups, personal images, historical prompts, model weights, dependencies and test or build output were excluded. Screenshots and the original binary assets were excluded. The icon is SVG source and the test mock provides a synthetic one-pixel PNG.

