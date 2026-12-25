import type { IsMalzemeleriCevabi, IstasyonSepetiSatiri, IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { acikIstek, isMalzemeDurumu, isteMiktari, malzemeYetiyor, useIsMalzemeleri, useTeslimKutusu } from './is-malzeme-durumu.ts';
import { buradaUretilen, sepetAdetleri, teslimEdilir, useIstasyonSepetleri } from './IstasyonSepetleri.tsx';
import { teslimeUygun } from './sepet-kalitesi.ts';

// Satır sayısı ve adedi; adede çevrilemeyen satır varken adet null'dır, sıfır yazılmaz.
export interface MalzemePayi { satir: number; adet: number | null }
// Bir işin bu istasyondaki malzemesi, terminalin iş akışı için: ne geldi, ne eksik, burada üretilen nerede bekliyor. Hepsi mevcut okumalardan.
export interface IsinMalzemeOzeti {
  // Ekrandaki adımın buradaki stoklanan girdi sayısı; 0 ise adımın malzemesi yoktur.
  girdi: number;
  gelen: MalzemePayi;
  // Eldekinin kaç adede yettiği ve kalan işe göre eksiği; hesaplanamıyorsa null.
  elde: number | null;
  eksik: number | null;
  // Eksiğin istenmemiş payı yoksa nerede olduğu; istenecek bir şey varsa null.
  bekleyen: 'istendi' | 'yolda' | null;
  hazir: MalzemePayi;
  fason: MalzemePayi;
  burada: MalzemePayi;
  belirsiz: MalzemePayi;
  kalite: MalzemePayi;
  edilen: number | null;
}
export type IsinMalzemesi = { hal: 'yetki-yok' | 'okunuyor' | 'okunamadi' } | { hal: 'okundu'; ozet: IsinMalzemeOzeti };

export function isinMalzemeOzeti(c: IsMalzemeleriCevabi, d: IstasyonSepetleriCevabi, istasyonId: number, uretimEmriId: number, opNo: number | null, urunKodu: string | null): IsinMalzemeOzeti {
  const adetler = sepetAdetleri(d, c.isler, uretimEmriId, urunKodu);
  const uretilen = d.cikan.filter((x) => buradaUretilen(x) && Number(x.miktar) > 0);
  const pay = (sec: (x: IstasyonSepetiSatiri) => boolean): MalzemePayi => {
    const cikan = uretilen.filter(sec);
    if (cikan.length === 0) return { satir: 0, adet: 0 };
    // Tek satır bile çevrilemiyorsa toplam eksik kalır; o zaman adet hiç yazılmaz.
    const tek = cikan.map((x) => sepetAdetleri({ ...d, cikan: [x] }, c.isler, uretimEmriId, urunKodu).cikanAdet);
    return { satir: cikan.length, adet: tek.some((n) => n <= 0) ? null : sepetAdetleri({ ...d, cikan }, c.isler, uretimEmriId, urunKodu).cikanAdet };
  };
  // Ayrı malzemelerin adedi toplanmaz: 30 gövde ile 30 kapak 60 parçalık malzeme değildir.
  const gelenler = [...d.gelen.bekleyen, ...d.gelen.yolda];
  const tekMalzeme = new Set(gelenler.map((x) => x.malzemeId)).size <= 1;
  // Yoldaki teslim malzemenin kodunu taşımaz; tek başına bakılırken kod buradaki satırlardan bilinir.
  const bilinen = { ...d, edilen: [...d.edilen, ...d.gelen.bekleyen, ...d.cikan] };
  const tekGelen = (gelen: IstasyonSepetleriCevabi['gelen']) => sepetAdetleri({ ...bilinen, gelen }, c.isler, uretimEmriId, urunKodu).gelenAdet;
  const gelenAdetler = [...d.gelen.bekleyen.map((x) => tekGelen({ bekleyen: [x], yolda: [] })), ...d.gelen.yolda.map((x) => tekGelen({ bekleyen: [], yolda: [x] }))];
  const nedeni = (neden: IstasyonSepetiSatiri['sonrakiYok']) => (x: IstasyonSepetiSatiri) => teslimeUygun(x) && !teslimEdilir(x) && x.sonraki === null && x.sonrakiYok === neden;
  const durum = isMalzemeDurumu(c, [], istasyonId, uretimEmriId, opNo), y = durum.yetme;
  const eksikler = c.isler.filter((x) => x.uretimEmriId === uretimEmriId && (opNo === null || x.opNo === opNo)).flatMap((x) => x.malzemeler).filter((m) => !malzemeYetiyor(m));
  const istendi = eksikler.some((m) => m.istek !== null && acikIstek(m.istek.durum) && Number(isteMiktari(m)) > 0);
  return {
    girdi: durum.girdi,
    gelen: { satir: gelenler.length, adet: tekMalzeme && gelenAdetler.every((n) => n !== null) ? adetler.gelenAdet : null },
    elde: y?.adetlik ?? null, eksik: y === null ? null : Math.max(0, y.kalanAdet - y.adetlik),
    bekleyen: durum.eksik > 0 || durum.istendi === 0 ? null : istendi ? 'istendi' : 'yolda',
    hazir: pay(teslimEdilir), kalite: pay((x) => !teslimeUygun(x)), fason: pay(nedeni('fason')), burada: pay(nedeni('ayni-istasyon')),
    // Hiçbir nedene girmeyen satır da burada sayılır: üretilen parça "yok" diye yazılmaz.
    belirsiz: pay((x) => teslimeUygun(x) && !teslimEdilir(x) && !nedeni('fason')(x) && !nedeni('ayni-istasyon')(x)),
    edilen: adetler.edilenAdet,
  };
}

// Üç okumadan biri düştüyse bütünü "okunamadı"dır: yarım bilgiyle "eksik yok" ya da "parça yok" denmez. Son okunan varsa bağlantı kopunca o kalır.
export function useIsinMalzemesi(istasyonKodu: string | null, uretimEmriId: number | null, opNo: number | null, urunKodu: string | null): IsinMalzemesi {
  const { kutu, yetkili } = useTeslimKutusu(istasyonKodu !== null && uretimEmriId !== null);
  const istasyonId = kutu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const isler = useIsMalzemeleri(istasyonId, uretimEmriId), sepet = useIstasyonSepetleri(istasyonId, uretimEmriId);
  if (!yetkili || (kutu.data && istasyonId === null)) return { hal: 'yetki-yok' };
  if (uretimEmriId !== null && istasyonId !== null && isler.data && sepet.data) return { hal: 'okundu', ozet: isinMalzemeOzeti(isler.data, sepet.data, istasyonId, uretimEmriId, opNo, urunKodu) };
  return { hal: kutu.isError || isler.isError || sepet.isError ? 'okunamadi' : 'okunuyor' };
}
