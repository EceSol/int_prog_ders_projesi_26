#!/usr/bin/env bash
# yedekle.sh'ın aldığı yedeği geri yükler.
#   ./geri-yukle.sh ~/gamejam-yedek/yedek-20270101T030000Z
# Yedek önce ayrı bir veritabanına açılır; hata olursa çalışan veritabanına dokunulmaz.
# Eski veritabanı silinmez, gamejam_onceki_<zaman> adıyla durur.
set -euo pipefail

[[ $# -eq 1 && -d $1 ]] || { echo "Kullanım: $0 <yedek klasörü>" >&2; exit 1; }
yedek=$(realpath "$1")
cd "$(dirname "${BASH_SOURCE[0]}")"
(cd "$yedek" && sha256sum --check --quiet SHA256SUMS) || { echo "Yedek bozuk ya da eksik." >&2; exit 1; }

echo "Site kısa süre kapanır ve veriler şu yedeğe döner: $(basename "$yedek")"
read -r -p "Devam etmek için EVET yaz: " cevap
[[ $cevap == EVET ]] || { echo "Vazgeçildi."; exit 1; }

sql() { docker compose exec -T postgres psql -U gamejam -d postgres -v ON_ERROR_STOP=1 -qc "$1" < /dev/null; }
onceki=gamejam_onceki_$(date -u +%Y%m%d%H%M%S)

sql 'drop database if exists gamejam_geri'
sql 'create database gamejam_geri'
docker compose exec -T postgres pg_restore -U gamejam -d gamejam_geri --exit-on-error --single-transaction \
  < "$yedek/veritabani.dump"

docker compose stop web api worker
# Dosya adları benzersizdir ve içerikleri değişmez: yedektekiler eklenir, var olanlar silinmez.
docker compose run --rm --no-deps -T api tar xzf - -C /data/storage < "$yedek/dosyalar.tgz"
sql "alter database gamejam rename to $onceki"
sql 'alter database gamejam_geri rename to gamejam'

# Yedek eski bir sürümdense şema burada güncellenir.
docker compose up -d
echo "Geri yüklendi. Önceki veritabanı: $onceki"
echo "Siteyi kontrol ettikten sonra silmek için:"
echo "  docker compose exec postgres dropdb -U gamejam $onceki"
