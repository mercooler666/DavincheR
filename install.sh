#!/bin/sh
# Installs DavincheR on macOS. Run: sudo sh install.sh   (remove: sudo sh install.sh --uninstall)
set -e
here=$(cd "$(dirname "$0")" && pwd)
support="/Library/Application Support/Blackmagic Design/DaVinci Resolve"
plugin="$support/Workflow Integration Plugins/com.speedfx.panel"
trans="$support/Fusion/Templates/Edit/Transitions/DavincheR"
fx="$support/Fusion/Templates/Edit/Effects/DavincheR"
lut="$support/LUT/SpeedFX"
old_trans="${trans%DavincheR}SpeedFX"; old_fx="${fx%DavincheR}SpeedFX"
if [ "$1" = "--uninstall" ]; then rm -rf "$old_trans" "$old_fx"; rm -rf "$plugin" "$trans" "$fx"; echo "DavincheR removed"; exit 0; fi
fuscript="/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/Libraries/Fusion/fuscript"
[ -x "$fuscript" ] || { echo "fuscript not found: $fuscript"; exit 1; }
mkdir -p "$plugin" "$trans" "$fx" "$lut"
cp "$here"/plugin/com.speedfx.panel/* "$plugin/"
rm -f "$plugin/config.json"
cp "$here"/templates/Edit/Transitions/SpeedFX/*.setting "$trans/"
cp "$here"/templates/Edit/Effects/SpeedFX/*.setting "$fx/"
cp "$here"/templates/LUT/SpeedFX/*.cube "$lut/"
chmod 777 "$lut"
rm -rf "$old_trans" "$old_fx"
# Lets the panel update itself.
if [ -n "$SUDO_USER" ]; then chown -R "$SUDO_USER" "$plugin" "$trans" "$fx" "$lut"; fi
echo "DavincheR installed. Restart DaVinci Resolve."
