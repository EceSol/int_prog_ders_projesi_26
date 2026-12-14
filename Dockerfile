# Uygulamanın tek image'ı: API, worker ve web aynı derlenmiş koddan çalışır.
# Hangisinin başlayacağını compose dosyasındaki "command" belirler (infra/prod/compose.yaml).
FROM node:24-slim

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NEXT_TELEMETRY_DISABLED=1
# package.json'daki "packageManager" alanında yazan pnpm sürümünü kullanır.
RUN corepack enable

# Yüklenen dosyaların klasörü. Boş volume ilk bağlandığında bu sahiplik ve izin (700) ona kopyalanır.
RUN mkdir -p /app /data/storage \
    && chown node:node /app /data/storage \
    && chmod 700 /data/storage

# Uygulama yönetici (root) olarak değil, sıradan "node" kullanıcısıyla çalışır.
USER node
WORKDIR /app

# Önce yalnızca bağımlılık listeleri: kod değişince bağımlılıklar yeniden indirilmez (katman önbelleği).
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node apps/api/package.json apps/api/
COPY --chown=node:node apps/web/package.json apps/web/
COPY --chown=node:node packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

COPY --chown=node:node . .

# Next.js sunucusunun API'ye ulaştığı iç adres (Docker ağındaki "api" servisi).
ENV API_URL=http://api:3001
# Paketler sırayla derlenir: 2 GB RAM'li sunucuda aynı anda iki derleme belleği doldurur.
RUN pnpm --filter @gamejam/shared build \
    && pnpm --filter @gamejam/api build \
    && pnpm --filter @gamejam/web build

ENV NODE_ENV=production
