import { sayfaliListe } from '#cekirdek/liste.ts';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import type { UretimGirisiCevabi, UretimGirisiKaydi, UretimGirisiKayitlariCevabi, UretimGirisiSorgusu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { URETIM_GIRISI_SUZGECLERI, type UretimGirisiSuzgeci } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import { istasyonAdlari, makineler } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { smartesFarklari, takiliSayimlar, telafiKayitlari, telafiNetleri } from '../../smartes/disari.ts';
import { donusHucresiKilitleri, uretimGirisiEmirleri, uretimGirisiKayitlari as adimKayitlari } from '../../uretim-emirleri/disari.ts';
import { adimDurumlari, bitirilmediMi, firmasizKayitNotu, kalan, sorunMu, suzgectenGecer, type DurumluEmir } from '../uretim-girisi-kurallar.ts';
import { fasonKarariBittiMi } from './fason-gkk.ts';

// 4770: Üretim akışı > Üretim girişi. Süzgeç ve sayılar bütün emirler üzerindendir, sayfa en son kesilir. Yalnız okur.
export async function uretimGirisiTablosu(db: Db, sorgu: UretimGirisiSorgusu): Promise<UretimGirisiCevabi> {
  const emirler = await uretimGirisiEmirleri(db);
  const takili = await takiliSayimlar(db, emirler.flatMap((e) => e.adimlar.map((a) => ({ isEmriId: a.isEmriId, emirKapali: e.kapanista }))));
  const fark = await smartesFarklari(db, emirler.filter((e) => e.smartes).map((e) => e.adimlar.filter((a) => a.smartes).map((a) => a.isEmriId)));
  const hepsi = emirler.map((emir): DurumluEmir =>
    ({ emir, durumlar: adimDurumlari(emir.adimlar.map((a) => ({ ...a, takili: takili.get(a.isEmriId) ?? null, smartesFarki: fark.get(a.isEmriId) ?? null })), emir.adet) }));
  const adimlar = hepsi.flatMap((x) => x.emir.adimlar);
  const istasyon = await istasyonAdlari(db, adimlar.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])));
  const firma = await firmaAdlari(db, adimlar.flatMap((a) => (a.fasonFirmaId === null ? [] : [a.fasonFirmaId])));
  const makine = new Map((await makineler(db, { pasiflerDahil: true })).map((m) => [m.id, m.ad]));
  const yer = (a: (typeof adimlar)[number]): string | null => (a.fason ? (a.fasonFirmaId === null ? null : firma.get(a.fasonFirmaId) ?? null)
    : a.istasyonId === null ? null : istasyon.get(a.istasyonId) ?? null);
  const makinesi = (a: (typeof adimlar)[number]): string | null => (a.makineId === null ? null : makine.get(a.makineId) ?? null);

  const aranan = aramaSade(sorgu.ara ?? '');
  const uyan = aranan === '' ? hepsi : hepsi.filter(({ emir }) =>
    aramaSade([emir.emirNo, emir.parcaNo, emir.parcaAd, ...emir.adimlar.flatMap((a) => [yer(a), makinesi(a)])].filter(Boolean).join(' ')).includes(aranan));
  const secilen = uyan.filter((x) => suzgectenGecer(sorgu.suzgec, x));
  const durumlar = uyan.flatMap((x) => x.durumlar);
  const liste = await sayfaliListe(sorgu, {
    say: () => Promise.resolve(secilen.length),
    satirlar: ({ sinir, atla }) => Promise.resolve(secilen.slice(atla, atla + sinir)),
  });
  const donus = await donusHucresiKilitleri(db, liste.satirlar.filter((x) => x.emir.adimlar.some((a) => a.fason)).map((x) => x.emir.id));
  // Kapanışını kalite kararı veren fason son karardan sonra açık kalmış olabilir (karar verilirken katılacak parça bekleniyordu).
  const kararBitti = new Set<number>();
  for (const { emir } of liste.satirlar) for (const a of emir.adimlar) {
    const d = donus.get(a.isEmriId);
    if (!a.fason || d === undefined || d.hurda === null || !bitirilmediMi(a, d, true)) continue;
    if (await fasonKarariBittiMi(db, { isEmriId: a.isEmriId, uretimEmriId: emir.id, opNo: a.opNo, donen: a.saglam ?? 0 })) kararBitti.add(a.isEmriId);
  }
  const telafi = await telafiNetleri(db, liste.satirlar.flatMap((x) => x.emir.adimlar.filter((a) => a.smartes).map((a) => a.isEmriId)));
  return {
    ...liste,
    satirlar: liste.satirlar.map(({ emir, durumlar: d }) => ({
      emirId: emir.id, emirNo: emir.emirNo, parca: emir.parcaAd || null, adet: emir.adet, smartes: emir.smartes, kapanista: emir.kapanista,
      biten: emir.adimlar.at(-1)?.saglam ?? null, sorunSayisi: d.filter(sorunMu).length,
      operasyonlar: emir.adimlar.map((a, i) => ({
        isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, yer: yer(a), makine: makinesi(a), fason: a.fason, smartes: a.smartes, durum: a.durum,
        gelen: a.gelen, giden: a.giden, saglam: a.saglam, hurda: a.hurda, ayrilan: a.ayrilan, kalan: kalan(a), kilit: a.kilit, donenKilidi: donus.get(a.isEmriId)?.saglam ?? null, hasarliKilidi: donus.get(a.isEmriId)?.hurda ?? null,
        katilacak: a.katilacak === null ? null : { adet: a.katilacak.adet, metin: a.katilacak.metin },
        bitirilmedi: bitirilmediMi(a, donus.get(a.isEmriId) ?? null, kararBitti.has(a.isEmriId)), acikTelafi: beklenenTelafi(telafi.get(a.isEmriId)?.beklenen), denetlenmedi: d[i]!.denetlenmedi, sorun: a.kilit === null || d[i]!.sorun === null ? d[i]!.sorun : { ...d[i]!.sorun, oneri: null },
      })),
    })),
    sayilar: Object.fromEntries(URETIM_GIRISI_SUZGECLERI.map((z) => [z, uyan.filter((x) => suzgectenGecer(z, x)).length])) as Record<UretimGirisiSuzgeci, number>,
    sorun: durumlar.filter(sorunMu).length,
    denetlenmeyen: durumlar.filter((d) => d.denetlenmedi !== null).length + uyan.filter((x) => x.durumlar.length === 0).length,
  };
}

