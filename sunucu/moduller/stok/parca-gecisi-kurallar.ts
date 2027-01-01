import { gecisVarMi, type GecisTablosu } from '#paylasilan/durum-gecis.ts';
import type { KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import type { akistan } from './servis/ortak.ts';

// ADR 0036 madde 4: parçanın izinli hâl geçişleri. Hâl iki eksendir (kalite, yer). Dört kalite durumunun hemen her çifti bir işlemde geçerlidir;
// geçişi doğru ya da yanlış yapan, onu kimin yazdığıdır. Bu yüzden her işlemin kendi tablosu vardır.
// Kaliteyi yalnız kalite kararı iyileştirir (229 a); öteki işlem parçayı ya olduğu gibi bırakır ya kötüleştirir.
// Yalnız kapısı olan geçiş yazılır; `parca-gecisi.test.ts` her kutuyu gerçek kapıdan dener.

type Akis = Parameters<typeof akistan>[1];
// Akışı yazılı olmayan hareket işine göre ayrılır. donus: yolda ya da fasonda duran parça oradan alınır (fason dönüşü mal kabulde akışsız yazılır).
// takim: takım hurda yerinden geri alınır; takımın öteki hareketi başka malzemeninkinden ayrılmaz.
// hatali: parça hatalı kaydın lotuna (-H) ayrılır ya da oradan döner; hangi akışın yazdığına bakılmaz.
export type GecisIslemi = Akis | 'sayim' | 'donus' | 'takim' | 'hatali' | 'elle';
// yok: hareketin o ucu yoktur (giriş ya da çıkış).
export type KaliteHali = KaliteDurumu | 'yok';
// islenmis: parça, bugünkü hâlini veren operasyonun istasyonunda durur. sirada: başka her yer.
export type YerHali = 'sirada' | 'islenmis' | 'yolda' | 'fasonda' | 'hurda' | 'yok';
export interface IslemGecisleri { kalite: GecisTablosu<KaliteHali>; yer: GecisTablosu<YerHali> }

export const PARCA_GECISLERI: Readonly<Record<GecisIslemi, IslemGecisleri>> = {
  kalite: {
    kalite: {
      serbest: ['sartli', 'karar_bekliyor', 'red'], sartli: ['serbest', 'red'], karar_bekliyor: ['serbest', 'sartli', 'red', 'yok'],
      red: ['serbest', 'sartli', 'karar_bekliyor', 'yok'], yok: ['karar_bekliyor'],
    },
    yer: { sirada: ['yok'], islenmis: [], yolda: [], fasonda: [], hurda: [], yok: ['sirada'] },
  },
  terminal: {
    kalite: {
      serbest: ['sartli', 'karar_bekliyor', 'red', 'yok'], sartli: ['karar_bekliyor', 'red', 'yok'], karar_bekliyor: ['red', 'yok'],
      red: ['yok'], yok: ['serbest', 'sartli', 'karar_bekliyor', 'red'],
    },
    yer: { sirada: ['islenmis', 'yok'], islenmis: ['sirada', 'yok'], yolda: [], fasonda: [], hurda: [], yok: ['sirada', 'islenmis'] },
  },
  fason: {
    // Gönderimde stoktan taşınmamış parça firmada dönüşle birlikte açılır (5464).
    kalite: { serbest: ['yok'], sartli: ['yok'], karar_bekliyor: [], red: ['yok'], yok: ['serbest'] },
    yer: {
      sirada: ['islenmis', 'yolda', 'fasonda', 'yok'], islenmis: ['yolda'], yolda: ['sirada', 'islenmis', 'fasonda', 'yok'],
      fasonda: ['sirada', 'islenmis', 'yolda', 'yok'], hurda: [], yok: ['yolda', 'fasonda'],
    },
  },
  sevk: {
    kalite: { serbest: ['yok'], sartli: ['yok'], karar_bekliyor: [], red: ['yok'], yok: [] },
    yer: { sirada: ['yolda', 'yok'], islenmis: [], yolda: ['yok'], fasonda: [], hurda: [], yok: [] },
  },
  emir: {
    kalite: { serbest: ['yok'], sartli: [], karar_bekliyor: [], red: [], yok: ['serbest'] },
    yer: { sirada: ['yok'], islenmis: ['yok'], yolda: [], fasonda: [], hurda: [], yok: ['sirada', 'islenmis'] },
  },
  cnc: {
    kalite: { serbest: ['yok'], sartli: [], karar_bekliyor: [], red: [], yok: [] },
    yer: { sirada: ['yok'], islenmis: [], yolda: [], fasonda: [], hurda: [], yok: [] },
  },
  sayim: {
    kalite: { serbest: ['yok'], sartli: ['yok'], karar_bekliyor: ['yok'], red: ['yok'], yok: ['serbest', 'sartli', 'karar_bekliyor', 'red'] },
    yer: { sirada: ['yok'], islenmis: ['yok'], yolda: [], fasonda: ['yok'], hurda: ['yok'], yok: ['sirada', 'islenmis', 'fasonda', 'hurda'] },
  },
  donus: {
    kalite: { serbest: ['karar_bekliyor', 'red'], sartli: ['karar_bekliyor', 'red'], karar_bekliyor: [], red: [], yok: [] },
    yer: { sirada: [], islenmis: [], yolda: ['sirada', 'islenmis', 'fasonda'], fasonda: ['sirada', 'islenmis', 'yolda'], hurda: [], yok: [] },
  },
  takim: {
    kalite: { serbest: [], sartli: [], karar_bekliyor: [], red: [], yok: [] },
    yer: { sirada: [], islenmis: [], yolda: [], fasonda: [], hurda: ['sirada'], yok: [] },
  },
  // Yalnız ayrılma yazılır; dönüş, ayrılmanın tersi olarak okunur. Reddedilmiş kaydın ana lotta kalan payı doğrudan kırmızı ayrılır.
  hatali: {
    kalite: { serbest: ['karar_bekliyor', 'red'], sartli: ['karar_bekliyor', 'red'], karar_bekliyor: [], red: ['karar_bekliyor'], yok: [] },
    yer: { sirada: [], islenmis: [], yolda: [], fasonda: [], hurda: [], yok: [] },
  },
  elle: {
    kalite: { serbest: ['yok'], sartli: ['yok'], karar_bekliyor: ['yok'], red: ['yok'], yok: ['serbest', 'sartli', 'karar_bekliyor', 'red'] },
    yer: {
      sirada: ['islenmis', 'yolda', 'hurda', 'yok'], islenmis: ['sirada', 'yolda', 'hurda', 'yok'], yolda: ['yok'],
      fasonda: ['yok'], hurda: ['yok'], yok: ['sirada', 'islenmis'],
    },
  },
};

const KONUM_YERI: Readonly<Record<KonumTuru, Exclude<YerHali, 'islenmis' | 'yok'>>> = {
  raf_gozu: 'sirada', kabul: 'sirada', uretim_cikisi: 'sirada', depo_zemini: 'sirada', istasyon: 'sirada', ara_alan: 'sirada', oda: 'sirada', cam_oda: 'sirada', bolge: 'sirada',
  karantina: 'sirada', sevkiyat: 'sirada', palet: 'sirada', kisi: 'sirada', bileme_bekler: 'sirada', bilemede: 'sirada', fason: 'fasonda', yolda: 'yolda', hurda: 'hurda',
};

export interface GecisUcu {
  konumId: number; konumTuru: KonumTuru; firmaYeri: boolean; istasyonId: number | null;
  partiId: number | null; lotId: number | null; statuId: number | null; kalite: KaliteDurumu;
}
export interface GecisHareketi {
  id: number; tur: string; malzemeId: number; uretimEmriId: number | null; miktar: bigint; geriAlinanId: number | null;
  akis: Akis | null; islemKimligi: string | null; kaynak: GecisUcu | null; hedef: GecisUcu | null;
}
// ustler: lotun bölündüğü ya da birleştiği eski lotlar. bolunen: -H bölününce geldiği -H.
export interface GecisLotu { hatali: boolean; ustler: readonly number[]; bolunen: number | null }
export interface GecisBilgisi {
  lotlar: ReadonlyMap<number, GecisLotu>;
  // Statüyü üreten operasyonun istasyonları.
  ureten: ReadonlyMap<number, ReadonlySet<number>>;
  takimKartlari: ReadonlySet<number>;
}
export interface ParcaGecisi {
  hareket: GecisHareketi; islem: GecisIslemi;
  kalite: readonly [KaliteHali, KaliteHali]; yer: readonly [YerHali, YerHali];
  // Tabloya sorulan yön: geri alma ve geri dönen parça asıl geçişin tersidir.
  ters: boolean;
  // İzin tablodan değil dar bir kuraldan geldi.
  kuralla: boolean;
  // 0n: geçiş izinli. Değilse izinsiz geçen miktar.
  fazla: bigint;
}

const enKucuk = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const kovayaKoy = <T>(kovalar: Map<string, T[]>, ad: string, x: T): void => { const l = kovalar.get(ad); if (l === undefined) kovalar.set(ad, [x]); else l.push(x); };

export function parcaGecisleri(hareketler: readonly GecisHareketi[], b: GecisBilgisi): ParcaGecisi[] {
  const yer = (u: GecisUcu | null): YerHali => {
    if (u === null) return 'yok';
    const y = KONUM_YERI[u.konumTuru];
    // Firmanın yolda konumu da firma yeridir; parça oradayken daha yoldadır.
    if (u.firmaYeri && y === 'sirada') return 'fasonda';
    return y === 'sirada' && u.statuId !== null && u.istasyonId !== null && b.ureten.get(u.statuId)?.has(u.istasyonId) === true ? 'islenmis' : y;
  };
  const kalite = (u: GecisUcu | null): KaliteHali => u?.kalite ?? 'yok';
  const hatali = (u: GecisUcu | null): boolean => u !== null && u.lotId !== null && b.lotlar.get(u.lotId)?.hatali === true;
  const islemi = (h: GecisHareketi): GecisIslemi => {
    if (h.tur === 'transfer' && hatali(h.kaynak) !== hatali(h.hedef)) return 'hatali';
    if (h.akis !== null) return h.akis;
    if (h.tur === 'sayim_fazla' || h.tur === 'sayim_eksik') return 'sayim';
    if (b.takimKartlari.has(h.malzemeId) && h.hedef !== null && yer(h.kaynak) === 'hurda') return 'takim';
    return h.tur === 'transfer' && ['yolda', 'fasonda'].includes(yer(h.kaynak)) && yer(h.kaynak) !== yer(h.hedef) ? 'donus' : 'elle';
  };
  const kaliteIzinli = (islem: GecisIslemi, eski: GecisUcu | null, yeni: GecisUcu | null): boolean => gecisVarMi(PARCA_GECISLERI[islem].kalite, kalite(eski), kalite(yeni), { ayniDurum: true });
  const yerIzinli = (islem: GecisIslemi, eski: GecisUcu | null, yeni: GecisUcu | null): boolean => gecisVarMi(PARCA_GECISLERI[islem].yer, yer(eski), yer(yeni), { ayniDurum: true });

  const oncekiler = new Map(hareketler.map((h) => [h.id, h]));
  const sonuclar = new Map<number, ParcaGecisi>();
  const islemdekiler = new Map<string, GecisHareketi[]>();
  const geriAlinanlar = new Map<string, GecisHareketi[]>();
  for (const h of hareketler) if (h.islemKimligi !== null && (h.tur === 'transfer' || h.geriAlinanId !== null)) kovayaKoy(h.tur === 'transfer' ? islemdekiler : geriAlinanlar, h.islemKimligi, h);

  const ayniHal = (x: GecisUcu, y: GecisUcu): boolean => x.konumId === y.konumId && x.statuId === y.statuId && x.kalite === y.kalite;
  // Lotu şartlı kabul edilmişse lotsuz satırda serbest yazılan parça lotunda şartlıdır (5744).
  const lotundakiHal = (x: GecisUcu, y: GecisUcu): boolean => {
    const [lotsuzu, lotlusu] = x.partiId === null ? [x, y] : [y, x];
    return ayniHal(x, y) || (ayniHal({ ...x, kalite: y.kalite }, y) && lotsuzu.partiId === null && lotsuzu.kalite === 'serbest' && lotlusu.partiId !== null && lotlusu.kalite === 'sartli');
  };
  // Lotsuz eksiden sayılan parçanın gelen lotuna kavuşması: lotsuz parça gider, aynı işlemde aynı miktar lotuyla eski hâline döner. Parça hâl değiştirmez.
  const kavusan = new Set<number>();
  const lotunaKavustu = (h: GecisHareketi): boolean => {
    if (kavusan.has(h.id)) return true;
    const es = (islemdekiler.get(h.islemKimligi ?? '') ?? []).find((x) => x.id !== h.id && !kavusan.has(x.id) && x.malzemeId === h.malzemeId && x.uretimEmriId === h.uretimEmriId
      && x.miktar === h.miktar && (x.kaynak!.partiId === null) !== (h.kaynak!.partiId === null) && lotundakiHal(x.kaynak!, h.hedef!) && lotundakiHal(x.hedef!, h.kaynak!));
    if (es === undefined) return false;
    kavusan.add(h.id).add(es.id);
    return true;
  };

  // Lotsuz yazılmış çıkış geri alınıp aynı işlemde aynı miktar ve hâlde lotuyla yeniden yazılır: parça zaten çıkmıştır.
  const yenilenen = new Set<number>();
  const lotuylaYenilendi = (h: GecisHareketi): boolean => h.tur === 'cikis' && h.kaynak!.partiId !== null && (geriAlinanlar.get(h.islemKimligi ?? '') ?? []).some((g) => {
    const c = oncekiler.get(g.geriAlinanId!);
    if (yenilenen.has(g.id) || c?.tur !== 'cikis' || c.kaynak!.partiId !== null || c.malzemeId !== h.malzemeId || c.uretimEmriId !== h.uretimEmriId || c.miktar !== h.miktar || !ayniHal(c.kaynak!, h.kaynak!)) return false;
    yenilenen.add(g.id);
    return true;
  });

  // Lotsuz serbest satırın eksisi, gelmeden ya da önceki adımda sayılmadan ilerlemiş parçadır. Eksiyi kapatan parça serbest kalmaz: onun yerini alır.
  // İşlem başına, hareket sırasıyla: kapanan eksi kadarı iyileşme sayılmaz (5401).
  const lotsuz = new Map<string, bigint>();
  const kapanan = new Map<string, bigint>();
  const kapananAdi = (h: GecisHareketi, u: GecisUcu): string => [h.islemKimligi, h.malzemeId, u.statuId].join('|');
  for (const h of [...hareketler].sort((x, y) => x.id - y.id)) for (const [u, m] of [[h.kaynak, -h.miktar], [h.hedef, h.miktar]] as const) {
    if (u === null || u.partiId !== null || u.kalite !== 'serbest') continue;
    const satir = [h.malzemeId, u.konumId, u.statuId].join('|'), once = lotsuz.get(satir) ?? 0n;
    lotsuz.set(satir, once + m);
    if (m > 0n && once < 0n) kapanan.set(kapananAdi(h, u), (kapanan.get(kapananAdi(h, u)) ?? 0n) + enKucuk(-once, m));
  }
  const eksiyiKapatti = (h: GecisHareketi, fazla: bigint): bigint => {
    const ad = kapananAdi(h, h.hedef!), m = h.hedef!.kalite === 'serbest' ? enKucuk(kapanan.get(ad) ?? 0n, fazla) : 0n;
    if (m > 0n) kapanan.set(ad, (kapanan.get(ad) ?? 0n) - m);
    return fazla - m;
  };

  // İki işlem parçayı işlendiği istasyondan öteye geçirebilir: karar, kalitesine dokunmadan yazılacağı yere götürür ya da kaliteden geri getirir;
  // iş, sonraki istasyonda eksiye saydığını kapatır. Tabloya kutu açılmaz: eksiyi kapatmayan ya da yerle birlikte kaliteyi değiştiren izinsiz kalır.
  const yerDegisti = (h: GecisHareketi, islem: GecisIslemi, fazla: bigint): bigint => {
    const yerler = [yer(h.kaynak), yer(h.hedef)];
    if (h.kaynak!.kalite !== h.hedef!.kalite || !yerler.includes('islenmis') || !yerler.includes('sirada')) return fazla;
    if (islem === 'kalite') return 0n;
    return islem === 'emir' && yerler[0] === 'islenmis' ? eksiyiKapatti(h, fazla) : fazla;
  };

  // Sayım azalınca parça, ileri giderken bırakıldığı hâle döner (STK-U7).
  const ileri = new Map<string, { h: GecisHareketi; kalan: bigint }[]>();
  const halAdi = (u: GecisUcu): string => `${String(u.statuId)}|${u.kalite}`;
  const cevirmeAdi = (h: GecisHareketi, eski: GecisUcu, yeni: GecisUcu): string => [h.uretimEmriId, h.malzemeId, yeni.konumId, halAdi(eski), halAdi(yeni)].join('|');
  const eskiLotlari = (lotId: number): Set<number> => {
    const lotlar = new Set([lotId]);
    for (const l of lotlar) for (const u of b.lotlar.get(l)?.ustler ?? []) lotlar.add(u);
    return lotlar;
  };
  const geriCevir = (h: GecisHareketi): bigint => {
    const { kaynak, hedef } = h;
    if (kaynak!.konumId !== hedef!.konumId) return h.miktar;
    const lotlar = kaynak!.lotId === null ? null : eskiLotlari(kaynak!.lotId);
    let kalan = h.miktar;
    for (const i of [...ileri.get(cevirmeAdi(h, hedef!, kaynak!)) ?? []].reverse()) {
      const u = i.h.hedef!;
      if (u.partiId !== kaynak!.partiId && (lotlar === null || u.lotId === null || !lotlar.has(u.lotId))) continue;
      const m = enKucuk(i.kalan, kalan);
      i.kalan -= m;
      kalan -= m;
    }
    return kalan;
  };

  // Hatalıya ayrılan parça ayrıldığı kaliteye ve ayrılan kadar döner; lotu ve yeri değişebilir. -H bölünse de pay ilk ayrılandandır.
  // Sayımın -H'de fazla bulduğu parça da ayrılmış sayılır; o da ancak bu -H'ye ayrılmış ya da sayımın sağlam lotta eksik bulduğu kaliteye döner.
  const ayrilan = new Map<string, bigint>();
  const sayilan = new Map<string, bigint>();
  const eksilen = new Map<string, bigint>();
  const eksilenAdi = (h: GecisHareketi, u: GecisUcu): string => [h.malzemeId, u.statuId, u.kalite].join('|');
  const payAdi = (lotId: number, h: GecisHareketi, u: GecisUcu): string => {
    let kok = lotId;
    for (let l = b.lotlar.get(kok); l?.bolunen != null; l = b.lotlar.get(kok)) kok = l.bolunen;
    return [kok, h.malzemeId, u.statuId].join('|');
  };
  const ayrilanAdi = (lotId: number, h: GecisHareketi, u: GecisUcu): string => `${payAdi(lotId, h, u)}|${u.kalite}`;
  const hatalidanDon = (h: GecisHareketi): bigint => {
    const [ad, pay] = [ayrilanAdi(h.kaynak!.lotId!, h, h.hedef!), payAdi(h.kaynak!.lotId!, h, h.hedef!)];
    let kalan = h.miktar;
    if (!ayrilan.has(ad)) {
      const eksik = eksilenAdi(h, h.hedef!);
      const m = enKucuk(enKucuk(sayilan.get(pay) ?? 0n, eksilen.get(eksik) ?? 0n), kalan);
      sayilan.set(pay, (sayilan.get(pay) ?? 0n) - m);
      eksilen.set(eksik, (eksilen.get(eksik) ?? 0n) - m);
      return kalan - m;
    }
    for (const [havuz, x] of [[ayrilan, ad], [sayilan, pay]] as const) {
      const m = enKucuk(havuz.get(x) ?? 0n, kalan);
      havuz.set(x, (havuz.get(x) ?? 0n) - m);
      kalan -= m;
    }
    return kalan;
  };

  for (const h of [...hareketler].sort((x, y) => x.id - y.id)) {
    const asil = h.geriAlinanId === null ? undefined : oncekiler.get(h.geriAlinanId);
    const okunan = asil ?? h;
    // Asıl hareketin akışı bilinmiyorsa (açılış fişi) ne kendisi ne geri alması okunur.
    if (okunan.islemKimligi === null) continue;
    const islem = islemi(okunan);
    const donus = asil === undefined && islem === 'hatali' && hatali(h.kaynak);
    // Tek uçlu geri alma parçanın bugünkü hâlini taşır; girişin geri alınması da çıkıştır.
    const ters = donus || (asil !== undefined && (asil.tur === 'transfer' || h.hedef !== null));
    const [eski, yeni] = ters ? [h.hedef, h.kaynak] : [h.kaynak, h.hedef];
    // -H'de parça ayrıca reddedilmiş olabilir: dönüşün kalitesi tablodan değil ayrılan paydan okunur.
    const izinli = yerIzinli(islem, eski, yeni) && (donus || kaliteIzinli(islem, eski, yeni));
    let fazla = izinli ? 0n : h.miktar;
    if (asil !== undefined) {
      if (fazla > 0n && asil.tur === 'transfer' && sonuclar.get(asil.id)?.fazla === 0n && ayniHal(asil.kaynak!, h.hedef!) && ayniHal(asil.hedef!, h.kaynak!)) fazla = 0n;
      const i = asil.kaynak === null || asil.hedef === null ? undefined : ileri.get(cevirmeAdi(asil, asil.kaynak, asil.hedef))?.find((x) => x.h.id === asil.id);
      if (i !== undefined) i.kalan -= enKucuk(i.kalan, h.miktar);
      if (islem === 'hatali' && hatali(asil.hedef)) {
        const ad = ayrilanAdi(asil.hedef!.lotId!, asil, asil.kaynak!);
        ayrilan.set(ad, (ayrilan.get(ad) ?? 0n) - h.miktar);
      }
    } else if (islem === 'hatali') {
      if (donus) fazla = fazla > 0n ? fazla : hatalidanDon(h);
      else {
        const ad = ayrilanAdi(h.hedef!.lotId!, h, h.kaynak!);
        ayrilan.set(ad, (ayrilan.get(ad) ?? 0n) + h.miktar);
      }
    } else if (h.tur === 'transfer') {
      if (fazla > 0n && lotunaKavustu(h)) fazla = 0n;
      else if (fazla > 0n) {
        if (islem === 'terminal') fazla = geriCevir(h);
        fazla = yerIzinli(islem, eski, yeni) ? eksiyiKapatti(h, fazla) : yerDegisti(h, islem, fazla);
      }
      else if (islem === 'terminal') kovayaKoy(ileri, cevirmeAdi(h, h.kaynak!, h.hedef!), { h, kalan: h.miktar });
    }
    if (fazla > 0n && asil === undefined && lotuylaYenilendi(h)) fazla = 0n;
    const sayimUcu = okunan.tur === 'sayim_fazla' ? h.hedef ?? h.kaynak : null;
    if (hatali(sayimUcu)) {
      const pay = payAdi(sayimUcu!.lotId!, h, sayimUcu!);
      sayilan.set(pay, (sayilan.get(pay) ?? 0n) + (asil === undefined ? h.miktar : -h.miktar));
    }
    const eksikUcu = okunan.tur === 'sayim_eksik' ? h.kaynak ?? h.hedef : null;
    if (eksikUcu !== null && !hatali(eksikUcu)) {
      const ad = eksilenAdi(h, eksikUcu);
      eksilen.set(ad, (eksilen.get(ad) ?? 0n) + (asil === undefined ? h.miktar : -h.miktar));
    }
    sonuclar.set(h.id, { hareket: h, islem, kalite: [kalite(eski), kalite(yeni)], yer: [yer(eski), yer(yeni)], ters, kuralla: !izinli && fazla === 0n, fazla });
  }
  return [...sonuclar.values()];
}
