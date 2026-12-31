#!/usr/bin/env bash
# Free local FFmpeg script to package any MP4/MOV video into adaptive 4-tier HLS
# ordered for hls.js startLevel: 2 (360p):
#   level 0 -> 144p (scale=256x144 decrease, 100k video, 48k audio)
#   level 1 -> 240p (scale=426x240 decrease, 300k video, 64k audio)
#   level 2 -> 360p (scale=640x360 decrease, 600k video, 96k audio)
#   level 3 -> 480p (scale=854x480 decrease, 1000k video, 128k audio)
#
# Keeps the original input file completely untouched.
#
# Usage:
#   ./scripts/transcode-hls.sh <input.mp4> <output_dir>

set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Usage: $0 <input.mp4> <output_dir>"
  exit 1
fi

INPUT="$1"
OUT_DIR="$2"

if [ ! -f "$INPUT" ]; then
  echo "Error: input file not found: $INPUT"
  exit 1
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "Error: ffmpeg is not installed. Install it free: sudo apt-get install ffmpeg (or brew install ffmpeg)"
  exit 1
fi

mkdir -p "$OUT_DIR/144p" "$OUT_DIR/240p" "$OUT_DIR/360p" "$OUT_DIR/480p"

# Read FPS to keep exact 3-second GOP keyframe alignment across all tiers
FPS_RAW="$(ffprobe -v error -select_streams v:0 -show_entries stream=r_frame_rate -of default=nw=1:nk=1 "$INPUT" | head -n 1 || echo "30/1")"
GOP="$(python3 -c "
raw = '$FPS_RAW'.strip()
if '/' in raw:
    a, b = raw.split('/', 1)
    fps = float(a) / max(float(b), 1.0)
else:
    fps = float(raw or 30)
print(max(24, int(round(fps * 3))))
" 2>/dev/null || echo "90")"

S144="scale=w=256:h=144:force_original_aspect_ratio=decrease:force_divisible_by=2"
S240="scale=w=426:h=240:force_original_aspect_ratio=decrease:force_divisible_by=2"
S360="scale=w=640:h=360:force_original_aspect_ratio=decrease:force_divisible_by=2"
S480="scale=w=854:h=480:force_original_aspect_ratio=decrease:force_divisible_by=2"

# Check whether source has an audio track
HAS_AUDIO="$(ffprobe -v error -select_streams a:0 -show_entries stream=index -of csv=p=0 "$INPUT" || true)"

if [ -n "$HAS_AUDIO" ]; then
  ffmpeg -y -i "$INPUT" \
    -filter_complex "[0:v]split=4[v1][v2][v3][v4];[v1]${S144}[v144];[v2]${S240}[v240];[v3]${S360}[v360];[v4]${S480}[v480]" \
    -map "[v144]" -map 0:a:0 \
      -c:v libx264 -preset fast -profile:v main -level 3.0 -pix_fmt yuv420p \
      -b:v 100k -maxrate 120k -bufsize 200k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -c:a aac -b:a 48k -ac 2 -ar 44100 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/144p/seg_%03d.ts" "$OUT_DIR/144p/index.m3u8" \
    -map "[v240]" -map 0:a:0 \
      -c:v libx264 -preset fast -profile:v main -level 3.0 -pix_fmt yuv420p \
      -b:v 300k -maxrate 360k -bufsize 600k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -c:a aac -b:a 64k -ac 2 -ar 44100 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/240p/seg_%03d.ts" "$OUT_DIR/240p/index.m3u8" \
    -map "[v360]" -map 0:a:0 \
      -c:v libx264 -preset fast -profile:v main -level 3.1 -pix_fmt yuv420p \
      -b:v 600k -maxrate 720k -bufsize 1200k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -c:a aac -b:a 96k -ac 2 -ar 44100 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/360p/seg_%03d.ts" "$OUT_DIR/360p/index.m3u8" \
    -map "[v480]" -map 0:a:0 \
      -c:v libx264 -preset fast -profile:v main -level 3.1 -pix_fmt yuv420p \
      -b:v 1000k -maxrate 1200k -bufsize 2000k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -c:a aac -b:a 128k -ac 2 -ar 44100 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/480p/seg_%03d.ts" "$OUT_DIR/480p/index.m3u8"
  CODEC_144='avc1.4d401e,mp4a.40.2'
  CODEC_240='avc1.4d401e,mp4a.40.2'
  CODEC_360='avc1.4d401f,mp4a.40.2'
  CODEC_480='avc1.4d401f,mp4a.40.2'
  BW_144=168000
  BW_240=424000
  BW_360=816000
  BW_480=1328000
else
  ffmpeg -y -i "$INPUT" \
    -filter_complex "[0:v]split=4[v1][v2][v3][v4];[v1]${S144}[v144];[v2]${S240}[v240];[v3]${S360}[v360];[v4]${S480}[v480]" \
    -map "[v144]" \
      -c:v libx264 -preset fast -profile:v main -level 3.0 -pix_fmt yuv420p \
      -b:v 100k -maxrate 120k -bufsize 200k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/144p/seg_%03d.ts" "$OUT_DIR/144p/index.m3u8" \
    -map "[v240]" \
      -c:v libx264 -preset fast -profile:v main -level 3.0 -pix_fmt yuv420p \
      -b:v 300k -maxrate 360k -bufsize 600k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/240p/seg_%03d.ts" "$OUT_DIR/240p/index.m3u8" \
    -map "[v360]" \
      -c:v libx264 -preset fast -profile:v main -level 3.1 -pix_fmt yuv420p \
      -b:v 600k -maxrate 720k -bufsize 1200k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/360p/seg_%03d.ts" "$OUT_DIR/360p/index.m3u8" \
    -map "[v480]" \
      -c:v libx264 -preset fast -profile:v main -level 3.1 -pix_fmt yuv420p \
      -b:v 1000k -maxrate 1200k -bufsize 2000k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/480p/seg_%03d.ts" "$OUT_DIR/480p/index.m3u8"
  CODEC_144='avc1.4d401e'
  CODEC_240='avc1.4d401e'
  CODEC_360='avc1.4d401f'
  CODEC_480='avc1.4d401f'
  BW_144=120000
  BW_240=360000
  BW_360=720000
  BW_480=1200000
fi

R144="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$OUT_DIR/144p/seg_000.ts" | head -n 1 | tr -d '[:space:]')"
R240="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$OUT_DIR/240p/seg_000.ts" | head -n 1 | tr -d '[:space:]')"
R360="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$OUT_DIR/360p/seg_000.ts" | head -n 1 | tr -d '[:space:]')"
R480="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$OUT_DIR/480p/seg_000.ts" | head -n 1 | tr -d '[:space:]')"

cat > "$OUT_DIR/master.m3u8" <<EOF
#EXTM3U
#EXT-X-VERSION:6
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-STREAM-INF:BANDWIDTH=$BW_144,RESOLUTION=$R144,CODECS="$CODEC_144",NAME="144p"
144p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=$BW_240,RESOLUTION=$R240,CODECS="$CODEC_240",NAME="240p"
240p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=$BW_360,RESOLUTION=$R360,CODECS="$CODEC_360",NAME="360p"
360p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=$BW_480,RESOLUTION=$R480,CODECS="$CODEC_480",NAME="480p"
480p/index.m3u8
EOF

echo "Done! HLS output created at: $OUT_DIR/master.m3u8"
du -sh "$OUT_DIR/144p" "$OUT_DIR/240p" "$OUT_DIR/360p" "$OUT_DIR/480p" "$OUT_DIR"
