type Ortamlar = Record<string, string | undefined>;

export const DENEME_KOPYASI_DEGISKENI = 'TMIV2_DENEME_KOPYASI';

const YEREL_ADRESLER: ReadonlySet<string> = new Set(['127.0.0.1', '::1', 'localhost']);
// Gerçek dünyaya iş yaptıran bağlantılar: deneme kopyasında bunlardan biri tanımlıysa denemede basılan düğme gerçek
// deftere, yazıcıya, tezgâha ya da birinin posta kutusuna ulaşırdı.
const DIS_BAGLANTILAR: readonly string[] = [
  'TMIV2_LOGO_KOPRU_ADRESI', 'TMIV2_SMARTES_ADRESI', 'TMIV2_TEZGAH_MTCONNECT_ADRESI', 'TMIV2_ETIKET_YAZICI_AGI',
  'TMIV2_POSTA_SUNUCUSU', 'TMIV2_POSTA_DIS_SUNUCUSU', 'TMIV2_DIS_KOPRU_ADRESI', 'TMIV2_PUSH_ACIK',
];

// Deneme kopyası, telefon ve tablet denemesi için ayrı bilgisayarda örnek veriyle duran kurulumdur (kurulum/deneme-kopyasi.md).
// Denetim ayar okunurken yapılır: sunucu, göç ve örnek veri yüklemesi tek bir bağlantı açmadan durur.
export function denemeKopyasiOku(env: Ortamlar): { denemeKopyasi?: true } {
  const deger = env[DENEME_KOPYASI_DEGISKENI]?.trim() ?? '';
  if (deger === '') return {};
  if (deger !== '1') throw new Error(`Ortam değişkeni geçersiz: ${DENEME_KOPYASI_DEGISKENI} (boş ya da 1 olmalı)`);
  const red = (neden: string): Error => new Error(`Deneme kopyası açılmaz: ${neden}`);
  if (env['TMIV2_ORTAM']?.trim() === 'canli') throw red('TMIV2_ORTAM=canli. Canlı kurulum deneme kopyası olamaz.');
  const adres = env['TMIV2_PG_HOST']?.trim() ?? '';
  if (!YEREL_ADRESLER.has(adres.toLowerCase())) {
    throw red(`TMIV2_PG_HOST başka bir bilgisayarı gösteriyor (${adres}). Deneme kopyası yalnız kendi bilgisayarındaki veritabanına bağlanır.`);
  }
  const acik = DIS_BAGLANTILAR.filter((ad) => (env[ad]?.trim() ?? '') !== '');
  if (acik.length > 0) throw red(`gerçek bağlantı tanımlı: ${acik.join(', ')}. Bu satırları .env dosyasından silin.`);
  return { denemeKopyasi: true };
}
