# Synology DSM and Container Manager

The DS425+ is x86-64 and can use the same `linux/amd64` image as an amd64 Ubuntu or Debian host. Install **Container Manager** through DSM Package Center. This guide uses the Docker CLI over DSM SSH. If your Docker engine instead runs in a separate network namespace under Container Studio, follow the [Container Studio networking guide](../container-studio/README.md).

## Build or import the image

On DSM, run `sudo docker compose version` and `sudo docker buildx version`. If both are available, copy the full checkout into a DSM shared folder, set the wired parent in `.env` as described below, and run `sudo sh install.sh --build` from the checkout.

If DSM lacks Buildx, build on the amd64 Ubuntu or Debian host. From the checkout on that host, run:

```sh
sudo docker build --platform linux/amd64 -t nestunifi:local .
sudo docker save -o nestunifi-amd64.tar nestunifi:local
```

Copy the tar file and `compose.yaml` to a project folder on the NAS. Keep the project folder private because it will contain Google credentials under `private/`. From that folder on DSM, run:

```sh
sudo docker load -i nestunifi-amd64.tar
sudo docker image inspect nestunifi:local --format '{{.Os}}/{{.Architecture}}'
```

The inspection should print `linux/amd64`.

## Connect to the camera LAN

Use `ip -4 route show default`, `ip -br link`, and DSM’s **Control Panel → Network → Network Interface** to identify the wired interface for the Protect LAN. Depending on the configuration, DSM may expose the interface under a different name from the physical port. Specify the actual parent seen by Container Manager. Keep any existing `.env` settings.

```dotenv
NESTUNIFI_LAN_INTERFACE=eth0
NESTUNIFI_IMAGE=nestunifi:local
```

Replace `eth0` with the correct interface. The settings above are for an imported image. Run:

```sh
sudo docker compose config --quiet
sudo docker compose up -d --no-build --pull never
sudo docker compose ps
```

If Docker already has a macvlan network on this parent, use the [existing macvlan instructions](../../README.md#operation-and-troubleshooting). Test the admin page from a separate LAN client. The NAS host itself cannot reach the virtual camera addresses directly through its macvlan parent.

Link Google and add one camera before migrating the rest. Check the DHCP lease from UniFi and verify live video and a test motion event in Protect. If moving an existing installation, stop the old instance before restoring its backup on the NAS so the same virtual camera identities are only active once.
