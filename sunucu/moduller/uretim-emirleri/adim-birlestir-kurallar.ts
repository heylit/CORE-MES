import { kaynakSuresi, type IsEmriKaynakTuru, type KaynakRef } from './kurallar.ts';

// Rota açık emre yeniden uygulanınca bekleyen adımın değerleri üç yönlü birleşir: adımın geldiği revizyon, yeni revizyon ve emir. İki revizyon
// arasında değişen alan rotadan gelir; değişmeyen alan emirde olduğu gibi kalır (emirde düzeltilmiş süre, seçilmiş makine, fasona alınmış iş).
interface AdimAdayi { kaynak: { tur: 'makine' | 'kisi'; id: number }; ayarSuresiDk: string | null; birimSureDk: string | null }
// Alan adları iş emri girdisininkidir; hem rota adımı hem emirdeki adım bu biçimle gelir.
export interface AdimHali {
  opNo: number; ad: string; operasyonTipiId: number;
  kaynak: { tur: IsEmriKaynakTuru; id: number } | null; fasonFirmasiz?: boolean; istasyonId?: number | null; kontrolDisi?: boolean;
  ayarSuresiDk: string | null; birimSureDk: string | null; adaylar?: AdimAdayi[];
  terminGun: number | null; fasonTuru?: unknown; donusKontrolu?: unknown; kontrolBeklemeGun?: number | null; kontrolTuru?: unknown; muayeneSuresiSaat?: number | null;
}
export interface BirlesmisAdim<T> {
  adim: T; satirlar: string[];
  // Emirde seçili makine ya da kişi, rotadakinden başkayken kaldı; satırı emir başına bir kez yazılır.
  kaynakKorundu: boolean;
  // Yer (ya da fason bilgisi) emirden geldi ve rotadakinden başka: emrin kurallarını bozarsa rotadakine dönülebilir.
  yerKorundu: boolean;
}

const FASON_BILGISI = ['terminGun', 'fasonTuru', 'donusKontrolu', 'kontrolBeklemeGun', 'kontrolTuru', 'muayeneSuresiSaat'] as const;
const ayni = (a: string | null, b: string | null) => (a === null || b === null ? a === b : Number(a) === Number(b));
const dk = (x: string | null) => (x === null ? 'boş' : `${String(Number(x)).replace('.', ',')} dk`);
const fasonda = (h: AdimHali) => h.kaynak?.tur === 'fason' || h.fasonFirmasiz === true;
const yeri = (h: AdimHali) => `${h.kaynak === null ? '' : `${h.kaynak.tur}:${String(h.kaynak.id)}`}|${String(h.istasyonId ?? '')}|${String(h.fasonFirmasiz === true)}|${String(h.kontrolDisi === true)}`;
const kaynagi = (h: AdimHali) => (h.kaynak === null ? '' : `${h.kaynak.tur}:${String(h.kaynak.id)}`);
const ref = (k: AdimHali['kaynak']): KaynakRef => ({ makineId: k?.tur === 'makine' ? k.id : null, kisiId: k?.tur === 'kisi' ? k.id : null });
const adayAnahtari = (a: AdimAdayi) => `${a.kaynak.tur}:${String(a.kaynak.id)}`;
const ayniAdaylar = (a: readonly AdimAdayi[], b: readonly AdimAdayi[]) => a.length === b.length && a.every((x) => {
  const y = b.find((z) => adayAnahtari(z) === adayAnahtari(x));
  return y !== undefined && ayni(x.ayarSuresiDk, y.ayarSuresiDk) && ayni(x.birimSureDk, y.birimSureDk);
});

interface SureHali { ayarSuresiDk: string | null; birimSureDk: string | null; adaylar: AdimAdayi[]; bulundu: 'ana' | 'aday' | 'yok' }
// Rotanın süresi ve adayları, emirde seçili kaynakla (aday seçilince süreler yer değiştirir). Rotada olmayan kaynak rotanın süresini kullanır.
function seciliyle(rota: AdimHali, secili: AdimHali['kaynak']): SureHali {
  const adaylar = rota.adaylar ?? [], sure = { ayarSuresiDk: rota.ayarSuresiDk, birimSureDk: rota.birimSureDk };
  if (secili === null || kaynagi(rota) === `${secili.tur}:${String(secili.id)}`) return { ...sure, adaylar, bulundu: 'ana' };
  const takas = kaynakSuresi({ ...ref(rota.kaynak), ...sure }, ref(secili), adaylar.map((a) => ({ ...ref(a.kaynak), ayarSuresiDk: a.ayarSuresiDk, birimSureDk: a.birimSureDk })));
  if (takas === null) return { ...sure, adaylar, bulundu: 'yok' };
  const giren = takas.girenAday === null || rota.kaynak === null || rota.kaynak.tur === 'fason' ? [] : [{ kaynak: { tur: rota.kaynak.tur, id: rota.kaynak.id }, ...sure }];
  return { ...takas.sure, adaylar: [...adaylar.filter((a) => adayAnahtari(a) !== `${secili.tur}:${String(secili.id)}`), ...giren], bulundu: 'aday' };
}

