import type { Db } from '#cekirdek/db.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import { bulunamadi, cakisma, yetkiYok } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { AlternatifKullanimlariCevabi, EmirAlternatifleriCevabi, EmirAlternatifSecenegi } from '#paylasilan/sozlesme/emir-alternatifleri.ts';
import { operasyonTipleri } from '../../istasyonlar/disari.ts';
import { malzemeOzetleri, setKosulDurumu, uretimAlternatifleri, type UretimAlternatifi } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { siparisSatiriOzetleri } from '../../siparisler/disari.ts';
import { bilesenIkamesiGeriAl, bilesenIkamesiYap, emirlerinMalzemeIhtiyaci, ikameIcinEmriKilitle } from '../is-emri-servis.ts';
import { acikEmirIhlali } from '../kurallar.ts';
import * as s from '../sorgular.ts';
import {
  ALT, ELLE_KAYNAK, IZ_BELIRSIZ, IZ_KAPSAM, IZ_PPAP, birimAyni, elleKaynak, ikameKullanimi, kalan, kendiligindenOnay, onayNedeni, ppapUyarir,
  secimDenetle,
  type EmirBaglami, type OnayBilgisi,
} from './kurallar.ts';

// Uç yetkiyi arar; servis de arar (dışa açık komut kendi işlemini korur).
function islemDenetle(k: Kullanici): number {
  if (!islemVarMi(k, 'uretim-emirleri.duzenle')) throw yetkiYok();
  return k.id;
}

// Emrin ikame öncesi kullanımı (net sarf ve ayrılan) stok modülündedir; stok bu modüle bağımlı olduğu için kablolama bağlar.
export type IkameKullanimCozucusu = (db: Db, emirId: number, malzemeNo: number) => Promise<number>;
let kullanimCozucu: IkameKullanimCozucusu | null = null;
export function ikameKullanimCozucusuKaydet(c: IkameKullanimCozucusu | null): void { kullanimCozucu = c; }
async function kullanim(db: Db, emirId: number, malzemeNo: number): Promise<number> {
  if (kullanimCozucu === null) throw new Error('İkame kullanım çözücüsü bağlanmadı (kablolama).');
  return kullanimCozucu(db, emirId, malzemeNo);
}

// 4280 D6a: mamulün onaylı/şartlı PPAP durumu kalite merkezinde, emre bağlı alternatif sipariş satırları satın almadadır; ikisi de bu
// modülü ithal ettiği için kablolama bağlar. Bağlı değilse PPAP uyarısı ve satın alma bilgi satırı çıkmaz (D6-V3); kablolama testi bağı ölçer.
export type PpapDurumuCozucusu = (db: Db, malzemeNo: number) => Promise<string | null>;
export type EmirAlternatifSiparisleri = (db: Db, emirId: number) => Promise<readonly { talepNo: string; anaNo: number; alternatifNo: number }[]>;
let ppapCozucu: PpapDurumuCozucusu | null = null;
let siparisCozucu: EmirAlternatifSiparisleri | null = null;
export function ppapDurumuCozucusuKaydet(c: PpapDurumuCozucusu | null): void { ppapCozucu = c; }
export function emirAlternatifSiparisleriKaydet(c: EmirAlternatifSiparisleri | null): void { siparisCozucu = c; }
export const alternatifCozuculeriBagli = (): { kullanim: boolean; ppap: boolean; siparis: boolean } =>
  ({ kullanim: kullanimCozucu !== null, ppap: ppapCozucu !== null, siparis: siparisCozucu !== null });
async function ppapVar(db: Db, mamulNo: number | null): Promise<boolean> {
  return mamulNo !== null && ppapCozucu !== null && ppapUyarir(await ppapCozucu(db, mamulNo));
}

// Sütun numeric(14,3): yazılan ve gösterilen miktar aynı yuvarlamadır (Risk D4 notu).
const metin = (n: number): string => String(Math.round(n * 1000) / 1000);

