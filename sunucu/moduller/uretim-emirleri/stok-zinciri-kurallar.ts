// Stok zinciri: parçanın bir emirde geçtiği ve geçeceği adımlar, öncül bağlarıyla. Bölünen işe (parti, kol) yalnız kalan adımlar kopyalanır;
// kopya adımın üst emirde kalmış öncülü yazılmaz ("kola gelmeyen öncül düşer"). Sıra, başlama ve plan kuralları kopyanın kendi listesiyle
// yürür; stok ise parçanın üst emirde aldığı hâli bilmek zorundadır, yoksa birleşme adımı üst emirde yapılmış dalın parçasını düşmez. Zincir
// okunurken tamamlanır, veriye yazılmaz: açık duran işler de düzelir.

export interface ZincirAdimSatiri {
  kokEmirId: number; emirId: number; derinlik: number; bolunmeSira: number | null; birlesmeOpNo: number | null; kardes: boolean;
  id: number; sira: number; opNo: number; operasyonTipiId: number; dal: string | null; adetCarpani: number | null;
  kontrolDisi: boolean; hatali: boolean; kabul: boolean; onculler: number[] | null; girdiler: { malzemeNo: number; miktar: string }[];
  hataliAdimId: number | null; asilId?: number | null;
}
// hataliAdimId: kol açılmadan ayrılmış hatalı parçanın kalite adımında ve tekrar adımında, parçanın hatalı bulunduğu adım.
// asilId: rework ya da tekrar adımından bölünen partide (5103), adımın kopyası olduğu üst emir adımı; kendisi asılsa null.
// miras: adım bu emirde değil, kimliği verilen üst emirde yapılmıştır. tekrari: dal başında kalan hatalı adımın yerine geçen tekrar adımı;
// sonraki adımlar ona bağlıdır.
export interface StokZinciriAdimi {
  opNo: number; dal: string | null; adetCarpani: number | null; onculOpNolari: number[] | null; girdiler: { malzemeNo: number; miktar: string }[]; miras?: number; tekrari?: number;
}
type Dugum = Pick<ZincirAdimSatiri, 'id' | 'emirId' | 'sira' | 'opNo' | 'operasyonTipiId' | 'dal' | 'adetCarpani' | 'kontrolDisi' | 'hatali' | 'kabul' | 'girdiler' | 'hataliAdimId' | 'asilId'> & { onculler: readonly number[] | null; miras: boolean };

const sirali = <T extends { sira: number }>(l: readonly T[]): T[] => [...l].sort((a, b) => a.sira - b.sira);

// Bölünen adımdan öncül zinciriyle ulaşılanlar: bölünen işin yapacağı adımlar. Ötekiler paralel daldır, üst emirde yapılır.
// Üstün hatalı parçasının kalite adımı öncülsüz yazılır, hatalı bulunduğu adıma bağlıdır; bölünen işin parçası o adımlardan geçmez.
function ulasilanlar(kendi: readonly Dugum[], bolunmeSira: number): Set<number> {
  const s = new Set(kendi.filter((x) => x.sira === bolunmeSira).map((x) => x.id));
  for (const x of sirali(kendi)) if (x.onculler?.some((o) => s.has(o)) === true || (x.hataliAdimId !== null && s.has(x.hataliAdimId))) s.add(x.id);
  return s;
}

