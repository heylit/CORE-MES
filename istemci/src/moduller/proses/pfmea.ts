import type { PfmeaGorevDurumu, PfmeaAksiyonDurumu, PfmeaAksiyonu, PfmeaAksiyonTuru, PfmeaApKurali, PfmeaCevabi, PfmeaOnceligi, PfmeaSatirGirdisi, PfmeaSatiri, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import { AKSIYON_DURUMU_ADI, IS_OGESI_TURU, PFMEA_ONCELIGI_ADI } from '#paylasilan/pfmea.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';

// AP rozeti kelimedir (Arayüz tur 2 ORTA 3): kısaltma S/O/D ile karışmasın.
export const AP: Record<PfmeaOnceligi, { metin: string; ton: RozetTonu }> = {
  yuksek: { metin: PFMEA_ONCELIGI_ADI.yuksek, ton: 'hata' },
  orta: { metin: PFMEA_ONCELIGI_ADI.orta, ton: 'uyari' },
  dusuk: { metin: PFMEA_ONCELIGI_ADI.dusuk, ton: 'tamam' },
};
const SIRA: Record<PfmeaOnceligi, number> = { yuksek: 0, orta: 1, dusuk: 2 };

export { IS_OGESI_TURU };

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
  acik: { metin: AKSIYON_DURUMU_ADI.acik, ton: 'bilgi' }, tamam: { metin: AKSIYON_DURUMU_ADI.tamam, ton: 'tamam' }, iptal: { metin: AKSIYON_DURUMU_ADI.iptal, ton: 'pasif' },
};

// "Öncelik" bütün satırları Yüksek önce dizer (öncelik hesaplanmayan sonda); öbürleri yalnız süzer, sıra kayıttaki gibi kalır.
export function pfmeaSuz(satirlar: readonly PfmeaSatiri[], s: PfmeaSuzgeci, fasonOplar: ReadonlySet<string> = new Set()): PfmeaSatiri[] {
  if (s === 'fason') return satirlar.filter((x) => fasonOplar.has(opAnahtari(x)));
  if (s === 'yuksek') return satirlar.filter((x) => x.oncelik === 'yuksek');
  if (s === 'acik') return satirlar.filter(aksiyonAcik);
  if (s === 'hepsi') return [...satirlar];
  const r = (x: PfmeaSatiri) => (x.oncelik === null ? 3 : SIRA[x.oncelik]);
  return [...satirlar].sort((a, b) => r(a) - r(b) || a.sira - b.sira);
}

export type PfmeaUyarisi = 'aksiyonsuz-yuksek' | 'sinifsiz-yuksek' | 'rotada-yok' | 'belirsiz';
export const UYARI_METNI: Record<PfmeaUyarisi, string> = {
  'aksiyonsuz-yuksek': 'Öncelik Yüksek ama aksiyon ya da aksiyonsuz bırakma gerekçesi yazılmadı.',
  'sinifsiz-yuksek': 'Öncelik Yüksek ama karakteristik CC/SC değil; sınıf verilmeli mi?',
  'rotada-yok': 'Operasyon yürürlükteki rotada yok.',
  belirsiz: 'Operasyonu belirsiz; grup başlığından operasyonuna bağlayın.',
};

// Uyarılar yalnız bilgi verir, kaydı durdurmaz. Sınıf uyarısı karakteristiği seçilmiş satırda çıkar (balonsuz satırda sorulacak yer yok).
export function pfmeaUyarilari(s: PfmeaSatiri, balonlar: PfmeaCevabi['balonlar'], operasyonlar: readonly ProsesOperasyonu[]): PfmeaUyarisi[] {
  const u: PfmeaUyarisi[] = [];
  if (yuksekGerekcesiz(s)) u.push('aksiyonsuz-yuksek');
  const b = s.balonNo === null ? undefined : balonlar.find((x) => x.no === s.balonNo);
  if (s.oncelik === 'yuksek' && b !== undefined && b.sinif === null && !b.kritik) u.push('sinifsiz-yuksek');
  if (s.operasyonId !== null) { if (!operasyonlar.some((o) => o.operasyonId === s.operasyonId)) u.push('rotada-yok'); }
  else if (s.opNo !== null) u.push('belirsiz');
  return u;
}

