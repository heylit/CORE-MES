import { BILINMEYEN_EKRAN, ekranAdi } from '#paylasilan/ekran-yollari.ts';
import { isAdi } from '#paylasilan/is-adlari.ts';
import { SORUN_KISI_EN_COK, type SorunDurumu, type SorunSuzgeci, type SorunTuru } from '#paylasilan/sorun-degerleri.ts';
import { type SorunAdimi, type SorunAyrintisi, type SorunSatiri } from '#paylasilan/sozlesme/sorun.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';

export const DURUM_BILGISI: Record<SorunDurumu, { ad: string; ton: RozetTonu }> = {
  geri: { ad: 'Geri geldi', ton: 'hata' },
  yeni: { ad: 'Yeni', ton: 'uyari' },
  bakiliyor: { ad: 'Bakılıyor', ton: 'bilgi' },
  kurulum: { ad: 'Kurulum bekliyor', ton: 'bilgi' },
  izleniyor: { ad: 'İzleniyor', ton: 'pasif' },
  cozuldu: { ad: 'Çözüldü', ton: 'tamam' },
  yok: { ad: 'Yok sayıldı', ton: 'pasif' },
};

export const TUR_BILGISI: Record<SorunTuru, { ad: string; simge: SimgeAdi }> = {
  ekran: { ad: 'Ekran hatası', simge: 'laptop' },
  sunucu: { ad: 'Sunucu hatası', simge: 'cpu' },
  takilma: { ad: 'Takılma', simge: 'clock' },
  kapanma: { ad: 'Kapanma', simge: 'stop' },
  is: { ad: 'Zamanlanmış iş', simge: 'calendar' },
  sayi: { ad: 'Sayı uyuşmazlığı', simge: 'ruler' },
};

export const BOS_MESAJ: Record<SorunSuzgeci, string> = {
  acik: 'Açık sorun yok',
  geri: 'Geri gelen sorun yok',
  bekleyen: 'Düzeltmesi beklenen ya da izlenen sorun yok',
  cozuldu: 'Çözülmüş sorun yok',
  hepsi: 'Henüz sorun kaydı yok',
};

export const SURUM_BILINMIYOR = 'Sürüm bilinmiyor';
// Güncelleyicinin yayın adı; elle kurulumda commit'in başı.
export const surumAdi = (s: { commit: string; yayin: string | null }): string => s.yayin ?? s.commit.slice(0, 7);
const SAYI = new Intl.NumberFormat('tr-TR');
export const kezMetni = (kez: number): string => `${SAYI.format(kez)} kez`;

// Kişiye bağlı olmayan türlerde null: "0 kişi" yazmak kimsenin etkilenmediğini söylerdi.
export function kisiMetni(s: Pick<SorunSatiri, 'kisiSayisi'>): string | null {
  if (s.kisiSayisi === 0) return null;
  return s.kisiSayisi > SORUN_KISI_EN_COK ? `${String(SORUN_KISI_EN_COK)}+ kişi` : `${String(s.kisiSayisi)} kişi`;
}

export const yerMetni = (s: Pick<SorunSatiri, 'tur' | 'sayfa' | 'uc'>): string | null => (s.tur === 'is' ? null : s.sayfa ?? s.uc);

// Yalnız sunucunun tanıdığı nedenler; tanınmayan hatada neden yazılmaz.
const NEDENLER: Record<string, string> = {
  'bos-deger': 'beklediği bir bilgi boş geldiği için',
  'olmayan-islev': 'kodda olmayan bir işlev çağrıldığı için',
  'gecersiz-tarih': 'geçersiz bir tarih geldiği için',
  'liste-degil': 'liste beklerken başka türde bilgi geldiği için',
  'sonsuz-dongu': 'aynı işlemi durmadan yinelediği için',
  'tanimsiz-ad': 'kodda tanımlanmamış bir ad kullanıldığı için',
  'bozuk-veri': 'gelen veriyi okuyamadığı için',
};

const DUZELTMEYE_VER = 'Geliştirme paketini düzeltmeyi yapacak kişiye verin. Nedeni bulununca not ekleyin.';

