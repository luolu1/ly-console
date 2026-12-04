#!/usr/bin/env bash
set -euo pipefail

printf '%s\n' \
    'WARNING: Backend startup restores host networks, bridges, forwarding and public-IP rules.' \
    'It can manage existing VMs and alter host SSH/network state. Use a separate test KVM host.' \
    'A different port, database, libvirt namespace or network namespace is NOT host isolation.' >&2
if [[ "${LY_CONSOLE_ALLOW_HOST_MUTATIONS:-}" != 1 ]]; then
    printf '%s\n' 'Refusing startup. Set LY_CONSOLE_ALLOW_HOST_MUTATIONS=1 explicitly in the invoking environment only after reviewing the host risks.' >&2
    exit 1
fi

root_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
env_file="$root_dir/.env"
if [[ -e "$env_file" || -L "$env_file" ]]; then
    if [[ ! -f "$env_file" || -L "$env_file" || ! -O "$env_file" ]]; then
        printf 'Refusing .env: must be a regular, non-symlink file owned by the invoking user: %s\n' "$env_file" >&2
        exit 1
    fi
    env_mode="$(stat -c '%a' -- "$env_file")"
    if (( (8#$env_mode & 0177) != 0 )); then
        printf 'Refusing .env permissions; use chmod 600 %s\n' "$env_file" >&2
        exit 1
    fi
    set -a
    source "$env_file"
    set +a
fi

: "${KVM_ADMIN_PASS:?Set a unique strong KVM_ADMIN_PASS; backend default credentials are forbidden}"
if [[ "$KVM_ADMIN_PASS" == admin123 || ${#KVM_ADMIN_PASS} -lt 16 ]]; then
    printf '%s\n' 'KVM_ADMIN_PASS must be a unique strong password of at least 16 characters.' >&2
    exit 1
fi
: "${KVM_JWT_SECRET:?Set an operator-generated KVM_JWT_SECRET}"
: "${KVM_VM_CREDENTIAL_SECRET:?Set an independent operator-generated KVM_VM_CREDENTIAL_SECRET}"
: "${KVM_SECURITY_SECRET:?Set an independent operator-generated KVM_SECURITY_SECRET}"

export KVM_PORT="${KVM_PORT:-8081}"
export KVM_DB_PATH="${KVM_DB_PATH:-$root_dir/data/ly-console.db}"
if [[ "$KVM_DB_PATH" != "$root_dir/data/ly-console.db" ]]; then
    printf 'Refusing non-project database; KVM_DB_PATH must be %s\n' "$root_dir/data/ly-console.db" >&2
    exit 1
fi
export KVM_ENV_FILE="$env_file"
export KVM_SITE_TITLE="${KVM_SITE_TITLE:-ly-console}"
export KVM_PUBLIC_ACCESS_ENABLED="${KVM_PUBLIC_ACCESS_ENABLED:-false}"
export KVM_DEVELOPMENT_MODE="${KVM_DEVELOPMENT_MODE:-false}"
export KVM_ADMIN_PASS KVM_JWT_SECRET KVM_VM_CREDENTIAL_SECRET KVM_SECURITY_SECRET

if [[ ! -x "$root_dir/build/ly-console" || ! -f "$root_dir/build/web-dist/index.html" ]]; then
    printf '%s\n' 'Missing build artifacts. Run ./build.sh first; this launcher does not build or install packages.' >&2
    exit 1
fi
umask 077
mkdir -p -- "$root_dir/data"
cd -- "$root_dir/build"
exec ./ly-console
