// 5442: talepte emir seçilince önerilen malzeme miktarı. Saf kural: emirlerin ihtiyacı ile açık alımlardan kalan eksiği bulur.
export interface EmirIhtiyaciGirdisi {
  emirId: number; hesaplandi: boolean;
  kalemler: readonly { malzemeNo: number; gereken: number; verilen: number; stoktan: number; alinacak: number }[];
}
// Açık alım: siparişe dönmemiş talep, siparişin gelmemiş kalanı ya da gelip girişte kalite kararı bekleyen mal.
export interface AcikAlim {
  tur: 'talep' | 'siparis' | 'kalite'; no: string; kartNo: number | null; istenenKartNo: number | null; birim: string; emirId: number | null; miktar: number;
  // Siparişte kalan malın beklendiği gün; talepte, gelmiş malda ve terminsiz siparişte null.
  termin: string | null;
}
export interface BaskaAlim { tur: AcikAlim['tur']; no: string; emirId: number; miktar: number; termin: string | null }
export interface OneriGirdisi {
  emirId: number;
  ihtiyaclar: readonly EmirIhtiyaciGirdisi[];
  alimlar: readonly AcikAlim[];
  birimler: ReadonlyMap<number, string | null>;
  // Partinin üst kayıtları (dağıtımdan önce ana işe bağlanmış alım için): emir -> üst kayıtları.
  ustKayitlar: ReadonlyMap<number, readonly number[]>;
  // Bitmemiş ve iptal edilmemiş emirler.
  acikEmirler: ReadonlySet<number>;
  ikameler: readonly { uretimEmriId: number; anaMalzemeNo: number; alternatifMalzemeNo: number }[];
}
export interface MalzemeOnerisi {
  malzemeNo: number; miktar: number; gereken: number; verilen: number; stoktan: number;
  acik: { tur: AcikAlim['tur']; no: string; miktar: number }[];
  // Öneriyi başka emirlere bağlı alım sınırladıysa kendi emrinin ihtiyacını aşan alımların toplamı; sınırlamadıysa 0.
  baskaEmir: number;
  // O alımlar tek tek (toplamı `baskaEmir`) ve öneriden gerçekten düşülen miktar: alımın bir kısmı kendi emrinin ihtiyacı olabilir.
  baskaAlimlar: BaskaAlim[];
  dusulen: number;
  anaIs: number;
  bagsiz: number;
  baskaBirim: { miktar: number; birim: string }[];
}
export interface OneriSonucu {
  hesaplandi: boolean;
  malzemeler: MalzemeOnerisi[];
  // Bu emre bağlı ama emrin ihtiyacında karşılığı olmayan kartlı alım: ikame kaydı yazılmamış alternatif olabilir.
  listeDisi: { kartNo: number; miktar: number; birim: string; no: string }[];
  kartsiz: number;
}

const yuvarla = (n: number): number => Math.round(n * 10_000) / 10_000;
const topla = (l: readonly { miktar: number }[]): number => l.reduce((t, x) => t + x.miktar, 0);

