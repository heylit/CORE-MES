import type { PfmeaApKurali, PfmeaCevabi, PfmeaOnceligi, PfmeaSatirGirdisi, PfmeaSatiri, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';

// AP rozeti kelimedir (Arayüz tur 2 ORTA 3): kısaltma S/O/D ile karışmasın.
export const AP: Record<PfmeaOnceligi, { metin: string; ton: RozetTonu }> = {
  yuksek: { metin: 'Yüksek', ton: 'hata' },
  orta: { metin: 'Orta', ton: 'uyari' },
  dusuk: { metin: 'Düşük', ton: 'tamam' },
};
const SIRA: Record<PfmeaOnceligi, number> = { yuksek: 0, orta: 1, dusuk: 2 };

export type PfmeaSuzgeci = 'oncelik' | 'yuksek' | 'acik' | 'hepsi';
export const aksiyonAcik = (s: PfmeaSatiri): boolean => s.aksiyon !== null && !s.aksiyonKapandi;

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
  if (s.oncelik === 'yuksek' && s.aksiyon === null) u.push('aksiyonsuz-yuksek');
  const b = s.balonNo === null ? undefined : balonlar.find((x) => x.no === s.balonNo);
  if (s.oncelik === 'yuksek' && b !== undefined && b.sinif === null && !b.kritik) u.push('sinifsiz-yuksek');
  if (s.opNo !== null && !operasyonlar.some((o) => o.opNo === s.opNo)) u.push('rotada-yok');
  return u;
}

export const girdiyeCevir = (s: PfmeaSatiri): PfmeaSatirGirdisi => {
  const { sira: _s, oncelik: _o, ...g } = s;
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