const OZEL: Record<string, { ne: string; yap: string }> = {
  'eski-sekme': {
    ne: 'Kurulumdan önce açılmış bir sekme, yeni sürümde bulunmayan bir dosyayı istedi.',
    yap: 'Kişi sayfayı yenilesin. Kurulumdan sonra birkaç kez görülmesi olağandır.',
  },
  mesgul: {
    ne: 'Sunucu aynı anda gelen işlere yetişemedi ve bazı istekleri geri çevirdi.',
    yap: 'Son görülme saatinde toplu aktarım ya da yedek olup olmadığına bakın. Sürüyorsa Performans > Şu an bölümünde süren isteklere bakın.',
  },
  'disk-dolu': {
    ne: 'Sunucunun diskinde yer kalmadı; yeni kayıt yazılamıyor.',
    yap: 'Hemen diskte yer açın. Yedekleri silmeyin, başka bir diske taşıyın.',
  },
  'vt-yok': {
    ne: 'Sunucu veritabanına bağlanamadı.',
    yap: 'Sunucu bilgisayarında PostgreSQL hizmetinin çalıştığına bakın.',
  },
  'sure-doldu': {
    ne: 'Veritabanı sorgusu süre sınırını aştı ve kesildi.',
    yap: 'Sık yineleniyorsa Performans > Veritabanı bölümünde en çok süre alan sorgulara bakın.',
  },
  'bozuk-sorgu': {
    ne: 'Veritabanı sorgusu çalışmadı.',
    yap: `Son kurulumun göç adımının bittiğine bakın. Bittiyse: ${DUZELTMEYE_VER}`,
  },
  'bellek-tasmasi': { ne: 'Sunucunun belleği doldu ve sunucu kapandı.', yap: 'Bakım > Kapanmalar bölümünde o sırada süren isteklere bakın.' },
  'yakalanmamis-hata': { ne: 'Sunucu, kodun karşılamadığı bir hatayla kapandı.', yap: DUZELTMEYE_VER },
  donma: { ne: 'Sunucu cevap vermeyi bıraktı; bekçi kapatıp yeniden açtı.', yap: 'Bakım > Kapanmalar bölümünde o sırada süren isteklere bakın.' },
  bilinmiyor: { ne: 'Sunucu kapandı; nedeni bulunamadı.', yap: 'Sunucu bilgisayarının o saatte kapanıp kapanmadığına ya da elektrik kesilip kesilmediğine bakın.' },
  'stok-defter': {
    ne: 'Stokta görünen sayı, bazı satırlarda stok hareketlerinin toplamına eşit değil.',
    yap: `Testler bölümünde uyuşmayan satırı açın ve rafta sayın. Sayım bu farkı kapatmaz: ${DUZELTMEYE_VER}`,
  },
  'is-dustu': { ne: 'Zamanlanmış iş hatayla durdu ve sonucunu yazamadı.', yap: `Sayı artmıyorsa iş sonraki denemede geçmiştir. Artıyorsa: ${DUZELTMEYE_VER}` },
};

function neOldu(s: SorunSatiri): string {
  if (s.tur === 'takilma') {
    return s.uc === null
      ? 'Sunucu bir süre hiçbir isteğe cevap veremedi. Hangi işin durdurduğu bilinmiyor.'
      : 'Sunucu bir süre hiçbir isteğe cevap veremedi. O sırada yalnız bu istek sürüyordu.';
  }
  if (s.neden === 'is-dustu' && s.uc !== null) return `"${isAdi(s.uc)}" işi hatayla durdu ve sonucunu yazamadı.`;
  const ozel = OZEL[s.neden];
  if (ozel !== undefined) return ozel.ne;
  const neden = NEDENLER[s.neden];
  const kim = s.tur === 'ekran' ? s.sayfa === null || s.sayfa === BILINMEYEN_EKRAN ? 'Bilinmeyen bir ekran' : `${ekranAdi(s.sayfa)} ekranı` : 'Sunucu bu isteğe';
  const sonuc = s.tur === 'ekran' ? 'hata verdi' : 'hata döndü';
  return neden === undefined ? `${kim} beklenmeyen bir ${sonuc}. Nedeni tanınmadı; hata metni aşağıda.` : `${kim}, ${neden} ${sonuc}.`;
}

function kimiEtkiledi(s: SorunSatiri): string {
  if (s.tur === 'takilma') return 'O sırada uygulamayı kullanan herkes bekledi.';
  if (s.tur === 'kapanma') return 'Kapalı kaldığı sürece kimse uygulamayı kullanamadı.';
  if (s.tur === 'is') return 'Kişiye bağlı değil. Bu işin hazırladığı bilgi eski kalmış olabilir.';
  if (s.tur === 'sayi') return 'O malzemeyi kullanan, sayan ya da sipariş eden herkes yanlış sayı görmüş olabilir.';
  const kisi = kisiMetni(s);
  return kisi === null ? 'Hangi kişilerin etkilendiği bilinmiyor.' : `${kisi} gördü.`;
}

export interface SorunMetni { ne: string; etki: string; yap: string }

