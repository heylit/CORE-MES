import type { Islem } from '#paylasilan/islemler.ts';
import { gorunumYolu, KOK_YOL, OLCU_ALETLERI_YOLU } from './sekmeler.ts';
import { YENI_KAYIT, type KmGecis, type KmGorunum } from './tipler.ts';

const ALET_KIMLIGI = /^kal-(\d+)$/;
const YETKILER = '/personel/sistem-yetkileri';
export const KALITE_KAYITLARI_YOLU = '/denetim/kalite-kayitlari';
export const FORM_BASLIGI_AYARI = '/ayarlar?bolum=kalite&konu=kalite-ortak-baslik';

// Birleşen sayfanın yeni yeri (5365, 5682): `ac` kaydı, `yeni` formu açar; ikisi de yoksa liste o sayfanın süzgeciyle gelir. Aranan metin taşınır.
type Alanlar = Readonly<Record<string, string>>;
interface YeniYer { yer: KmGorunum; ac?: string; yeni?: Alanlar; liste?: Alanlar }
const BIRLESEN: Readonly<Record<string, YeniYer>> = {
  muayeneler: { yer: 'kayitlar', yeni: { tur: 'muayene' } },
  'biten-muayeneler': { yer: 'kayitlar', liste: { suzgec: 'muayene' } },
  belgeler: { yer: 'kayitlar', yeni: { tur: 'belge' }, liste: { suzgec: 'belge' } },
  formlar: { yer: 'kayitlar', yeni: {}, liste: { suzgec: 'form' } },
  dof: { yer: 'uygunsuzluklar', yeni: { tur: 'dof' }, liste: { suzgec: 'dof' } },
  vir: { yer: 'uygunsuzluklar', liste: { suzgec: 'musteri' } },
  ppap: { yer: 'parcalar', ac: 'dosya', yeni: { tur: 'ppap' }, liste: { suzgec: 'ppap' } },
  'olcum-analizi': { yer: 'parcalar' },
  tedarikciler: { yer: 'gostergeler', yeni: {} },
};
const adresKur = (yol: string, a: URLSearchParams): string => { const s = a.toString(); return s === '' ? yol : `${yol}?${s}`; };

function birlesenAdres(gorunum: string, sorgu: string): string | undefined {
  const y = Object.hasOwn(BIRLESEN, gorunum) ? BIRLESEN[gorunum] : undefined;
  if (y === undefined) return undefined;
  const eski = new URLSearchParams(sorgu), ac = eski.get('ac'), ara = eski.get('ara'), form = eski.get('form-ara');
  if (ac) return adresKur(gorunumYolu(y.yer), new URLSearchParams({ [y.ac ?? 'ac']: ac }));
  if (eski.get('yeni') === '1' && y.yeni !== undefined) {
    // Muayenenin `tur`'u muayene türüdür; Kayıtlar'da `tur` kaydın türünü söyler.
    if (gorunum === 'muayeneler' && eski.has('tur')) eski.set('muayeneTuru', eski.get('tur')!);
    for (const [k, d] of Object.entries(y.yeni)) eski.set(k, d);
    return adresKur(gorunumYolu(y.yer), eski);
  }
  if (gorunum === 'formlar' && form) return adresKur(gorunumYolu(y.yer), new URLSearchParams({ 'form-ara': form }));
  // Süren muayene kayıt değil iştir.
  const [yer, liste] = gorunum === 'muayeneler' ? ['bugun' as const, { suzgec: 'olcum' }] : [y.yer, y.liste ?? {}];
  return adresKur(gorunumYolu(yer), new URLSearchParams({ ...liste, ...(ara ? { ara } : {}) }));
}

// Kalkan sayfanın eski adresi: yer imi, bildirim ve bağlantı yeni yerini açar. Bilinmeyen adres İşler'dir.
export function eskiAdresinYeri(gorunum: string, sorgu: string, gorur: (islem: Islem) => boolean): string {
  const yeni = birlesenAdres(gorunum, sorgu);
  if (yeni !== undefined) return yeni;
  // Eski lot kaydı Kayıtlar'dadır; yeni karar üretim emrinden verilir.
  if (gorunum === 'lot-kabul') { const ac = new URLSearchParams(sorgu).get('ac'); return ac ? adresKur(gorunumYolu('kayitlar'), new URLSearchParams({ ac })) : gorunumYolu('is-emirleri'); }
  if (gorunum === 'terimler') return `${KOK_YOL}?pencere=terimler`;
  if (gorunum === 'kutuphane') return `${KOK_YOL}?pencere=isaretler`;
  if (gorunum === 'kullanicilar') return gorur('kisiler.rol-yonet') ? YETKILER : KOK_YOL;
  if (gorunum === 'ayarlar') return gorur('ayarlar.yaz') ? FORM_BASLIGI_AYARI : KOK_YOL;
  if (gorunum !== 'degisiklik-izi') return KOK_YOL;
  const ara = new URLSearchParams(sorgu).get('ara');
  return ara ? `${KALITE_KAYITLARI_YOLU}?ara=${encodeURIComponent(ara)}` : KALITE_KAYITLARI_YOLU;
}

// Kaydı başka adreste açılan görünümün oradaki yeri (4877); eski adres ve bağlantılar aynı kaydı açar. O yeri açamayan kişi yönlenmez,
// buradaki salt okunur görünümü kullanır. Ölçü aletinin ekranı kaydı `ac` ile değil kendi adres alanlarıyla açar (5679); aletle
// eşleşmeyen eski cihazın kaydı görünümün kendisindedir.
export function tasinanYer(gorunum: KmGorunum, gecis: KmGecis | null, gorur: (islem: Islem) => boolean): string | null {
  if (gorunum !== 'cihazlar' || !gorur('sayfa.kalibrasyon') || gecis?.ac === undefined) return null;
  if (gecis.ac === YENI_KAYIT) return `${OLCU_ALETLERI_YOLU}?yeni=1`;
  const alet = ALET_KIMLIGI.exec(gecis.ac)?.[1];
  return alet === undefined ? null : `${OLCU_ALETLERI_YOLU}?alet=${alet}`;
}
