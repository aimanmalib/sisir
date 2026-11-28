# 0014. The demo video is served by the playground's own nginx from a read-only host folder

- Status: accepted
- Date: 2026-11-28

## Context

The submission needs a demo video that a judge can open from the repository and the playground. The video is a
12 MB MP4. It must not go into git (the repository is public and stays small) or into the image (every deploy
would carry it, and the host disk is shared with other projects). Players seek with HTTP byte ranges, and a
compressing proxy drops both the length and the ranges. The CDN in front passes files of this size.

## Decision

- `config/app.json` `video` holds the public route (`path`), the file's size (`bytes`), its SHA-256 and the cache
  time (`cacheSeconds`).
- The file sits in a host folder named by `SISIR_VIDEO_DIR` in `deploy/hos.env` (not tracked), mode 0644 so the
  container's `nginx` user can read it. `deploy/compose.yaml` mounts that folder read-only at `/srv/video`.
- `deploy/nginx/nginx.conf` has an exact `location` for the route: `alias` to the mounted file, `video/mp4`,
  `gzip off`, the shared security headers and `Cache-Control: public, max-age=<cacheSeconds>`. nginx answers
  byte ranges for static files itself (`Accept-Ranges: bytes`, `206` for a `Range` request). A missing file is
  a 404, never the page.
- The proxy route's `compress` middleware excludes `video/mp4` and `video/webm`.
- `deploy/deploy.sh` stops before building when the file is missing, not readable by others, or differs from
  `video.bytes` or `video.sha256`.
- Links to the video (README, playground, project card) come in a later change, only after the public route
  answers `200 video/mp4`.

## Consequences

- Replacing the video means copying the new file into `SISIR_VIDEO_DIR`, updating `bytes` and `sha256`, and
  deploying. A stale file cannot go live silently.
- The image and the repository do not grow. The host folder is the only copy on this host; the original lives
  with the owner.
- Undo: `deploy/deploy.sh --rollback` runs the previous image (which has no video route); `git revert` removes the
  route, the mount and the check.
