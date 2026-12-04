# Release Notes

## v2.0.1

Release date: 2026-12-04

#### Fixed

- Added the missing `KVM_SERVICE_UNIT_NAME`, `KVM_VPC_ACL_TABLE`, and `KVM_LOG_DIR` runtime configuration keys to `.env.example`.
- Aligned `KVM_SITE_TITLE` to `ly-cloud`.

## v2.0.0

Release date: 2026-12-04

**Architecture reset release**: the project has evolved from a single-host KVM console into the **ly-cloud** cloud platform.

#### Changes

- Renamed to **ly-cloud**; the repository tree was reset and only documentation was kept.
- Backend now builds with **statically linked CGO**, no longer depending on the host `glibc` version.
- Added the `netgo,osusergo` build tags so network and user lookups no longer depend on host NSS libraries.
- Distribution moved to **prebuilt GitHub Releases packages plus a one-click installer**, so no compilation is required on the server.
- The installer now handles host dependencies (KVM, libvirt, OVS, dnsmasq, nftables, and more).
- Added a GitHub Actions workflow that builds `amd64` / `arm64` and publishes a Release on tag push.

#### Documentation

- Rewrote `README.md` around project overview, quick start, core features, tech stack, and system requirements.

## v1.1.1

Release date: 2026-09-30

#### Added

- Added VM creation time to the **System Info** section of the VM detail page.
- Creation time is shown in the basic configuration area using existing VM detail API fields.

#### Fixed

- After a successful cross-node migration, the VM definition on the source node is now moved to the recycle bin instead of remaining as a source-node copy.
- Source VM disks stay in place and can be restored from the recycle bin.
- A failure to move the source copy to the recycle bin is recorded as a migration warning instead of incorrectly marking the completed migration as failed.
- Fixed migration failures caused by a missing CD-ROM ISO file on the source node while the target node did not have it.

#### Documentation

- Updated the sponsorship note in `README.md` to thank ForZTN for sponsoring test machines.
