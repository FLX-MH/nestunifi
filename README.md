# NestUnifi

NestUnifi brings Google Nest cameras, doorbells, and Nest Hubs into UniFi Protect. Each camera appears on your network as a separate ONVIF camera with its own address. Adopt it in Protect as you would any other camera.

## Requirements

- An always-on Linux system with Docker Engine and Docker Compose v2. A NAS, mini PC, or Raspberry Pi 4 or 5 running a 64-bit system (amd64 or arm64) works.
- A **wired** connection on the same network as UniFi Protect. Wi-Fi and Docker Desktop on macOS or Windows are unsupported.
- Mains-powered Nest devices set up in Google Home with a personal Google account. Google Workspace accounts are unsupported.
- A one-time US$5 Google Device Access fee, charged by Google during setup.

## Deployment guides

| Host | Guide |
| --- | --- |
| Ubuntu Server 26.04 LTS on Hyper-V | [Ubuntu installation and Ubuntu Pro](hosts/hyper-v/README.md) |
| Synology DS425+ with DSM Container Manager | [Synology installation and image transfer](hosts/synology/README.md) |
| Debian 13.7 amd64 | [Debian installation](hosts/debian/README.md) |

## Installation

The commands below download the installer and Compose file from this fork. By default, Compose pulls the upstream image, which may still display Dutch. To run the English version, clone this fork and follow [Build from source](#build-from-source).

```sh
mkdir nestunifi && cd nestunifi
curl -fsSLO https://raw.githubusercontent.com/FLX-MH/nestunifi/main/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/FLX-MH/nestunifi/main/install.sh
sh install.sh
```

The installer detects your network interface, downloads NestUnifi, and starts it. It prints the admin page URL when it finishes, for example `http://192.168.1.10:8780/`. Open that URL in your browser. The page walks you through linking your Google account and adding your cameras in five steps.

For manual setup or deployment through your NAS interface, create a file named `.env` beside `compose.yaml`. Set it to the name of your wired interface and start the project.

```sh
echo "NESTUNIFI_LAN_INTERFACE=eth0" > .env
docker compose up -d
```

Run `ip -4 route show default` to find the interface name. It appears after `dev`.

## Settings in `.env`

| Name | Description | Default |
| --- | --- | --- |
| `NESTUNIFI_LAN_INTERFACE` | Wired network interface on this system | Set by `install.sh` |
| `NESTUNIFI_PORT` | Admin page port | `8780` |
| `NESTUNIFI_HOSTNAMES` | Comma-separated hostnames for accessing the admin page | Empty, allowing access by IP address only |
| `NESTUNIFI_IMAGE` | Image to run. Pin a specific version with a tag such as `ghcr.io/rvbcrs/nestunifi:2026.11.25`. | `ghcr.io/rvbcrs/nestunifi:latest` |

## Operation and troubleshooting

- **The admin page has no password.** Anyone on your home network can open it, view your cameras, and change settings. The page rejects visitors from outside your network. Keep the port closed on your router. For remote access, put the page behind an authentication service such as Cloudflare Access and add the hostname to `NESTUNIFI_HOSTNAMES`.
- **Stable addresses.** Each camera requests its own address from your router and requests the same address after a restart. Most routers grant it again so Protect can find the camera. To guarantee the addresses, reserve them on your router.
- **The Docker host cannot reach the camera addresses directly.** This is a property of macvlan. Other devices on your network, including your UniFi recorder, can still reach the cameras.
- **Reusing an existing macvlan network.** Docker allows one macvlan network per interface. If you already have one on the same interface, for example for Pi-hole, replace the contents of the `lan:` block at the bottom of `compose.yaml` with `external: true` and `name: <existing network name>`. This requires macvlan. An ipvlan network is unsuitable.
- **Data storage.** The `private/` directory contains your data, including the Google connection. Include it in your backup and keep it private.
- **Backup and migration.** Use the gear menu on the admin page to download a backup of your settings and Google connection. Restore it from the same menu on the new system before adding cameras. Stop NestUnifi on the old system first because both instances would use the same network addresses.
- **Notifications.** Protect receives motion events from these cameras. To receive other events, enter your webhook URL in the gear menu, for example one from a Home Assistant automation. NestUnifi sends a JSON message when someone rings the doorbell, a person is detected, the Google connection or notification channel has a problem, or a camera produces no video for five minutes. The message includes `title`, `message`, `event`, `camera`, and `time`.
- **Missing motion events in Protect.** Select **Send test motion** for the camera. If the event appears in Protect's timeline, the issue is with Google's notification channel. The admin page identifies the step that fixes it.
- **Combining cameras.** Select **Combine** in the admin page to arrange two to four cameras into a side-by-side view with a single audio track. Preview the view or add it as a camera with its own network address, then adopt it in Protect like any other camera. Combining streams uses CPU while someone is watching or Protect is recording. The load is noticeable on a Raspberry Pi. If a camera goes offline, its tile stays black until it returns.
- **Pausing a camera.** A paused camera stops requesting video from Google and disappears from the network until you resume it. Its name, address, and password are retained.
- **Reporting a problem.** Download a diagnostic file from the gear menu. It includes the version, the status of each component, recent log entries, and camera names and network addresses. Passwords and keys are excluded.
- **Updating the upstream image.** Run `sh install.sh` again to pull the latest image while retaining your settings. The admin page announces new versions. NestUnifi retrieves the version list from `ghcr.io` once a day.

## Build from source

Clone this fork and run the installer in source-build mode.

```sh
git clone https://github.com/FLX-MH/nestunifi.git
cd nestunifi
sudo sh install.sh --build
```

This uses Docker Engine, Compose v2, and Buildx. The installer autodetects the interface on the default route. If Protect is on a different interface, set `NESTUNIFI_LAN_INTERFACE` in `.env` first. Keep `.env` and `private/` when updating. To update a source installation, run `git pull --ff-only` and then `sudo sh install.sh --build` again.
