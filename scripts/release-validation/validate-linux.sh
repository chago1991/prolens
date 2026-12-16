#!/usr/bin/env bash
# Copyright (c) Freelens Authors. All rights reserved.
# Licensed under MIT License. See LICENSE in root directory for more information.
#
# Validates a Linux package of ProLens: metadata, dependencies, desktop
# integration, install, the first launch, removal and reinstall and, given a
# previous package of the same kind, an upgrade.
#
#   validate-linux.sh <ProLens.AppImage | prolens.deb | prolens.rpm> [previous package]
#
# Installing a .deb needs apt and sudo, an .rpm dnf and sudo (or root). The
# launch runs under xvfb-run when there is no display. As root, the launch
# runs as the user named by LAUNCH_USER: Chromium does not run as root.

source "$(dirname "$0")/lib.sh"

package=${1:?usage: validate-linux.sh <package> [previous package]}
previous=${2:-}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
install_dir=/opt/ProLens
sudo=""
[[ $EUID -eq 0 ]] || sudo=sudo

case $(uname -m) in
  x86_64) want_arch='x86-64' ;;
  aarch64) want_arch='aarch64|ARM aarch64' ;;
esac

# The command that starts a program the way a desktop session would.
launcher=()
[[ -z ${DISPLAY:-} && -z ${WAYLAND_DISPLAY:-} ]] && launcher=(xvfb-run -a)
if [[ $EUID -eq 0 ]]; then
  launcher=(runuser -u "${LAUNCH_USER:?set LAUNCH_USER to run the launch check as root}" -- "${launcher[@]}")
fi

# The arguments of the Exec line of a desktop file, after the program.
exec_args() {
  grep -m1 '^Exec=' "$1" | sed -E 's/^Exec=("[^"]*"|[^ ]+) ?//; s/ ?%[uUfF]//g'
}

check_binary() {
  local exe=$1
  [[ -x $exe ]] && pass "$(basename "$exe") is executable" || fail "$exe is not executable"
  if [[ $(file -b "$exe") =~ $want_arch ]]; then pass "$(basename "$exe") is built for $(uname -m)"; else fail "$exe is not built for $(uname -m)"; fi
  local missing
  missing=$(ldd "$exe" 2>/dev/null | grep 'not found' || true)
  [[ -z $missing ]] && pass "every shared library of $(basename "$exe") resolves" || fail "missing libraries: $missing"
  local dir
  dir=$(dirname "$exe")
  for tool in kubectl helm freelens-k8s-proxy; do
    local f
    f=$(find "$dir/resources" -path "*/$tool" -type f | head -n 1)
    [[ -n $f && -x $f ]] && pass "bundled $tool is executable" || fail "bundled $tool is missing or not executable"
  done
}

check_desktop_file() {
  local desktop=$1
  [[ -f $desktop ]] || {
    fail "no desktop file"
    return
  }
  if command -v desktop-file-validate >/dev/null; then
    desktop-file-validate "$desktop" && pass "desktop file is valid" || fail "desktop file is invalid"
  fi
  grep -q '^MimeType=.*x-scheme-handler/prolens' "$desktop" && pass "registers the prolens:// handler" || fail "no prolens:// handler"
  grep -q '^Icon=' "$desktop" && pass "desktop file names an icon" || fail "desktop file names no icon"
}

check_installed() {
  local name=$1
  check_binary "$install_dir/prolens"
  local sandbox=$install_dir/chrome-sandbox
  if [[ -f $sandbox ]]; then
    [[ $(stat -c %a "$sandbox") == 4755 && $(stat -c %U "$sandbox") == root ]] &&
      pass "chrome-sandbox is setuid root" || fail "chrome-sandbox is not setuid root: the sandbox cannot start"
  fi
  check_desktop_file /usr/share/applications/prolens.desktop
  find /usr/share/icons/hicolor -name 'prolens.png' -print -quit | grep -q . && pass "icons installed" || fail "no icons installed"
  ls /usr/share/metainfo/app.prolens.ProLens.metainfo.xml >/dev/null 2>&1 && pass "AppStream metadata installed" || note "no AppStream metadata"
  # shellcheck disable=SC2046
  launch_check "$name" "${launcher[@]}" "$install_dir/prolens" $(exec_args /usr/share/applications/prolens.desktop)
}

