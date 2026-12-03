#!/bin/sh
# Start NestUnifi on this Linux system. Safe to run again: it keeps .env and all settings.
set -eu
cd "$(dirname "$0")"

stop() { echo "$1" >&2; exit 1; }
field() { awk -v key="$1" '{for (i = 1; i < NF; i++) if ($i == key) {print $(i + 1); exit}}'; }

command -v docker >/dev/null 2>&1 || stop "Docker is missing. Install Docker Engine and run this script again."
docker compose version >/dev/null 2>&1 || stop "Docker Compose v2 is missing (the 'docker compose' command)."
docker info >/dev/null 2>&1 || stop "Cannot reach Docker. Start Docker or run this script with sudo."

if ! grep -q '^NESTUNIFI_LAN_INTERFACE=' .env 2>/dev/null; then
    lan=$(ip -4 route show default | field dev)
    [ -n "$lan" ] || stop "No network interface with a default route was found. Set NESTUNIFI_LAN_INTERFACE in .env manually."
    # An access point only accepts the one MAC address it knows, so cameras cannot get their own over Wi-Fi.
    if [ -e "/sys/class/net/$lan/wireless" ]; then
        stop "This system uses Wi-Fi ($lan). NestUnifi requires a wired network connection."
    fi
    echo "NESTUNIFI_LAN_INTERFACE=$lan" >> .env
    echo "Network interface: $lan (saved in .env)"
fi

# Running this script again also updates NestUnifi to the newest published version.
docker compose pull || echo "The download failed. If an image is already available locally, NestUnifi will start with it." >&2
docker compose up -d

port=$(sed -n 's/^NESTUNIFI_PORT=//p' .env | tail -n 1)
address=$(ip -4 route get 1.1.1.1 | field src)
echo "NestUnifi is running. Open http://${address:-<this system's IP address>}:${port:-8780}/ to set it up."
