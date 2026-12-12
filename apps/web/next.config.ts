import type { NextConfig } from 'next';
import { API_URL } from './lib/config';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Kamera yalnızca yoklama QR kodunu okutmak için açık.
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
];

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // Next.js geliştirme sırasında depoya kendi dosyalarını eklemesin.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // /oyunlar (HTML5 oyun dosyaları) hariç: o yanıtların başlıklarını API verir. Buradaki X-Frame-Options: DENY
  // oyunu kendi sayfasındaki iframe'de de engellerdi.
  headers: async () => [{ source: '/((?!oyunlar/).*)', headers: securityHeaders }],
  // Tarayıcı API'yi aynı adresten görür: CORS gerekmez, oturum çerezi üçüncü tarafa gitmez.
  // Canlıda /api isteklerini Next.js'e uğramadan ters vekil (Caddy) yönlendirir.
  rewrites: async () => [
    { source: '/api/:path*', destination: `${API_URL}/api/:path*` },
    // HTML5 oyun dosyaları: API verir (yol → dosya eşlemesi, yayın denetimi ve CSP sandbox başlığı orada).
    // Aynı alan adından sunulur; oyun yine de sandbox sayesinde "null" kaynaklı yabancı sayılır.
    { source: '/oyunlar/:path*', destination: `${API_URL}/api/oyunlar/:path*` },
  ],
};

export default config;
