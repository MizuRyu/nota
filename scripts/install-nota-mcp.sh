#!/usr/bin/env bash
# NotaCore から nota-mcp をビルドし、新しい版に書き出し済みの索引を読ませて通ったときだけ、配置先の実行ファイルを置き換える。
#   scripts/install-nota-mcp.sh           ビルド、索引の確認、退避、置き換え
#   scripts/install-nota-mcp.sh --check   ビルドと索引の確認だけ（置き換えない）
#   scripts/install-nota-mcp.sh --force   索引が無い・読めない・形式が合わなくても置き換える。置き換えた nota-mcp の読み取りは
#                                         EXPORT_UNAVAILABLE か UNSUPPORTED_EXPORT で失敗し得る。起動できない版や、確認自体に失敗した版は置き換えない
# 配置先は NOTA_MCP_BIN_DIR（既定 ~/.local/bin）、索引は NOTA_EXPORT_DIR（既定 ~/.local/share/nota/export）。
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
bin_dir=${NOTA_MCP_BIN_DIR:-$HOME/.local/bin}
export_dir=${NOTA_EXPORT_DIR:-$HOME/.local/share/nota/export}
target=$bin_dir/nota-mcp

check_only=false
force=false
for arg in "$@"; do
  case $arg in
    --check) check_only=true ;;
    --force) force=true ;;
    -h | --help) sed -n '2,7s/^# \{0,1\}//p' "$0"; exit 0 ;;
    *) echo "usage: $0 [--check] [--force] [--help]" >&2; exit 2 ;;
  esac
done

scratch=""
tmp=""
tmp_backup=""
cleanup() {
  rm -f "$tmp" "$tmp_backup"
  if [[ -n $scratch ]]; then rm -rf -- "$scratch"; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

describe() {
  if [[ -e $1 ]]; then
    echo "$(stat -f '%Sm' -t '%Y-%m-%d %H:%M' "$1")、sha256 $(shasum -a 256 "$1" | cut -c1-12)"
  else
    echo "なし"
  fi
}

# 標準入力の JSON の $1 のキーパスにある $2 の型の値を出力する（json）、または値があることを確かめる（has）。
# 値が無いか、型が違うか、JSON として解析できなければ失敗する
json() {
  plutil -extract "$1" raw -expect "$2" -o - - 2>/dev/null
}
has() {
  plutil -extract "$1" json -o /dev/null - 2>/dev/null
}

# 新しい nota-mcp を起動し、存在しない ID の被リンクを問い合わせる。索引が読み込みの判定（目印・形式・必須の列）を通れば NOT_FOUND が返る。
# 0：索引を読めた。1：索引の異常（--force で許せる）。2：起動できない、または確認自体が成り立たない。理由を出力する
# why not nota_list_notes: メモの内容を読まずに、読み込みと同じ判定だけを確かめる
probe() {
  local id response status=0 line initialized=false reply="" text code message
  if ! id=$(uuidgen) || [[ ! $id =~ ^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$ ]]; then
    echo "確認に使う ID を uuidgen で作れません"
    return 2
  fi
  id=$(tr '[:upper:]' '[:lower:]' <<<"$id")
  # 標準エラーは診断なので判定に混ぜない。標準出力は 1 行 1 JSON-RPC メッセージ
  response=$(printf '%s\n' \
    '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"install-nota-mcp","version":"0"}}}' \
    "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"nota_list_backlinks\",\"arguments\":{\"id\":\"$id\"}}}" \
    | NOTA_EXPORT_DIR="$export_dir" "$1" 2>/dev/null) || status=$?
  while IFS= read -r line; do
    case $(json id integer <<<"$line" || true) in
      1) has result.serverInfo <<<"$line" && initialized=true ;;
      2) reply=$line ;;
    esac
  done <<<"$response"
  if ((status != 0)); then
    echo "新しい nota-mcp が起動しません（終了コード $status）"
    return 2
  fi
  if ! $initialized; then
    echo "新しい nota-mcp が initialize に応答しません"
    return 2
  fi
  # 存在しない ID への問い合わせなので、索引の判定を通ったことを示すのはツールの失敗 NOT_FOUND だけ。
  # 成功の結果や空の result は確認として成り立たない。ツールの失敗は content の text に JSON で入る
  if [[ -z $reply ]] || [[ $(json result.isError bool <<<"$reply" || true) != true ]] \
    || ! text=$(json result.content.0.text string <<<"$reply") || ! code=$(json code string <<<"$text"); then
    echo "新しい nota-mcp の応答を解析できません"
    return 2
  fi
  message=$(json message string <<<"$text" || true)
  case $code in
    NOT_FOUND) return 0 ;;
    EXPORT_UNAVAILABLE | UNSUPPORTED_EXPORT | EXPORT_INCONSISTENT | BUSY | PERMISSION_DENIED)
      echo "索引を読めません（$code: $message）"
      return 1 ;;
    *)
      echo "想定外の応答で確認できません（$code: $message）"
      return 2 ;;
  esac
}

