import type { IsHedefi, KaynakHedefi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { cevrimSuresiSn, uretimHedefi } from '#paylasilan/uretim-hedefi.ts';

// 4640: günlük hedef satırları saf hesaptır; servis girdileri modüllerin disari.ts'inden toplar. Sayı ortak hesaptandır
// (paylasilan/uretim-hedefi.ts), terminalin vardiya hedefiyle aynı iş için aynı sonucu verir.

export type KaynakTuru = 'makine' | 'kisi';
export interface Kaynak { tur: KaynakTuru; id: number }
export const kaynakAnahtari = (k: Kaynak): string => `${k.tur}:${String(k.id)}`;

// Plan yeri: bölünmüş işte her parça ayrı yerdir (adet parçanın adedi), bölünmemişte adet null (emrin kalanı).
export interface PlanYeri { isEmriId: number; kaynak: Kaynak; baslangic: number; bitis: number; adet: number | null }
export interface Adim {
  emirNo: string; parcaNo: string | null; parcaAd: string | null; opNo: number; opAd: string;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; baslama: number | null;
  ayarDk: number | null; birimDk: number | null; cevrimdeParca: number; adet: number;
  // Çalıştığı yer (plan dışı çalışan işi kaynağına bağlar); bilinmiyorsa null.
  kaynak: Kaynak | null;
}
export interface KaynakBilgisi { kod: string; ad: string; istasyon: string | null; isMerkeziId: number | null }
export interface GunlukHedefGirdisi {
  tarih: string; gunBasi: number; gunSonu: number; an: number;
  makineler: ReadonlyMap<number, KaynakBilgisi>;
  kisiler: ReadonlyMap<number, KaynakBilgisi>;
  // Kaynağın o günkü çalışma aralıkları (molalar ve planlı duruşlar düşülmüş). Takvimi olmayan kaynakta null.
  takvimler: ReadonlyMap<string, readonly { baslangic: number; bitis: number }[] | null>;
  planYerleri: readonly PlanYeri[];
  adimlar: ReadonlyMap<number, Adim>;
  // Gün başına kadar ve gün içindeki iyi adet (hurda sayılmaz); sayımı olmayan iş haritada yoktur.
  oncekiIyi: ReadonlyMap<number, number>;
  gunIyi: ReadonlyMap<number, number>;
  // Kişi -> o gün atandığı makineler.
  kisiMakineleri: ReadonlyMap<number, readonly number[]>;
}

export const NEDEN = {
  takvimYok: 'Vardiya tanımlı değil',
  planYok: 'Bu gün için canlı planda iş yok',
  kayitYok: 'Kayıt yok',
  gunBasindaYok: 'Gün başı planında yoktu',
} as const;

const iso = (ms: number): string => new Date(ms).toISOString();
const saat = (ms: number): string => tesisSaati(ms).slice(11);
interface Ms { baslangic: number; bitis: number }
const kes = (a: readonly Ms[], b: number, s: number): Ms[] =>
  a.flatMap((x) => { const bb = Math.max(x.baslangic, b); const ss = Math.min(x.bitis, s); return ss > bb ? [{ baslangic: bb, bitis: ss }] : []; });
const dakika = (a: readonly Ms[]): number => a.reduce((t, x) => t + (x.bitis - x.baslangic), 0) / 60000;
const cevrimSn = (a: Adim): number | null => cevrimSuresiSn(a.birimDk, a.cevrimdeParca);
const topla = (v: readonly (number | null)[]): number | null => { const s = v.filter((x): x is number => x !== null); return s.length === 0 ? null : s.reduce((t, x) => t + x, 0); };

interface IsSonucu { is: IsHedefi; planaGore: number | null; planDk: number }

function isHedefi(g: GunlukHedefGirdisi, pencere: readonly { baslangic: number; bitis: number }[] | null, isEmriId: number, yer: PlanYeri | null): IsSonucu | null {
  const a = g.adimlar.get(isEmriId);
  if (a === undefined || a.durum === 'iptal') return null;
  const onceki = g.oncekiIyi.get(isEmriId) ?? 0;
  const yapilan = g.gunIyi.get(isEmriId) ?? 0;
  const gunPencere = pencere === null ? [] : kes(pencere, g.gunBasi, g.gunSonu);
  let planlanan: number | null = null;
  let neden: string | null = pencere === null ? NEDEN.takvimYok : null;
  let planDk = 0;
  if (yer !== null && pencere !== null) {
    const pp = kes(gunPencere, yer.baslangic, yer.bitis);
    planDk = dakika(pp);
    // Hazırlık yerin başladığı gündedir; yer önceki günden sürüyorsa bugün hazırlık yoktur.
    const hazirlik = yer.baslangic >= g.gunBasi && onceki === 0 ? a.ayarDk : 0;
    const r = uretimHedefi({ pencereler: pp, baslama: Math.max(yer.baslangic, g.gunBasi), kalanHazirlikDk: hazirlik, cevrimSn: cevrimSn(a), cevrimdeParca: a.cevrimdeParca, kalanAdet: yer.adet ?? Math.max(0, a.adet - onceki) });
    if (r.hedef === null) neden = r.iletisi; else planlanan = r.hedef;
  }
  let kesin: number | null = null;
  let planaGore: number | null = null;
  if (a.durum !== 'bekliyor' && a.baslama !== null && a.baslama < g.gunSonu && pencere !== null) {
    // Kesin hedef: iş başlayınca kalan vardiyadan, hazırlık dahil (bugün başladıysa ve henüz iyi parça yoksa ayar süresi düşülür).
    const bugunBasladi = a.baslama >= g.gunBasi;
    const r = uretimHedefi({
      pencereler: gunPencere, baslama: Math.max(a.baslama, g.gunBasi), kalanHazirlikDk: bugunBasladi && onceki === 0 ? a.ayarDk : 0,
      cevrimSn: cevrimSn(a), cevrimdeParca: a.cevrimdeParca, kalanAdet: Math.max(0, a.adet - onceki - yapilan), yapilan,
      an: a.durum === 'calisiyor' && g.an >= g.gunBasi && g.an < g.gunSonu ? g.an : null,
    });
    if (r.hedef === null) neden = r.iletisi; else { kesin = r.hedef; planaGore = r.planaGore; neden = null; }
  }
  return {
    is: {
      isEmriId, emirNo: a.emirNo, parcaNo: a.parcaNo, parcaAd: a.parcaAd, opNo: a.opNo, opAd: a.opAd,
      planBaslangic: yer === null ? null : iso(Math.max(yer.baslangic, g.gunBasi)), planBitis: yer === null ? null : iso(Math.min(yer.bitis, g.gunSonu)),
      durum: a.durum, baslama: a.baslama === null ? null : iso(a.baslama), planlanan, kesin, yapilan, planDisi: yer === null, neden,
    },
    planaGore, planDk,
  };
}

function vardiyaMetni(p: readonly { baslangic: number; bitis: number }[]): string | null {
  const ilk = p[0]; const son = p.at(-1);
  return ilk === undefined || son === undefined ? null : `${saat(ilk.baslangic)}–${saat(son.bitis)}`;
}

function satir(g: GunlukHedefGirdisi, k: Kaynak, b: KaynakBilgisi, yerler: readonly PlanYeri[], calisanlar: readonly number[], makineler: readonly string[]): KaynakHedefi {
  const takvimi = (x: Kaynak) => g.takvimler.get(kaynakAnahtari(x)) ?? null;
  const takvim = takvimi(k);
  const gunPencere = takvim === null ? [] : kes(takvim, g.gunBasi, g.gunSonu);
  const yerliIsler = new Set(yerler.map((y) => y.isEmriId));
  const sonuclar = [
    // İş kendi yerinin takvimiyle hesaplanır: kişi satırındaki makine işi makine satırındakiyle aynı sayıyı verir.
    ...yerler.map((y) => isHedefi(g, takvimi(y.kaynak), y.isEmriId, y)),
    ...calisanlar.filter((id) => !yerliIsler.has(id)).map((id) => isHedefi(g, takvimi(g.adimlar.get(id)?.kaynak ?? k), id, null)),
  ].filter((x): x is IsSonucu => x !== null)
    .sort((x, y) => (x.is.planBaslangic ?? x.is.baslama ?? '').localeCompare(y.is.planBaslangic ?? y.is.baslama ?? ''));
  const vardiyaDk = takvim === null ? null : dakika(gunPencere);
  const planDk = sonuclar.reduce((t, s) => t + s.planDk, 0);
  return {
    tur: k.tur, id: k.id, kod: b.kod, ad: b.ad, istasyon: b.istasyon, isMerkeziId: b.isMerkeziId,
    vardiya: takvim === null ? null : vardiyaMetni(gunPencere), vardiyaDk,
    planlanan: topla(sonuclar.map((s) => s.is.planlanan)), kesin: topla(sonuclar.map((s) => s.is.kesin)),
    yapilan: sonuclar.reduce((t, s) => t + s.is.yapilan, 0), planaGore: topla(sonuclar.map((s) => s.planaGore)),
    doluluk: vardiyaDk === null || vardiyaDk === 0 ? null : (planDk / vardiyaDk) * 100,
    makineler: [...makineler], isler: sonuclar.map((s) => s.is),
    neden: takvim === null ? NEDEN.takvimYok : sonuclar.length === 0 ? NEDEN.planYok : null,
  };
}

// Makine satırları bütün aktif makineler; kişi satırları planda işi ya da o gün makine ataması olan kişiler. Kişi satırına atandığı
// makinelerin işleri de girer (aynı iş makine satırında da görünür; iki görünüm toplanmaz).
export function gunlukHedefler(g: GunlukHedefGirdisi): KaynakHedefi[] {
  const yerleri = (k: Kaynak) => g.planYerleri.filter((y) => y.kaynak.tur === k.tur && y.kaynak.id === k.id && y.bitis > g.gunBasi && y.baslangic < g.gunSonu);
  const calisan = (k: Kaynak) => [...g.adimlar].filter(([, a]) => a.durum !== 'bekliyor' && a.durum !== 'iptal' && a.kaynak?.tur === k.tur && a.kaynak.id === k.id).map(([id]) => id);
  const makineSatirlari = [...g.makineler].map(([id, b]) => satir(g, { tur: 'makine', id }, b, yerleri({ tur: 'makine', id }), calisan({ tur: 'makine', id }), []));
  const kisiIdleri = new Set<number>([...g.kisiMakineleri.keys(), ...g.planYerleri.filter((y) => y.kaynak.tur === 'kisi').map((y) => y.kaynak.id)]);
  const kisiSatirlari = [...kisiIdleri].flatMap((id) => {
    const b = g.kisiler.get(id);
    if (b === undefined) return [];
    const mk = (g.kisiMakineleri.get(id) ?? []).filter((m) => g.makineler.has(m));
    const kendi = { tur: 'kisi' as const, id };
    const yerler = [...yerleri(kendi), ...mk.flatMap((m) => yerleri({ tur: 'makine', id: m }))];
    const calisanlar = [...calisan(kendi), ...mk.flatMap((m) => calisan({ tur: 'makine', id: m }))];
    const s = satir(g, kendi, b, yerler, calisanlar, mk.map((m) => g.makineler.get(m)?.kod ?? String(m)));
    return [s];
  });
  return [...makineSatirlari, ...kisiSatirlari];
}

// 4640 D5: geçmiş gün kaydı. Planlanan, plan yerinin kaynağına (bölünmüş işin aynı kaynaktaki parçaları toplanır); kesin, işin o gün
// hesaplandığı kaynağa yazılır (plan yeri varsa onun, yoksa adımın kaynağı). Kişi satırındaki makine işi ayrıca yazılmaz.
export interface GunlukHedefKaydi {
  kaynakTur: KaynakTuru;
  kaynakId: number;
  isEmriId: number;
  tur: 'planlanan' | 'kesin';
  hedef: number | null;
  neden: string | null;
}

const satirBul = (satirlar: readonly KaynakHedefi[], k: Kaynak) => satirlar.find((s) => s.tur === k.tur && s.id === k.id);

export function kayitlariUret(g: GunlukHedefGirdisi, satirlar: readonly KaynakHedefi[]): GunlukHedefKaydi[] {
  const gunYerleri = g.planYerleri.filter((y) => y.bitis > g.gunBasi && y.baslangic < g.gunSonu);
  const planlanan = new Map<string, GunlukHedefKaydi>();
  for (const y of gunYerleri) {
    const is = satirBul(satirlar, y.kaynak)?.isler.find((i) => i.isEmriId === y.isEmriId && !i.planDisi);
    if (is === undefined) continue;
    const anahtar = `${kaynakAnahtari(y.kaynak)}:${String(y.isEmriId)}`;
    if (planlanan.has(anahtar)) continue;
    // Aynı kaynaktaki parçalar satırda ayrı iş olarak durur; kayıt tek satırdır, toplamı taşır.
    const parcalar = satirBul(satirlar, y.kaynak)!.isler.filter((i) => i.isEmriId === y.isEmriId && !i.planDisi);
    const hedef = topla(parcalar.map((i) => i.planlanan));
    planlanan.set(anahtar, { kaynakTur: y.kaynak.tur, kaynakId: y.kaynak.id, isEmriId: y.isEmriId, tur: 'planlanan', hedef, neden: hedef === null ? (is.neden ?? NEDEN.kayitYok) : null });
  }
  const kesin = new Map<number, GunlukHedefKaydi>();
  for (const [id, a] of g.adimlar) {
    if (a.durum === 'bekliyor' || a.durum === 'iptal' || a.baslama === null || a.baslama >= g.gunSonu) continue;
    const kaynak = gunYerleri.find((y) => y.isEmriId === id)?.kaynak ?? a.kaynak;
    if (kaynak === null) continue;
    const is = satirBul(satirlar, kaynak)?.isler.find((i) => i.isEmriId === id && (i.kesin !== null || i.neden !== null));
    if (is === undefined || (is.kesin === null && is.neden === NEDEN.takvimYok)) continue;
    kesin.set(id, { kaynakTur: kaynak.tur, kaynakId: kaynak.id, isEmriId: id, tur: 'kesin', hedef: is.kesin, neden: is.kesin === null ? is.neden : null });
  }
  return [...planlanan.values(), ...kesin.values()];
}

// Geçmiş gün: planlanan ve kesin kayıttan, yapılan sayımdan. Kayıtlı olup bugünkü planda o kaynakta olmayan iş de satıra girer.
// Gün başı görüntüsü alınmışsa kaydı olmayan iş "Gün başı planında yoktu", hiç alınmamışsa "Kayıt yok" der; sayı uydurulmaz.
export function kayittanSatirlar(
  g: GunlukHedefGirdisi, satirlar: readonly KaynakHedefi[], kayitlar: readonly GunlukHedefKaydi[], gunAlindi: boolean,
): KaynakHedefi[] {
  return satirlar.map((s) => {
    const ilgili = new Set([kaynakAnahtari(s), ...(s.tur === 'kisi' ? (g.kisiMakineleri.get(s.id) ?? []).map((m) => kaynakAnahtari({ tur: 'makine', id: m })) : [])]);
    const kendi = kayitlar.filter((k) => ilgili.has(kaynakAnahtari({ tur: k.kaynakTur, id: k.kaynakId })));
    const canli = new Map<number, IsHedefi>();
    for (const i of s.isler) if (!canli.has(i.isEmriId)) canli.set(i.isEmriId, i);
    const idler = [...new Set([...kendi.map((k) => k.isEmriId), ...canli.keys()])];
    const isler = idler.flatMap((id): IsHedefi[] => {
      const plan = kendi.filter((k) => k.isEmriId === id && k.tur === 'planlanan');
      const kes = kendi.find((k) => k.isEmriId === id && k.tur === 'kesin');
      const c = canli.get(id);
      const a = g.adimlar.get(id);
      if (c === undefined && (a === undefined || a.durum === 'iptal')) return [];
      const temel: IsHedefi = c ?? {
        isEmriId: id, emirNo: a!.emirNo, parcaNo: a!.parcaNo, parcaAd: a!.parcaAd, opNo: a!.opNo, opAd: a!.opAd, planBaslangic: null, planBitis: null,
        durum: a!.durum as IsHedefi['durum'], baslama: a!.baslama === null ? null : iso(a!.baslama), planlanan: null, kesin: null,
        yapilan: g.gunIyi.get(id) ?? 0, planDisi: plan.length === 0, neden: null,
      };
      const planlanan = topla(plan.map((k) => k.hedef));
      const basladi = temel.durum !== 'bekliyor' && temel.baslama !== null && Date.parse(temel.baslama) < g.gunSonu;
      const neden = planlanan === null && plan.length > 0 ? (plan[0]!.neden ?? NEDEN.kayitYok)
        : kes !== undefined && kes.hedef === null ? kes.neden
          : plan.length === 0 && !temel.planDisi ? (gunAlindi ? NEDEN.gunBasindaYok : NEDEN.kayitYok)
            : basladi && kes === undefined ? NEDEN.kayitYok : null;
      return [{ ...temel, planlanan, kesin: kes?.hedef ?? null, neden }];
    });
    return {
      ...s, isler, planlanan: topla(isler.map((i) => i.planlanan)), kesin: topla(isler.map((i) => i.kesin)),
      yapilan: isler.reduce((t, i) => t + i.yapilan, 0), planaGore: null,
      neden: s.vardiya === null ? NEDEN.takvimYok : isler.length === 0 ? NEDEN.planYok : null,
    };
  });
}
