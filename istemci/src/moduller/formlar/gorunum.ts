import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import type { Oge, OgeTuru } from '#paylasilan/sozlesme/formlar.ts';
import { BAGLI_TUR, type ALAN_TIPLERI, type BAGLI_KAYNAKLAR, type KAYIT_DURUMLARI, type SUTUN_TURLERI } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { KAYIT_TURLERI, type GenelAramaSonucu, type KayitTuru } from '#paylasilan/kayit-aramasi.ts';

// Tasarlayıcının sekiz öğesi: palet sırası ve adı.
export const OGE_BILGISI: Record<OgeTuru, { ad: string; ipucu: string; simge: SimgeAdi }> = {
  alan: { ad: 'Alan', ipucu: 'metin, sayı, tarih, seçim', simge: 'edit' },
  'bagli-alan': { ad: 'Bağlı alan', ipucu: 'firma, malzeme, kişi, iş emri', simge: 'route' },
  'kontrol-maddeleri': { ad: 'Kontrol maddeleri', ipucu: 'Uygun / Uygun değil / UD', simge: 'clipboard-check' },
  'puan-tablosu': { ad: 'Puan tablosu', ipucu: 'ölçüt, ağırlık, eşik', simge: 'chart' },
  tablo: { ad: 'Tablo / ölçüm tablosu', ipucu: 'tolerans dışı RED', simge: 'grid' },
  'faaliyet-tablosu': { ad: 'Faaliyet tablosu', ipucu: 'faaliyet, sorumlu, termin', simge: 'kanban' },
  'sabit-metin': { ad: 'Sabit metin', ipucu: 'talimat, bilgi', simge: 'book' },
  ek: { ad: 'Ek', ipucu: 'dosya, fotoğraf', simge: 'camera' },
};
export const OGE_SIRASI: readonly OgeTuru[] = ['alan', 'bagli-alan', 'kontrol-maddeleri', 'puan-tablosu', 'tablo', 'faaliyet-tablosu', 'sabit-metin', 'ek'];

export const ALAN_TIPI_ADI: Record<(typeof ALAN_TIPLERI)[number], string> = {
  metin: 'Kısa metin', 'cok-satir': 'Çok satırlı metin', sayi: 'Sayı', tarih: 'Tarih', saat: 'Saat', secim: 'Seçim', coklu: 'Çoklu seçim', 'evet-hayir': 'Evet / Hayır',
};
export const KAYNAK_ADI: Record<(typeof BAGLI_KAYNAKLAR)[number], string> = {
  kisi: 'Kişi', firma: 'Firma (müşteri, tedarikçi)', 'is-emri': 'İş emri', malzeme: 'Malzeme', istasyon: 'İstasyon', 'olcu-aleti': 'Ölçü aleti',
};
export const SUTUN_TURU_ADI: Record<(typeof SUTUN_TURLERI)[number], string> = {
  metin: 'Metin', sayi: 'Sayı', tarih: 'Tarih', nominal: 'Nominal', 'alt-tolerans': 'Alt tolerans', 'ust-tolerans': 'Üst tolerans', olculen: 'Ölçülen',
};

let sayac = 0;
// Anahtar cevabı öğeye bağlar; yeni öğeye tekil ve değişmeyen bir anahtar verilir.
export const yeniAnahtar = (): string => `o${Date.now().toString(36)}-${String((sayac += 1))}`;

export function bosOge(tur: OgeTuru): Oge {
  const ortak = { anahtar: yeniAnahtar(), baslik: OGE_BILGISI[tur].ad, ipucu: null };
  switch (tur) {
    case 'alan': return { ...ortak, tur, tip: 'metin', zorunlu: false, birim: null, secenekler: [] };
    case 'bagli-alan': return { ...ortak, tur, kaynak: 'firma', zorunlu: false };
    case 'kontrol-maddeleri': return { ...ortak, tur, maddeler: ['Yeni madde'], udVar: true };
    case 'puan-tablosu': return { ...ortak, tur, olcutler: [{ ad: 'Yeni ölçüt', agirlik: 1 }], olcek: 5, esik: null };
    case 'tablo': return { ...ortak, tur, sutunlar: [{ ad: 'Açıklama', tur: 'metin' }], satirEnCok: 50 };
    case 'faaliyet-tablosu': return { ...ortak, tur };
    case 'sabit-metin': return { ...ortak, tur, metin: 'Bilgi metni' };
    case 'ek': return { ...ortak, tur, enCok: 3 };
  }
}

