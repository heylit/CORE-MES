import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { olcumPenceresi, OP_ARALIGI, onRotaAdimlariniKur, onRotaTersEsle, revizyonHarfi, type OnRotaAdimGirdisi, type OnRotaBilesenGirdisi, type OnRotaHatasi, type OnRotaTersAdimi } from '../kurallar.ts';
import * as s from '../sorgular.ts';
import { istasyonlar as istasyonListesi, makineler as makineListesi } from '../../istasyonlar/disari.ts';
import { gerceklesenSatirlari, operasyonTipleri, ROTA_BASKA_URUNUN, rotaKurulabilirUrun, TASLAK_ACIK, taslagiAc, urunOzetleri, type YeniAdim } from './ortak.ts';

// Proses'in "Rotaya aktar" penceresi (3958-6 b) bu girdiyi verir. Ön rota ve sürümü rotaya yalnız kaynak olarak yazılır.
export interface OnRotaAktarimi {
  urunId: number;
  // null: ürünün Standart rotası.
  rotaId: number | null;
  kaynak: { onRotaId: number; onRotaSurumu: number };
  adimlar: readonly OnRotaAdimGirdisi[];
  // Ağaçta kartı olan alt düğümler; ilk adıma girdi olarak yazılır.
  bilesenler?: readonly OnRotaBilesenGirdisi[];
}

export interface OnRotaOnizlemeAdimi {
  opNo: number;
  onRotaOpNo: number;
  ad: string;
  operasyonTipiId: number;
  kaynak: { tur: 'istasyon'; id: number } | { tur: 'fason'; id: null } | null;
  ayarDk: number | null;
  islemDk: number | null;
  makineIdleri: number[];
  bilesenler: { malzemeId: number; miktar: number }[];
  kontrolDisi: boolean;
}

export interface OnRotaOnizlemesi {
  hedef: { rotaId: number | null; acikTaslakVar: boolean; sonrakiHarf: string | null };
  adimlar: OnRotaOnizlemeAdimi[];
  hatalar: OnRotaHatasi[];
}

const hataIletisi = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// Önizleme ve açma aynı eşlemeyi kullanır: önizlenen, açılan taslaktır. Yetki denetlemez, yazmaz.
async function hazirla(db: Db, g: OnRotaAktarimi): Promise<{ onizleme: OnRotaOnizlemesi; yeniAdimlar: YeniAdim[] }> {
  const hatalar: OnRotaHatasi[] = [];
  try {
    await rotaKurulabilirUrun(db, g.urunId);
  } catch (e) {
    hatalar.push({ alan: 'urunId', ileti: hataIletisi(e) });
  }
  if (g.rotaId !== null) {
    const rota = await s.rotaOku(db, g.rotaId);
    if (!rota || rota.malzemeId !== g.urunId) hatalar.push({ alan: 'rotaId', ileti: ROTA_BASKA_URUNUN });
  }
  const hedefRota = g.rotaId ?? await s.standartRotaId(db, g.urunId);
  const acikTaslakVar = await s.rotadaAcikRevizyonVarMi(db, hedefRota);
  if (acikTaslakVar) hatalar.push({ alan: 'rotaId', ileti: TASLAK_ACIK });
  const sonrakiHarf = revizyonHarfi(await s.rotaHarfleri(db, hedefRota));
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, { ad: t.ad, aktif: t.aktif, kod: t.kod, grup: t.grup }]));
  const bilesenler = g.bilesenler ?? [];
  const kurulan = onRotaAdimlariniKur(g.adimlar, bilesenler, g.urunId, tipler);
  hatalar.push(...kurulan.hatalar);
  const kartlar = await urunOzetleri(db, bilesenler.map((b) => b.malzemeId));
  for (const [i, b] of bilesenler.entries()) {
    if (!kartlar.has(b.malzemeId)) hatalar.push({ alan: `bilesenler.${String(i)}.malzemeId`, ileti: 'Bileşenin malzeme kartı bulunamadı.' });
  }
  const yeniAdimlar: YeniAdim[] = kurulan.adimlar.map((a, i) => {
    const ayar = a.ayarDk;
    return {
      opNo: null, operasyonTipiId: a.operasyonTipiId, ad: a.ad, kaynak: a.kaynak, ayarSuresiDk: ayar, birimSureDk: null,
      islemSuresiDk: a.islemDk, degisimSuresiDk: null, terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0,
      makineKullanimi: 'tek', enKucukParca: null, cevrimdeParca: 1, yenidenAyar: true, ilkParca: 'yok', kontrolTuru: 'gkk', muayeneSuresiSaat: null, kontrolDisi: a.kontrolDisi,
      // Ayar süresi ayar bölümüne yazılır (şablondan açmayla aynı kural).
      ...(ayar !== null && ayar > 0 ? { hazirlikDk: 0, ayar: true, ayarDk: ayar } : { hazirlikDk: ayar, ayar: false, ayarDk: null }),
      adaylar: a.makineIdleri.map((id) => ({ kaynak: { tur: 'makine' as const, id }, ayarSuresiDk: null, birimSureDk: null, islemSuresiDk: null, degisimSuresiDk: null })),
      bilesenler: i === 0 ? bilesenler.map((b) => ({ malzemeId: b.malzemeId, miktar: b.miktar, fireYuzde: 0 })) : [],
      yanUrunler: [], dal: null, birlesen: [], adetCarpani: null, ciktiMalzemeId: null,
    };
  });
  return {
    yeniAdimlar,
    onizleme: {
      hedef: { rotaId: hedefRota, acikTaslakVar, sonrakiHarf },
      adimlar: kurulan.adimlar.map((a, i) => ({ ...a, opNo: (i + 1) * OP_ARALIGI, bilesenler: i === 0 ? bilesenler.map((b) => ({ ...b })) : [] })),
      hatalar,
    },
  };
}