// siparisli: açık siparişi ya da yazılmış gidişi olan fason adım; işi firmadadır, yeri rota değişse de değişmez. yerRotadan: emirdeki yerin
// kullanılamama nedeni (kaynak artık kullanılamıyor ya da emrin kuralını bozuyor).
export function adimBirlestir<T extends AdimHali>(g: {
  eski: AdimHali; yeni: T; emir: AdimHali; siparisli: boolean; yerRotadan?: 'gecersiz' | 'kural' | null;
}): BirlesmisAdim<T> {
  const { eski, yeni, emir } = g, op = `OP ${String(yeni.opNo)}`;
  const satirlar: string[] = [];
  const tipDegisti = eski.operasyonTipiId !== yeni.operasyonTipiId, yerDegisti = yeri(eski) !== yeri(yeni);
  const ad = tipDegisti || eski.ad !== yeni.ad ? yeni.ad : emir.ad, operasyonTipiId = tipDegisti ? yeni.operasyonTipiId : emir.operasyonTipiId;
  if (ad !== yeni.ad) satirlar.push(`${op}: emirdeki ad korundu`);
  if (operasyonTipiId !== yeni.operasyonTipiId) satirlar.push(`${op}: emirdeki operasyon tipi korundu, kontrol listesi rotadan geldi`);
  const temel: T = { ...yeni, ad, operasyonTipiId };
  const emirdekiYer = { kaynak: emir.kaynak, istasyonId: emir.istasyonId ?? null, fasonFirmasiz: emir.fasonFirmasiz === true };
  const fasonBilgisi = Object.fromEntries(FASON_BILGISI.map((a) => [a, emir[a] ?? null]));
  const rotadan = (): BirlesmisAdim<T> => ({ adim: temel, satirlar, kaynakKorundu: false, yerKorundu: false });

  if (g.siparisli) {
    const bilgiDegisti = FASON_BILGISI.some((a) => (eski[a] ?? null) !== (yeni[a] ?? null));
    if (tipDegisti || yerDegisti) satirlar.push(`${op}: siparişi açık, yeri değişmedi; siparişi kontrol edin.`);
    else if (bilgiDegisti) satirlar.push(`${op}: siparişi açık, fason bilgisi değişmedi; siparişi kontrol edin.`);
    return { adim: { ...temel, ...emirdekiYer, ...fasonBilgisi, kontrolDisi: false, ayarSuresiDk: null, birimSureDk: null, adaylar: [] }, satirlar, kaynakKorundu: false, yerKorundu: false };
  }
  if (tipDegisti || yerDegisti) return rotadan();
  if (g.yerRotadan != null) {
    satirlar.push(g.yerRotadan === 'gecersiz' ? `${op}: emirdeki kaynak artık kullanılamıyor, rotadaki yer yazıldı` : `${op}: emirdeki yer yeni rotaya uymuyor, rotadaki yer yazıldı`);
    return rotadan();
  }
  const rotaFasonda = fasonda(yeni);

  if (fasonda(emir)) {
    if (!rotaFasonda) {
      satirlar.push(`${op}: emirdeki yer korundu (fason)`);
      if (!ayni(eski.ayarSuresiDk, yeni.ayarSuresiDk)) satirlar.push(`${op} firmada; yeni hazırlık süresi (${dk(yeni.ayarSuresiDk)}) içeri alınırsa elle yazılır`);
      if (!ayni(eski.birimSureDk, yeni.birimSureDk)) satirlar.push(`${op} firmada; yeni süre (${dk(yeni.birimSureDk)}) içeri alınırsa elle yazılır`);
      return { adim: { ...temel, ...emirdekiYer, ...fasonBilgisi, ayarSuresiDk: null, birimSureDk: null, adaylar: [] }, satirlar, kaynakKorundu: false, yerKorundu: true };
    }
    if (yeni.kaynak !== null && kaynagi(emir) !== kaynagi(yeni)) satirlar.push(`${op}: emirdeki yer korundu (fason)`);
    const bilgi = Object.fromEntries(FASON_BILGISI.map((a) => [a, (eski[a] ?? null) === (yeni[a] ?? null) ? emir[a] ?? null : yeni[a] ?? null]));
    if (bilgi['terminGun'] !== yeni.terminGun) satirlar.push(`${op}: emirdeki termin günü korundu (rotada ${yeni.terminGun === null ? 'boş' : `${String(yeni.terminGun)} gün`})`);
    return { adim: { ...temel, ...emirdekiYer, ...bilgi, ayarSuresiDk: null, birimSureDk: null, adaylar: [] }, satirlar, kaynakKorundu: false, yerKorundu: false };
  }

  const once = seciliyle(eski, emir.kaynak), sonra = seciliyle(yeni, emir.kaynak);
  if (once.bulundu === 'aday' && sonra.bulundu === 'yok') {
    satirlar.push(`${op}: emirdeki kaynak yeni rotada yok, rotadaki yer yazıldı`);
    return rotadan();
  }
  const ayarSuresiDk = ayni(once.ayarSuresiDk, sonra.ayarSuresiDk) ? emir.ayarSuresiDk : sonra.ayarSuresiDk;
  const birimSureDk = ayni(once.birimSureDk, sonra.birimSureDk) ? emir.birimSureDk : sonra.birimSureDk;
  const adaylar = ayniAdaylar(once.adaylar, sonra.adaylar) ? emir.adaylar ?? [] : sonra.adaylar;
  const yerFarkli = kaynagi(emir) !== kaynagi(yeni) || (emir.kaynak === null && (emir.istasyonId ?? null) !== (yeni.istasyonId ?? null));
  if (rotaFasonda) satirlar.push(`${op}: emirdeki yer korundu (içeride)`);
  else {
    if (yerFarkli && emir.kaynak === null) satirlar.push(`${op}: ${yeni.kaynak === null ? 'emirdeki istasyon korundu' : 'emirde makine seçilmemiş, öyle kaldı'}`);
    if (!ayni(ayarSuresiDk, sonra.ayarSuresiDk)) satirlar.push(`${op}: emirdeki hazırlık süresi korundu (rotada ${dk(sonra.ayarSuresiDk)})`);
    if (!ayni(birimSureDk, sonra.birimSureDk)) satirlar.push(`${op}: emirdeki süre korundu (rotada ${dk(sonra.birimSureDk)})`);
    if (emir.kaynak !== null && !ayniAdaylar(adaylar, sonra.adaylar)) satirlar.push(`${op}: emirdeki aday listesi korundu`);
  }
  return {
    adim: { ...temel, ...emirdekiYer, ...(rotaFasonda ? fasonBilgisi : {}), ayarSuresiDk, birimSureDk, adaylar }, satirlar,
    kaynakKorundu: yerFarkli && !rotaFasonda && emir.kaynak !== null, yerKorundu: yerFarkli || rotaFasonda,
  };
}