deb_install() { $sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$(realpath "$1")" >"$work/apt.log" 2>&1; }
deb_remove() { $sudo env DEBIAN_FRONTEND=noninteractive apt-get purge -y -qq "${1:-prolens}" >"$work/apt.log" 2>&1; }
rpm_install() { $sudo dnf install -y -q "$(realpath "$1")" >"$work/dnf.log" 2>&1; }
rpm_remove() { $sudo dnf remove -y -q "${1:-prolens}" >"$work/dnf.log" 2>&1; }

check_removed() {
  [[ ! -e $install_dir/prolens ]] && pass "removal deletes the application" || fail "$install_dir is still there after removal"
  [[ ! -e /usr/share/applications/prolens.desktop ]] && pass "removal deletes the desktop file" || fail "desktop file left after removal"
}

sha256_check "$package"

case $package in
  *.AppImage)
    chmod +x "$package"
    if [[ $(file -b "$package") =~ $want_arch ]]; then pass "AppImage is built for $(uname -m)"; else fail "AppImage is not built for $(uname -m)"; fi
    # Extracting needs no FUSE, which minimal systems lack.
    (cd "$work" && "$(realpath "$package")" --appimage-extract >/dev/null)
    root=$work/squashfs-root
    [[ -x $root/AppRun ]] && pass "AppImage extracts" || fail "AppImage does not extract"
    check_binary "$root/prolens"
    desktop=$(find "$root" -maxdepth 1 -name '*.desktop' | head -n 1)
    check_desktop_file "$desktop"
    [[ -n $(find "$root" -maxdepth 1 -name '*.png' -o -maxdepth 1 -name '.DirIcon') ]] && pass "AppImage has an icon" || fail "AppImage has no icon"
    [[ $EUID -eq 0 ]] && chmod -R a+rX "$work"
    # shellcheck disable=SC2046
    launch_check "AppImage" "${launcher[@]}" "$root/AppRun" $(exec_args "$desktop")
    ;;

  *.deb)
    info=$(dpkg-deb --field "$package" Package Version Architecture Maintainer Depends)
    echo "$info"
    for field in Package Version Maintainer Depends; do
      grep -q "^$field: ." <<<"$info" && pass "deb has $field" || fail "deb has no $field"
    done
    if [[ -n $previous ]]; then
      # Releases before the rename were packaged as "freelens"; the new
      # package takes their files over (Replaces).
      old_name=$(dpkg-deb --field "$previous" Package)
      deb_install "$previous" && deb_install "$package" && pass "upgrade from $(basename "$previous") ($old_name)" || fail "upgrade failed: $(tail -5 "$work/apt.log")"
      deb_remove
      [[ $old_name == prolens ]] || deb_remove "$old_name" || true
    fi
    if deb_install "$package"; then pass "deb installs with its dependencies"; else fail "deb install failed: $(tail -5 "$work/apt.log")"; fi
    command -v aa-status >/dev/null && [[ -f /etc/apparmor.d/prolens ]] && pass "AppArmor profile installed" || note "AppArmor profile not checked"
    check_installed "deb"
    deb_remove && check_removed
    deb_install "$package" && pass "reinstall after removal" || fail "reinstall failed"
    deb_remove
    ;;

  *.rpm)
    rpm -qpi "$package" | grep -E '^(Name|Version|Architecture|Packager|Vendor|License|URL)' || true
    rpm -qp --queryformat '%{NAME}' "$package" | grep -q prolens && pass "rpm metadata" || fail "rpm has no name"
    rpm -qpR "$package" >"$work/requires"
    [[ -s $work/requires ]] && pass "rpm declares $(wc -l <"$work/requires") requirements" || fail "rpm declares no requirements"
    if [[ -n $previous ]]; then
      old_name=$(rpm -qp --queryformat '%{NAME}' "$previous")
      if rpm_install "$previous"; then
        if [[ $old_name != prolens ]]; then
          # rpm cannot take files over from a package of another name: the
          # documented upgrade from a release before the rename removes it first.
          note "previous package is named $old_name: removed before installing prolens"
          rpm_remove "$old_name"
        fi
        rpm_install "$package" && pass "upgrade from $(basename "$previous")" || fail "upgrade failed: $(tail -5 "$work/dnf.log")"
      else
        fail "previous package does not install: $(tail -5 "$work/dnf.log")"
      fi
      rpm_remove
    fi
    if rpm_install "$package"; then pass "rpm installs with its dependencies"; else fail "rpm install failed: $(tail -5 "$work/dnf.log")"; fi
    check_installed "rpm"
    rpm_remove && check_removed
    rpm_install "$package" && pass "reinstall after removal" || fail "reinstall failed"
    rpm_remove
    ;;

  *)
    echo "unknown package type: $package" >&2
    exit 2
    ;;
esac

finish
