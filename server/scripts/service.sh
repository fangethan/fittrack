#!/bin/bash
# Run the FitTrack server as a macOS background service (launchd LaunchAgent).
# It starts when you log in and restarts if it crashes.
#
#   scripts/service.sh install    set up and start the service
#   scripts/service.sh uninstall  stop it and remove it from login items
#   scripts/service.sh restart    restart (e.g. after pulling new code)
#   scripts/service.sh status     is it running, and does /health answer?
#   scripts/service.sh logs       follow the server's console output
set -euo pipefail

LABEL=com.fittrack.server
SERVER_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
OUT_LOG="$SERVER_DIR/data/service.log"
DOMAIN="gui/$(id -u)"

case "${1:-}" in
  run)
    # Entry point launchd calls. Loads nvm so the usual Node is on PATH.
    export NVM_DIR="$HOME/.nvm"
    # shellcheck disable=SC1091
    [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null
    cd "$SERVER_DIR"
    exec npm start
    ;;
  install)
    mkdir -p "$SERVER_DIR/data" "$HOME/Library/LaunchAgents"
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$SERVER_DIR/scripts/service.sh</string>
    <string>run</string>
  </array>
  <key>WorkingDirectory</key><string>$SERVER_DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$OUT_LOG</string>
  <key>StandardErrorPath</key><string>$OUT_LOG</string>
</dict>
</plist>
EOF
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    launchctl bootstrap "$DOMAIN" "$PLIST"
    echo "Installed $LABEL. Console output: $OUT_LOG"
    ;;
  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    echo "Removed $LABEL."
    ;;
  restart)
    launchctl kickstart -k "$DOMAIN/$LABEL"
    echo "Restarted $LABEL."
    ;;
  status)
    launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -E '^\s*(state|pid|last exit code) =' || echo "Not installed."
    curl -fsS -m 3 http://127.0.0.1:${PORT:-8787}/health && echo || echo "/health not answering"
    ;;
  logs)
    tail -f "$OUT_LOG"
    ;;
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