async function emirBaglami(db: Db, e: { malzemeNo: number | null; siparisSatiriId: number | null }): Promise<EmirBaglami> {
  const satir = e.siparisSatiriId === null ? undefined : (await siparisSatiriOzetleri(db, [e.siparisSatiriId])).get(e.siparisSatiriId);
  return { mamulNo: e.malzemeNo, firmaId: satir?.firmaId ?? null, bugun: await s.kurumGunu(db) };
}
async function operasyonAdlari(db: Db, emirId: number, anaNo: number): Promise<string[]> {
  const idler = await s.bilesenOperasyonTipleri(db, emirId, anaNo);
  if (idler.length === 0) return [];
  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, t.ad]));
  return [...new Set(idler.flatMap((id) => (tipler.has(id) ? [tipler.get(id)!] : [])))];
}
async function emrinBrutleri(db: Db, emirIdleri: readonly number[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (const [id, l] of await emirlerinMalzemeIhtiyaci(db, [...new Set(emirIdleri)])) {
    for (const x of l ?? []) m.set(`${String(id)}:${String(x.malzemeNo)}`, (m.get(`${String(id)}:${String(x.malzemeNo)}`) ?? 0) + Number(x.brut));
  }
  return m;
}
// Risk r1, r3, q1: onaya ve sete dayanan ikamelerin kullandığı miktar, satır başına (iptal edilen emir sayılmaz). Kalan hesabı ve iz
// listesi aynı fonksiyondan geçer: listenin toplamı kalandaki kullanılandır.
async function satirKullanimlari<T extends s.IkameSatiri>(db: Db, satirlar: readonly T[]): Promise<(T & { kullanim: number })[]> {
  const brut = await emrinBrutleri(db, satirlar.map((x) => x.uretimEmriId));
  return satirlar.map((x) => ({
    ...x, kullanim: ikameKullanimi(x.miktar === null ? null : Number(x.miktar), brut.get(`${String(x.uretimEmriId)}:${String(x.alternatifMalzemeNo)}`) ?? 0),
  }));
}
async function kullanilanlar(db: Db, onayIdleri: readonly number[], setIdleri: readonly number[]): Promise<{ onay: Map<number, number>; set: Map<number, number> }> {
  const onay = new Map<number, number>();
  const set = new Map<number, number>();
  if (onayIdleri.length === 0 && setIdleri.length === 0) return { onay, set };
  for (const x of await satirKullanimlari(db, await s.dayananIkameler(db, { onayIdleri, setIdleri }))) {
    if (x.onayId !== null) onay.set(x.onayId, (onay.get(x.onayId) ?? 0) + x.kullanim);
    if (x.setId !== null) set.set(x.setId, (set.get(x.setId) ?? 0) + x.kullanim);
  }
  return { onay, set };
}
const onayBilgisi = (o: UretimAlternatifi['onaylar'][number], setId: number, kullanilan: number): OnayBilgisi & { kullanilan: number } => ({ ...o, setId, kullanilan });

// UE-ALT okuma: emrin hammadde bileşenleri, ikameleri ve seçenekleri (koşul, onaylar, kalanlar, seçilemezse neden).
export async function emirAlternatifleri(db: Db, k: Kullanici, emirId: number): Promise<EmirAlternatifleriCevabi> {
  islemDenetle(k);
  const e = await s.ustEmirBul(db, emirId);
  if (e === null || e.malzemeNo === null) throw bulunamadi('Üretim emri bulunamadı.');
  const acik = acikEmirIhlali(e.durum, e.arsiv) === null;
  const brut = await emrinBrutleri(db, [emirId]);
  const ikameler = await s.emrinIkameSatirlari(db, emirId);
  const ihtiyacNolari = [...brut.keys()].map((x) => Number(x.split(':')[1]));
  const kartlar = await malzemeOzetleri(db, [...ihtiyacNolari, ...ikameler.flatMap((x) => [x.anaMalzemeNo, x.alternatifMalzemeNo])]);
  const alternatifeGecen = new Set(ikameler.map((x) => x.alternatifMalzemeNo));
  const anaNolari = [...new Set([...ikameler.map((x) => x.anaMalzemeNo), ...ihtiyacNolari.filter((n) => !alternatifeGecen.has(n))])]
    .filter((n) => kartlar.get(n)?.tur === 'hammadde').sort((a, b) => a - b);
  const baglam = await emirBaglami(db, e);
  const ppap = await ppapVar(db, e.malzemeNo);
  const siparisler = siparisCozucu === null ? [] : await siparisCozucu(db, emirId);
  const secenekler = new Map<number, UretimAlternatifi[]>();
  for (const n of anaNolari) {
    if (ikameler.some((x) => x.anaMalzemeNo === n)) continue;
    const yerler = [{ mamulNo: baglam.mamulNo, firmaId: baglam.firmaId, operasyonlar: await operasyonAdlari(db, emirId, n) }];
    secenekler.set(n, await uretimAlternatifleri(db, n, { bugun: baglam.bugun, yerler, gecmeyenDahil: true }));
  }
  const butun = [...secenekler.values()].flat();
  const onayIdleri = [...butun.flatMap((x) => x.onaylar.map((o) => o.id)), ...ikameler.flatMap((x) => (x.onayId === null ? [] : [x.onayId]))];
  const setIdleri = butun.flatMap((x) => (x.setId === null ? [] : [x.setId]));
  const kul = await kullanilanlar(db, onayIdleri, setIdleri);
  const firmalar = await firmaAdlari(db, butun.flatMap((x) => x.onaylar.map((o) => o.firmaId)));
  const secenekKartlari = await malzemeOzetleri(db, [...butun.map((x) => x.no), ...siparisler.map((x) => x.alternatifNo)]);
  const onayNolari = new Map(butun.flatMap((x) => x.onaylar.map((o) => [o.id, o.onayNo] as const)));
  const bilesenler = anaNolari.map((n) => {
    const ana = kartlar.get(n)!;
    const ikame = ikameler.find((x) => x.anaMalzemeNo === n);
    const ihtiyac = brut.get(`${String(emirId)}:${String(ikame?.alternatifMalzemeNo ?? n)}`) ?? 0;
    const sec: EmirAlternatifSecenegi[] = (secenekler.get(n) ?? []).map((x) => {
      const kart = secenekKartlari.get(x.no);
      const setKalan = x.setId === null ? null : kalan(x.setMiktarSiniri, kul.set.get(x.setId) ?? 0);
      const engel = x.kosul?.sonuc === 'gecmez' ? ALT.kosulDisi(x.kosul.nedenler.join(', ') || 'koşul dışı')
        : kart?.onayDurumu !== 'aktif' ? ALT.kartOnaysiz
          : !birimAyni(kart.birim, ana.birim) ? ALT.birimFarkli
            : setKalan !== null && setKalan < ihtiyac ? ALT.setSiniri(metin(setKalan), metin(ihtiyac)) : null;
      return {
        no: x.no, kod: x.kod, ad: x.ad, setId: x.setId, setAdi: x.setAdi, kosul: x.kosul, ekIslem: x.ekIslem, engel, ppap: ppap && x.kosul?.sonuc !== 'onay-ister',
        onaylar: x.kosul?.sonuc !== 'onay-ister' ? [] : x.onaylar.map((o) => {
          const kalanOnay = kalan(o.miktarSiniri, kul.onay.get(o.id) ?? 0);
          const neden = onayNedeni(onayBilgisi(o, x.setId!, 0), x.setId!, baglam)
            ?? (kalanOnay !== null && kalanOnay < ihtiyac ? ALT.onayKalani(metin(kalanOnay), metin(ihtiyac)) : null);
          return {
            id: o.id, onayNo: o.onayNo, firmaAd: firmalar.get(o.firmaId) ?? `#${String(o.firmaId)}`, baslangic: o.baslangic, bitis: o.bitis,
            kalan: kalanOnay === null ? null : metin(kalanOnay), neden, ozetDegisti: o.ozetDegisti,
          };
        }),
      };
    });
    // UE-ALT-13 (Risk r5): bu ana kart için alternatifle sipariş verilmiş ama emirde o alternatif yok: koşula uymadığı için bağlanmadı.
    const uymayan = siparisler.find((x) => x.anaNo === n && ikame?.alternatifMalzemeNo !== x.alternatifNo);
    const uymayanSecenek = uymayan === undefined ? undefined : sec.find((x) => x.no === uymayan.alternatifNo);
    return {
      anaNo: n, anaKod: ana.kod, anaAd: ana.ad, birim: ana.birim, ihtiyac: metin(ihtiyac), secenekler: sec,
      satinAlmaUymayan: uymayan === undefined ? null : {
        talepNo: uymayan.talepNo, alternatifKod: secenekKartlari.get(uymayan.alternatifNo)?.kod ?? `#${String(uymayan.alternatifNo)}`,
        neden: uymayanSecenek?.engel ?? (uymayanSecenek?.kosul?.nedenler.join(', ') || 'bu emrin üretim koşuluna uymuyor'),
      },
      ikame: ikame === undefined ? null : {
        alternatifNo: ikame.alternatifMalzemeNo, kod: kartlar.get(ikame.alternatifMalzemeNo)?.kod ?? `#${String(ikame.alternatifMalzemeNo)}`,
        kart: ikame.kart, kaynak: ikame.kaynak, zaman: ikame.zaman,
        onayNo: ikame.onayId === null ? null : onayNolari.get(ikame.onayId) ?? `#${String(ikame.onayId)}`,
        miktar: ikame.miktar, asim: ikame.miktar !== null && ihtiyac > Number(ikame.miktar),
        geriAlinir: acik && ikame.kaynak.startsWith(ELLE_KAYNAK),
      },
    };
  });
  return { emirId, surum: e.surum, acik, bilesenler };
}

// Koşul ve onay sırası: set kilidi, sonra onay kilidi (emir kilidinden sonra, sabit sıra; Risk r1). Satın alma yolu da bundan geçer.
async function setVeOnayKilitle(db: Db, setId: number | null, onayId: number | null): Promise<void> {
  if (setId !== null) await islemKilidiAl(db, 'uretim_emirleri_alternatif_seti', setId);
  if (onayId !== null) await islemKilidiAl(db, 'uretim_emirleri_alternatif_onayi', onayId);
}

interface SecimIstegi { anaNo: number; alternatifNo: number; onayId: number | null; belirsizKabul: boolean; kapsamDegistiKabul: boolean; ppapKabul: boolean; surum: number }

// UE-ALT 1-9: emirde elle alternatif seçimi. Emir kilitlenir, sürüm denetlenir; koşul emrin bağlamıyla yeniden hesaplanır.
export async function alternatifSec(db: Db, k: Kullanici, emirId: number, g: SecimIstegi): Promise<{ surum: number }> {
  const kisiId = islemDenetle(k);
  await ikameIcinEmriKilitle(db, emirId);
  const e = (await s.ustEmirBul(db, emirId))!;
  if (e.surum !== g.surum) throw cakisma('Emir başkası tarafından değiştirildi; yeniden açın.');
  const ihlal = acikEmirIhlali(e.durum, e.arsiv);
  if (ihlal !== null) throw cakisma(ihlal);
  const baglam = await emirBaglami(db, e);
  const yerler = [{ mamulNo: baglam.mamulNo, firmaId: baglam.firmaId, operasyonlar: await operasyonAdlari(db, emirId, g.anaNo) }];
  const secenek = (await uretimAlternatifleri(db, g.anaNo, { bugun: baglam.bugun, yerler, gecmeyenDahil: true })).find((x) => x.no === g.alternatifNo);
  if (secenek === undefined) throw cakisma(ALT.secenekDegil);
  await setVeOnayKilitle(db, secenek.setId, secenek.kosul?.sonuc === 'onay-ister' ? g.onayId : null);
  const miktar = (await emrinBrutleri(db, [emirId])).get(`${String(emirId)}:${String(g.anaNo)}`) ?? 0;
  const kul = await kullanilanlar(db, g.onayId === null ? [] : [g.onayId], secenek.setId === null ? [] : [secenek.setId]);
  const onay = g.onayId === null ? undefined : secenek.onaylar.find((o) => o.id === g.onayId);
  const kartlar = await malzemeOzetleri(db, [g.anaNo, g.alternatifNo]);
  const alt = kartlar.get(g.alternatifNo);
  const sonuc = secimDenetle({
    kosul: secenek.kosul, setId: secenek.setId, belirsizKabul: g.belirsizKabul, kapsamDegistiKabul: g.kapsamDegistiKabul,
    // Başka sete ait onay seçeneğin listesinde yoktur: kimlikle gelirse "başka set" nedeniyle reddedilir.
    onay: g.onayId === null ? null : onay === undefined
      ? { id: g.onayId, setId: -1, firmaId: 0, mamulNo: null, baslangic: '', bitis: null, miktarSiniri: null, iptal: false, ozetDegisti: false, kullanilan: 0 }
      : onayBilgisi(onay, secenek.setId!, kul.onay.get(onay.id) ?? 0),
    emir: baglam, miktar,
    set: secenek.setId === null ? null : { miktarSiniri: secenek.setMiktarSiniri, kullanilan: kul.set.get(secenek.setId) ?? 0 },
    anaKullanilan: await kullanim(db, emirId, g.anaNo),
    kart: { onayli: alt?.onayDurumu === 'aktif', birim: alt?.birim ?? null }, anaBirim: kartlar.get(g.anaNo)?.birim ?? null,
    ppap: await ppapVar(db, e.malzemeNo), ppapKabul: g.ppapKabul,
  });
  if (!sonuc.tamam) throw cakisma(sonuc.ileti);
  const kartMetni = secenek.setId === null ? null : { setId: secenek.setId, metin: [secenek.setAdi, secenek.ekIslem === null ? null : `Ek işlem: ${secenek.ekIslem}`].filter((x) => x !== null).join(' · ') };
  await bilesenIkamesiYap(db, kisiId, {
    uretimEmriId: emirId, anaNo: g.anaNo, alternatifNo: g.alternatifNo, kaynak: elleKaynak(sonuc.izler), kart: kartMetni,
    onayId: sonuc.onayId, miktar: metin(miktar),
  });
  return { surum: (await s.ustEmirBul(db, emirId))!.surum };
}

// UE-ALT 10: yalnız elle seçilen ikame, alternatif karttan çıkış ya da ayırma yoksa geri alınır; silinen satır denetim ekine girer (Risk r4).
export async function alternatifGeriAl(
  db: Db, k: Kullanici, emirId: number, g: { alternatifNo: number; surum: number }, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<{ surum: number }> {
  const kisiId = islemDenetle(k);
  await ikameIcinEmriKilitle(db, emirId);
  const e = (await s.ustEmirBul(db, emirId))!;
  if (e.surum !== g.surum) throw cakisma('Emir başkası tarafından değiştirildi; yeniden açın.');
  const ihlal = acikEmirIhlali(e.durum, e.arsiv);
  if (ihlal !== null) throw cakisma(ihlal);
  const ikame = (await s.emrinIkameSatirlari(db, emirId)).find((x) => x.alternatifMalzemeNo === g.alternatifNo);
  if (ikame === undefined) throw bulunamadi(ALT.ikameYok);
  if (!ikame.kaynak.startsWith(ELLE_KAYNAK)) throw cakisma(ALT.geriAlKaynak);
  if ((await kullanim(db, emirId, g.alternatifNo)) > 0) throw cakisma(ALT.geriAlKullanildi);
  await setVeOnayKilitle(db, ikame.setId, ikame.onayId);
  if (!(await bilesenIkamesiGeriAl(db, kisiId, { uretimEmriId: emirId, alternatifNo: g.alternatifNo, kaynakOnEki: ELLE_KAYNAK }))) throw cakisma(ALT.ikameYok);
  // Satır en çok 8 alan ve 512 bayttır: kaynak (en çok 200) ve kart özeti (en çok 400, 200'lük parçalar) ayrı satırlarda, kırpılmadan.
  const kartParcalari = ikame.kart === null ? [] : Array.from({ length: Math.ceil(ikame.kart.length / 200) }, (_, i) => ikame.kart!.slice(i * 200, i * 200 + 200));
  denetimEki([
    {
      olay: 'Alternatif geri alındı', anaNo: ikame.anaMalzemeNo, alternatifNo: ikame.alternatifMalzemeNo, onayId: ikame.onayId, miktar: ikame.miktar,
      setId: ikame.setId, kisiId: ikame.kisiId, zaman: ikame.zaman,
    },
    { kaynak: ikame.kaynak },
    ...kartParcalari.map((kart, i) => ({ kart, parca: i + 1 })),
  ]);
  return { surum: (await s.ustEmirBul(db, emirId))!.surum };
}

// Madde 11 (Risk e3, a7): satın alma siparişinden doğan ikame. Set kartında koşul emrin bağlamıyla yeniden denetlenir: geçmezse ikame
// yapılmaz (alternatif stokta kalır), onay isterse geçerli ve kalanı yeten onay kendiliğinden bağlanır (yoksa ikame yok), belirsizse
// ikame yapılır ve kaynakta iz kalır. Set dışı kartta bugünkü yol. Emir çağırandan önce kilitlenmiştir. Yetki denetlemez.
export type KosulluIkameSonucu = { yapildi: true } | { yapildi: false; neden: string };
export async function kosulluIkameYap(db: Db, kisiId: number, g: {
  uretimEmriId: number; anaNo: number; alternatifNo: number; kaynak: string; kart: { setId: number | null; metin: string } | null;
}): Promise<KosulluIkameSonucu> {
  const setId = g.kart?.setId ?? null;
  const e = await s.ustEmirBul(db, g.uretimEmriId);
  if (e === null) throw bulunamadi('Üretim emri bulunamadı.');
  // D6-V2: satın alma yolunda PPAP teyidi sorulmaz; müşteri onayına dayanmayan ikamenin kaynağına iz yazılır.
  const ppap = await ppapVar(db, e.malzemeNo);
  if (setId === null) {
    await bilesenIkamesiYap(db, kisiId, { ...g, kaynak: ppap ? `${g.kaynak}: ${IZ_PPAP}` : g.kaynak });
    return { yapildi: true };
  }
  const baglam = await emirBaglami(db, e);
  const yerler = [{ mamulNo: baglam.mamulNo, firmaId: baglam.firmaId, operasyonlar: await operasyonAdlari(db, g.uretimEmriId, g.anaNo) }];
  // Koşul setin kendisinindir (kullanım yerinden bağımsız); set silinmişse koşul okunamaz, satın almanın kabul ettiği kart bugünkü gibi geçer.
  const set = (await setKosulDurumu(db, g.anaNo, setId, { bugun: baglam.bugun, yerler })) ?? undefined;
  const kosul = set?.kosul ?? null;
  if (kosul?.sonuc === 'gecmez') return { yapildi: false, neden: kosul.nedenler.join(', ') || 'koşul dışı' };
  const izler: string[] = kosul?.sonuc === 'belirsiz' ? [IZ_BELIRSIZ] : [];
  let onayId: number | null = null;
  const miktar = (await emrinBrutleri(db, [g.uretimEmriId])).get(`${String(g.uretimEmriId)}:${String(g.anaNo)}`) ?? 0;
  await setVeOnayKilitle(db, setId, null);
  if (set !== undefined && set.setMiktarSiniri !== null) {
    const setKalan = kalan(set.setMiktarSiniri, (await kullanilanlar(db, [], [setId])).set.get(setId) ?? 0)!;
    if (setKalan < miktar) return { yapildi: false, neden: ALT.setSiniri(metin(setKalan), metin(miktar)) };
  }
  if (kosul?.sonuc === 'onay-ister' && set !== undefined) {
    const kul = await kullanilanlar(db, set.onaylar.map((o) => o.id), []);
    onayId = kendiligindenOnay(set.onaylar.map((o) => onayBilgisi(o, setId, kul.onay.get(o.id) ?? 0)), setId, baglam, miktar);
    if (onayId === null) return { yapildi: false, neden: 'geçerli müşteri onayı yok ya da kalanı yetmiyor' };
    await setVeOnayKilitle(db, null, onayId);
    if (set.onaylar.find((o) => o.id === onayId)?.ozetDegisti === true) izler.push(IZ_KAPSAM);
  }
  if (ppap && onayId === null) izler.push(IZ_PPAP);
  const kaynak = izler.length === 0 ? g.kaynak : `${g.kaynak}: ${izler.join('; ')}`;
  await bilesenIkamesiYap(db, kisiId, { ...g, kaynak, onayId, miktar: metin(miktar) });
  return { yapildi: true };
}

// 4280 D6a iz: alternatif kartının (set) emirlerdeki kullanımı. Ayrıntı onay bilgisidir: yalnız tanım yazan ya da emirde alternatif seçen
// görür (d3-1, D6-V4); uç da arar.
export async function alternatifKullanimlari(db: Db, k: Kullanici, setId: number): Promise<AlternatifKullanimlariCevabi> {
  if (!islemVarMi(k, 'malzemeler.tanim-yaz') && !islemVarMi(k, 'uretim-emirleri.duzenle')) throw yetkiYok();
  const satirlar = await satirKullanimlari(db, await s.setinIkameleri(db, setId));
  const kartlar = await malzemeOzetleri(db, satirlar.flatMap((x) => [x.anaMalzemeNo, x.alternatifMalzemeNo]));
  const kod = (no: number) => kartlar.get(no)?.kod ?? `#${String(no)}`;
  return {
    setId, toplam: metin(satirlar.reduce((t, x) => t + x.kullanim, 0)),
    satirlar: satirlar.map((x) => ({
      emirId: x.uretimEmriId, emirNo: x.emirNo, anaKod: kod(x.anaMalzemeNo), alternatifKod: kod(x.alternatifMalzemeNo), onayId: x.onayId,
      kullanim: metin(x.kullanim), kaynak: x.kaynak, zaman: x.zaman,
    })),
  };
}
