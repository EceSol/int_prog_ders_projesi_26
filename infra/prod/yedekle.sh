#!/usr/bin/env bash
# Veritabanının ve yüklenen dosyaların yedeğini alır. Site açık kalır.
#   ./yedekle.sh [klasör]        varsayılan klasör: ~/gamejam-yedek
#   SAKLA=14 ./yedekle.sh        son 14 yedeği tutar (varsayılan 7)
# Yedek kişisel veri içerir: klasör yalnızca sahibine açıktır; bir kopyasını sunucunun dışında saklayın.
set -euo pipefail
umask 077

hedef=$(realpath -m "${1:-$HOME/gamejam-yedek}")
sakla=${SAKLA:-7}
[[ $sakla =~ ^[1-9][0-9]*$ ]] || { echo "SAKLA pozitif bir tam sayı olmalı." >&2; exit 1; }
cd "$(dirname "${BASH_SOURCE[0]}")"
mkdir -p "$hedef"

ad=yedek-$(date -u +%Y%m%dT%H%M%SZ)
gecici=$(mktemp -d "$hedef/.yarim-XXXXXX")
trap 'rm -rf "$gecici"' EXIT

# Önce veritabanı, sonra dosyalar: arada yüklenen dosya yedekte fazladan durur, kaydı olan dosya eksik kalmaz.
docker compose exec -T postgres pg_dump -U gamejam -d gamejam --format=custom > "$gecici/veritabani.dump"
docker compose run --rm --no-deps -T api tar czf - -C /data/storage . > "$gecici/dosyalar.tgz"

# Yarım kalmış yedek geçerli sayılmasın.
docker compose exec -T postgres pg_restore --list < "$gecici/veritabani.dump" > /dev/null
tar tzf "$gecici/dosyalar.tgz" > /dev/null
(cd "$gecici" && sha256sum veritabani.dump dosyalar.tgz > SHA256SUMS)

mv "$gecici" "$hedef/$ad"
trap - EXIT

# Yalnızca bu betiğin adlandırdığı eski yedekler silinir.
find "$hedef" -mindepth 1 -maxdepth 1 -type d -name 'yedek-????????T??????Z' | sort -r | tail -n "+$((sakla + 1))" |
  while IFS= read -r eski; do rm -rf -- "$eski"; done

echo "Yedek hazır: $hedef/$ad"
