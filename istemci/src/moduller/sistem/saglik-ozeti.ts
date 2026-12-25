import type { Ayrinti, MetrikDakikasi, Uyari } from '#paylasilan/sozlesme/saglik.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { isAdi } from './is-adlari.ts';
import { YANIT_ESIGI_MS, sayiMetni } from './performans.ts';

// Ölçü yerine hüküm (2231): yönetici önce "iyi mi" sorusunun cevabını okur, rakam arkadan gelir. Eşikler sunucunun kuralıdır;
// burada yeni eşik uydurulmaz, yalnız sunucunun uyarısı ve ölçüsü okunur.
export type SaglikTonu = 'tamam' | 'uyari' | 'hata' | 'pasif';

const SAYI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

export function baytMetni(bayt: number): string {
  const birimler = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
  let deger = bayt;
  let i = 0;
  while (deger >= 1024 && i < birimler.length - 1) {
    deger /= 1024;
    i += 1;
  }
  return `${SAYI.format(deger)} ${birimler[i]}`;
}

export interface HizHukmu { ton: SaglikTonu; hukum: string; yorum: string }

// `son` null: son dakikanın ölçüsü yok; undefined: ölçü okunamıyor.
export function hizHukmu(son: MetrikDakikasi | null | undefined): HizHukmu {
  const p95 = son?.istek.p95Ms ?? null;
  if (son === undefined) return { ton: 'pasif', hukum: 'Bilinmiyor', yorum: 'Ölçüler okunamadı' };
  if (p95 === null) return { ton: 'pasif', hukum: 'Ölçü yok', yorum: 'Son dakikada ölçülecek istek gelmedi' };
  return { ton: p95 < YANIT_ESIGI_MS ? 'tamam' : 'uyari', hukum: p95 < YANIT_ESIGI_MS ? 'Hızlı' : 'Yavaş', yorum: `İsteklerin çoğu ${sayiMetni(p95)} ms içinde yanıtlandı` };
}

// Sunucunun uyarısı "ne oldu"dur ve olduğu gibi kalır; "ne demek" ve "ne yapmalı" yöneticinin dilindedir.
export interface SaglikKarari {
  anahtar: string;
  ton: 'hata' | 'uyari';
  onem: 'Kritik' | 'Önemli' | 'Orta';
  baslik: string;
  ne: string;
  anlam: string;
  oneri: string;
  git: { yol: string; metin: string; simge: SimgeAdi } | null;
}

// Uyarıdaki iş kod adı, yöneticinin okuyacağı adla değişir (iş listesindeki adlar).
function okunurIleti(u: Uyari, a: Ayrinti): string {
  return a.isler.reduce((metin, i) => metin.replaceAll(`${i.ad} işi`, `"${isAdi(i.ad)}" işi`), u.ileti);
}

// Sunucu yedekle ilgili dört ayrı şeyi aynı türle bildirir; karışırsa eski dış kopya "yedek alınmıyor" diye okunur.
export function yedekKonusu(ileti: string): 'yedek' | 'deneme' | 'arsiv' | 'dis-kopya' {
  if (/dış kopya/.test(ileti)) return 'dis-kopya';
  if (/^WAL arşivi /.test(ileti)) return 'arsiv';
  return /geri yükle/i.test(ileti) ? 'deneme' : 'yedek';
}

export const yedekOkunamadiMi = (ileti: string): boolean => ileti === 'Yedek durumu okunamadı.';

const YEDEK_AYARI = { yol: '/ayarlar', metin: 'Sistem Ayarları', simge: 'gear' } as const;