export async function onRotadanTaslakOnizle(db: Db, g: OnRotaAktarimi): Promise<OnRotaOnizlemesi> {
  return (await hazirla(db, g)).onizleme;
}

// Proses'in aktarım komutu kendi işleminde çağırır; yetki burada denetlenir (rota.taslak-ac). Hata önizlemedekiyle aynıdır.
// opEslemesi: ön rota OP -> rota OP (aktarımdan sonra ön rotaya bağlı kayıtlar, ör. NC programı, rota numarasına geçer).
export interface OnRotaAktarimSonucu { revizyonId: number; rotaId: number; opEslemesi: { onRotaOpNo: number; rotaOpNo: number }[] }

export async function onRotadanTaslakAc(db: Db, kullanici: Kullanici, g: OnRotaAktarimi): Promise<OnRotaAktarimSonucu> {
  if (!islemVarMi(kullanici, 'rota.taslak-ac')) throw yetkiYok();
  const { onizleme, yeniAdimlar } = await hazirla(db, g);
  const ilk = onizleme.hatalar[0];
  if (ilk !== undefined) {
    if (ilk.ileti === TASLAK_ACIK || ilk.ileti === ROTA_BASKA_URUNUN) throw cakisma(ilk.ileti);
    throw dogrulama(ilk.ileti, ilk.alan, { hatalar: onizleme.hatalar });
  }
  const cevap = await taslagiAc(db, kullanici.id, g.urunId, { tur: 'on-rota', onRotaId: g.kaynak.onRotaId, onRotaSurumu: g.kaynak.onRotaSurumu, adimlar: yeniAdimlar }, g.rotaId);
  const r = await s.revizyonOku(db, cevap.id);
  return { revizyonId: cevap.id, rotaId: r!.rotaId, opEslemesi: onizleme.adimlar.map((a) => ({ onRotaOpNo: a.onRotaOpNo, rotaOpNo: a.opNo })) };
}

// Benzer parçadan ön rota (4405): ürünlerin yürürlükteki rotası ön rota operasyon girdisine geri çevrilir; adım başına son ölçümlerin
// ortancası ve toplamı yalnız gösterim içindir (1195 c). Yürürlükte rotası olmayan ürün eşlemde yoktur. Yalnız okur, yetki denetlemez.
export interface OnRotaTersi { revizyonId: number; harf: string; adimlar: OnRotaTersAdimi[]; olcumToplamDk: number | null }
export async function yururluktekiRotadanOnRota(db: Db, malzemeIdleri: readonly number[]): Promise<Map<number, OnRotaTersi>> {
  const revizyonlar = await s.yururluktekiRevizyonIdleri(db, [...new Set(malzemeIdleri)]);
  if (revizyonlar.size === 0) return new Map();
  const icerikler = await s.iceriklerOku(db, [...revizyonlar.values()]);
  const harfler = new Map((await s.revizyonKunyeleri(db, [...revizyonlar.values()])).map((r) => [r.id, r.harf]));
  const makineler = new Map((await makineListesi(db, { pasiflerDahil: true })).map((m) => [m.id, { istasyonId: m.istasyonId, aktif: m.aktif }]));
  const aktifIstasyonlar = new Set((await istasyonListesi(db, { pasiflerDahil: false })).map((i) => i.id));
  const operasyonlar = [...icerikler.values()].flatMap((i) => i.adimlar.map((a) => a.operasyonId));
  const kayitlar = operasyonlar.length === 0 ? [] : await s.gerceklesenSureler(db, operasyonlar);
  const sonuc = new Map<number, OnRotaTersi>();
  for (const [malzemeId, revizyonId] of revizyonlar) {
    const icerik = icerikler.get(revizyonId) ?? { adimlar: [], adaylar: [] };
    const adaylar = new Map<number, number[]>();
    for (const x of icerik.adaylar) if (x.kaynak.tur === 'makine') adaylar.set(x.adimId, [...(adaylar.get(x.adimId) ?? []), x.kaynak.id]);
    const pencere = new Map(icerik.adimlar.map((a) => [a.operasyonId as number, olcumPenceresi(gerceklesenSatirlari(kayitlar, a.operasyonId), null)]));
    const sureler = (l: readonly { sureDk: number | null }[]) => l.flatMap((x) => (x.sureDk === null ? [] : [x.sureDk]));
    const olcumler = new Map([...pencere].map(([k, p]) => [k, sureler(p.islem)]));
    const hazirliklar = new Map([...pencere].map(([k, p]) => [k, sureler(p.hazirlik)]));
    const t = onRotaTersEsle(icerik.adimlar.map((a) => ({
      id: a.id, opNo: a.opNo, sira: a.sira, operasyonTipiId: a.operasyonTipiId, ad: a.ad, operasyonId: a.operasyonId, kaynak: a.kaynak, kontrolDisi: a.kontrolDisi,
    })), adaylar, makineler, aktifIstasyonlar, olcumler, hazirliklar);
    sonuc.set(malzemeId, { revizyonId, harf: harfler.get(revizyonId) ?? '', ...t });
  }
  return sonuc;
}
