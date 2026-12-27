import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { kapsamdaMi, kisininKapsami } from '#cekirdek/kapsam.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { IsAdimlari, MakineCizelgesi } from '#paylasilan/sozlesme/uretim-panosu-ayrinti.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { durusNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { aktifMakineler, istasyonlar, kisininIzinliIsMerkezleri, makineDurumlari, makineler } from '../istasyonlar/disari.ts';
import { makineninPlani } from '../plan/disari.ts';
import {
  isEmriOzeti, makineDuraklatmalari, makineDuruslari, makineKullanimAraliklari, planlanacakIsEmirleri, rotasizIsEmirleri, takipAdimlari,
} from '../uretim-emirleri/disari.ts';
import { panoPlanliDuruslari, vardiyaSaatleri } from '../vardiya/disari.ts';
import { adimDurumu } from './is-takibi-kurallar.ts';
import { isYerleri } from './is-takibi.ts';
import { tarihEkle } from './kurallar.ts';
import { rolGerekli } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { cizelgeKur, okumaBasi } from './uretim-panosu-ayrinti-kurallar.ts';
import { bakimBolumuKur, durusAraligi, makineninKapanisi } from './uretim-panosu-kurallar.ts';

// 5338: Canlı'nın ayrıntısı; yalnız kart açılınca okunur, yazmaz. Kapsam sunucuda makinenin ya da işin istasyonundan denetlenir: kapsam dışı olan
// ile olmayan aynı cevabı alır.
async function kapsamdakiIstasyonlar(db: Db, kullanici: Kullanici) {
  await rolGerekli(db, kullanici);
  const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
  return new Map((await istasyonlar(db, { pasiflerDahil: true })).filter((i) => kapsamdaMi(kapsam, i.isMerkeziId)).map((i) => [i.id, i]));
}
const ms = (a: { baslangic: string; bitis: string }) => ({ bas: Date.parse(a.baslangic), bit: Date.parse(a.bitis) });

export async function makineninCizelgesi(db: Db, kullanici: Kullanici, makineId: number, simdi: number = Date.now()): Promise<MakineCizelgesi> {
  const istasyonById = await kapsamdakiIstasyonlar(db, kullanici);
  const aktifler = await aktifMakineler(db);
  const makine = aktifler.find((m) => m.id === makineId);
  const istasyon = makine?.istasyonId == null ? undefined : istasyonById.get(makine.istasyonId);
  if (makine === undefined || istasyon === undefined) throw bulunamadi('Makine bulunamadı.');

  const tarih = tesisGunu(simdi);
  const zaman = { simdi, gunBasi: tesisGunBasi(tarih), vardiyalar: (await vardiyaSaatleri(db, istasyon.id, simdi)).map(ms) };
  const [bas, bit] = [new Date(okumaBasi(zaman)).toISOString(), new Date(simdi).toISOString()] as const;
  const calisma = (await makineKullanimAraliklari(db, [makineId], bas, bit)).get(makineId) ?? [];
  const duruslar = (await makineDuruslari(db, [makineId], bas, bit)).get(makineId) ?? [];
  const nedenler = new Map((duruslar.length === 0 ? [] : await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n]));
  const duraklatmalar = await makineDuraklatmalari(db, makineId, bas, bit);
  const dun = tarihEkle(tarih, -1);
  const takvim = (await panoPlanliDuruslari(db, [], { baslangic: dun, bitis: tarihEkle(tarih, 1) })).makineler.filter((d) => d.makineId === makineId);
  const istasyonunMakineleri = aktifler.filter((m) => m.istasyonId === istasyon.id).map((m) => ({ id: m.id, kod: m.kod, istasyonId: istasyon.id }));
  const kayit = bakimBolumuKur(await sorgular.acikArizaBelgeleri(db), {
    istasyonlar: new Map([[istasyon.kod, istasyon.id]]), makineler: new Map(istasyonunMakineleri.map((m) => [m.kod, m])), istasyonMakineleri: new Map([[istasyon.id, istasyonunMakineleri.map((m) => m.id)]]),
  }, simdi).arizalar.find((a) => a.makineId === makineId);
  const { ariza, bakim } = makineninKapanisi((await makineDurumlari(db)).find((d) => d.makineId === makineId), kayit);
  const kapali = ariza !== null ? { hal: 'ariza' as const, ...ariza } : bakim !== null ? { hal: 'bakim' as const, ...bakim } : null;
  const ara = (d: { ilkBaslangic: string; bitis: string; suruyor: boolean }) => ({ bas: Date.parse(d.ilkBaslangic), bit: d.suruyor ? null : Date.parse(d.bitis) });
  return {
    an: bit,
    ...cizelgeKur({
      ...zaman, calisma: calisma.map(ms), takvim: takvim.map((d) => ({ baslik: d.baslik, ...durusAraligi(d) })), takvimBasi: tesisGunBasi(dun),
      aralar: [
        ...duruslar.map((d) => { const n = nedenler.get(d.durusNedeniId); return { hal: n?.kategori === 'planli' ? 'planli-durus' as const : 'durdu' as const, ...ara(d), neden: n?.ad ?? null }; }),
        ...duraklatmalar.map((d) => ({ hal: 'durakli' as const, ...ara(d), neden: null })),
      ],
      kapali: kapali === null ? null : { hal: kapali.hal, beri: kapali.beri === null ? null : Date.parse(kapali.beri) },
      plan: (await makineninPlani(db, makineId)).map((p) => ({ isEmriId: p.isEmriId, ...ms(p) })),
    }),
  };
}

// İşin emrinin bütün adımları; iptal adım gelmez. Adımın yeri başka iş merkezinde olsa da yazılır: rota emrin bilgisidir.
export async function isinAdimlari(db: Db, kullanici: Kullanici, isEmriId: number, simdi: number = Date.now()): Promise<IsAdimlari> {
  const istasyonById = await kapsamdakiIstasyonlar(db, kullanici);
  const is = await isEmriOzeti(db, isEmriId);
  if (is === null) throw bulunamadi('İş bulunamadı.');
  const acik = [...await planlanacakIsEmirleri(db), ...await rotasizIsEmirleri(db)].filter((i) => i.uretimEmriId === is.uretimEmriId);
  const yerler = await isYerleri(db, acik);
  const makineById = new Map((await makineler(db, { pasiflerDahil: true })).map((m) => [m.id, m]));
  // İstasyonu yazılmamış iş makinesinin istasyonundadır.
  const istasyonId = is.istasyonId ?? (yerler.get(isEmriId)?.makineler ?? []).map((id) => makineById.get(id)?.istasyonId ?? null).find((x) => x !== null) ?? null;
  if (istasyonId === null || !istasyonById.has(istasyonId)) throw bulunamadi('İş bulunamadı.');

  const kodlar = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.kod]));
  const hedefler = new Map(acik.map((i) => [i.id, i.adimAdedi ?? i.adet]));
  return {
    an: new Date(simdi).toISOString(),
    adimlar: ((await takipAdimlari(db, [is.uretimEmriId])).get(is.uretimEmriId) ?? []).map((a) => ({
      isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, fason: a.fason, durum: adimDurumu(a.durum, a.calisma), biten: a.biten, adet: a.fason ? a.gonderilen : hedefler.get(a.isEmriId) ?? null,
      yer: a.fason ? null : makineById.get(yerler.get(a.isEmriId)?.makineler[0] ?? a.makineId ?? 0)?.kod ?? kodlar.get(a.istasyonId ?? 0) ?? null,
    })),
  };
}