// Emirde elle verilmişken birleşmede rotadakiyle değişen değerler; onaydan önce söylenir. Elle verilmemiş değer sayılmaz.
export interface EzilenDegerler { yer: boolean; hazirlik: [string, string] | null; sure: [string, string] | null; termin: [string, string] | null }
export function ezilenDegerler(g: { eski: AdimHali; emir: AdimHali; son: AdimHali }): EzilenDegerler | null {
  const { eski, emir, son } = g, once = seciliyle(eski, emir.kaynak);
  const nerede = (h: AdimHali) => kaynagi(h) || (h.fasonFirmasiz === true ? 'fason' : `istasyon:${String(h.istasyonId ?? '')}`);
  const sure = (e: string | null, m: string | null, s: string | null): [string, string] | null => (fasonda(emir) || ayni(e, m) || ayni(m, s) ? null : [dk(m), dk(s)]);
  const gun = (x: number | null) => (x === null ? 'boş' : `${String(x)} gün`);
  const r: EzilenDegerler = {
    yer: nerede(emir) !== nerede(eski) && nerede(son) !== nerede(emir),
    hazirlik: sure(once.ayarSuresiDk, emir.ayarSuresiDk, son.ayarSuresiDk), sure: sure(once.birimSureDk, emir.birimSureDk, son.birimSureDk),
    termin: !fasonda(emir) || eski.terminGun === emir.terminGun || emir.terminGun === son.terminGun ? null : [gun(emir.terminGun), gun(son.terminGun)],
  };
  return r.yer || r.hazirlik !== null || r.sure !== null || r.termin !== null ? r : null;
}

// Korunan yerler emrin kuralını bozuyorsa (fasonu içeri alınmış adımın ardına dış kontrol gelmesi gibi) bozan adımın yeri rotadan yazılır. Ölçü
// ilk ihlali söyler; onu değiştiren en sondaki adım döner, hiçbiri değiştirmiyorsa sondan başlayarak hepsi.
export function yerleriUydur<T>(adimlar: readonly T[], donebilir: (a: T) => boolean, rotadaki: (a: T) => T, ihlal: (l: readonly T[]) => string | null): T[] {
  let l = [...adimlar];
  for (;;) {
    const simdi = ihlal(l);
    const adaylar = simdi === null ? [] : l.flatMap((a, i) => (donebilir(a) ? [i] : [])).reverse();
    if (adaylar.length === 0) return l;
    const dondur = (i: number) => l.map((a, n) => (n === i ? rotadaki(a) : a));
    l = dondur(adaylar.find((i) => ihlal(dondur(i)) !== simdi) ?? adaylar[0]!);
  }
}

// Plan, elle yerleştirilen işi rota tezgâhını değiştirse de eski tezgâhında tutar ve canlıya alınınca iş emrine onu yazar.
export const tezgahDegistiSatiri = (opNolar: readonly number[]): string => `OP ${opNolar.join(', ')}: tezgâhı değişti; planda elle yerleştirildiyse eski tezgâhında durur, Kokpit'te taşıyın`;
export const kaynakKorunduSatiri = (adet: number): string => `${String(adet)} adımda emirdeki makine ya da kişi korundu`;
