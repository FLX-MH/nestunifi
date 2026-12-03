# Container Studio on Synology

These steps apply to a NAS running Docker through Container Studio. Its Docker engine runs in a separate network namespace and cannot see the NAS network ports. At startup, this service creates a `nest-camera-lan` interface on `eth0` and moves it into the engine's network namespace.

1. Copy `prepare-lan.sh` to `/usr/local/lib/nestunifi-discovery/` and `nestunifi-camera-lan.service` to `/etc/systemd/system/`.
2. Enable and start the service with `systemctl enable --now nestunifi-camera-lan.service`.
3. In `.env` next to `compose.yaml`, set `NESTUNIFI_LAN_INTERFACE=nest-camera-lan`.
4. Start NestUnifi with Container Studio's `docker compose`, following the [main README](../../README.md).
