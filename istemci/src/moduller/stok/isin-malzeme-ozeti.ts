import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { IsMalzemeleriCevabi, IstasyonSepetiSatiri, IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { acikIstek, isMalzemeDurumu, isMalzemeleriAnahtari, isteMiktari, malzemeYetiyor, useIsMalzemeleri, useTeslimKutusu } from './is-malzeme-durumu.ts';
import { cekilecekler } from './isim-kurallar.ts';
import { buradaUretilen, sepetAdetleri, teslimEdilir, useIstasyonSepetleri } from './IstasyonSepetleri.tsx';
import { teslimeUygun } from './sepet-kalitesi.ts';

// Satır sayısı ve adedi; adede çevrilemeyen satır varken adet null'dır, sıfır yazılmaz.
export interface MalzemePayi { satir: number; adet: number | null }
// Bir işin bu istasyondaki malzemesi, terminalin iş akışı için: ne geldi, ne eksik, burada üretilen nerede bekliyor. Hepsi mevcut okumalardan.
export interface IsinMalzemeOzeti {
  // Ekrandaki adımın buradaki stoklanan girdi sayısı; 0 ise adımın malzemesi yoktur.
  girdi: number;
  // Bu işe yolda olan teslimler ile önceki istasyonda bekleyip bu adımın alacağı parçalar.
  gelen: MalzemePayi;
  // Eldekinin kaç adede yettiği ve kalan işe göre eksiği; hesaplanamıyorsa null.
  elde: number | null;
  eksik: number | null;
  // Eksiğin istenmemiş payı yoksa nerede olduğu; istenecek bir şey varsa null.
  bekleyen: 'istendi' | 'yolda' | null;
  // Eldekini aynı istasyondaki hangi adım üretti; başka yerden geldiyse ya da bilinmiyorsa null.
  elden: number | null;
  hazir: MalzemePayi;
  fason: MalzemePayi;
  burada: MalzemePayi;
  // 5440: deponun kendi istasyonunda bitti; teslim istenmez.
  depoda: MalzemePayi;
  belirsiz: MalzemePayi;
  kalite: MalzemePayi;
  edilen: number | null;
}
export type IsinMalzemesi = { hal: 'yetki-yok' | 'okunuyor' | 'okunamadi' } | { hal: 'okundu'; ozet: IsinMalzemeOzeti; liste: ListeOkumasi };
// İş malzeme listesinde yoksa liste bu iş için okundu mu; listedeki iş hep okunmuştur.
export type ListeOkumasi = 'okundu' | 'okunuyor' | 'okunamadi';

export function isinMalzemeOzeti(c: IsMalzemeleriCevabi, d: IstasyonSepetleriCevabi, istasyonId: number, uretimEmriId: number, opNo: number | null, urunKodu: string | null): IsinMalzemeOzeti {
  const adetler = sepetAdetleri(d, c.isler, uretimEmriId, urunKodu);
  const cikanlar = d.cikan.filter((x) => buradaUretilen(x) && Number(x.miktar) > 0);
  // İşin bu istasyonda başka adımı da olabilir: onun parçası bu adımın teslim edilecek parçası değildir.
  const uretilen = cikanlar.filter((x) => opNo === null || x.uretenOpNo === undefined || x.uretenOpNo === opNo);
  const onceki = cikanlar.find((x) => opNo !== null && x.sonrakiYok === 'ayni-istasyon' && x.sonrakiAdim?.opNo === opNo && x.uretenOpNo !== undefined && x.uretenOpNo !== opNo);
  const pay = (sec: (x: IstasyonSepetiSatiri) => boolean): MalzemePayi => {
    const cikan = uretilen.filter(sec);
    if (cikan.length === 0) return { satir: 0, adet: 0 };
    // Tek satır bile çevrilemiyorsa toplam eksik kalır; o zaman adet hiç yazılmaz.
    const tek = cikan.map((x) => sepetAdetleri({ ...d, cikan: [x] }, c.isler, uretimEmriId, urunKodu).cikanAdet);
    return { satir: cikan.length, adet: tek.some((n) => n <= 0) ? null : sepetAdetleri({ ...d, cikan }, c.isler, uretimEmriId, urunKodu).cikanAdet };
  };
  // Ayrı malzemelerin adedi toplanmaz: 30 gövde ile 30 kapak 60 parçalık malzeme değildir.
  const gelen = { yolda: d.gelen.yolda, bekleyen: cekilecekler(c.isler, uretimEmriId, opNo, d.gelen.bekleyen) };
  const gelenler = [...gelen.bekleyen, ...gelen.yolda];
  const tekMalzeme = new Set(gelenler.map((x) => x.malzemeId)).size <= 1;
  // Yoldaki teslim malzemenin kodunu taşımaz; tek başına bakılırken kod buradaki satırlardan bilinir.
  const bilinen = { ...d, edilen: [...d.edilen, ...d.gelen.bekleyen, ...d.cikan] };
  const gelenAdedi = (g: IstasyonSepetleriCevabi['gelen']) => sepetAdetleri({ ...bilinen, gelen: g }, c.isler, uretimEmriId, urunKodu).gelenAdet;
  const gelenAdetler = [...gelen.bekleyen.map((x) => gelenAdedi({ bekleyen: [x], yolda: [] })), ...gelen.yolda.map((x) => gelenAdedi({ bekleyen: [], yolda: [x] }))];
  const nedeni = (neden: IstasyonSepetiSatiri['sonrakiYok']) => (x: IstasyonSepetiSatiri) => teslimeUygun(x) && !teslimEdilir(x) && x.sonraki === null && x.sonrakiYok === neden;
  const durum = isMalzemeDurumu(c, [], istasyonId, uretimEmriId, opNo), y = durum.yetme;
  const eksikler = c.isler.filter((x) => x.uretimEmriId === uretimEmriId && (opNo === null || x.opNo === opNo)).flatMap((x) => x.malzemeler).filter((m) => !malzemeYetiyor(m));
  const istendi = eksikler.some((m) => m.istek !== null && acikIstek(m.istek.durum) && Number(isteMiktari(m)) > 0);
  return {
    girdi: durum.girdi,
    gelen: { satir: gelenler.length, adet: tekMalzeme && gelenAdetler.every((n) => n !== null) ? gelenAdedi(gelen) : null },
    elde: y?.adetlik ?? null, eksik: y === null ? null : Math.max(0, y.kalanAdet - y.adetlik),
    elden: onceki?.uretenOpNo ?? null,
    bekleyen: durum.eksik > 0 || durum.istendi === 0 ? null : istendi ? 'istendi' : 'yolda',
    hazir: pay(teslimEdilir), kalite: pay((x) => !teslimeUygun(x)), fason: pay(nedeni('fason')), burada: pay(nedeni('ayni-istasyon')), depoda: pay((x) => teslimeUygun(x) && x.depoda !== undefined),
    // Hiçbir nedene girmeyen satır da burada sayılır: üretilen parça "yok" diye yazılmaz.
    belirsiz: pay((x) => teslimeUygun(x) && !teslimEdilir(x) && x.depoda === undefined && !nedeni('fason')(x) && !nedeni('ayni-istasyon')(x)),
    edilen: adetler.edilenAdet,
  };
}

// Malzeme listesi istasyon başınadır ve dakikada bir yenilenir: ekrana yeni gelen iş, o gelmeden başlamış okumada yoktur. Böyle iş için liste
// bir kez yeniden okunur; süren okuma bırakılır, çünkü iş gelmeden başlamıştır ve geç dönse de eski listeyi getirir.
function useListeOkumasi(istasyonId: number | null, is: string | null, listede: boolean, liste: ReturnType<typeof useIsMalzemeleri>): ListeOkumasi {
  const istemci = useQueryClient();
  const okumaSayisi = () => istemci.getQueryState(isMalzemeleriAnahtari(istasyonId ?? 0))?.dataUpdateCount ?? 0;
  // İş başına, iş ekrana geldiğinde bitmiş olan okuma sayısı.
  const [gelis, gelisYaz] = useState<ReadonlyMap<string, number>>(() => new Map());
  const { isError, isFetching, refetch } = liste;
  const bakilacak = is !== null && liste.data !== undefined && !gelis.has(is);
  useEffect(() => {
    if (!bakilacak) return;
    const n = istemci.getQueryState(isMalzemeleriAnahtari(istasyonId ?? 0))?.dataUpdateCount ?? 0;
    // Listede görülmüş iş listeden çıkınca yeniden okunmaz: çıktığını söyleyen okuma iş geldikten sonradır.
    gelisYaz((m) => new Map(m).set(is, listede ? n - 1 : n));
    if (!listede) void refetch();
  }, [bakilacak, is, istasyonId, istemci, listede, refetch]);
  if (listede) return 'okundu';
  const n = is === null ? undefined : gelis.get(is);
  if (n !== undefined && okumaSayisi() > n) return 'okundu';
  return isError && !isFetching ? 'okunamadi' : 'okunuyor';
}

// Üç okumadan biri düştüyse bütünü "okunamadı"dır: yarım bilgiyle "eksik yok" ya da "parça yok" denmez. Son okunan varsa bağlantı kopunca o kalır.
export function useIsinMalzemesi(istasyonKodu: string | null, uretimEmriId: number | null, opNo: number | null, urunKodu: string | null): IsinMalzemesi {
  const { kutu, yetkili } = useTeslimKutusu(istasyonKodu !== null && uretimEmriId !== null);
  const istasyonId = kutu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const isler = useIsMalzemeleri(istasyonId, uretimEmriId), sepet = useIstasyonSepetleri(istasyonId, uretimEmriId);
  const buIs = istasyonId === null || uretimEmriId === null ? null : `${String(istasyonId)}-${String(uretimEmriId)}-${String(opNo)}`;
  const okuma = useListeOkumasi(istasyonId, buIs, isler.data?.isler.some((x) => x.uretimEmriId === uretimEmriId && (opNo === null || x.opNo === opNo)) ?? false, isler);
  if (!yetkili || (kutu.data && istasyonId === null)) return { hal: 'yetki-yok' };
  if (uretimEmriId !== null && istasyonId !== null && isler.data && sepet.data) return { hal: 'okundu', ozet: isinMalzemeOzeti(isler.data, sepet.data, istasyonId, uretimEmriId, opNo, urunKodu), liste: okuma };
  return { hal: kutu.isError || isler.isError || sepet.isError ? 'okunamadi' : 'okunuyor' };
}