export const girdiyeCevir = (s: PfmeaSatiri): PfmeaSatirGirdisi => {
  const { sira: _s, oncelik: _o, sonraOncelik: _so, ...g } = s;
  return { ...g, aksiyonlar: g.aksiyonlar.map(({ gorevDurumu: _g, ...a }) => a) };
};

// Aksiyonun görevi sorumlunun Görevler listesindedir; iş bitince sonucu ve kanıtı PFMEA'yı yazan girer.
export const GOREV_METNI: Readonly<Record<PfmeaGorevDurumu, string>> = {
  yapilacak: 'Görev açık', suruyor: 'Görev sürüyor', bekliyor: 'Görev bekliyor', kontrolde: 'Görev kontrolde', bitti: 'Görev bitti, sonucu yazın', iptal: 'Görev iptal edildi; kişi ya da son gün değişince yenisi açılır',
  'geri-cevrildi': 'Sorumlu geri çevirdi, başka kişi seçin',
};
// Yalnız açık aksiyonda yazılır: kapanan aksiyonun görevi de kapanmıştır.
export const gorevMetni = (a: { durum: PfmeaAksiyonDurumu; gorevDurumu: PfmeaGorevDurumu | null }): string | null => (a.durum !== 'acik' || a.gorevDurumu === null ? null : GOREV_METNI[a.gorevDurumu]);

// Satır formu ve silme bütün listeyi yazar: yerine koy (sira verilmişse) ya da sona ekle.
export function listeKur(satirlar: readonly PfmeaSatiri[], sira: number | null, yeni: PfmeaSatirGirdisi | null): PfmeaSatirGirdisi[] {
  const g = satirlar.flatMap((x) => (x.sira === sira ? (yeni === null ? [] : [yeni]) : [girdiyeCevir(x)]));
  return sira === null && yeni !== null ? [...g, yeni] : g;
}

export const puanMetni = (x: number | null): string => (x === null ? '—' : String(x));

export const sayac = (satirlar: readonly PfmeaSatiri[], fasonOplar: ReadonlySet<string> = new Set()) => ({
  yuksek: satirlar.filter((x) => x.oncelik === 'yuksek').length,
  acik: satirlar.filter(aksiyonAcik).length,
  fason: satirlar.filter((x) => fasonOplar.has(opAnahtari(x))).length,
  hepsi: satirlar.length,
});

export const aralikMetni = (a: readonly [number, number]): string => (a[0] === a[1] ? String(a[0]) : `${String(a[0])}–${String(a[1])}`);
export const bosKural = (): PfmeaApKurali => ({ siddet: [1, 10], olasilik: [1, 10], tespit: [1, 10], oncelik: 'dusuk' });

/* ---------------- Operasyon bağı (4991) ---------------- */

// OP numarası her rota revizyonunda baştan verilir; kayıtlar numarayla değil operasyonun kimliğiyle gruplanır. Kimliği doldurulamamış
// (belirsiz) kayıt yalnız kendi numarasındaki öbür belirsizlerle birdir. Operasyon seçilmemişse boş metin (formdaki boş seçenek).
export const opAnahtari = (x: { operasyonId: number | null; opNo: number | null }): string =>
  (x.operasyonId !== null ? `k${String(x.operasyonId)}` : x.opNo !== null ? `n${String(x.opNo)}` : '');

/* ---------------- Yedi adım (3923-2) ---------------- */

type Pfmea = NonNullable<PfmeaCevabi['pfmea']>;
// Yeni öğe ve işlev sırası bütün yapıda tekildir ve değişmez (zincir nedeni sıraya bağlıdır).
export const yeniSira = (xs: readonly { sira: number }[]): number => xs.reduce((m, x) => Math.max(m, x.sira), 0) + 1;