function yedekKarari(ileti: string): Omit<SaglikKarari, 'anahtar' | 'ne'> {
  const konu = yedekKonusu(ileti);
  if (konu === 'dis-kopya') {
    return {
      ton: 'uyari', onem: 'Önemli', baslik: 'Şifreli dış kopya alınmalı',
      anlam: 'Sunucu ve yedek diski birlikte bozulursa son dış kopyadan sonraki kayıtlar geri getirilemez.',
      oneri: 'Dış diski takıp kopyayı alın; adımlar kurulum/yedek.md belgesinde.', git: null,
    };
  }
  if (konu === 'arsiv') {
    return {
      ton: 'uyari', onem: 'Önemli', baslik: 'Gün içi koruma çalışmıyor',
      anlam: 'Gece yedeği ayrıdır. Disk gün içinde bozulursa son gece yedeğinden sonraki kayıtlar geri getirilemez.',
      oneri: 'Bilgi işlemden veritabanı arşivini düzeltmesini isteyin; durumu Sistem Ayarları > Yedekler bölümünde görünür.', git: YEDEK_AYARI,
    };
  }
  if (yedekOkunamadiMi(ileti)) {
    return {
      ton: 'uyari', onem: 'Önemli', baslik: 'Yedek durumu okunamadı', anlam: 'Yedeğin alınıp alınmadığı şu an bilinmiyor.',
      oneri: 'Sistem Ayarları > Yedekler bölümünü açın; orada da okunamıyorsa bilgi işleme haber verin.', git: YEDEK_AYARI,
    };
  }
  if (konu === 'deneme') {
    return {
      ton: 'uyari', onem: 'Önemli', baslik: 'Yedekten geri dönme denenmeli',
      anlam: 'Yedek alınıyor ama gerçekten açılıp açılmadığı bilinmiyor; bozuk yedek ancak ihtiyaç anında fark edilir.',
      oneri: 'Bilgi işlemden sunucuda geri yükleme denemesini çalıştırmasını isteyin; sonuç Bakım bölümünde görünür.',
      git: null,
    };
  }
  if (/pg_dump bulunamadı|uyuşmuyor|sürümü okunamadı/.test(ileti)) {
    return {
      ton: 'hata', onem: 'Kritik', baslik: 'Yedek aracı veritabanıyla uyuşmuyor',
      anlam: 'Yedek, veritabanı sunucusuyla aynı PostgreSQL sürümünün aracıyla alınmadıkça durdurulur; bu sürede yeni yedek yoktur.',
      oneri: 'Bilgi işlemden sunucudaki PostgreSQL sürümünün pg_dump tam yolunu TMIV2_PG_DUMP ile vermesini isteyin; sürümler Sistem Ayarları > Yedekler bölümünde görünür.',
      git: YEDEK_AYARI,
    };
  }
  return {
    ton: 'hata', onem: 'Kritik', baslik: /Son yedek/.test(ileti) ? 'Yedek eskidi' : 'Verilerin yedeği alınmıyor',
    anlam: 'Disk bozulur ya da sunucu çalınırsa üretim, stok ve finans kayıtları geri getirilemez.',
    oneri: 'Sistem Ayarları > Yedekler bölümünden başka bir diskte yedek klasörü seçin; ertesi gün geri dönmeyi bir kez deneyin.',
    git: YEDEK_AYARI,
  };
}

const BAKIM = { yol: '/sistem/bakim', metin: 'Bakıma git', simge: 'tool' } as const;

const UYARI_KARARI: Record<Exclude<Uyari['tur'], 'yedek'>, Omit<SaglikKarari, 'anahtar' | 'ne'>> = {
  disk: {
    ton: 'uyari', onem: 'Önemli', baslik: 'Diskte yer azalıyor',
    anlam: 'Yer biterse yedek alınamaz ve sistem yeni kayıt yazamaz.',
    oneri: 'Bilgi işlemden eski dosyaları temizlemesini ya da diski büyütmesini isteyin.', git: BAKIM,
  },
  is: {
    ton: 'uyari', onem: 'Orta', baslik: 'Otomatik bir iş aksıyor',
    anlam: 'Bu işin yaptığı aktarım ya da temizlik gecikiyor; Logo, SmartES gibi bağlantılarda veri eksik kalabilir.',
    oneri: 'Bakım bölümündeki iş listesinde hatanın açıklamasına bakın; sürerse bilgi işleme iletin.', git: BAKIM,
  },
  esik: {
    ton: 'uyari', onem: 'Orta', baslik: 'Sunucu bir sınırı aştı',
    anlam: 'Ekranlar yavaş açılabilir ya da kayıt geç yazılabilir.',
    oneri: 'Gidişat grafiklerinde hangi ölçünün sınır çizgisini geçtiğine bakın; sürerse bilgi işleme iletin.', git: { yol: '/sistem/performans', metin: 'Gidişata bak', simge: 'chart' },
  },
};

export function saglikKararlari(a: Ayrinti): SaglikKarari[] {
  return a.uyarilar.map((u) => ({
    anahtar: `saglik:${u.tur}:${u.ileti}`,
    ne: okunurIleti(u, a),
    ...(u.tur === 'yedek' ? yedekKarari(u.ileti) : UYARI_KARARI[u.tur]),
  }));
}
