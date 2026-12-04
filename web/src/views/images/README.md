# Images Management

## Scope And Flow

The page exports the default `@/views/images` component for `/images`. It uses the existing personal-storage API, upload protocol, Semi components, and theme. Router, navigation, backend, and global tokens are owned separately.

The user explicitly initializes storage before uploading. ISO and disk lists show server-returned files, not sample data. Uploads use `ChunkUploader` and the extensions exported by `my-storage/components/FileTable`; hash progress, resumable chunks, pause, and cancellation retain the existing protocol. A fresh initialized/read-only/quota check precedes each transfer.

Administrators can queue a remote download into initialized writable storage. The form requires a public HTTP(S) final URL without credentials, a supported filename, a positive maximum in GiB, and an optional SHA256. The cap is converted to bytes and checked against remaining quota. Redirects are not followed. Successful submission means **queued**, not downloaded; completion is observed in the existing task center and the list is refreshed afterwards.

OS/VM templates remain at `/template`. Configuration/resource templates remain at `/quota-template`; its existing creation wizard is the user's "创建模板" flow. VM creation selects a configuration template separately from an installation ISO or imported disk. Existing clone creation remains a separate mode and uses the existing VM endpoints.

## Screen Brief

- Primary action: upload the current image category. For uninitialized storage, initialize storage instead. The remote-download dialog's primary action is queue the download.
- Information priorities: image category and real file list; storage availability and quota; template-management and task-center links.
- Required content: ISO list, disk list, filename, file size, modification time, ISO OS metadata when available, upload, refresh, download, delete, resumable-upload progress, storage initialization, readonly/quota feedback, remote URL, destination filename, ISO/disk category, maximum GiB, optional SHA256, final-URL notice, queued task ID, OS/VM templates link, configuration templates link.
- Left out on purpose: fake metrics, generic stat tiles, mounting controls, share files, a combined VM API, new fonts, new shell styling, and promotional copy.
- Data shape: several image files to compare become a Semi table; an asynchronous transfer becomes determinate progress or a queued-task notice.

Layout: images page - category file management with contextual transfers -> stack (https://github.com/changeroa/StyleGallery/blob/main/patterns/stacking/stack.md); scroll owner: document; anti-patterns: no nested vertical page scrollbar, no decorative regions, no reordered focus. The file table may scroll horizontally for its two-dimensional data.

Layout: VM configuration-template selection - resource preset above independent image/source controls -> stack (https://github.com/changeroa/StyleGallery/blob/main/patterns/stacking/stack.md); scroll owner: .qvm-vf-wizard-main; anti-patterns: selecting a preset must not select an image, reset its source mode, or replace the existing wizard/payload logic.

## Existing Style Contract

The neighboring storage page, `aurora.css`, and ten existing storage/VM form components were inspected before implementation. Color roles reference `--qvm-text-0`, `--qvm-text-1`, `--qvm-acc-ink`, `--qvm-stroke`, `--qvm-card-bg`, `--qvm-hover-bg`, `--qvm-danger-ink`, `--qvm-warn-ink`, and Semi semantic colors in both themes. The application font is inherited unchanged. Page-local spacing uses a 4px base (4, 8, 12, 16, 20, 24, 32, 48); body/label text uses 14px and page titles 20px. Panel radius uses `--semi-border-radius-large`, controls use Semi's native anatomy and states. No global design files or dependencies are added.

Reusable primitives are Semi `Button`, `Input`, `InputNumber`, `Select`, `Radio`, `Table`, `Modal`, `Banner`, `Progress`, and `Tooltip`. Controls retain the same box in disabled/loading states. Modals have labeled fields, a visible exit, and Escape support. File actions use real buttons, not clickable spans.

## QA Cases And Compatibility

Cases fixed before implementation: initialized empty/populated ISO and disk categories; uninitialized storage; readonly storage; storage/list failure; invalid URL, filename, cap and checksum; administrator/non-administrator; configuration preset with ISO, disk import and clone. Compare 390px and 1440px in light/dark; also probe 320px reflow, text spacing, keyboard focus, modal dismissal and state-stable controls.

The first attempted baseline was blocked by the parallel shell's new import of the not-yet-created images module. The images screen is new, so it has no previous screen. Capture the existing VM wizard before its files are edited. All QA must use read-only requests or isolated fixtures; no VM, storage or account mutations and no request to the unavailable live remote-download endpoint.

Backend deployment must provide `POST /self/storage/remote-download` under the existing API base with `{ url, filename, category: 'iso' | 'disk', max_bytes, sha256? }` and `{ code: 200, data: { task_id: number } }`. Backend remains authoritative for DNS/public-address checks, redirects, checksum, quota and access control. The task-center owner must recognize `image_download`. Disk import preserves the current payload contract; any disk-resize or extra-new-disk support not represented by that contract needs backend compatibility work rather than an invented request field.