// Ölçüm tablosu kalıbı: tasarlayıcıda tek düğmeyle gelir.
export const OLCUM_SUTUNLARI = [
  { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt tol.', tur: 'alt-tolerans' },
  { ad: 'Üst tol.', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
] as const;

export function ogeOzeti(o: Oge): string {
  switch (o.tur) {
    case 'alan': return `${ALAN_TIPI_ADI[o.tip]}${o.zorunlu ? ' · zorunlu' : ''}${o.birim ? ` · ${o.birim}` : ''}`;
    case 'bagli-alan': return `${KAYNAK_ADI[o.kaynak]}${o.zorunlu ? ' · zorunlu' : ''}`;
    case 'kontrol-maddeleri': return `${String(o.maddeler.length)} madde · Uygun / Uygun değil${o.udVar ? ' / UD' : ''}`;
    case 'puan-tablosu': return `${String(o.olcutler.length)} ölçüt · 1-${String(o.olcek)}${o.esik === null ? '' : ` · eşik ${String(o.esik)}`}`;
    case 'tablo': return o.sutunlar.map((s) => s.ad).join(' · ');
    case 'faaliyet-tablosu': return 'Faaliyet · sorumlu · termin · durum';
    case 'sabit-metin': return o.metin.length > 60 ? `${o.metin.slice(0, 60)}…` : o.metin;
    case 'ek': return `En çok ${String(o.enCok)} dosya`;
  }
}

export const tarihMetni = (iso: string | null): string => {
  if (iso === null) return '—';
  const [y, a, g] = iso.slice(0, 10).split('-');
  return `${g ?? ''}.${a ?? ''}.${y ?? ''}`;
};

export const KAYIT_DURUMU: Record<(typeof KAYIT_DURUMLARI)[number], { ad: string; ton: RozetTonu }> = {
  taslak: { ad: 'Taslak', ton: 'pasif' },
  'onay-bekliyor': { ad: 'Onay bekliyor', ton: 'uyari' },
  'geri-gonderildi': { ad: 'Geri gönderildi', ton: 'hata' },
  onaylandi: { ad: 'Onaylandı', ton: 'tamam' },
};

// Zaman damgasını gün.ay.yıl saat:dakika yazar (tesis saati sunucudan metin olarak gelir).
export const zamanMetni = (iso: string | null): string => (iso === null ? '—' : `${tarihMetni(iso)} ${iso.slice(11, 16)}`);

type BagliKaynak = (typeof BAGLI_KAYNAKLAR)[number];

// Bağlı alan genel aramanın (Ctrl K) türüyle seçilir: arama o türün önekiyle yalnız o türde arar ve kişinin okuma yetkisini
// sunucuda uygular. Formlar sunucusu malzeme ve iş emrini katman kuralı yüzünden kendisi okuyamaz (ADR 0006).
export const bagliSorgusu = (kaynak: BagliKaynak, metin: string): string => `${KAYIT_TURLERI[BAGLI_TUR[kaynak]].onek}:${metin.trim()}`;

// Satırın anahtarı `<tür>#<kaynağın anahtarı>`; kaynağın anahtarı kimliği taşır, biçimi kaynağındır. İstasyon araması makineyi,
// ölçü aleti araması kalibrasyon formunu açan eylem satırını da verir: bunlar kayıt kimliği değildir, seçilmez.
const KIMLIK_DESENI: Partial<Record<KayitTuru, RegExp>> = {
  kisi: /^(\d+)$/, firma: /^(\d+)$/, malzeme: /^(\d+)$/, emir: /^(\d+)$/, istasyon: /^istasyon-(\d+)$/, olcuAleti: /^alet-(\d+)$/,
};
// Firma kodu olan satırda açıklamanın ilk parçası firma adıdır; kodsuz satırda başlık zaten addır ve ilk parça türdür.
const FIRMA_TURU = new Set(['Müşteri', 'Tedarikçi', 'Müşteri ve tedarikçi']);
const BAGLI_AD_EN_UZUN = 200;

// Kayda yazılan ad, seçim anındaki kopyadır (kaynak sonra değişse de form o günkü adı gösterir). Kod tek başına okunmayan
// kaynaklarda (malzeme, firma) adın ilk parçası eklenir.
export function bagliSecim(kaynak: BagliKaynak, satir: Pick<GenelAramaSonucu, 'anahtar' | 'baslik' | 'aciklama'> & { tur: KayitTuru | null }): { id: number; ad: string } | null {
  const tur = BAGLI_TUR[kaynak];
  const onek = `${tur}#`;
  if (satir.tur !== tur || !satir.anahtar.startsWith(onek)) return null;
  const parca = KIMLIK_DESENI[tur]?.exec(satir.anahtar.slice(onek.length));
  const id = parca ? Number(parca[1]) : NaN;
  if (!Number.isSafeInteger(id)) return null;
  const ilk = satir.aciklama?.split(' · ')[0]?.trim() ?? '';
  const ek = (kaynak === 'malzeme' || (kaynak === 'firma' && !FIRMA_TURU.has(ilk))) && ilk !== '' ? ` ${ilk}` : '';
  return { id, ad: `${satir.baslik}${ek}`.slice(0, BAGLI_AD_EN_UZUN) };
}
