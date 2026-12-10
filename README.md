# Oyun Geliştirme Kampı ve Game Jam Yönetim Platformu

Balıkesir Üniversitesi'ndeki oyun geliştirme kampı ve Game Jam etkinliklerinin başvurudan arşive kadar bütün
sürecini yöneten web uygulaması. İleri İnternet Programlama dersi dönem projesi.

> Geliştirme sürüyor. Şu an hazır olan: veritabanı şeması, giriş ve oturum, etkinlik bazlı yetki, denetim kaydı,
> e-posta kuyruğu.

## Yapı

| Klasör            | Ne yapar                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `apps/api`        | NestJS. Bütün iş kuralları ve veri erişimi. `main.ts` HTTP, `worker.ts` arka plan işleri |
| `packages/shared` | Arayüz ve API'nin ortak doğrulama şemaları, rolleri, durumları                           |
| `infra`           | Docker Compose dosyaları                                                                 |

## Kurulum

Gerekenler: Node.js 24+, pnpm 12, Docker.

```bash
pnpm install
cp .env.example .env        # AUTH_SECRET ve SEED_PASSWORD alanlarını doldur
pnpm dev:services           # PostgreSQL ve Mailpit (sahte e-posta kutusu)
pnpm --filter @gamejam/shared build
pnpm db:migrate
pnpm db:seed                # örnek kişiler (hepsi uydurma)
pnpm dev
```

- API: <http://localhost:3001/api/health>, dokümanı: <http://localhost:3001/api/docs>
- Gönderilen e-postalar: <http://localhost:8025>

## Testler

```bash
pnpm test
```

Testler sahte veritabanıyla değil, Docker'da açılan geçici bir PostgreSQL ile çalışır (Docker açık olmalı).

## Lisans

[Apache 2.0](LICENSE)
