# Ubuntu Server 26.04 LTS on Hyper-V

Create a Generation 2 VM on the Windows Server 2025 Hyper-V host. For a one-camera trial, start with 2 vCPUs, 4 GB RAM, and a 40 GB dynamically expanding virtual disk. Install Ubuntu Server 26.04 LTS amd64 from [Canonical’s image](https://releases.ubuntu.com/26.04/). If Secure Boot is enabled, select the Microsoft UEFI Certificate Authority template for the Linux guest.

Connect the VM to an existing external virtual switch backed by wired Ethernet. The guest interface used for cameras must reach the same Layer 2 network as the Protect recorder. If the uplink carries a tagged Protect VLAN, configure the VM adapter in access mode on that VLAN. Leave it untagged when the upstream port already presents the Protect VLAN untagged.

In elevated PowerShell, review the network adapter and enable MAC address spoofing for the camera-facing VM adapter. Substitute your VM and adapter names.

```powershell
Get-VMSwitch | Format-Table Name, SwitchType, NetAdapterInterfaceDescription
Get-VMNetworkAdapter -VMName "NestUnifi" |
    Format-Table Name, SwitchName, MacAddressSpoofing
Set-VMNetworkAdapter -VMName "NestUnifi" -Name "Network Adapter" -MacAddressSpoofing On
```

Each virtual camera sends frames with its own MAC address. The Hyper-V switch and physical switch port must permit those addresses. See [Microsoft’s adapter reference](https://learn.microsoft.com/en-us/powershell/module/hyper-v/set-vmnetworkadapter?view=windowsserver2025-ps).

## Build and start

In Ubuntu, apply updates, install Git, and follow [Docker Engine’s Ubuntu instructions](https://docs.docker.com/engine/install/ubuntu/) for Ubuntu 26.04 (Resolute). Include Compose and Buildx from Docker’s repository.

```sh
sudo apt update
sudo apt upgrade
sudo apt install git
git clone https://github.com/FLX-MH/nestunifi.git
cd nestunifi
sudo sh install.sh --build
sudo docker compose -f compose.yaml -f compose.build.yaml ps
```

Browse to `http://<guest-IP>:8780/` from a trusted LAN client. The admin page has no password. Keep it off the public internet. Link Google and add one camera. Verify that the camera receives a separate DHCP lease and that Protect can adopt it, display live video, and receive a test motion event.

## Attach Ubuntu Pro

Attach Pro inside the Ubuntu guest. This keeps the existing Ubuntu installation and adds the services associated with your subscription.

```sh
sudo apt update
sudo apt install ubuntu-pro-client
sudo pro attach
pro status
```

Follow the displayed browser pairing instructions and choose your subscription. Canonical normally enables `esm-apps` and `esm-infra` automatically on LTS releases. If either is entitled and disabled, enable it explicitly.

```sh
sudo pro enable esm-apps
sudo pro enable esm-infra
```

If `pro status --all` shows Livepatch available for the running kernel and it is disabled, enable it with `sudo pro enable livepatch`. Apply updates and verify the result.

```sh
sudo apt update
sudo apt upgrade
pro status --all
pro security-status
```

Verify that `esm-infra` and `esm-apps` show as enabled. If either was skipped, enable it with `sudo pro enable esm-infra` or `sudo pro enable esm-apps`. If `pro status` shows Livepatch is available and disabled, use `sudo pro enable livepatch` and verify it with `sudo canonical-livepatch status`. Continue applying guest updates and reboot when Ubuntu requests it.

Ubuntu Pro covers eligible guest packages and kernels. Update Docker Engine separately through its configured repository. Pull or rebuild the NestUnifi image with updated upstream dependencies to patch the container. Ubuntu Pro requires access to Canonical’s services, and the bridge requires access to Google for video and events.

See [Canonical’s Pro Client walkthrough](https://documentation.ubuntu.com/pro-client/en/docs/tutorials/basic_commands/) and [ESM instructions](https://documentation.ubuntu.com/pro-client/en/latest/howtoguides/enable_esm_infra/).