/* ---------------- Adım 7: sonuç (3923-4) ---------------- */

// Sunucu yayınları yeniden eskiye verir.
export const sonYayin = <T>(p: { yayinlar: readonly T[] }): T | undefined => p.yayinlar[0];

// 4967 PR-1: rotada olup zinciri olmayan operasyon yayında gerekçe ister (sunucu kurallar.bosOperasyonReddi ile aynı).
export const bosOperasyonlar = <T extends { operasyonId: number | null }>(operasyonlar: readonly T[], p: { satirlar: readonly PfmeaSatiri[] }): (T & { operasyonId: number })[] =>
  operasyonlar.filter((o): o is T & { operasyonId: number } => o.operasyonId !== null && !p.satirlar.some((s) => s.operasyonId === o.operasyonId));

// Yayın kapısı ekranda da sunucudakiyle aynıdır; düğme kapı geçilmeden açılmaz.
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

export interface RotaAdimi {
  anahtar: string; operasyonId: number | null; opNo: number; ad: string; fason: boolean; tezgah: string | null;
  // kalkan: PFMEA'da kaydı var, yürürlükteki rotada yok. belirsiz: hangi operasyona ait olduğu bilinmeyen kayıtların grubu.
  durum: 'rotada' | 'kalkan' | 'belirsiz';
}

// PFMEA bütün rotayı kapsar, fason adımlar dahil (AIAG-VDA yapı analizi). Rotadan kalkmış operasyonun ve operasyonu belirsiz kalmış
// numaranın kayıtları da ayrı grup olarak görünür, operasyonuna bağlanabilsin diye.
export function rotaAdimlari(operasyonlar: readonly ProsesOperasyonu[], p: Pfmea | null): RotaAdimi[] {
  const adimlar: RotaAdimi[] = operasyonlar.map((o) => ({ anahtar: opAnahtari(o), operasyonId: o.operasyonId, opNo: o.opNo, ad: o.ad, fason: o.fason, tezgah: o.tezgah, durum: 'rotada' }));
  const disarida: RotaAdimi[] = [];
  for (const x of [...(p?.satirlar ?? []), ...(p?.isOgeleri ?? []), ...(p?.islevler ?? [])]) {
    const anahtar = opAnahtari(x);
    if (x.opNo === null || [...adimlar, ...disarida].some((a) => a.anahtar === anahtar)) continue;
    const ad = x.operasyonId === null ? 'operasyonu belirsiz' : p?.rotadanKalkanlar.find((k) => k.operasyonId === x.operasyonId)?.ad ?? 'adsız';
    disarida.push({ anahtar, operasyonId: x.operasyonId, opNo: x.opNo, ad, fason: false, tezgah: null, durum: x.operasyonId === null ? 'belirsiz' : 'kalkan' });
  }
  return [...adimlar, ...disarida.sort((a, b) => a.opNo - b.opNo)];
}

// Rotadan kalkan operasyonun bugünkü numarası yoktur; eski numarası bugün başka operasyonda olabilir, yazılmaz.
// Belirsiz grubun numarası da eskidir; bugünkü aynı numaralı operasyon sanılmasın.
export const adimNo = (a: RotaAdimi): string => (a.durum === 'kalkan' ? 'Rotadan kalktı' : `${a.durum === 'belirsiz' ? 'Eski ' : ''}OP ${String(a.opNo)}`);
export const adimEtiketi = (a: RotaAdimi): string => `${adimNo(a)} · ${a.ad}`;
export const satirOpEtiketi = (s: PfmeaSatiri, adimlar: readonly RotaAdimi[]): string => {
  const a = adimlar.find((x) => x.anahtar === opAnahtari(s));
  return a === undefined ? 'Operasyonsuz' : adimNo(a) + (a.durum === 'rotada' ? '' : ` · ${a.ad}`);
};
export const belirsizSayisi = (p: { satirlar: readonly PfmeaSatiri[] }): number => p.satirlar.filter((s) => s.operasyonId === null && s.opNo !== null).length;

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

