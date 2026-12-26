#!/bin/sh
# Instala el CLI de Shalom y su skill. Volver a ejecutarlo actualiza.
set -eu
repo=https://github.com/srsergi0/shalom-skill
raw=https://raw.githubusercontent.com/srsergi0/shalom-skill/main

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) echo "Sistema no soportado. En Windows usa install.ps1." >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) echo "Procesador no soportado: $(uname -m)" >&2; exit 1 ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
echo "Descargando Shalom CLI..."
curl -fsSL "$repo/releases/latest/download/shalom-$os-$arch.tar.gz" -o "$tmp/shalom.tar.gz"
curl -fsSL "$raw/skills/shalom/SKILL.md" -o "$tmp/SKILL.md"
mkdir -p "$HOME/.shalom-cli/bin"
tar -xzf "$tmp/shalom.tar.gz" -C "$HOME/.shalom-cli/bin"

# .agents: estándar común (Codex, Cursor, Gemini CLI, Copilot, OpenCode...). .claude: Claude Code.
for agent in .agents .claude; do
  mkdir -p "$HOME/$agent/skills/shalom"
  cp "$tmp/SKILL.md" "$HOME/$agent/skills/shalom/SKILL.md"
done
echo 'Listo. Reinicia tu agente de IA y dile: "Inicia sesión en Shalom"'
