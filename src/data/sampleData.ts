import type { GlossaryTerm } from '../types/qa';

export const SAMPLE_GLOSSARY = `Dashboard = Kontrol Paneli
Workspace = Çalışma Alanı
Two-Factor Authentication = İki Aşamalı Doğrulama
Subscription = Abonelik`;

export const SAMPLE_GLOSSARY_ENTRIES: GlossaryTerm[] = [
  {
    id: 'sample-term-1',
    source: 'Dashboard',
    target: 'Kontrol Paneli',
    domain: 'Teknik',
    note: 'Ana ürün arayüzü başlığı; "Gösterge Paneli" yerine bu terimi kullanın.',
    forbidden: false,
  },
  {
    id: 'sample-term-2',
    source: 'Workspace',
    target: 'Çalışma Alanı',
    domain: 'Teknik',
    note: 'Kurumsal ekip alanı karşılığı.',
    forbidden: false,
  },
  {
    id: 'sample-term-3',
    source: 'Workspace',
    target: 'çalışma ortamı',
    domain: 'Teknik',
    note: 'Yasaklı varyasyon — daima "Çalışma Alanı" kullanılmalıdır.',
    forbidden: true,
  },
  {
    id: 'sample-term-4',
    source: 'Two-Factor Authentication',
    target: 'İki Aşamalı Doğrulama',
    domain: 'Teknik',
    note: 'Güvenlik ayarlarında kısaltma (2FA) olmadan açık yazılır.',
    forbidden: false,
  },
  {
    id: 'sample-term-5',
    source: 'Subscription',
    target: 'Abonelik',
    domain: 'Hukuk',
    note: 'Sözleşme ve faturalandırma metinlerinde standart hukuki karşılık.',
    forbidden: false,
  },
];

export const SAMPLE_SOURCE_TEXT = `Welcome to your Dashboard. You have 3 unread notifications waiting for review.
Your annual Subscription will automatically renew on May 14, 2026 for $149.90.
Please enable Two-Factor Authentication in your Workspace settings to protect your account.
All exported reports are permanently deleted after 30 days for security compliance.
If you experience any billing issues, contact our support team at any time.
Never share your API secret key with unauthorized third-party applications or external contractors.
Click the Save button below to apply your new language preferences immediately.
Save changes before leaving this page.
Save Changes before leaving this page.
Reset user preferences.
Restore factory defaults.`;

export const SAMPLE_TARGET_TEXT = `Dashboard ekranına hoş geldiniz. İnceleme bekleyen 5 okunmamış bildiriminiz var.
Yıllık Abonelik planınız 18 Mayıs 2026 tarihinde 149,90 $ karşılığında otomatik olarak yenilenecektir.
Hesabını korumak için çalışma ortamı ayarlarından İki Aşamalı Doğrulama'yı etkinleştir.
Dışa aktarılan tüm raporlar güvenlik uyumluluğu amacıyla 30 gün sonra kalıcı olarak arşivlenir.

Anahtarını paylaşma.
Yeni dil tercihlerinizi derhal uygulamak için aşağıdaki Kaydet butonuna tıklama işlemini gerçekleştiriniz.
Bu sayfadan ayrılmadan önce değişiklikleri kaydedin.
Sayfadan çıkmadan değişiklikleri saklayın.
Ayarları sıfırla.
Ayarları sıfırla.`;
