import { kapsamdaMi, kisininKapsami } from '#cekirdek/kapsam.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { OeeCevabi, OeeSorgusu } from '#paylasilan/sozlesme/oee.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/zaman.ts';
import { birimMaliyetleri, kurlar as gecerliKurlar } from '../finans/disari.ts';
import { isMerkezleri, istasyonlar, kisininIzinliIsMerkezleri, makineKisiAtamalari, makineler as makineListesi } from '../istasyonlar/disari.ts';
import { durusNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { makineDuruslari, makineKullanimAraliklari, makineSayimAnlari } from '../uretim-emirleri/disari.ts';
import type { MakineSayimAni } from '../uretim-emirleri/disari.ts';
import { calismaTakvimleri } from '../vardiya/disari.ts';
import {
  donemIsciligi, durusKayiplari, kisiPaylari, makineMaliyeti, maliyetsiz, makineOlcusu, olcuHesapla, ortalamayaGirenler, penceredekiDakika, penceredekiSayimlar, saatUcretiTl, tezgahlaCalisma, topla,
  vardiyaIleAyir,
} from './kurallar.ts';
import type { Aralik, GunlukIscilik, HamOlcu, OeeKaynagi, SayimAni, TezgahDilimleri } from './kurallar.ts';

const GUN_MS = 86_400_000;
const gunEkle = (tarih: string, gun: number): string => new Date(Date.parse(`${tarih}T00:00:00Z`) + gun * GUN_MS).toISOString().slice(0, 10);

// OE-19: dövizli ücret bugünün kuruyla TRY'ye çevrilir; kuru olmayan ücret haritada yoktur (bilinmiyor).
async function saatMaliyetleri(db: Db, tur: 'istasyon' | 'kisi', kurlar: ReadonlyMap<string, number>): Promise<Map<number, number>> {
  const sonuc = new Map<number, number>();
  for (const [id, m] of await birimMaliyetleri(db, tur)) {
    const tl = saatUcretiTl(m.birimMaliyet, m.paraBirimi, kurlar);
    if (tl !== null) sonuc.set(id, tl);
  }
  return sonuc;
}

export const aralikMs = (a: { baslangic: string; bitis: string }): Aralik => ({ bas: Date.parse(a.baslangic), bit: Date.parse(a.bitis) });

export const sayimMs = ({ zaman, ...a }: MakineSayimAni): SayimAni => ({ an: Date.parse(zaman), ...a });

// 4400: tezgâh bağlantısı bu modülden üst kattadır (ADR 0006; makine OEE'sini o okur): geçişli makinelerin tezgâh dilimleri kablolamayla
// bağlanan çözücüden okunur. Çözücü yoksa (kablolamasız süreç) bütün makineler terminalden hesaplanır; hata ya da sıfır yok (Risk k3).
export interface IsoAralik { baslangic: string; bitis: string }
export interface TezgahCalismaAraliklari { gecisler: readonly IsoAralik[]; calisma: readonly IsoAralik[]; kopuk: readonly IsoAralik[] }
export type TezgahCalismaCozucusu = (db: Db, makineIdleri: readonly number[], baslangic: string, bitis: string) => Promise<ReadonlyMap<number, TezgahCalismaAraliklari>>;
let tezgahCalismaCozucusu: TezgahCalismaCozucusu | null = null;
export function tezgahCalismaCozucusuKaydet(c: TezgahCalismaCozucusu | null): TezgahCalismaCozucusu | null {
  const onceki = tezgahCalismaCozucusu;
  tezgahCalismaCozucusu = c;
  return onceki;
}
export const tezgahDilimleri = (t: TezgahCalismaAraliklari | undefined): TezgahDilimleri | null =>
  (t === undefined ? null : { gecisler: t.gecisler.map(aralikMs), calisma: t.calisma.map(aralikMs), kopuk: t.kopuk.map(aralikMs) });

// Kişinin kapsamındaki yerler ve [bas, bit) penceresinde makinelerin çalışması ile sayımı: OEE ve Raporlar aynı okumadan hesaplar.
export async function makineleriOku(db: Db, kullanici: Kullanici, bas: number, bit: number) {
  const basIso = new Date(bas).toISOString();
  const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
  const merkezler = (await isMerkezleri(db, { pasiflerDahil: true })).filter((m) => kapsamdaMi(kapsam, m.id));
  const merkezIdleri = new Set(merkezler.map((m) => m.id));
  const istasyonListesi = (await istasyonlar(db, { pasiflerDahil: true })).filter((i) => merkezIdleri.has(i.isMerkeziId));
  const istasyonById = new Map(istasyonListesi.map((i) => [i.id, i]));
  const adaylar = (await makineListesi(db, { pasiflerDahil: true })).flatMap((m) => {
    const ist = m.istasyonId === null ? undefined : istasyonById.get(m.istasyonId);
    return ist ? [{ id: m.id, kod: m.kod, ad: m.ad, istasyonId: ist.id, isMerkeziId: ist.isMerkeziId, aktif: m.aktif }] : [];
  });
  const adayIdleri = adaylar.map((m) => m.id);
  const kullanimlar = await makineKullanimAraliklari(db, adayIdleri, basIso, new Date(bit).toISOString());
  // Bitiş anındaki sayım da okunur (okuma bitişi hariç tutar); hangi pencereye düştüğüne OE-17 karar verir.
  const sayimlar = await makineSayimAnlari(db, adayIdleri, basIso, new Date(bit + 1).toISOString());
  // OE-18: pasif makine pencerede çalıştıysa ya da sayım aldıysa o dönemin makinesidir ve toplamlara girer; izi yoksa listelenmez.
  const makineler = adaylar.filter((m) => m.aktif || kullanimlar.has(m.id) || sayimlar.has(m.id));
  return { merkezler, istasyonListesi, makineler, kullanimlar, sayimlar };
}

export const tezgahlariOku = async (db: Db, makineIdleri: readonly number[], bas: number, bit: number): Promise<ReadonlyMap<number, TezgahCalismaAraliklari>> =>
  (tezgahCalismaCozucusu === null || makineIdleri.length === 0 ? new Map<number, TezgahCalismaAraliklari>()
    : tezgahCalismaCozucusu(db, makineIdleri, new Date(bas).toISOString(), new Date(bit).toISOString()));

// Bir makinenin [bas, bit) penceresindeki çalışması (terminal ya da tezgâh, 4400) ve sayımı, vardiya planıyla ayrılmış (OE-16, OE-17).
export function makineCalismasi(
  plan: readonly Aralik[] | null, kullanimlar: readonly Aralik[], tezgah: TezgahDilimleri | null, sayimlar: readonly SayimAni[], bas: number, bit: number,
) {
  const t = tezgahlaCalisma(kullanimlar, tezgah, plan, bas, bit);
  return { ...vardiyaIleAyir(plan, t.kullanimlar, penceredekiSayimlar(plan, sayimlar, bas, bit)), kaynak: t.kaynak, veriBosluguMs: t.veriBosluguMs, calisma: t.kullanimlar };
}

// OE-22: iş merkezine vardiya girilmemiş makinenin takvimi boş liste gelir; "bu dönem çalışılmıyor" (tatil) sanılmasın diye plan
// bilinmez sayılır, makine üst düzeye girmez ve adıyla söylenir.
export function makinePlani(takvim: { vardiyaTanimli?: boolean | undefined; araliklar: readonly { baslangic: string; bitis: string }[] } | null | undefined): Aralik[] | null {
  return takvim == null || takvim.vardiyaTanimli === false ? null : takvim.araliklar.map(aralikMs);
}

// Makine, istasyon, iş merkezi ve tesis OEE'si tek okumada (kart #1330). Kişi iş merkezi kısıtlıysa yalnız kendi iş merkezlerinin
// makinelerini görür. Pencere bugün dahilse okuma anında biter: gelmemiş saat planlı süreye girmez.
export async function oee(db: Db, kullanici: Kullanici, sorgu: OeeSorgusu, simdi = Date.now()): Promise<OeeCevabi> {
  const bas = tesisGunBasi(sorgu.baslangic);
  const bit = Math.max(bas, Math.min(tesisGunBasi(gunEkle(sorgu.bitis, 1)), simdi));
  const basIso = new Date(bas).toISOString();
  const bitIso = new Date(bit).toISOString();
  const maliyetGorunur = kullanici.islemler.includes('finans.maliyet-oku');

  const { merkezler, istasyonListesi, makineler, kullanimlar, sayimlar } = await makineleriOku(db, kullanici, bas, bit);
  const makineIdleri = makineler.map((m) => m.id);

  // OE-20: atama her gün o gün geçerli olandır; pencere okuma anında bittiğinden gelmemiş gün okunmaz.
  const makineSet = new Set(makineIdleri);
  const gunler: { bas: number; bit: number; paylar: ReturnType<typeof kisiPaylari> }[] = [];
  for (let g = sorgu.baslangic; g <= sorgu.bitis; g = gunEkle(g, 1)) {
    const gunBas = Math.max(bas, tesisGunBasi(g));
    const gunBit = Math.min(bit, tesisGunBasi(gunEkle(g, 1)));
    if (gunBit <= gunBas) continue;
    // OE-05: pay kişinin bütün makine atamalarına bölünür; kapsam dışı ya da listelenmeyen makinedeki payı bu okumaya düşmez.
    const atamalar = await makineKisiAtamalari(db, { tarih: g });
    gunler.push({ bas: gunBas, bit: gunBit, paylar: kisiPaylari(atamalar.map((a) => ({ kisiId: a.kisiId, makineId: a.makineId, yuzde: Number(a.yuzde) }))) });
  }
  const kisiIdleri = [...new Set(gunler.flatMap((g) => [...g.paylar].filter(([makineId]) => makineSet.has(makineId)).flatMap(([, l]) => l.map((p) => p.kisiId))))];

  // Önceki gün de okunur: pencere başında biten vardiya (OE-17) ancak öyle görülür. Dakikalar pencereyle kırpıldığından planlı süre değişmez.
  const takvimAraligi = { baslangic: gunEkle(sorgu.baslangic, -1), bitis: gunEkle(sorgu.bitis, 1) };
  const takvimler = await calismaTakvimleri(db, [
    ...makineIdleri.map((id) => ({ tur: 'makine' as const, id })),
    ...kisiIdleri.map((id) => ({ tur: 'kisi' as const, id })),
  ], takvimAraligi);
  const planAraliklari = (anahtar: string): Aralik[] | null => {
    const t = takvimler.get(anahtar) ?? null;
    return t === null ? null : t.araliklar.map(aralikMs);
  };

  const kurlar = new Map([...await gecerliKurlar(db, tesisGunu(simdi))].map(([pb, k]) => [pb, Number(k.kur)]));
  const istasyonMaliyeti = await saatMaliyetleri(db, 'istasyon', kurlar);
  const kisiMaliyeti = await saatMaliyetleri(db, 'kisi', kurlar);
  const kisiPlani = new Map(kisiIdleri.map((k) => [k, planAraliklari(`kisi:${k}`)]));
  const kisiMesaisi = (kisiId: number, b: number, s: number): number | null => {
    const plan = kisiPlani.get(kisiId) ?? null;
    return plan === null ? null : penceredekiDakika(plan, b, s);
  };
  const takvimDk = (bit - bas) / 60_000;
  const tezgahlar = await tezgahlariOku(db, makineIdleri, bas, bit);
  const kaynaklar = new Map<number, { kaynak: OeeKaynagi; veriBosluguDk: number }>();
  const duruslar = await makineDuruslari(db, makineIdleri, basIso, bitIso);
  const nedenAdlari = new Map((duruslar.size === 0 ? [] : await durusNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]));
  const makineDuruslariDk = new Map<number, OeeCevabi['makineler'][number]['duruslar']>();

  const hamlar = new Map<number, HamOlcu>(makineler.map((m) => {
    const plan = makinePlani(takvimler.get(`makine:${m.id}`));
    const planliDk = plan === null ? null : penceredekiDakika(plan, bas, bit);
    const iscilik = donemIsciligi(gunler.map((g): GunlukIscilik => ({
      sureDk: (g.bit - g.bas) / 60_000,
      kisiler: (g.paylar.get(m.id) ?? []).map((p) => ({ pay: p.pay, mesaiDk: kisiMesaisi(p.kisiId, g.bas, g.bit), saatMaliyeti: kisiMaliyeti.get(p.kisiId) ?? null })),
    })));
    const { ici, disi, kaynak, veriBosluguMs, calisma } = makineCalismasi(
      plan, (kullanimlar.get(m.id) ?? []).map(aralikMs), tezgahDilimleri(tezgahlar.get(m.id)), (sayimlar.get(m.id) ?? []).map(sayimMs), bas, bit,
    );
    kaynaklar.set(m.id, { kaynak, veriBosluguDk: Math.round(veriBosluguMs / 6_000) / 10 });
    const kayip = durusKayiplari(plan, calisma, (duruslar.get(m.id) ?? []).map((d) => ({ ...aralikMs(d), nedenId: d.durusNedeniId })));
    makineDuruslariDk.set(m.id, {
      toplamDk: kayip.toplamDk, nedenler: kayip.nedenler.map((n) => ({ neden: nedenAdlari.get(n.nedenId) ?? '', dk: n.dk })),
    });
    return [m.id, {
      vardiyaTanimli: plan !== null,
      planliDk,
      takvimDk,
      ...ici,
      vardiyaDisi: disi,
      kisiPayi: iscilik.kisiPayi,
      makineMaliyeti: makineMaliyeti(planliDk, istasyonMaliyeti.get(m.istasyonId) ?? null),
      iscilikMaliyeti: iscilik.iscilikMaliyeti,
    }];
  }));

  const gizle = <O extends Parameters<typeof maliyetsiz>[0]>(o: O): O => (maliyetGorunur ? o : maliyetsiz(o));
  const olcu = (idler: readonly number[]) => gizle(olcuHesapla(topla(ortalamayaGirenler(idler.map((id) => hamlar.get(id)!)))));
  const makineIdleriNerede = (f: (m: (typeof makineler)[number]) => boolean) => makineler.filter(f).map((m) => m.id);
  const sirala = <S extends { kod: string }>(l: S[]) => l.sort((a, b) => a.kod.localeCompare(b.kod, 'tr'));

  return {
    pencere: { baslangic: basIso, bitis: bitIso },
    maliyetGorunur,
    tesis: olcu(makineIdleri),
    isMerkezleri: sirala(merkezler.filter((m) => makineler.some((x) => x.isMerkeziId === m.id))
      .map((m) => ({ id: m.id, kod: m.kod, ad: m.ad, ...olcu(makineIdleriNerede((x) => x.isMerkeziId === m.id)) }))),
    istasyonlar: sirala(istasyonListesi.filter((i) => makineler.some((x) => x.istasyonId === i.id))
      .map((i) => ({ id: i.id, kod: i.kod, ad: i.ad, isMerkeziId: i.isMerkeziId, ...olcu(makineIdleriNerede((x) => x.istasyonId === i.id)) }))),
    makineler: sirala(makineler.map((m) => ({ ...m, ...gizle(makineOlcusu(hamlar.get(m.id)!)), ...kaynaklar.get(m.id)!, vardiyaTanimli: hamlar.get(m.id)!.vardiyaTanimli, duruslar: makineDuruslariDk.get(m.id)! }))),
  };
}
