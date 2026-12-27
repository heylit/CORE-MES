import { vtHataIzi, type Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { MakineBolumu, PanoIsi, SahaBolumu } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { cevrimSuresiSn } from '#paylasilan/uretim-hedefi.ts';
import { istasyonKisiAtamalari, makineDurumlari, sinyalliMakineler } from '../istasyonlar/disari.ts';
import { kisiAdlari, kisiGorevleri } from '../kisiler/disari.ts';
import { projeKodAdlari } from '../projeler/disari.ts';
import {
  emirlerinProjeleri, islerinKatilimlari, islerinSonKullanimlari, makinelerdekiIsler, makinelerinSonKullanimi, sonGecerliSayimlar, type HedefAdimi, type TakipAdimOkumasi,
} from '../uretim-emirleri/disari.ts';
import { andakiVardiyalar, takvimAnahtari, type IstasyonDurusu, type MakineDurusu } from '../vardiya/disari.ts';
import * as sorgular from './sorgular.ts';
import { terminaliSusanIstasyonlar } from './terminal-haberi.ts';
import { bakimBolumuKur, durusAraligi, makineDurumu, makineninKapanisi, siradakiPlanliDurus, type DurumSonucu, type PanoYerleri } from './uretim-panosu-kurallar.ts';
import { isinKisileri, kisiSatirlari, makinedekiKisiler, sayimsizBeri, type IsinKisileri, type KisiGirdisi } from './uretim-panosu-saha-kurallar.ts';

type Is = Omit<PanoIsi, 'dikkat'>;
export interface SahaGirdisi {
  simdi: number; tarih: string; yerler: PanoYerleri;
  // Kapsamdaki makineler, istasyonlar ve açık işler. makinesiz: aktif makinesi olmayan istasyonların kimlikleri.
  makineler: readonly { id: number; kod: string; istasyonId: number }[]; istasyonlar: ReadonlyMap<number, { id: number; kod: string }>; makinesiz: readonly number[]; isler: readonly Is[];
  adimById: ReadonlyMap<number, TakipAdimOkumasi>; kunye: ReadonlyMap<number, HedefAdimi>;
  duruslar: { makineler: readonly MakineDurusu[]; istasyonlar: readonly IstasyonDurusu[] };
  atamalar: readonly { makineId: number; kisiId: number }[];
}
export interface SahaOkumasi { durumlar: Omit<MakineBolumu['durumlar'][number], 'bugunHatali'>[]; saha: SahaBolumu }

// 5338: sahanın şu anki hâli: her makinenin ve makinesiz istasyonun durumu, son sayımı ve kişileri. Hâl bir kez burada hesaplanır; Tablo da bunu okur.
// Kapsamı çağıran süzer. Okumalar topludur, sayısı makine, iş ve kişiyle büyümez.
export async function sahaOkumasi(db: Db, kullanici: Kullanici, g: SahaGirdisi): Promise<SahaOkumasi> {
  const makineIdleri = g.makineler.map((m) => m.id);
  const makinedeki = new Map([...await makinelerdekiIsler(db, makineIdleri)].map(([makineId, i]) => [makineId, i.isEmriId]));
  const sonKullanim = await makinelerinSonKullanimi(db, makineIdleri);
  const baslayan = g.isler.filter((i) => i.durum === 'calisiyor' || i.durum === 'durakli' || i.durum === 'durdu');
  const idler = [...new Set([...baslayan.map((i) => i.isEmriId), ...makinedeki.values()])];
  const kullanimlar = await islerinSonKullanimlari(db, idler);
  const katilimlar = await islerinKatilimlari(db, idler);
  const bolunmus = new Set(idler.filter((id) => kullanimlar.filter((k) => k.isEmriId === id && k.bitis === null).length > 1));
  const sayimlar = await sonGecerliSayimlar(db, idler, [...bolunmus]);

  // Okuyucunun kendi hatasında pano sinyalsiz açılır. Sorgu hatası yutulmaz: okuma işlemi artık bozuktur, sonraki sorgu asıl nedeni gizleyerek düşerdi.
  const sinyalli = await sinyalliMakineler(db, new Date(g.simdi)).catch((hata: unknown): ReadonlySet<number> => {
    if (vtHataIzi(hata) !== null) throw hata;
    return new Set();
  });
  const elle = new Map((await makineDurumlari(db)).map((d) => [d.makineId, d]));
  const arizalar = bakimBolumuKur(await sorgular.acikArizaBelgeleri(db), g.yerler, g.simdi).arizalar;
  const istasyonAtamalari = (await istasyonKisiAtamalari(db, { tarih: g.tarih })).filter((a) => g.istasyonlar.has(a.istasyonId));
  const kisiIdleri = [...new Set([...g.atamalar.map((a) => a.kisiId), ...istasyonAtamalari.map((a) => a.kisiId), ...katilimlar.map((k) => k.kisiId)])];
  const istasyonIdleri = [...new Set([...g.makineler.map((m) => m.istasyonId), ...g.makinesiz])];
  const vardiyalar = await andakiVardiyalar(db, [...istasyonIdleri.map((id) => ({ tur: 'istasyon' as const, id })), ...kisiIdleri.map((id) => ({ tur: 'kisi' as const, id }))], g.simdi);
  const vardiyaDisi = (istasyonId: number): boolean => { const v = vardiyalar.get(takvimAnahtari({ tur: 'istasyon', id: istasyonId })); return v !== undefined && v.tanimli && !v.suruyor; };
  const vardiyaBasi = (istasyonId: number): number => Date.parse(vardiyalar.get(takvimAnahtari({ tur: 'istasyon', id: istasyonId }))?.basladi ?? '1970-01-01T00:00:00Z');

  // Molada sayım girilmez: vardiyanın molası da planlı duruş gibi sayımsız süreye katılmaz.
  const molalari = (istasyonId: number) => (vardiyalar.get(takvimAnahtari({ tur: 'istasyon', id: istasyonId }))?.molalar ?? []).map((m) => ({ bas: Date.parse(m.baslangic), bit: Date.parse(m.bitis) }));

  const makineIstasyonu = new Map(g.makineler.map((m) => [m.id, m.istasyonId]));
  const kisiGirdisi: KisiGirdisi = {
    isler: new Map(baslayan.map((i) => [i.isEmriId, i])), makineler: new Set(makineIdleri), istasyonlar: new Set(g.istasyonlar.keys()), katilimlar, kullanimlar, makinedeki,
    vardiyalar: new Map(kisiIdleri.map((id) => [id, vardiyalar.get(takvimAnahtari({ tur: 'kisi', id }))!])),
    atamalar: new Map([...new Set([...g.atamalar, ...istasyonAtamalari].map((a) => a.kisiId))].map((id) => [id, {
      makineler: g.atamalar.filter((a) => a.kisiId === id).map((a) => a.makineId), istasyonlar: istasyonAtamalari.filter((a) => a.kisiId === id).map((a) => a.istasyonId),
    }])),
  };
  const satirlar = kisiSatirlari(kisiGirdisi);
  const adlar = await kisiAdlari(db, kisiIdleri);
  const gorevler = await kisiGorevleri(db, satirlar.map((k) => k.id));

  const baslama = (isEmriId: number, makineId: number | null): string | null => kullanimlar.find((k) => k.isEmriId === isEmriId && k.makineId === makineId && k.bitis === null)?.baslama ?? null;
  const sonSayim = (isEmriId: number | null, makineId: number | null): string | null =>
    sayimlar.find((s) => s.isEmriId === isEmriId && s.makineId === (bolunmus.has(s.isEmriId) ? makineId : null))?.zaman ?? null;
  const uyari = (isEmriId: number, makineId: number | null, istasyonId: number, planli: readonly { bas: string; bit: string }[]): string | null => {
    const bas = baslama(isEmriId, makineId);
    const k = g.kunye.get(isEmriId);
    const cevrim = k === undefined || k.birimSureDk === null ? null : cevrimSuresiSn(Number(k.birimSureDk), k.cevrimdeParca);
    return bas === null ? null : sayimsizBeri({
      baslama: bas, sonSayim: sonSayim(isEmriId, makineId), ayarDk: k?.ayarSureDk == null ? null : Number(k.ayarSureDk), cevrimDk: cevrim === null ? null : cevrim / 60,
      planliDuruslar: [...planli.map(durusAraligi), ...molalari(istasyonId)], simdi: g.simdi,
    });
  };
  const kisileri = (k: IsinKisileri) => ({ calisanHali: k.hal, calisanlar: k.kisiler.flatMap((id) => { const ad = adlar.get(id); return ad === undefined ? [] : [{ id, ad }]; }) });
  const planliNeden = (id: number): boolean => g.adimById.get(id)?.durusPlanli === true || g.adimById.get(id)?.hazirlikDurusu?.planli === true;
  const hazirlikDurusBasi = (id: number): string | null => g.adimById.get(id)?.hazirlikDurusu?.baslangic ?? null;

  const durumlar = g.makineler.map(({ id: makineId, istasyonId }) => {
    const girilen = elle.get(makineId);
    const kayit = arizalar.find((a) => a.makineId === makineId);
    const planliDurus = siradakiPlanliDurus(g.duruslar.makineler.filter((d) => d.makineId === makineId), g.simdi);
    const acikIs = makinedeki.get(makineId);
    return {
      makineId, planliDurus, hal: girilen?.durum ?? 'calisir',
      ...makineDurumu({
        acikIs: acikIs === undefined ? null : { isEmriId: acikIs, baslama: baslama(acikIs, makineId) }, isler: g.isler.filter((i) => i.makineler.includes(makineId)), planliNeden, hazirlikDurusBasi, planliDurus,
        sonBitis: sonKullanim.get(makineId)?.bitis ?? null, vardiyaDisi: vardiyaDisi(istasyonId), tezgahCalisiyor: sinyalli.has(makineId), simdi: g.simdi,
        ...makineninKapanisi(girilen, kayit),
      }),
    };
  });
  const makineSatiri = (d: DurumSonucu & { makineId: number }): SahaBolumu['makineler'][number] => ({
    makineId: d.makineId, sonSayim: sonSayim(d.isEmriId, d.makineId), tezgahCalisiyor: sinyalli.has(d.makineId),
    sayimsizBeri: d.durum === 'calisiyor' ? uyari(d.isEmriId!, d.makineId, makineIstasyonu.get(d.makineId)!, g.duruslar.makineler.filter((x) => x.makineId === d.makineId)) : null,
    ...kisileri(d.isEmriId === null ? { kisiler: [], hal: null } : makinedekiKisiler(d.makineId, d.isEmriId, kisiGirdisi)),
  });
  // Makinesiz istasyonda aynı anda birden çok el işi sürebilir: kart ilkini gösterir, uyarı ve kişiler hepsinindir.
  const istasyonSatiri = (istasyonId: number): SahaBolumu['istasyonlar'][number] => {
    const isler = baslayan.filter((i) => i.istasyonId === istasyonId && i.makineler.length === 0);
    const suren = isler.filter((i) => i.durum === 'calisiyor').map((i) => i.isEmriId);
    const duruslari = g.duruslar.istasyonlar.filter((d) => d.istasyonId === istasyonId);
    const kayit = arizalar.find((a) => a.makineId === null && a.istasyonId === istasyonId);
    const duran = isler.find((i) => i.durum === 'durdu') ?? isler[0];
    const durum = makineDurumu({
      acikIs: suren[0] === undefined ? null : { isEmriId: suren[0], baslama: baslama(suren[0], null) }, isler, planliNeden, hazirlikDurusBasi, planliDurus: siradakiPlanliDurus(duruslari, g.simdi),
      sonBitis: duran === undefined ? null : kullanimlar.find((k) => k.isEmriId === duran.isEmriId)?.bitis ?? null,
      ariza: kayit === undefined ? null : { beri: kayit.acilis }, bakim: null, tezgahCalisiyor: false, vardiyaDisi: vardiyaDisi(istasyonId), simdi: g.simdi,
    });
    const kisiler = (suren.length > 0 ? suren : durum.isEmriId === null ? [] : [durum.isEmriId]).map((id) => isinKisileri(id, kisiGirdisi));
    return {
      istasyonId, ...durum, sonSayim: sonSayim(durum.isEmriId, null),
      sayimsizBeri: durum.durum === 'calisiyor' ? suren.flatMap((id) => uyari(id, null, istasyonId, duruslari) ?? []).sort()[0] ?? null : null,
      ...kisileri({ kisiler: [...new Set(kisiler.flatMap((k) => k.kisiler))], hal: kisiler.find((k) => k.kisiler.length > 0)?.hal ?? kisiler[0]?.hal ?? null }),
    };
  };

  const kodlar = new Map(g.makineler.map((m) => [m.id, m.kod]));
  const projeleri = await emirlerinProjeleri(db, g.isler.map((i) => i.emirId));
  const projeler = await projeKodAdlari(db, [...projeleri.values()]);
  const projeAdiAcik = islemVarMi(kullanici, 'projeler.oku');
  // Vardiyası bitmiş istasyonda tabletin susması beklenir: iş ertesi güne açık kalır, gece bütün istasyonlar yazılmasın.
  const sessizIstasyonlar = await terminaliSusanIstasyonlar(db, new Map(baslayan.flatMap((i) => (i.istasyonId === null || vardiyaDisi(i.istasyonId) ? [] : [[i.istasyonId, vardiyaBasi(i.istasyonId)]]))), g.simdi);
  return {
    durumlar,
    saha: {
      sessizIstasyonlar,
      makineler: durumlar.map(makineSatiri), istasyonlar: g.makinesiz.map(istasyonSatiri),
      arizaliIstasyonlar: [...new Set(arizalar.flatMap((a) => (a.makineId === null && a.istasyonId !== null && !g.makinesiz.includes(a.istasyonId) ? [a.istasyonId] : [])))],
      kisiler: satirlar.flatMap((k) => {
        const ad = adlar.get(k.id);
        const yer = kisiGirdisi.atamalar.get(k.id);
        const kodu = [...(yer?.makineler ?? []).map((id) => kodlar.get(id)!), ...(yer?.istasyonlar ?? []).filter((id) => !(yer?.makineler ?? []).some((m) => makineIstasyonu.get(m) === id)).map((id) => g.istasyonlar.get(id)!.kod)];
        return ad === undefined ? [] : [{ id: k.id, ad, gorev: gorevler.get(k.id) ?? null, hal: k.hal, isler: k.isler, yerler: kodu }];
      }).sort((a, b) => a.ad.localeCompare(b.ad, 'tr') || a.id - b.id),
      projeler: [...projeleri].flatMap(([emirId, projeId]) => { const p = projeler.get(projeId); return p === undefined ? [] : [{ emirId, kod: p.kod, ad: projeAdiAcik ? p.ad : null }]; }),
    },
  };
}