/* ---------------- Adım şeridi (4182) ---------------- */

export interface AdimDurumu { no: number; ad: string; eksik: string | null }

// Son günü bugün olan aksiyon gecikmiş sayılmaz (pano sayımıyla aynı).
export const aksiyonGecikti = (a: Pick<PfmeaAksiyonu, 'durum' | 'sonGun'>, bugun: string): boolean => a.durum === 'acik' && a.sonGun !== null && a.sonGun < bugun;

// Yedi adımın her biri tek satır durum verir; eksik yoksa null. 4, 6 ve 7 bugünkü rota sayımı ve yayın kapısıdır; 2 ve 3 yalnız
// göstergedir, yayını durdurmaz. Açık aksiyon yayını durdurmaz ama 6 ve 7'yi tamam göstermez: sonuç aksiyon kapanınca değerlendirilir. Rotadan kalkmış adım kapsama sayılmaz.
export function adimDurumlari(p: Pfmea, adimlar: readonly RotaAdimi[], apTablosuVar: boolean, bugun: string): AdimDurumu[] {
  const rotada = adimlar.filter((a) => a.durum === 'rotada');
  const eksikAdim = (var_: (a: RotaAdimi) => boolean) => rotada.filter((a) => !var_(a)).length;
  const icinde = (a: RotaAdimi, liste: readonly { operasyonId: number | null; opNo: number | null }[]) => liste.some((x) => opAnahtari(x) === a.anahtar);
  const say = (n: number, metin: string) => (n === 0 ? null : `${String(n)} ${metin}`);
  const oge = eksikAdim((a) => icinde(a, p.isOgeleri));
  const islev = eksikAdim((a) => icinde(a, p.islevler));
  // Son yayında gerekçesi yazılmış operasyon bilerek boştur.
  const zincir = eksikAdim((a) => icinde(a, p.satirlar) || p.bosOperasyonlar.some((x) => x.operasyonId === a.operasyonId));
  const puan = p.satirlar.filter((s) => s.siddet === null || s.olasilik === null || s.tespitPuani === null).length;
  const kapi = yayinKapisi(p).filter((k) => !k.tamam).length;
  const son = sonYayin(p);
  const acik = p.satirlar.flatMap((s) => s.aksiyonlar).filter((a) => a.durum === 'acik');
  const geciken = acik.filter((a) => aksiyonGecikti(a, bugun)).length;
  const acikMetni = acik.length === 0 ? null : `${String(acik.length)} açık aksiyon${geciken === 0 ? '' : `, ${String(geciken)} gecikti`}`;
  return [
    { no: 1, ad: 'Planlama', eksik: p.kapsam === null ? 'Kapsam yok' : p.ekip.length === 0 ? 'Ekip yok' : null },
    { no: 2, ad: 'Yapı', eksik: say(oge, 'adımda 4M öğe yok') },
    { no: 3, ad: 'İşlev', eksik: say(islev, 'adımda işlev yok') },
    { no: 4, ad: 'Hata', eksik: say(zincir, 'adımda zincir yok') ?? (p.satirlar.length === 0 ? 'Zincir yok' : null) },
    { no: 5, ad: 'Risk', eksik: !apTablosuVar ? 'Öncelik tablosu boş' : say(puan, 'zincirde puan eksik') },
    { no: 6, ad: 'Optimizasyon', eksik: say(p.satirlar.filter(yuksekGerekcesiz).length, 'Yüksek aksiyonsuz') ?? acikMetni },
    { no: 7, ad: 'Sonuç', eksik: kapi > 0 ? `Yayın kapısında ${String(kapi)} eksik` : son === undefined || son.pfmeaSurum !== p.surum ? 'Yayınlanmadı' : acik.length > 0 ? `${String(acik.length)} aksiyonun sonucu bekleniyor` : null },
  ];
}

/* ---------------- Puan ölçütü (4182) ---------------- */

