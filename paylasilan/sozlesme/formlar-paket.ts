import { hucreAnahtari, type IzgaraHucresi } from './formlar-izgara.ts';

// Hazır form paketi (core-form-1): her dosya bir belgedir. Zarf burada okunur, içerik uygulamanın yapısına çevrilir (zod yok; ekran
// göndermeden önce çevirir). İçeriğin kendisini sunucu sözleşmeyle denetler. Yalnız formlar alınır, öteki belgeler sayılır.
export const PAKET_BICIMI = 'core-form-1';

type Nesne = Record<string, unknown>;
const nesneMi = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const metinOku = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');
const sayi = (x: unknown, yoksa: number): number => (typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : yoksa);
const liste = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

const IZGARA_EN_COK = 20_000;

// Pakette listede olmayan yer kâğıtta da boş alandır, bizde ise doldurulan hücre demektir: boş alanlar yan yana birleştirilip yazılır,
// tek hücrelik doldurulan yerler listeden düşer. Bozuk ölçü olduğu gibi kalır; sunucu reddeder.
function izgaraCevir(ham: Nesne): Nesne {
  const [satir, sutun] = [sayi(ham['satir'], 0), sayi(ham['sutun'], 0)];
  if (satir * sutun > IZGARA_EN_COK) return ham;
  const dolu = new Set<string>();
  const hucreler: Partial<IzgaraHucresi>[] = [];
  const ekle = (s: number, k: number, ss: number, ks: number, rol: IzgaraHucresi['rol'], metin: string) => {
    hucreler.push({ s, k, rol, ...(ss > 1 && { ss }), ...(ks > 1 && { ks }), ...(metin !== '' && { metin }) });
  };
  for (const h of liste(ham['hucreler'])) {
    if (!nesneMi(h)) return ham;
    const [s, k, ss, ks] = [sayi(h['s'], 0), sayi(h['k'], 0), sayi(h['ss'], 1), sayi(h['ks'], 1)];
    // Taşan hücre çevrilmeden gider: hatayı sözleşme satırı ve sütunuyla söyler.
    if (s + ss > satir || k + ks > sutun) return ham;
    for (let a = s; a < s + ss; a += 1) for (let b = k; b < k + ks; b += 1) dolu.add(hucreAnahtari(a, b));
    if (h['rol'] === 'doldur') { if (ss > 1 || ks > 1) ekle(s, k, ss, ks, 'doldur', ''); continue; }
    const metin = metinOku(h['metin']);
    ekle(s, k, ss, ks, metin === '' ? 'bos' : h['rol'] as IzgaraHucresi['rol'], metin);
  }
  for (let s = 0; s < satir; s += 1) {
    for (let k = 0; k < sutun; k += 1) {
      if (dolu.has(hucreAnahtari(s, k))) continue;
      const bas = k;
      while (k + 1 < sutun && !dolu.has(hucreAnahtari(s, k + 1))) k += 1;
      ekle(s, bas, 1, k - bas + 1, 'bos', '');
    }
  }
  return { ...ham, hucreler };
}

const TABLO_SATIR_EN_AZ = 50;
const TABLO_SATIR_EN_COK = 200;
const BOS_SATIR_EN_COK = 100;
function tabloCevir(ham: Nesne): Nesne {
  const { sabitSatirlar, ...kalan } = ham;
  const sabit = liste(sabitSatirlar).map((s) => liste(s).map((h) => (h === null ? '' : h)));
  const bosSatir = Math.min(sayi(ham['bosSatir'], 0), BOS_SATIR_EN_COK);
  return {
    ...kalan, bosSatir, satirEnCok: Math.min(TABLO_SATIR_EN_COK, Math.max(TABLO_SATIR_EN_AZ, sabit.length + bosSatir)),
    ...(sabit.length > 0 && { sabitSatirlar: sabit }),
  };
}

export interface PaketFormu {
  no: string; ad: string; bolumKodu: string; bolumAdi: string; revNo: string | null; revTarihi: string | null; yon: 'dikey' | 'yatay';
  icerik: { ogeler: unknown[]; gizlilik: string | null; kagit?: 'A3' };
}
export type PaketSonucu = { tur: 'form'; form: PaketFormu } | { tur: 'baska-belge'; no: string; ad: string } | { tur: 'uymaz'; neden: string };

export function paketDosyasiOku(metin: string): PaketSonucu {
  let ham: unknown;
  try { ham = JSON.parse(metin.replace(/^\uFEFF/, '')); } catch { return { tur: 'uymaz', neden: 'JSON dosyası okunamadı.' }; }
  if (!nesneMi(ham) || ham['bicim'] !== PAKET_BICIMI) return { tur: 'uymaz', neden: `Form paketi dosyası değil (${PAKET_BICIMI} bekleniyor).` };
  const [no, ad, bolumKodu, bolumAdi] = [metinOku(ham['no']), metinOku(ham['ad']), metinOku(ham['bolumKodu']), metinOku(ham['bolumAdi'])];
  const eksik = [[no, 'numara'], [ad, 'ad'], [bolumKodu, 'bölüm kodu'], [bolumAdi, 'bölüm adı']].filter(([d]) => d === '').map(([, e]) => e);
  if (eksik.length > 0) return { tur: 'uymaz', neden: `Eksik bilgi: ${eksik.join(', ')}.` };
  if (ham['tur'] !== 'form') return { tur: 'baska-belge', no, ad };
  const icerik = ham['icerik'];
  if (!nesneMi(icerik) || !Array.isArray(icerik['ogeler'])) return { tur: 'uymaz', neden: 'Formun öğeleri yok.' };
  return {
    tur: 'form',
    form: {
      no, ad, bolumKodu, bolumAdi, revNo: metinOku(ham['revNo']) || null, revTarihi: metinOku(ham['revTarihi']) || null,
      yon: ham['yon'] === 'yatay' ? 'yatay' : 'dikey',
      icerik: {
        gizlilik: metinOku(icerik['gizlilik']) || null, ...(ham['kagit'] === 'A3' && { kagit: 'A3' as const }),
        ogeler: icerik['ogeler'].map((o) => (nesneMi(o) && o['tur'] === 'izgara' ? izgaraCevir(o) : nesneMi(o) && o['tur'] === 'tablo' ? tabloCevir(o) : o)),
      },
    },
  };
}

// Çok sayıda boş hücresi olan form doldurulup saklanan bir form değil, tutulan bir liste olabilir; topluca yayımlanmaz.
export const LISTE_OLABILIR = 300;