expected=$(sed -n 's/^private let schemaVersion = "\(.*\)"$/\1/p' "$root/NotaCore/Sources/NotaMCP/main.swift")
echo "新しい版:   $(git -C "$root" describe --always --dirty)、索引の形式 ${expected:-不明} を読む"
echo "配置先:     $target（$(describe "$target")）"
if [[ -f $export_dir/index.sqlite ]]; then
  actual=$(sqlite3 -readonly -cmd '.timeout 2000' "$export_dir/index.sqlite" "SELECT value FROM meta WHERE key = 'schema_version'" 2>/dev/null || true)
  echo "索引:       $export_dir/index.sqlite（形式 ${actual:-不明}）"
else
  echo "索引:       $export_dir/index.sqlite（なし）"
fi

# why not 既定の .build: 配置先がその成果物へのリンクだと、確認の前にビルドが本番の実体を置き換える。一時の出力先なら配置先と無関係になる
scratch=$(mktemp -d "${TMPDIR:-/tmp}/nota-mcp-build.XXXXXX")
# swift build は NotaCore を基準に相対パスを解決するため、TMPDIR が相対でも後始末と同じ場所を指すよう絶対パスにする
scratch=$(cd "$scratch" && pwd -P)
(cd "$root/NotaCore" && swift build -c release --product nota-mcp --scratch-path "$scratch")
built=$(cd "$root/NotaCore" && swift build -c release --scratch-path "$scratch" --show-bin-path)/nota-mcp

if $check_only; then
  if reason=$(probe "$built"); then
    echo "OK: 新しい nota-mcp が索引を読めます"
    exit 0
  fi
  echo "NG: $reason" >&2
  exit 1
fi

mkdir -p "$bin_dir"
tmp=$(mktemp "$bin_dir/.nota-mcp.XXXXXX")
cp "$built" "$tmp"
chmod 755 "$tmp"

# 置き換える実体そのものを配置の直前に確かめる。ビルド中に索引が書き出し直されても、この時点の索引で判定する
status=0
reason=$(probe "$tmp") || status=$?
if ((status == 2)) || { ((status == 1)) && ! $force; }; then
  echo "NG: $reason。配置先は変更していません" >&2
  ((status == 2)) || echo "Nota アプリを同じ版に更新して書き出し直してください。索引を確かめずに置き換えるときは --force を付けます" >&2
  exit 1
fi
((status == 0)) || echo "注意: --force のため、$reason のまま置き換えます" >&2

if [[ -x $target ]] && cmp -s "$tmp" "$target"; then
  echo "OK: 配置先は新しい版と同一のため、置き換えません"
  exit 0
fi

if [[ -e $target ]]; then
  # 複製を終えてから退避の名前を付け、中断で不完全な退避が残らないようにする
  tmp_backup=$(mktemp "$bin_dir/.nota-mcp.bak.XXXXXX")
  cp -p "$target" "$tmp_backup"
  backup=$target.bak-$(date +%Y%m%d-%H%M%S)-${tmp_backup##*.}
  mv -n "$tmp_backup" "$backup"
  if [[ -e $tmp_backup ]]; then
    echo "NG: 退避先 $backup が既にあります。配置先は変更していません" >&2
    exit 1
  fi
  backups=("$target".bak-*)
  echo "退避:       $backup（退避は計 ${#backups[@]} 件。古い退避は消さない）"
  printf '戻す:       mv -f %q %q\n' "$backup" "$target"
fi

# why not cp で上書き: 同じ inode を書き換えると、書き込み途中に起動したクライアントが欠けた実行ファイルを読み、
# 稼働中の nota-mcp も未読のページを新しい内容から読み得る。別ファイルから rename すれば、稼働中のプロセスは旧版のまま動く
mv -f "$tmp" "$target"
echo "OK: $target を置き換えました（$(describe "$target")）。稼働中の MCP クライアントは再接続後に新しい版を使います"
