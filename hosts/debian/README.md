# Debian 13.7 amd64

Install Debian 13.7.0 amd64 or use an existing Debian 13 (Trixie) host. Apply current Trixie updates after installation. Debian point-release media provides an installation baseline, and security fixes continue through the normal package repositories.

```sh
dpkg --print-architecture
sudo apt update
sudo apt upgrade
sudo apt install git
```

Confirm the architecture is `amd64`. Install Docker Engine, the Compose plugin, and Buildx following [Docker Engine’s Debian instructions](https://docs.docker.com/engine/install/debian/) for Trixie.

Connect the host by Ethernet to the network containing the Protect recorder. If the camera LAN uses a different interface from the default route, set `NESTUNIFI_LAN_INTERFACE` in `.env` before starting.

```sh
git clone https://github.com/FLX-MH/nestunifi.git
cd nestunifi
sudo sh install.sh --build
sudo docker compose -f compose.yaml -f compose.build.yaml ps
```

Browse to `http://<Debian-host-IP>:8780/` from a trusted LAN client. Finish Google setup, add one camera, and verify its DHCP lease, live video in Protect, and test motion. Apply Debian security updates and rebuild from an updated checkout when deploying an image update.
