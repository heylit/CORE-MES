import type { PfmeaAksiyonDurumu, PfmeaAksiyonTuru, PfmeaApKurali, PfmeaCevabi, PfmeaIsOgesiTuru, PfmeaOnceligi, PfmeaSatirGirdisi, PfmeaSatiri, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';

// AP rozeti kelimedir (Arayüz tur 2 ORTA 3): kısaltma S/O/D ile karışmasın.
export const AP: Record<PfmeaOnceligi, { metin: string; ton: RozetTonu }> = {
  yuksek: { metin: 'Yüksek', ton: 'hata' },
  orta: { metin: 'Orta', ton: 'uyari' },
  dusuk: { metin: 'Düşük', ton: 'tamam' },
};
const SIRA: Record<PfmeaOnceligi, number> = { yuksek: 0, orta: 1, dusuk: 2 };

export type PfmeaSuzgeci = 'oncelik' | 'yuksek' | 'acik' | 'fason' | 'hepsi';
export const aksiyonAcik = (s: PfmeaSatiri): boolean => s.aksiyonlar.some((a) => a.durum === 'acik');
// İptal edilen aksiyon sayılmaz: zincirde iptal dışı aksiyon yoksa aksiyonsuzdur.
export const aksiyonVar = (s: { aksiyonlar: readonly { durum: PfmeaAksiyonDurumu }[] }): boolean => s.aksiyonlar.some((a) => a.durum !== 'iptal');
// Yüksek öncelikli zincir aksiyon ya da gerekçe ister (yayın kapısı, sunucu kurallar.yayinEksikleri ile aynı).
export const yuksekGerekcesiz = (s: PfmeaSatiri): boolean => s.oncelik === 'yuksek' && !aksiyonVar(s) && s.gerekce === null;
// Optimizasyon adımında açık: Yüksek zincirin açık aksiyonu var ya da aksiyonu ve gerekçesi yok.
export const yuksekAcikMi = (s: PfmeaSatiri): boolean => s.oncelik === 'yuksek' && (aksiyonAcik(s) || yuksekGerekcesiz(s));
export const AKSIYON_TURU: Record<PfmeaAksiyonTuru, string> = { onleme: 'Önleme', tespit: 'Tespit' };
export const AKSIYON_DURUMU: Record<PfmeaAksiyonDurumu, { metin: string; ton: RozetTonu }> = {
  acik: { metin: 'Açık', ton: 'bilgi' }, tamam: { metin: 'Tamamlandı', ton: 'tamam' }, iptal: { metin: 'İptal', ton: 'pasif' },
};

// "Öncelik" bütün satırları Yüksek önce dizer (öncelik hesaplanmayan sonda); öbürleri yalnız süzer, sıra kayıttaki gibi kalır.
export function pfmeaSuz(satirlar: readonly PfmeaSatiri[], s: PfmeaSuzgeci, fasonOplar: ReadonlySet<number> = new Set()): PfmeaSatiri[] {
  if (s === 'fason') return satirlar.filter((x) => x.opNo !== null && fasonOplar.has(x.opNo));
  if (s === 'yuksek') return satirlar.filter((x) => x.oncelik === 'yuksek');
  if (s === 'acik') return satirlar.filter(aksiyonAcik);
  if (s === 'hepsi') return [...satirlar];
  const r = (x: PfmeaSatiri) => (x.oncelik === null ? 3 : SIRA[x.oncelik]);
  return [...satirlar].sort((a, b) => r(a) - r(b) || a.sira - b.sira);
}

export type PfmeaUyarisi = 'aksiyonsuz-yuksek' | 'sinifsiz-yuksek' | 'rotada-yok';
export const UYARI_METNI: Record<PfmeaUyarisi, string> = {
  'aksiyonsuz-yuksek': 'Öncelik Yüksek ama aksiyon ya da aksiyonsuz bırakma gerekçesi yazılmadı.',
  'sinifsiz-yuksek': 'Öncelik Yüksek ama karakteristik CC/SC değil; sınıf verilmeli mi?',
  'rotada-yok': 'Operasyon yürürlükteki rotada yok.',
};

// Uyarılar yalnız bilgi verir, kaydı durdurmaz. Sınıf uyarısı karakteristiği seçilmiş satırda çıkar (balonsuz satırda sorulacak yer yok).
export function pfmeaUyarilari(s: PfmeaSatiri, balonlar: PfmeaCevabi['balonlar'], operasyonlar: readonly ProsesOperasyonu[]): PfmeaUyarisi[] {
  const u: PfmeaUyarisi[] = [];
  if (yuksekGerekcesiz(s)) u.push('aksiyonsuz-yuksek');
  const b = s.balonNo === null ? undefined : balonlar.find((x) => x.no === s.balonNo);
  if (s.oncelik === 'yuksek' && b !== undefined && b.sinif === null && !b.kritik) u.push('sinifsiz-yuksek');
  if (s.opNo !== null && !operasyonlar.some((o) => o.opNo === s.opNo)) u.push('rotada-yok');
  return u;
}

export const girdiyeCevir = (s: PfmeaSatiri): PfmeaSatirGirdisi => {
  const { sira: _s, oncelik: _o, sonraOncelik: _so, ...g } = s;
  return g;
};

// Satır formu ve silme bütün listeyi yazar: yerine koy (sira verilmişse) ya da sona ekle.
export function listeKur(satirlar: readonly PfmeaSatiri[], sira: number | null, yeni: PfmeaSatirGirdisi | null): PfmeaSatirGirdisi[] {
  const g = satirlar.flatMap((x) => (x.sira === sira ? (yeni === null ? [] : [yeni]) : [girdiyeCevir(x)]));
  return sira === null && yeni !== null ? [...g, yeni] : g;
}

export const puanMetni = (x: number | null): string => (x === null ? '—' : String(x));

export const sayac = (satirlar: readonly PfmeaSatiri[], fasonOplar: ReadonlySet<number> = new Set()) => ({
  yuksek: satirlar.filter((x) => x.oncelik === 'yuksek').length,
  acik: satirlar.filter(aksiyonAcik).length,
  fason: satirlar.filter((x) => x.opNo !== null && fasonOplar.has(x.opNo)).length,
  hepsi: satirlar.length,
});

export const aralikMetni = (a: readonly [number, number]): string => (a[0] === a[1] ? String(a[0]) : `${String(a[0])}–${String(a[1])}`);
export const bosKural = (): PfmeaApKurali => ({ siddet: [1, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'dusuk' });

/* ---------------- Yedi adım (3923-2) ---------------- */

type Pfmea = NonNullable<PfmeaCevabi['pfmea']>;
export const IS_OGESI_TURU: Record<PfmeaIsOgesiTuru, string> = {
  insan: 'İnsan', makine: 'Makine', malzeme: 'Malzeme', ortam: 'Ortam', metot: 'Metot', olcum: 'Ölçüm',
};
// Yeni öğe ve işlev sırası bütün yapıda tekildir ve değişmez (zincir nedeni sıraya bağlıdır).
export const yeniSira = (xs: readonly { sira: number }[]): number => xs.reduce((m, x) => Math.max(m, x.sira), 0) + 1;

/* ---------------- Adım 7: sonuç (3923-4) ---------------- */

// Yayın kapısı ekranda da sunucudakiyle aynı üç maddedir; düğme kapı geçilmeden açılmaz.
export function yayinKapisi(p: Pfmea): { metin: string; tamam: boolean }[] {
  return [
    { metin: 'Planlamada kapsam ve ekip', tamam: p.kapsam !== null && p.ekip.length > 0 },
    { metin: 'En az bir hata zinciri', tamam: p.satirlar.length > 0 },
    { metin: 'Her zincirin önceliği hesaplandı', tamam: p.satirlar.every((s) => s.oncelik !== null) },
    { metin: 'Yüksek öncelikli her zincirde aksiyon ya da gerekçe', tamam: !p.satirlar.some(yuksekGerekcesiz) },
  ];
}

// Kontrol planı adayı: özel karakteristiğe (CC/SC ya da kritik) bağlı ya da Yüksek öncelikli zincir. Kontrol planı Kalite Merkezi'nindir; burada yalnız liste.
export function kontrolPlaniAdaylari(p: { satirlar: readonly PfmeaSatiri[] }, balonlar: PfmeaCevabi['balonlar']): { satir: PfmeaSatiri; neden: string }[] {
  return p.satirlar.flatMap((s) => {
    const b = s.balonNo === null ? undefined : balonlar.find((x) => x.no === s.balonNo);
    const ozel = b !== undefined && (b.sinif !== null || b.kritik);
    if (!ozel && s.oncelik !== 'yuksek') return [];
    const neden = [ozel ? `Karakteristik ${String(b.no)}${b.sinif === null ? ' kritik' : ` ${b.sinif}`}` : null, s.oncelik === 'yuksek' ? 'Öncelik Yüksek' : null];
    return [{ satir: s, neden: neden.filter((x) => x !== null).join(' · ') }];
  });
}

/* ---------------- Tek matris (4053) ---------------- */

export interface RotaAdimi { opNo: number; ad: string; fason: boolean; tezgah: string | null; rotadaYok: boolean }

// PFMEA bütün rotayı kapsar, fason adımlar dahil (AIAG-VDA yapı analizi). Rotadan kalkmış ama PFMEA'da verisi kalan operasyon da
// görünür, düzeltilebilsin diye.
export function rotaAdimlari(operasyonlar: readonly ProsesOperasyonu[], p: Pfmea | null): RotaAdimi[] {
  const adimlar: RotaAdimi[] = operasyonlar.map((o) => ({ opNo: o.opNo, ad: o.ad, fason: o.fason, tezgah: o.tezgah, rotadaYok: false }));
  const veride = new Set([...(p?.satirlar ?? []).flatMap((s) => (s.opNo === null ? [] : [s.opNo])), ...(p?.isOgeleri ?? []).map((x) => x.opNo), ...(p?.islevler ?? []).map((x) => x.opNo)]);
  for (const n of veride) if (!adimlar.some((a) => a.opNo === n)) adimlar.push({ opNo: n, ad: 'rotada yok', fason: false, tezgah: null, rotadaYok: true });
  return adimlar.sort((a, b) => a.opNo - b.opNo);
}

export type HucreAlani = 'islev' | 'etki' | 'hataTuru' | 'neden' | 'onleme' | 'tespit' | 'siddet' | 'olasilik' | 'tespitPuani';
export const PUAN_ALANLARI: ReadonlySet<HucreAlani> = new Set(['siddet', 'olasilik', 'tespitPuani']);

// Hücrede yazılan tek değer zincirin girdisine işlenir; sınırlar sunucu şemasıyla aynıdır. Geçersizse ileti döner.
export function hucreYaz(s: PfmeaSatiri, alan: HucreAlani, deger: string): PfmeaSatirGirdisi | string {
  const g = girdiyeCevir(s);
  if (PUAN_ALANLARI.has(alan)) {
    if (deger === '') return { ...g, [alan]: null };
    const p = Number(deger);
    return Number.isInteger(p) && p >= 1 && p <= 10 ? { ...g, [alan]: p } : 'Puan 1-10 arasında olmalı.';
  }
  const m = deger.trim();
  if (m.length > 200) return 'En çok 200 karakter yazılır.';
  if (alan === 'hataTuru') return m === '' ? 'Hata türü boş bırakılamaz.' : { ...g, hataTuru: m };
  return { ...g, [alan]: m === '' ? null : m };
}