const beklenenTelafi = (t: { saglam: number; hurda: number } | undefined): { saglam: number; hurda: number } | null => (t === undefined || (t.saglam === 0 && t.hurda === 0) ? null : t);

const SAYIM_TURU = { saglam: 'saglam', hurda: 'hurda', karar_bekliyor: 'karar-bekliyor', red: 'red', hatali: 'hatali' } as const;
export async function uretimGirisiKayitlari(db: Db, isEmriId: number): Promise<UretimGirisiKayitlariCevabi> {
  const k = await adimKayitlari(db, isEmriId);
  if (k === null) throw bulunamadi('Operasyon bulunamadı.');
  const telafiler = await telafiKayitlari(db, isEmriId);
  const kisi = await kisiAdlari(db, [...k.sayimlar, ...k.fason, ...telafiler].map((x) => x.kisiId));
  const ad = (id: number): string => kisi.get(id) ?? `#${String(id)}`;
  const firma = k.fasonFirmaId === null ? null : (await firmaAdlari(db, [k.fasonFirmaId])).get(k.fasonFirmaId) ?? null;
  const fason = k.fason.flatMap((h): UretimGirisiKaydi[] => {
    const ortak = { duzeltme: h.ters, kaynak: 'fason' as const, kisi: ad(h.kisiId), zaman: h.zaman, firmaNotu: h.firmasiz ? firmasizKayitNotu(firma) : null };
    const anahtar = `${h.kaynak}:${String(h.id)}`;
    if (h.yon === 'gidis') return [{ ...ortak, anahtar, tur: 'giden', adet: h.adet }];
    return [
      ...(h.adet !== 0 ? [{ ...ortak, anahtar, tur: 'donen' as const, adet: h.adet }] : []),
      ...((h.hurdaAdet ?? 0) !== 0 ? [{ ...ortak, anahtar: `${anahtar}:hurda`, tur: 'donen-hurda' as const, adet: h.hurdaAdet! }] : []),
    ];
  });
  return {
    emirNo: k.emirNo, opNo: k.opNo, ad: k.ad,
    kayitlar: [
      ...k.sayimlar.map((x): UretimGirisiKaydi => ({ anahtar: x.id, tur: SAYIM_TURU[x.tur], adet: x.adet, duzeltme: x.duzeltme, kaynak: x.kaynak, kisi: ad(x.kisiId), zaman: x.zaman, firmaNotu: null })),
      ...fason,
    ].sort((a, b) => Date.parse(b.zaman) - Date.parse(a.zaman)),
    telafiler: telafiler.map(({ kisiId, kapanan, ...t }) => ({ ...t, acik: t.adet - kapanan, kisi: ad(kisiId) })),
  };
}