export const sorunMetni = (s: SorunSatiri): SorunMetni => ({
  ne: neOldu(s), etki: kimiEtkiledi(s),
  yap: s.tur === 'takilma' ? 'Sık yineleniyorsa Performans > Yük ve gidişat bölümünde takılmalara bakın.' : OZEL[s.neden]?.yap ?? DUZELTMEYE_VER,
});

export const nedenTaninmadiMi = (s: Pick<SorunSatiri, 'neden'>): boolean => s.neden === 'beklenmeyen';

export const COZULDU_GUNU = 7;

// Görülmemesi ancak o yer kullanıldıysa düzeldiğini gösterir.
function kullanimMetni({ tur, kullanim }: Pick<SorunAyrintisi, 'tur' | 'kullanim'>): string {
  const ekran = tur === 'ekran';
  if (kullanim === null) return `; ${ekran ? 'ekranın açılıp açılmadığı' : 'o işin yapılıp yapılmadığı'} bilinmiyor. Eminseniz "Çözüldü" deyin.`;
  if (kullanim === 0) return `, ama ${ekran ? 'ekran bu sürede hiç açılmadı' : 'o iş bu sürede hiç yapılmadı'}. Düzeldiği söylenemez.`;
  return `; ${ekran ? 'ekran' : 'o iş'} bu sürede ${kezMetni(kullanim)} ${ekran ? 'açıldı' : 'yapıldı'}. "Çözüldü" diyebilirsiniz.`;
}

// Kişinin durumdan sonra ne bekleyeceği; söylenecek bir şey yoksa null.
export function durumAciklamasi(s: SorunAyrintisi): string | null {
  switch (s.durum) {
    case 'kurulum':
      return s.duzeltmeCommit === null
        ? 'Sonraki kurulumdan sonra izlenmeye başlar.'
        : `Düzeltmeyi (${s.duzeltmeCommit.slice(0, 7)}) içeren sürüm kurulunca izlenmeye başlar.`;
    case 'izleniyor':
      if (s.surumSorusu) return null;
      if (s.izlenenGun >= COZULDU_GUNU) return `${String(s.izlenenGun)} gündür görülmedi${kullanimMetni(s)}`;
      return `${s.izlenenGun === 0 ? 'Düzeltme kuruldu.' : `${String(s.izlenenGun)} gündür görülmedi.`} ${String(COZULDU_GUNU)} gün görülmezse "Çözüldü" diyebilirsiniz.`;
    case 'geri': return 'Düzeltme kurulduktan sonra yeniden görüldü.';
    case 'cozuldu': return 'Yeniden görülürse listeye döner.';
    case 'yok': return s.yokEsik === null ? null : `Bir günde ${SAYI.format(s.yokEsik)} kez görülürse kendiliğinden yeniden açılır.`;
    case 'yeni':
    case 'bakiliyor': return null;
  }
}

const COMMIT = /^[0-9a-f]{7,40}$/;
// Boş kod geçerlidir (null); biçimsiz kodda `hata` döner.
export function duzeltmeKodu(metin: string): { commit: string | null } | { hata: string } {
  const kod = metin.trim().toLowerCase();
  if (kod === '') return { commit: null };
  return COMMIT.test(kod) ? { commit: kod } : { hata: 'Düzeltme numarası 7 ile 40 arası harf ve rakamdır (0-9, a-f). Bilmiyorsanız boş bırakın.' };
}

export const gidisatEtiketi = (gunler: readonly number[]): string =>
  `Son ${String(gunler.length)} günde ${kezMetni(gunler.reduce((a, b) => a + b, 0))}, bugün ${kezMetni(gunler.at(-1) ?? 0)}`;

// Hatadan ne kadar önce: kişi saati değil sırayı ve arayı okur.
export function adimZamani(hataAni: string, adimAni: string): string {
  const sn = Math.max(0, Math.round((Date.parse(hataAni) - Date.parse(adimAni)) / 1000));
  return sn < 60 ? `${String(sn)} sn önce` : `${String(Math.floor(sn / 60))} dk ${String(sn % 60)} sn önce`;
}

const adimDurumu = (durum: number): string => {
  if (durum >= 500) return 'sunucu hatası';
  if (durum === 409) return 'çakışma';
  if (durum === 403 || durum === 401) return 'yetki yok';
  return durum >= 400 ? 'kabul edilmedi' : 'tamam';
};
export const adimSonucu = (a: SorunAdimi): string =>
  [`${adimDurumu(a.durum)} (${String(a.durum)})`, `${SAYI.format(a.sureMs)} ms`, ...(a.kez > 1 ? [kezMetni(a.kez)] : [])].join(' · ');
