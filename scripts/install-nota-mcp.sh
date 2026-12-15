#!/usr/bin/env bash
# NotaCore から nota-mcp をビルドし、索引の形式が合うことを確かめてから配置先の実行ファイルを置き換える。
#   scripts/install-nota-mcp.sh           確認、ビルド、退避、置き換え
#   scripts/install-nota-mcp.sh --check   索引の形式の確認だけ（ビルドしない）
#   scripts/install-nota-mcp.sh --force   形式が合わなくても置き換える
# 配置先は NOTA_MCP_BIN_DIR（既定 ~/.local/bin）、索引は NOTA_EXPORT_DIR（既定 ~/.local/share/nota/export）。
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
bin_dir=${NOTA_MCP_BIN_DIR:-$HOME/.local/bin}
index=${NOTA_EXPORT_DIR:-$HOME/.local/share/nota/export}/index.sqlite
target=$bin_dir/nota-mcp

check_only=false
force=false
for arg in "$@"; do
  case $arg in
    --check) check_only=true ;;
    --force) force=true ;;
    *) echo "usage: $0 [--check] [--force]" >&2; exit 2 ;;
  esac
done

expected=$(sed -n 's/^private let schemaVersion = "\(.*\)"$/\1/p' "$root/NotaCore/Sources/NotaMCP/main.swift")
if [[ -z $expected ]]; then
  echo "NG: NotaMCP/main.swift から schemaVersion を読めません" >&2
  exit 1
fi

describe() {
  if [[ -e $1 ]]; then
    echo "$(stat -f '%Sm' -t '%Y-%m-%d %H:%M' "$1")、sha256 $(shasum -a 256 "$1" | cut -c1-12)"
  else
    echo "なし"
  fi
}

echo "新しい版:   $(git -C "$root" describe --always --dirty)、索引の形式 $expected を読む"
echo "配置先:     $target（$(describe "$target")）"

if [[ -f $index ]]; then
  actual=$(sqlite3 -readonly -cmd '.timeout 2000' "$index" "SELECT value FROM meta WHERE key = 'schema_version'" 2>/dev/null || true)
  echo "索引:       $index（形式 ${actual:-不明}）"
  if [[ $actual != "$expected" ]]; then
    echo "NG: 索引の形式 ${actual:-不明} と新しい nota-mcp の形式 $expected が異なります。置き換えると読み取りが UNSUPPORTED_EXPORT になります。Nota アプリを同じ版に更新して書き出し直すか、--force で置き換えてください" >&2
    if $check_only || ! $force; then exit 1; fi
  fi
else
  echo "索引:       $index（なし。形式の確認を省略）"
fi

if $check_only; then
  echo "OK: 索引の形式の確認を通過しました"
  exit 0
fi

(cd "$root/NotaCore" && swift build -c release --product nota-mcp)
built=$(cd "$root/NotaCore" && swift build -c release --show-bin-path)/nota-mcp

if [[ -e $target ]] && cmp -s "$built" "$target"; then
  echo "OK: 配置先は新しい版と同一のため、置き換えません"
  exit 0
fi

mkdir -p "$bin_dir"
if [[ -e $target ]]; then
  backup=$target.bak-$(date +%Y%m%d-%H%M%S)
  cp -p "$target" "$backup"
  echo "退避:       $backup（戻す: mv -f '$backup' '$target'）"
fi

# why not cp で上書き: 同じ inode を書き換えると、書き込み途中に起動したクライアントが欠けた実行ファイルを読み、
# 稼働中の nota-mcp も未読のページを新しい内容から読み得る。別ファイルから rename すれば、稼働中のプロセスは旧版のまま動く
tmp=$(mktemp "$bin_dir/.nota-mcp.XXXXXX")
trap 'rm -f "$tmp"' EXIT
cp "$built" "$tmp"
chmod 755 "$tmp"
mv -f "$tmp" "$target"

response=$(printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"install-nota-mcp","version":"0"}}}' | "$target")
if [[ $response != *'"serverInfo"'* ]]; then
  echo "NG: 置き換えた nota-mcp が initialize に応答しません。退避した版へ戻してください" >&2
  exit 1
fi
echo "OK: $target を置き換えました（$(describe "$target")）。稼働中の MCP クライアントは再接続後に新しい版を使います"