export function emirOnerisi(g: OneriGirdisi): OneriSonucu {
  const hesaplanan = new Map(g.ihtiyaclar.filter((x) => x.hesaplandi).map((x) => [x.emirId, x]));
  const kendi = hesaplanan.get(g.emirId);
  const ustler = new Set(g.ustKayitlar.get(g.emirId) ?? []);
  const hesaplananUstler = new Set([...hesaplanan.keys()].flatMap((id) => g.ustKayitlar.get(id) ?? []));
  const istekler = new Map([...hesaplanan].map(([id, x]) => [id, new Set(x.kalemler.map((k) => k.malzemeNo))]));
  const ikame = new Map(g.ikameler.map((x) => [`${String(x.uretimEmriId)}|${String(x.alternatifMalzemeNo)}`, x.anaMalzemeNo]));
  // Alternatif kartla yapılan alım, ikame kaydı varsa emirde istenen kartın yerine geçer.
  const kart = (a: AcikAlim): number | null => {
    if (a.kartNo === null || a.emirId === null || istekler.get(a.emirId)?.has(a.kartNo) === true) return a.kartNo;
    const ana = ikame.get(`${String(a.emirId)}|${String(a.kartNo)}`);
    return ana !== undefined && istekler.get(a.emirId)?.has(ana) === true ? ana : a.kartNo;
  };
  const alimlar = g.alimlar.filter((a) => a.miktar > 0).map((a) => ({ ...a, kart: kart(a) }));
  // İhtiyacı hesaba girmeyen açık emrin alımı ortak toplamdan düşülmez: o malın sahibi var ama ihtiyacı toplamda yok. İptal ya da bitmiş
  // emrin malı boşa çıkar, düşülür. Ana işin alımı, partilerinden biri hesaptaysa düşülür.
  const toplamaGirer = (emirId: number): boolean => hesaplanan.has(emirId) || !g.acikEmirler.has(emirId) || hesaplananUstler.has(emirId);

  const malzemeler = (kendi?.kalemler ?? []).map((k): MalzemeOnerisi => {
    const birim = g.birimler.get(k.malzemeNo) ?? null;
    const ilgili = alimlar.filter((a) => a.kart === k.malzemeNo);
    const ayni = ilgili.filter((a) => birim !== null && a.birim === birim);
    const bu = ayni.filter((a) => a.emirId === g.emirId);
    const bagli = ayni.filter((a) => a.emirId !== null && toplamaGirer(a.emirId));
    const toplamIhtiyac = [...hesaplanan.values()].reduce((t, x) => t + x.kalemler.filter((y) => y.malzemeNo === k.malzemeNo).reduce((s, y) => s + y.alinacak, 0), 0);
    const kendiKalani = k.alinacak - topla(bu);
    const toplamKalani = toplamIhtiyac - topla(bagli);
    const ana = topla(bagli.filter((a) => ustler.has(a.emirId!)));
    const miktar = Math.max(0, yuvarla(Math.min(kendiKalani, toplamKalani)));
    const dusulen = yuvarla(Math.max(0, kendiKalani) - miktar);
    const eksigi = (id: number): number => (hesaplanan.get(id)?.kalemler ?? []).reduce((t, y) => (y.malzemeNo === k.malzemeNo ? t + y.alinacak : t), 0);
    const alimi = (id: number): number => topla(bagli.filter((a) => a.emirId === id));
    // Ana işe bağlı alımın ihtiyacı partilerindedir.
    const ihtiyaci = (id: number): number => eksigi(id)
      + [...hesaplanan.keys()].reduce((t, p) => (g.ustKayitlar.get(p)?.includes(id) === true ? t + Math.max(0, eksigi(p) - alimi(p)) : t), 0);
    const listele = (sec: (emirId: number) => boolean): BaskaAlim[] => {
      const m = new Map<string, BaskaAlim>();
      for (const a of bagli) {
        const emirId = a.emirId!;
        if (emirId === g.emirId || ustler.has(emirId) || !sec(emirId)) continue;
        const anahtar = `${a.tur}|${a.no}|${String(emirId)}|${a.termin ?? ''}`;
        m.set(anahtar, { tur: a.tur, no: a.no, emirId, termin: a.termin, miktar: yuvarla((m.get(anahtar)?.miktar ?? 0) + a.miktar) });
      }
      return [...m.values()];
    };
    const fazlalar = dusulen > 0 ? listele((id) => yuvarla(alimi(id)) > yuvarla(ihtiyaci(id))) : [];
    // İç içe işlerde aynı partinin eksiği iki üst işe birden sayılır ve fazla gizlenebilir; düşülen miktar açıklanamıyorsa bütün alımlar yazılır.
    const baskaAlimlar = dusulen > yuvarla(topla(fazlalar) + ana) ? listele(() => true) : fazlalar;
    const acik = new Map<string, MalzemeOnerisi['acik'][number]>();
    for (const a of bu) {
      const onceki = acik.get(`${a.tur}|${a.no}`);
      acik.set(`${a.tur}|${a.no}`, { tur: a.tur, no: a.no, miktar: yuvarla((onceki?.miktar ?? 0) + a.miktar) });
    }
    const baska = new Map<string, number>();
    for (const a of ilgili) if (!ayni.includes(a) && (a.emirId === null || a.emirId === g.emirId)) baska.set(a.birim, (baska.get(a.birim) ?? 0) + a.miktar);
    return {
      malzemeNo: k.malzemeNo, miktar,
      gereken: yuvarla(k.gereken), verilen: yuvarla(k.verilen), stoktan: yuvarla(k.stoktan), acik: [...acik.values()],
      baskaEmir: yuvarla(topla(baskaAlimlar)), baskaAlimlar, dusulen,
      anaIs: yuvarla(ana), bagsiz: yuvarla(topla(ayni.filter((a) => a.emirId === null))),
      baskaBirim: [...baska].map(([b, miktar]) => ({ birim: b, miktar: yuvarla(miktar) })),
    };
  });

  const buEmrin = alimlar.filter((a) => a.emirId === g.emirId);
  const istenen = istekler.get(g.emirId);
  return {
    hesaplandi: kendi !== undefined,
    malzemeler,
    listeDisi: istenen === undefined ? [] : buEmrin.flatMap((a) => (a.kart === null || istenen.has(a.kart) ? [] : [{ kartNo: a.kart, miktar: yuvarla(a.miktar), birim: a.birim, no: a.no }])),
    kartsiz: buEmrin.filter((a) => a.kart === null).length,
  };
}

// Alımın bağlı olduğu emrin hâli. İptal yazılan emrin ihtiyacı birleştiği ya da geri alındığı emirde sürüyorsa emir iptal sayılmaz (4898).
export const alimEmriHali = (durum: string | undefined, ihtiyaciBitti: boolean): 'acik' | 'bitti' | 'iptal' | 'suruyor' =>
  (durum === 'bitti' ? 'bitti' : durum !== 'iptal' ? 'acik' : ihtiyaciBitti ? 'iptal' : 'suruyor');

// Mal kabul satırında kalite kararı bekleyen miktar, satırın yazıldığı siparişlere paylarıyla dağılır.
export function bekleyenPaylari<T extends { malKabulSatirId: number; net: string }>(satirlar: readonly T[], bekleyen: ReadonlyMap<number, number>): (T & { miktar: number })[] {
  const toplam = new Map<number, number>();
  for (const x of satirlar) toplam.set(x.malKabulSatirId, (toplam.get(x.malKabulSatirId) ?? 0) + Number(x.net));
  return satirlar.map((x) => {
    const hepsi = toplam.get(x.malKabulSatirId) ?? 0;
    return { ...x, miktar: hepsi > 0 ? yuvarla(Math.min(1, (bekleyen.get(x.malKabulSatirId) ?? 0) / hepsi) * Number(x.net)) : 0 };
  });
}

// Emrin açık adımlarının hepsi canlı plandaysa ilk başlangıç; biri bile yoksa gün bilinmez.
export function planinIlkGunu(acikAdimlar: readonly number[], yerlesimler: readonly { isEmriId: number; baslangic: string }[], gun: (an: string) => string): string | null {
  const baslangic = new Map(yerlesimler.map((y) => [y.isEmriId, y.baslangic]));
  const l = acikAdimlar.map((id) => baslangic.get(id));
  return l.length === 0 || l.some((x) => x === undefined) ? null : gun((l as string[]).sort()[0]!);
}
