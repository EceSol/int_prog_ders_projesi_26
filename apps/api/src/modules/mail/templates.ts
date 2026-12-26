import type { TokenPurpose } from '@gamejam/shared';

export interface MailTemplate {
  /** Panelde gösterilen ad. */
  label: string;
  subject: string;
  body: string;
  /** Şablonda {{ link }} varsa: gönderim anında üretilecek jetonun amacı ve açılacak sayfa. */
  link?: { purpose: TokenPurpose; path: string };
}

/** Varsayılan şablonlar. Konu ve metin panelden değiştirilebilir (email_templates), bağlantı türü değiştirilemez. */
export const MAIL_TEMPLATES = {
  announcement: {
    label: 'Etkinlik duyurusu',
    subject: '{{ eventName }} · {{ title }}',
    body: '{{ body }}\n\nDuyurulara git\n{{ url }}',
  },
  event_reminder: {
    label: 'Etkinlik hatırlatması',
    subject: '{{ eventName }}: {{ title }}',
    body: `Merhaba,

{{ message }}

{{ url }}`,
  },
  account_activation: {
    label: 'Hesap aktivasyonu',
    subject: 'Game Jam hesabını etkinleştir',
    body: `Merhaba {{ name }},

Senin için bir hesap açıldı. Parolanı belirleyip hesabını etkinleştirmek için bağlantıyı aç:

{{ link }}

Bağlantı 72 saat geçerli ve yalnızca bir kez kullanılabilir.`,
    link: { purpose: 'account_activation', path: '/hesap/etkinlestir' },
  },
  password_reset: {
    label: 'Parola sıfırlama',
    subject: 'Parolanı yenile',
    body: `Merhaba {{ name }},

Yeni parola belirlemek için bağlantıyı aç:

{{ link }}

Bağlantı 30 dakika geçerli ve yalnızca bir kez kullanılabilir. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.`,
    link: { purpose: 'password_reset', path: '/hesap/parola-yenile' },
  },
  applicant_sign_in: {
    label: 'Başvuru girişi',
    subject: 'Başvuruna giriş bağlantın',
    body: `Merhaba,

Başvurunu doldurmak ya da durumunu görmek için bağlantıyı aç:

{{ link }}

Bağlantı 30 dakika geçerli ve yalnızca bir kez kullanılabilir.`,
    link: { purpose: 'applicant_sign_in', path: '/basvuru/giris' },
  },
  application_received: {
    label: 'Başvuru alındı',
    subject: '{{ eventName }}: başvurun alındı',
    body: `Merhaba {{ name }},

{{ eventName }} başvurunu aldık. Transkriptin organizatörler tarafından kontrol edilecek.

Başvurunu {{ deadline }} tarihine kadar güncelleyebilir, durumunu istediğin zaman buradan görebilirsin:

{{ url }}

Sonuçlar açıklandığında sana e-posta göndereceğiz.`,
  },
  document_requested: {
    label: 'Belge yeniden yükleme talebi',
    subject: '{{ eventName }}: transkriptini yeniden yükle',
    body: `Merhaba {{ name }},

{{ eventName }} başvurundaki transkriptle ilgili organizatörün bir isteği var:

{{ reason }}

Yeni dosyayı {{ expiresAt }} tarihine kadar yükleyebilirsin:

{{ url }}`,
  },
  invitation_activate: {
    label: 'Katılım daveti (yeni hesap)',
    subject: '{{ eventName }}: katılım davetin',
    body: `Merhaba {{ name }},

{{ eventName }} için {{ category }} kategorisinde seçildin. Tebrikler!

Daveti yanıtlamak için önce hesabını etkinleştir, yani parolanı belirle:

{{ link }}

Sonra giriş yapıp katılıp katılmayacağını davet sayfanda bildir:

{{ url }}

Yanıt süren bu e-postanın gönderildiği anda başladı; son yanıt zamanı davet sayfanda yazar. Süre içinde yanıt
vermezsen yerin yedek listedeki sıradaki kişiye geçer. Etkinleştirme bağlantısı yalnızca bir kez kullanılabilir;
süresi geçerse etkinliğin organizatöründen davet e-postasını yeniden göndermesini iste.`,
    link: { purpose: 'account_activation', path: '/hesap/etkinlestir' },
  },
  invitation: {
    label: 'Katılım daveti (hesabı olan)',
    subject: '{{ eventName }}: katılım davetin',
    body: `Merhaba {{ name }},

{{ eventName }} için {{ category }} kategorisinde seçildin. Tebrikler!

Hesabınla giriş yapıp katılıp katılmayacağını davet sayfanda bildir:

{{ url }}

Yanıt süren bu e-postanın gönderildiği anda başladı; son yanıt zamanı davet sayfanda yazar. Süre içinde yanıt
vermezsen yerin yedek listedeki sıradaki kişiye geçer.`,
  },
  invitation_reminder: {
    label: 'Davet hatırlatması',
    subject: '{{ eventName }}: davetinin süresi doluyor',
    body: `Merhaba {{ name }},

{{ eventName }} davetine henüz yanıt vermedin. Yanıt süren {{ expiresAt }} tarihinde doluyor.

{{ url }}`,
  },
  result_waitlisted: {
    label: 'Sonuç: yedek liste',
    subject: '{{ eventName }}: başvurunun sonucu',
    body: `Merhaba {{ name }},

{{ eventName }} başvurun değerlendirildi. {{ category }} kategorisinde yedek listedesin{{ rankText }}.

Bir yer açılırsa sana davet e-postası gelecek. Başvurunun durumunu her zaman buradan görebilirsin:

{{ url }}`,
  },
  result_rejected: {
    label: 'Sonuç: kabul edilmedi',
    subject: '{{ eventName }}: başvurunun sonucu',
    body: `Merhaba {{ name }},

{{ eventName }} başvurun değerlendirildi. Bu yıl kontenjan sınırlı olduğu için seni aralarına alamadık.

İlgin için teşekkür ederiz. Gelecek yıl yeniden başvurursan bu başvurun değerlendirmede dikkate alınır.`,
  },
  waitlist_closed: {
    label: 'Yedek liste kapandı',
    subject: '{{ eventName }}: yedek liste kapandı',
    body: `Merhaba {{ name }},

{{ eventName }} için yedek davetleri sona erdi ve kontenjan doldu. Bu yıl sana yer açılamadı.

İlgin için teşekkür ederiz. Gelecek yıl yeniden başvurursan bu başvurun değerlendirmede dikkate alınır.`,
  },
  participation_confirmed: {
    label: 'Katılım onayı',
    subject: '{{ eventName }}: katılımın onaylandı',
    body: `Merhaba {{ name }},

{{ eventName }} katılımın onaylandı. Eğitim programı ve duyurular panelinde:

{{ url }}`,
  },
  training_changed: {
    label: 'Eğitim programı değişti',
    subject: '{{ eventName }}: "{{ title }}" eğitiminde değişiklik',
    body: `Merhaba {{ name }},

{{ eventName }} etkinliğindeki "{{ title }}" eğitiminde değişiklik var:

{{ change }}

Güncel bilgiler
Zaman: {{ when }}
Yer: {{ location }}

Eğitim sayfası:

{{ url }}`,
  },
} as const satisfies Record<string, MailTemplate>;

export type MailTemplateKey = keyof typeof MAIL_TEMPLATES;

export const isMailTemplateKey = (key: string): key is MailTemplateKey => Object.hasOwn(MAIL_TEMPLATES, key);