// Üst emrin zinciri bölünen işin gözüyle: kopyalanan adımın yerine kopyası geçer, bölünmeden önce ya da paralel dalda yapılan adımlar kalır.
// Kopya, op numarası ve operasyon tipi aynı olan adımdır (bölmeden sonra rotası değişen adım yanlış adıma bağlanmaz); hatalı parçanın kalite
// ve rework adımı, aslı bilinmiyorsa kimsenin kopyası değildir. Bölmeden sonra yalnız bölünen işten kaldırılmış adım zincire girmez; kabul edilen hatalı
// parçanın adımı girer (parça onu geçmiştir).
function devral(ust: readonly Dugum[], alt: readonly Dugum[], g: { bolunmeSira: number; birlesmeOpNo: number | null; kardes: boolean }): Dugum[] {
  const ustun = ust.filter((x) => !x.miras);
  const kopya = new Map<number, Dugum>();
  for (const a of alt) {
    const k = a.asilId != null ? ustun.find((x) => x.id === a.asilId || x.asilId === a.asilId) : a.hatali ? undefined : ustun.find((x) => !x.hatali && x.sira >= g.bolunmeSira && x.opNo === a.opNo && x.operasyonTipiId === a.operasyonTipiId);
    if (k !== undefined) kopya.set(k.id, a);
  }
  const birlesmeSira = g.birlesmeOpNo === null ? null : ustun.find((x) => x.opNo === g.birlesmeOpNo)?.sira ?? null;
  const kolunIsi = ulasilanlar(ustun, g.bolunmeSira);
  const ilkKopyaSira = Math.min(...ustun.filter((x) => kopya.has(x.id)).map((x) => x.sira));
  const kalir = (x: Dugum): boolean => x.miras || x.sira < g.bolunmeSira
    || ((birlesmeSira === null || x.sira < birlesmeSira) && (!kolunIsi.has(x.id) || x.kabul || (g.kardes && x.sira < ilkKopyaSira)));
  const kalanlar = new Set(ust.filter((x) => !kopya.has(x.id) && kalir(x)).map((x) => x.id));
  const altSirali = sirali(alt);
  const sonuc: Dugum[] = [];
  const koy = (sinir: number) => { while (altSirali[0] !== undefined && altSirali[0].sira <= sinir) sonuc.push(altSirali.shift()!); };
  for (const x of ust) {
    const k = kopya.get(x.id);
    if (k !== undefined) koy(k.sira);
    else if (kalanlar.has(x.id)) sonuc.push({ ...x, miras: true });
  }
  koy(Infinity);
  const kaynaklar = new Map(ust.flatMap((x) => { const k = kopya.get(x.id); return k === undefined ? [] : [[k.id, x] as const]; }));
  return sonuc.map((x) => {
    const kaynak = kaynaklar.get(x.id);
    // Kopyası bu işte olan öncülün bağı kopyadadır; yerine geçtiği hatalı adım da eklenirse aynı parça iki öncülden sayılır (5601).
    const eksik = (kaynak?.onculler ?? []).filter((o) => !kopya.has(o)).map((o) => kalanlar.has(o) ? o : ustun.find((u) => u.id === o)?.hataliAdimId ?? o).filter((o) => kalanlar.has(o));
    return x.onculler === null || eksik.length === 0 ? x : { ...x, onculler: [...x.onculler, ...eksik] };
  });
}

// Dış kontrol (parça üretmez, 4368) ile hatalı parçanın kalite ve rework adımı (4641) öncül listesinde kendi öncülleriyle değiştirilir: parça
// onlardan önceki hâlinde sürer. Kol açılmadan ayrılan parçanın kalite adımı bağımsızdır (öncülü yazılmaz): parça hatalı adımdan gelir.
// Tekrar adımı hatalı adımın yerine geçer: parça o adımdan geçmiş sayılmaz, onun öncüllerinden gelir.
function gorunenOnculler(zincir: readonly Dugum[], x: Dugum): Dugum[] | null {
  if (x.onculler === null) return null;
  const yer = new Map(zincir.map((a, i) => [a.id, i]));
  const bulunan = new Set<number>();
  const gorulen = new Set<number>();
  const kuyruk = [x];
  const atlanan = new Set<number>();
  for (const a of kuyruk) {
    const tekrar = !a.hatali && a.hataliAdimId !== null && (a === x || atlanan.has(a.id));
    if (tekrar) atlanan.add(a.hataliAdimId!);
    const kaliteden = a !== x && a.hatali && a.hataliAdimId !== null ? [a.hataliAdimId] : [];
    for (const o of [...(a.onculler ?? []), ...kaliteden]) {
      const i = yer.get(o);
      if (i === undefined || i >= yer.get(a.id)! || gorulen.has(o)) continue;
      gorulen.add(o);
      const p = zincir[i]!;
      if (p.kontrolDisi || p.hatali || atlanan.has(o)) kuyruk.push(p); else bulunan.add(i);
    }
  }
  return [...bulunan].sort((a, b) => a - b).map((i) => zincir[i]!);
}

