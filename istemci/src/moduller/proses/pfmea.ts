import type { PfmeaAksiyonDurumu, PfmeaAksiyonTuru, PfmeaApKurali, PfmeaCevabi, PfmeaIsOgesiTuru, PfmeaOnceligi, PfmeaSatirGirdisi, PfmeaSatiri, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';

// AP rozeti kelimedir (Arayüz tur 2 ORTA 3): kısaltma S/O/D ile karışmasın.
export const AP: Record<PfmeaOnceligi, { metin: string; ton: RozetTonu }> = {
  yuksek: { metin: 'Yüksek', ton: 'hata' },
  orta: { metin: 'Orta', ton: 'uyari' },
  dusuk: { metin: 'Düşük', ton: 'tamam' },
};
const SIRA: Record<PfmeaOnceligi, number> = { yuksek: 0, orta: 1, dusuk: 2 };

export type PfmeaSuzgeci = 'oncelik' | 'yuksek' | 'acik' | 'hepsi';
export const aksiyonAcik = (s: PfmeaSatiri): boolean => s.aksiyonlar.some((a) => a.durum === 'acik');
// İptal edilen aksiyon sayılmaz: zincirde iptal dışı aksiyon yoksa aksiyonsuzdur.
export const aksiyonVar = (s: { aksiyonlar: readonly { durum: PfmeaAksiyonDurumu }[] }): boolean => s.aksiyonlar.some((a) => a.durum !== 'iptal');
export const AKSIYON_TURU: Record<PfmeaAksiyonTuru, string> = { onleme: 'Önleme', tespit: 'Tespit' };
export const AKSIYON_DURUMU: Record<PfmeaAksiyonDurumu, { metin: string; ton: RozetTonu }> = {
  acik: { metin: 'Açık', ton: 'bilgi' }, tamam: { metin: 'Tamamlandı', ton: 'tamam' }, iptal: { metin: 'İptal', ton: 'pasif' },
};

// "Öncelik" bütün satırları Yüksek önce dizer (öncelik hesaplanmayan sonda); öbürleri yalnız süzer, sıra kayıttaki gibi kalır.
export function pfmeaSuz(satirlar: readonly PfmeaSatiri[], s: PfmeaSuzgeci): PfmeaSatiri[] {
  if (s === 'yuksek') return satirlar.filter((x) => x.oncelik === 'yuksek');
  if (s === 'acik') return satirlar.filter(aksiyonAcik);
  if (s === 'hepsi') return [...satirlar];
  const r = (x: PfmeaSatiri) => (x.oncelik === null ? 3 : SIRA[x.oncelik]);
  return [...satirlar].sort((a, b) => r(a) - r(b) || a.sira - b.sira);
}

export type PfmeaUyarisi = 'aksiyonsuz-yuksek' | 'sinifsiz-yuksek' | 'rotada-yok';
export const UYARI_METNI: Record<PfmeaUyarisi, string> = {
  'aksiyonsuz-yuksek': 'Öncelik Yüksek ama aksiyon yazılmadı.',
  'sinifsiz-yuksek': 'Öncelik Yüksek ama karakteristik CC/SC değil; sınıf verilmeli mi?',
  'rotada-yok': 'Operasyon yürürlükteki rotada yok.',
};

// Uyarılar yalnız bilgi verir, kaydı durdurmaz. Sınıf uyarısı karakteristiği seçilmiş satırda çıkar (balonsuz satırda sorulacak yer yok).
export function pfmeaUyarilari(s: PfmeaSatiri, balonlar: PfmeaCevabi['balonlar'], operasyonlar: readonly ProsesOperasyonu[]): PfmeaUyarisi[] {
  const u: PfmeaUyarisi[] = [];
  if (s.oncelik === 'yuksek' && !aksiyonVar(s)) u.push('aksiyonsuz-yuksek');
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

export const sayac = (satirlar: readonly PfmeaSatiri[]) => ({
  yuksek: satirlar.filter((x) => x.oncelik === 'yuksek').length,
  acik: satirlar.filter(aksiyonAcik).length,
  hepsi: satirlar.length,
});

export const aralikMetni = (a: readonly [number, number]): string => (a[0] === a[1] ? String(a[0]) : `${String(a[0])}–${String(a[1])}`);
export const bosKural = (): PfmeaApKurali => ({ siddet: [1, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'dusuk' });

/* ---------------- Yedi adım (3923-2) ---------------- */

type Pfmea = NonNullable<PfmeaCevabi['pfmea']>;
export const IS_OGESI_TURU: Record<PfmeaIsOgesiTuru, string> = {
  insan: 'İnsan', makine: 'Makine', malzeme: 'Malzeme', ortam: 'Ortam', metot: 'Metot', olcum: 'Ölçüm',
};
export const ADIMLAR = ['Planlama', 'Yapı', 'İşlev', 'Hata', 'Risk', 'Optimizasyon', 'Sonuç'] as const;

// Adım bitti sayılır: planlamada kapsam ve ekip; yapıda öğe; işlevde işlev; hatada zincir; riskte her zincirin önceliği;
// optimizasyonda açık Yüksek kalmaması. Sonuç (yayın) sonraki dilimde gelir, hiçbir zaman bitmiş görünmez.
export function adimDurumu(p: Pfmea | null): { sira: number; bilgi: (string | null)[] } {
  if (p === null) return { sira: 0, bilgi: ['Başlatılmadı', null, null, null, null, null, null] };
  const oncelikli = p.satirlar.filter((s) => s.oncelik !== null).length;
  const yuksekAcik = p.satirlar.filter((s) => s.oncelik === 'yuksek' && (!aksiyonVar(s) || aksiyonAcik(s))).length;
  const bitti = [
    p.kapsam !== null && p.ekip.length > 0, p.isOgeleri.length > 0, p.islevler.length > 0, p.satirlar.length > 0,
    p.satirlar.length > 0 && oncelikli === p.satirlar.length, p.satirlar.length > 0 && yuksekAcik === 0, false,
  ];
  const bilgi = [
    p.ekip.length === 0 ? 'Ekip yok' : `Ekip ${String(p.ekip.length)}`, `${String(p.isOgeleri.length)} öğe`, `${String(p.islevler.length)} işlev`,
    `${String(p.satirlar.length)} zincir`, `Öncelik ${String(oncelikli)}/${String(p.satirlar.length)}`,
    yuksekAcik === 0 ? 'Yüksek açık yok' : `${String(yuksekAcik)} Yüksek açık`, 'Sonraki sürümde',
  ];
  const ilkEksik = bitti.indexOf(false);
  return { sira: ilkEksik, bilgi };
}

// Yeni öğe ve işlev sırası bütün yapıda tekildir ve değişmez (zincir nedeni sıraya bağlıdır).
export const yeniSira = (xs: readonly { sira: number }[]): number => xs.reduce((m, x) => Math.max(m, x.sira), 0) + 1;
