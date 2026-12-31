#!/usr/bin/env bash
# Free local / GitHub Actions FFmpeg script to package any MP4/MOV video into
# adaptive 3-tier HLS (240p, 360p, 720p) with 3-second aligned segments.
# Keeps the original input file completely untouched.
#
# Usage:
#   ./scripts/transcode-hls.sh <input.mp4> <output_dir>
#
# Example:
#   ./scripts/transcode-hls.sh original.mp4 ./hls_out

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

mkdir -p "$OUT_DIR/240p" "$OUT_DIR/360p" "$OUT_DIR/720p"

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

# Use the shorter side as the resolution tier (portrait 9:16 -> width, landscape 16:9 -> height)
DIM_RAW="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$INPUT" | head -n 1 || echo "1080x1920")"
SRC_W="${DIM_RAW%x*}"
SRC_H="${DIM_RAW#*x}"
if [ "${SRC_H:-1}" -gt "${SRC_W:-0}" ]; then
  S240="scale=240:-2"
  S360="scale=360:-2"
  S720="scale=720:-2"
else
  S240="scale=-2:240"
  S360="scale=-2:360"
  S720="scale=-2:720"
fi

# Check whether source has an audio track
HAS_AUDIO="$(ffprobe -v error -select_streams a:0 -show_entries stream=index -of csv=p=0 "$INPUT" || true)"

if [ -n "$HAS_AUDIO" ]; then
  ffmpeg -y -i "$INPUT" \
    -filter_complex "[0:v]split=3[v1][v2][v3];[v1]${S240}[v240];[v2]${S360}[v360];[v3]${S720}[v720]" \
    -map "[v240]" -map 0:a:0 \
      -c:v libx264 -preset fast -profile:v main -level 3.0 -pix_fmt yuv420p \
      -b:v 350k -maxrate 420k -bufsize 700k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -c:a aac -b:a 64k -ac 2 -ar 44100 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/240p/seg_%03d.ts" "$OUT_DIR/240p/index.m3u8" \
    -map "[v360]" -map 0:a:0 \
      -c:v libx264 -preset fast -profile:v main -level 3.1 -pix_fmt yuv420p \
      -b:v 700k -maxrate 850k -bufsize 1400k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -c:a aac -b:a 96k -ac 2 -ar 44100 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/360p/seg_%03d.ts" "$OUT_DIR/360p/index.m3u8" \
    -map "[v720]" -map 0:a:0 \
      -c:v libx264 -preset fast -profile:v high -level 3.1 -pix_fmt yuv420p \
      -b:v 1800k -maxrate 2200k -bufsize 3600k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -c:a aac -b:a 128k -ac 2 -ar 44100 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/720p/seg_%03d.ts" "$OUT_DIR/720p/index.m3u8"
  CODEC_240='avc1.4d401e,mp4a.40.2'
  CODEC_360='avc1.4d401f,mp4a.40.2'
  CODEC_720='avc1.64001f,mp4a.40.2'
else
  ffmpeg -y -i "$INPUT" \
    -filter_complex "[0:v]split=3[v1][v2][v3];[v1]${S240}[v240];[v2]${S360}[v360];[v3]${S720}[v720]" \
    -map "[v240]" \
      -c:v libx264 -preset fast -profile:v main -level 3.0 -pix_fmt yuv420p \
      -b:v 350k -maxrate 420k -bufsize 700k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/240p/seg_%03d.ts" "$OUT_DIR/240p/index.m3u8" \
    -map "[v360]" \
      -c:v libx264 -preset fast -profile:v main -level 3.1 -pix_fmt yuv420p \
      -b:v 700k -maxrate 850k -bufsize 1400k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/360p/seg_%03d.ts" "$OUT_DIR/360p/index.m3u8" \
    -map "[v720]" \
      -c:v libx264 -preset fast -profile:v high -level 3.1 -pix_fmt yuv420p \
      -b:v 1800k -maxrate 2200k -bufsize 3600k -g "$GOP" -keyint_min "$GOP" -sc_threshold 0 \
      -f hls -hls_time 3 -hls_playlist_type vod -hls_flags independent_segments \
      -hls_segment_filename "$OUT_DIR/720p/seg_%03d.ts" "$OUT_DIR/720p/index.m3u8"
  CODEC_240='avc1.4d401e'
  CODEC_360='avc1.4d401f'
  CODEC_720='avc1.64001f'
fi

R240="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$OUT_DIR/240p/seg_000.ts")"
R360="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$OUT_DIR/360p/seg_000.ts")"
R720="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$OUT_DIR/720p/seg_000.ts")"

cat > "$OUT_DIR/master.m3u8" <<EOF
#EXTM3U
#EXT-X-VERSION:6
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-STREAM-INF:BANDWIDTH=450000,RESOLUTION=$R240,CODECS="$CODEC_240",NAME="240p"
240p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=880000,RESOLUTION=$R360,CODECS="$CODEC_360",NAME="360p"
360p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2100000,RESOLUTION=$R720,CODECS="$CODEC_720",NAME="720p"
720p/index.m3u8
EOF

echo "Done! HLS output created at: $OUT_DIR/master.m3u8"
du -sh "$OUT_DIR/240p" "$OUT_DIR/360p" "$OUT_DIR/720p" "$OUT_DIR"