function zinciriTamamla(satirlar: readonly ZincirAdimSatiri[]): Dugum[] {
  const katlar = new Map<number, ZincirAdimSatiri[]>();
  for (const s of satirlar) katlar.set(s.derinlik, [...(katlar.get(s.derinlik) ?? []), s]);
  const dugumler = (kat: number): Dugum[] => sirali(katlar.get(kat) ?? []).map((s) => ({ ...s, miras: false }));
  const enUst = Math.max(0, ...katlar.keys());
  let zincir = dugumler(enUst);
  for (let kat = enUst - 1; kat >= 0; kat -= 1) {
    const { bolunmeSira, birlesmeOpNo, kardes } = katlar.get(kat + 1)![0]!;
    zincir = devral(zincir, dugumler(kat), { bolunmeSira: bolunmeSira ?? 0, birlesmeOpNo, kardes });
  }
  return zincir;
}

// Adıma parçasını üst emirden veren öncüller. Parçanın yeri, ayrılanı ve sahibi o emirden aranır.
export function mirasOnculleri(satirlar: readonly ZincirAdimSatiri[], isEmriId: number): { isEmriId: number; uretimEmriId: number }[] {
  const zincir = zinciriTamamla(satirlar);
  const adim = zincir.find((x) => x.id === isEmriId);
  // Bölünen işin kendi kalite adımı parçayı taşımaz: ardındaki adımın parçası o adımdan önceki üst emir adımındadır (5103).
  const onculler = new Set(adim === undefined ? [] : [...adim.onculler ?? [], ...(gorunenOnculler(zincir, adim) ?? []).map((o) => o.id)]);
  return zincir.filter((x) => x.miras && onculler.has(x.id)).map((x) => ({ isEmriId: x.id, uretimEmriId: x.emirId }));
}

// satirlar: tek emrin ve (bölünmüşse) üst emirlerinin adımları. bakilan: zinciri isteyen adım; op numarası üst emirdeki bir adımla çakışan
// kalite adımında kendisi kalır, öteki okumada parçanın geçtiği adım.
export function stokZinciri(satirlar: readonly ZincirAdimSatiri[], bakilan?: number): StokZinciriAdimi[] {
  const zincir = zinciriTamamla(satirlar);
  const secilen = zincir.filter((x) => !zincir.some((y) => y !== x && y.opNo === x.opNo
    && (y.id === bakilan || (x.id !== bakilan && x.hatali && !y.hatali) || (x.id !== bakilan && x.miras && !y.miras && !y.hatali))));
  // Tekrar adımı, yerine geçtiği hatalı adımın öncülünü devralır; ikisi birden listede kalırsa parçayı ilki taşır görünür. Dal başındaki hatalı
  // adım kendi girdisini taşır, kalır.
  const yerineGecilen = new Map(secilen.filter((x) => !x.hatali && x.hataliAdimId !== null).map((x) => [x.hataliAdimId, x.opNo]));
  return secilen.filter((x) => x.id === bakilan || !yerineGecilen.has(x.id) || (gorunenOnculler(zincir, x)?.length ?? 0) === 0).map((x) => ({
    opNo: x.opNo, dal: x.dal, adetCarpani: x.adetCarpani, onculOpNolari: gorunenOnculler(zincir, x)?.map((o) => o.opNo) ?? null, girdiler: x.girdiler, ...(x.miras ? { miras: x.emirId } : {}),
    ...(yerineGecilen.has(x.id) ? { tekrari: yerineGecilen.get(x.id)! } : {}),
  }));
}