export type PuanTuru = 'siddet' | 'olasilik' | 'tespit';
interface Olcut { alt: number; ust: number; metin: string; ornek: string }
// Kurumun kendi kısa metni; el kitabının tablosu değildir. O önleme kontrolüne, D tespit kontrolüne göre puanlanır.
export const OLCUTLER: Record<PuanTuru, readonly Olcut[]> = {
  siddet: [
    { alt: 9, ust: 10, metin: 'Güvenlik ya da yasal şart', ornek: 'Kırılırsa kişiyi yaralayabilecek taşıyıcı ölçü' },
    { alt: 7, ust: 8, metin: 'Parça işlevini yitirir, müşteri hattı durur', ornek: 'Yatak çapı tolerans dışı, montaj olmaz' },
    { alt: 4, ust: 6, metin: 'Müşteride ayıklama ya da rötuş', ornek: 'Diş derinliği kısa, müşteri kılavuzla düzeltir' },
    { alt: 2, ust: 3, metin: 'Kendi tesisimizde rötuş, görünüş', ornek: 'Kenarda çapak, çapak alma tekrarlanır' },
    { alt: 1, ust: 1, metin: 'Fark edilmez', ornek: '' },
  ],
  olasilik: [
    { alt: 10, ust: 10, metin: 'Önleme yok', ornek: 'Hata oluşursa durduran hiçbir şey yok' },
    { alt: 7, ust: 9, metin: 'Önleme zayıf', ornek: 'Yalnız operatör dikkati ya da talimat' },
    { alt: 4, ust: 6, metin: 'Önleme var, etkisi kanıtlı', ornek: 'Takım ömrü sayacı takımı zamanında değiştirtir' },
    { alt: 2, ust: 3, metin: 'Önleme hatayı büyük ölçüde engeller', ornek: 'Bağlama pimi parçayı ters bağlatmaz' },
    { alt: 1, ust: 1, metin: 'Hata fiziksel olarak oluşamaz', ornek: 'Tasarım değişikliğiyle neden ortadan kalktı' },
  ],
  tespit: [
    { alt: 10, ust: 10, metin: 'Tespit yok', ornek: 'Hata müşteriye kadar gider' },
    { alt: 7, ust: 9, metin: 'Göz kontrolü, rastgele', ornek: 'Operatör vardiyada birkaç parçaya bakar' },
    { alt: 5, ust: 6, metin: 'Ölçüm var, her parçada değil', ornek: 'Mastarla aralıklı kontrol' },
    { alt: 2, ust: 4, metin: 'Her parçada ölçüm ya da otomatik', ornek: 'Tezgahta prob, tolerans dışında tezgah durur' },
    { alt: 1, ust: 1, metin: 'Hata oluşamaz ya da hemen durdurulur', ornek: '' },
  ],
};
export const olcutBul = (tur: PuanTuru, puan: number | null): Olcut | null =>
  puan === null ? null : OLCUTLER[tur].find((o) => o.alt <= puan && puan <= o.ust) ?? null;

/* ---------------- Sütun grupları (4182) ---------------- */

export type MatrisGrubu = 'yapi' | 'hata' | 'risk' | 'aksiyon' | 'sonra';
export const MATRIS_GRUPLARI: readonly { g: MatrisGrubu; ad: string }[] = [
  { g: 'yapi', ad: 'Yapı ve işlev' }, { g: 'hata', ad: 'Hata zinciri' }, { g: 'risk', ad: 'Risk' }, { g: 'aksiyon', ad: 'Aksiyon' }, { g: 'sonra', ad: 'Aksiyon sonrası' },
];
// Son açık grup kapatılmaz: tablo boş kalmasın.
export function grupDegistir(acik: ReadonlySet<MatrisGrubu>, g: MatrisGrubu): ReadonlySet<MatrisGrubu> {
  const y = new Set(acik);
  if (y.has(g)) { if (y.size > 1) y.delete(g); } else y.add(g);
  return y;
}
