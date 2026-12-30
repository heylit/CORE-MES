import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { rastgeleUret } from '../tohum.ts';
import { durumOku } from './durum.ts';
import type { Durum } from './durum.ts';
import { hazirlikEksik } from './hazirlik.ts';
import { ISLEMLER, adimIstegi, islemBul } from './islemler.ts';
import type { Islem, Istek } from './islemler.ts';
import type { Bekleyen, KopyaVt } from './kopya.ts';
import { durulupDenetle, gonder, kurallariKos, lotlariOku, ortamAc, susanKurallar } from './kosucu.ts';
import { durumOzeti, ozetFarki } from './ozet.ts';
import type { Gonderim, Ihlal, Iz, Ortam, Sinanan } from './kosucu.ts';
import { ureticiAc } from './uretici.ts';
import type { Adim, Uretici } from './uretici.ts';

// cevap-kayboldu: komut yazarken bağlantı kopar, kişi aynı isteği yineler.
// sunucu-oldu: komut kalıcı olmadan sunucu öldürülür, açılınca istek yinelenir.
// vt-koptu: komut kalıcı olmadan veritabanı bağlantısı kesilir, istek yinelenir.
// ayni-anda: ikinci komut birincisi bitmeden gelir; iki sıra da denenir.
export const KESINTILER = ['cevap-kayboldu', 'sunucu-oldu', 'vt-koptu', 'ayni-anda', 'ayni-anda-ters'] as const;
export type KesintiTuru = (typeof KESINTILER)[number];

export interface KesintiSonucu {
  tur: KesintiTuru;
  tohum: number;
  hazirlik: Iz[];
  islemler: Adim[];
  // Sıralama izi: hangi istek ne zaman gitti, kim kimi bekletti, ne cevap geldi. Eşzamanlı bulgu bununla tekrarlanır.
  siralama: string[];
  // İki komut gerçekten kilitte karşılaştı mı; hayırsa bu deney eşzamanlılığı denemiş sayılmaz.
  beklemeGoruldu: boolean;
  ihlaller: Ihlal[];
  denetlenen: Record<string, number>;
  denenmedi: string | null;
  hazirlikEksik: boolean;
  sureMs: number;
}
export const COK_KAYIT = 'TEKRAR';
export const SUNUCU_KURALI = 'HTTP-5xx';
export const KILITLENME = 'KILIT';

const BEKLEME_MS = 8000;
const bekle = (ms: number): Promise<void> => new Promise((coz) => { setTimeout(coz, ms); });

// İki komutun ortak kaydı: aynı emir, iş, teslim ya da stok satırı.
const ADLAR = /^(uretimEmriId|isEmriId|pkgId|partiId|sayimId|kaynakEmirId|siparisSatirId|istekId|satirId)$/;
const ISTEK = 'istekId:';
export function dokunduklari(i: Istek, d: Durum): Set<string> {
  const s = new Set<string>();
  for (const m of i.yol.matchAll(/\/([a-z-]+)\/(\d+)/g)) s.add(`${m[1] ?? ''}:${m[2] ?? ''}`);
  const gez = (x: unknown): void => {
    if (Array.isArray(x)) { x.forEach(gez); return; }
    if (typeof x !== 'object' || x === null) return;
    for (const [ad, deger] of Object.entries(x)) {
      if (ADLAR.test(ad) && deger !== null) s.add(`${ad}:${String(deger)}`);
      gez(deger);
    }
  };
  gez(i.govde);
  for (const e of d.emirler) if (s.has(`adimli-emirler:${String(e.id)}`) || s.has(`uretimEmriId:${String(e.id)}`) || e.isler.some((x) => s.has(`pkgId:tmi-ie-${String(x.id)}`))) s.add(`emir:${String(e.id)}`);
  // İstek, arabadaki satırı ve iki depocunun aynı istek için aldığı mal tek kayıttır.
  for (const x of d.istekler) if (s.has(`malzeme-istekleri:${String(x.id)}`)) s.add(`istekId:${String(x.id)}`);
  for (const x of d.araba) if (s.has(`satirlar:${String(x.id)}`) || s.has(`satirId:${String(x.id)}`)) { s.add(`satirId:${String(x.id)}`); if (x.istekId !== null) s.add(`istekId:${String(x.istekId)}`); }
  // Canlı plan tektir: bütün plan komutları aynı kaydı değiştirir.
  if (i.yol.startsWith('/api/plan/')) s.add('plan');
  // Para fabrikasında tek firma, bir kasa ve bir banka vardır: her komut onlara dokunur.
  if (i.yol.startsWith('/api/finans/')) s.add('para');
  // Sevk kaleminin üç adı (bekleyen, depo çıkışı, taşıdığı iş) ve ürününün siparişi aynı kaydı değiştirir.
  for (const b of d.bekleyenler) if ([`bekleyenler:${String(b.id)}`, `kalemler:${String(b.id)}`, `depo-sevk:${String(b.id)}`, `isler:${String(b.isId)}`].some((x) => s.has(x))) { s.add(`bekleyenler:${String(b.id)}`); if (b.satisSatiriId !== null) s.add(`satis:${String(b.satisSatiriId)}`); }
  for (const x of d.satisSatirlari) if (s.has(`siparisler:${String(x.siparisId)}`)) s.add(`satis:${String(x.satirId)}`);
  // Sipariş satırı, talebi, gelen malı ve onun belgesi aynı alışın kayıtlarıdır.
  for (const x of d.alisSatirlari) if (i.yol.includes(x.talepId)) s.add(`siparisSatirId:${String(x.id)}`);
  for (const x of d.gelenMallar) if (x.siparisSatirId !== null && (s.has(`giris:${String(x.id)}`) || s.has(`mal-kabuller:${String(x.belgeId)}`))) s.add(`siparisSatirId:${String(x.siparisSatirId)}`);
  return s;
}

interface Kosu { o: Ortam; kopya: KopyaVt; tur: KesintiTuru | 'kesintisiz'; tohum: number; dizi: readonly Adim[] | null; islemler?: readonly Islem[] | undefined; s: KesintiSonucu; sonKayit?: Record<string, string> }

async function kos(a: Kosu): Promise<void> {
  const { o, s } = a;
  const r = rastgeleUret(a.tohum ^ 0x5f3759df);
  // Kayıtlı dizide adımlar bellidir: kesilen son adım (aynı anda gidenlerde son ikisi), öncekiler hazırlıktır.
  const { dizi } = a;
  let adim = 0;
  const uretici: Uretici = dizi === null ? ureticiAc(a.tohum, a.islemler) : {
    sonraki(b) {
      const x = dizi[adim];
      adim += 1;
      const istek = x === undefined ? null : adimIstegi(b, x, a.islemler ?? ISLEMLER);
      return x === undefined || istek === null ? null : { adim: x, istek };
    },
  };
  const lotlar = await lotlariOku(o);
  const bugun = tesisGunu(Date.now());
  let sira = 0;
  const kimlik = (ad: string): string => `bnz-${ad}-${String(sira += 1)}`;
  for (let i = dizi === null ? r.aralik(6, 30) : dizi.length - (a.tur === 'ayni-anda' || a.tur === 'ayni-anda-ters' ? 2 : 1); i > 0; i -= 1) {
    const x = uretici.sonraki({ d: await durumOku(o.vt), kimlik, bugun });
    if (x === null) break;
    const c = await gonder(o.istemci, x.istek);
    s.hazirlik.push({ adim: x.adim, sonuc: c.sonuc, ileti: c.ileti });
  }
  const susan = (): Set<string> => susanKurallar([...s.hazirlik.filter((x) => x.sonuc === 'kabul').map((x) => x.adim.islem), ...s.islemler.map((x) => x.islem)]);
  if ((await kurallariKos(o, 'her-adim', { susan: susan(), lotlar, denetlenen: s.denetlenen })).length > 0) { s.denenmedi = 'kayıt kesintiden önce bozuktu; rastgele dizinin bulgusudur'; return; }

  const d = await durumOku(o.vt);
  const ilk = uretici.sonraki({ d, kimlik, bugun });
  if (ilk === null) { hazirlikEksik(s, 'yapılabilir işlem kalmadı'); return; }
  let isler = [ilk];
  if (a.tur === 'ayni-anda' || a.tur === 'ayni-anda-ters') {
    const kayitlari = dokunduklari(ilk.istek, d);
    let ikinci = null;
    // Lot her depo komutunda ortaktır; tohumların yarısı aynı isteğe dokunan ikinci komutu arar, bulamazsa ilk ortak kayıtla yetinir.
    const istek = a.tohum % 2 === 1 && [...kayitlari].some((k) => k.startsWith(ISTEK));
    for (let i = 0; i < 60; i += 1) {
      const aday = uretici.sonraki({ d, kimlik, bugun });
      const ortak = aday === null ? [] : [...dokunduklari(aday.istek, d)].filter((k) => kayitlari.has(k));
      if (ortak.length === 0) continue;
      const aranan = !istek || ortak.some((k) => k.startsWith(ISTEK));
      if (ikinci === null || aranan) ikinci = aday;
      if (aranan) break;
    }
    if (ikinci === null) { hazirlikEksik(s, 'aynı kayda dokunan ikinci işlem yok'); return; }
    isler = a.tur === 'ayni-anda' ? [ilk, ikinci] : [ikinci, ilk];
  }
  s.islemler = isler.map((x) => x.adim);
  // Gövdesini okuyarak kuran istek, kapı kapanmadan okur; ikisi de aynı eski kaydı görmüş olur.
  const hazir = await Promise.all(isler.map(async ({ istek }): Promise<Istek> => {
    const govde = istek.govdeKur === undefined ? istek.govde : await istek.govdeKur(async (yol) => (await o.istemci.istek(istek.hesap, 'GET', yol)).govde);
    if (istek.govdeKur === undefined) await o.istemci.istek(istek.hesap, 'GET', '/api/oturum');
    return { hesap: istek.hesap, yontem: istek.yontem, yol: istek.yol, govde, ...(istek.onay === undefined ? {} : { onay: istek.onay }) };
  }));

  if (a.tur === 'kesintisiz') {
    await gonder(o.istemci, hazir[0] as Istek);
    a.sonKayit = durumOzeti(await durumOku(o.vt));
    return;
  }

  const kapi = await a.kopya.kapi(o.veritabani);
  let kapali = false;
  const birak = async (): Promise<void> => { if (kapali) { kapali = false; await kapi.birak(); s.siralama.push('kapı açıldı'); } };
  const ad = (n: number): string => `${String(n + 1)}:${s.islemler[n]?.islem ?? ''}`;
  try {
    const once = JSON.stringify(await durumOku(o.vt));
    await kapi.kilitle();
    kapali = true;
    const cevaplar: (Gonderim | null)[] = [];
    // Komut ya kilide takılır ya da takılmadan biter (ret).
    const gonderBekle = async (n: number, istek: Istek, no: string, enAz: number, koparMs?: number): Promise<{ sonuc: Promise<Gonderim>; bekleyenler: Bekleyen[] }> => {
      s.siralama.push(`${ad(n)} gitti`);
      const sonuc = gonder(o.istemci, istek, { kimlik: no, ...(koparMs === undefined ? {} : { koparMs }) }).then((c) => { cevaplar[n] = c; s.siralama.push(`${ad(n)} cevabı ${String(c.durum)} ${c.ileti}`.trim()); return c; });
      let bekleyenler: Bekleyen[] = [];
      for (const son = Date.now() + BEKLEME_MS; Date.now() < son; await bekle(20)) {
        bekleyenler = await kapi.bekleyenler();
        if (bekleyenler.length >= enAz || (cevaplar[n] ?? null) !== null) break;
      }
      s.siralama.push(...bekleyenler.map((b) => `pid ${String(b.pid)} bekliyor: ${b.bekletenler.map((p) => (p === kapi.pid ? 'kapı' : `pid ${String(p)}`)).join(', ')}`));
      return { sonuc, bekleyenler };
    };
    const kimlikler = hazir.map(() => crypto.randomUUID());
    const birinci = hazir[0] as Istek;
    const no = kimlikler[0] as string;
    let sonuclar: Gonderim[];

    if (hazir.length === 2) {
      const x = await gonderBekle(0, birinci, no, 1);
      const y = await gonderBekle(1, hazir[1] as Istek, kimlikler[1] as string, x.bekleyenler.length + 1);
      s.beklemeGoruldu = y.bekleyenler.some((b) => b.bekletenler.some((p) => p !== kapi.pid));
      await birak();
      sonuclar = await Promise.all([x.sonuc, y.sonuc]);
    } else {
      const x = await gonderBekle(0, birinci, no, 1, a.tur === 'cevap-kayboldu' ? 1500 : undefined);
      s.beklemeGoruldu = x.bekleyenler.length > 0;
      if (!s.beklemeGoruldu) {
        s.denenmedi = `komut kalıcı olma noktasına gelmedi: ${cevaplar[0]?.ileti ?? 'cevap yok'}`;
        s.hazirlikEksik = cevaplar[0]?.sonuc === 'ret';
        return;
      }
      if (a.tur === 'sunucu-oldu') { await o.sunucu.oldur(); s.siralama.push('sunucu öldürüldü'); }
      if (a.tur === 'vt-koptu') { for (const b of x.bekleyenler) await kapi.kes(b.pid); s.siralama.push('veritabanı bağlantısı kesildi'); }
      const ilkCevap = await x.sonuc;
      if (a.tur === 'cevap-kayboldu') {
        // Kişi beklemeden yeniden basar: ilk komut hâlâ sürüyordur.
        const y = gonder(o.istemci, birinci, { kimlik: no });
        await bekle(200);
        await birak();
        s.siralama.push(`${ad(0)} yinelendi: ${String((await y).durum)}`);
      }
      await birak();
      for (const son = Date.now() + BEKLEME_MS; Date.now() < son && (await kapi.bekleyenler()).length > 0;) await bekle(20);
      if (a.tur !== 'cevap-kayboldu') {
        if (ilkCevap.durum === 200) s.ihlaller.push({ kural: COK_KAYIT, yer: islemBul(s.islemler[0]?.islem ?? '').uc, beklenen: 'kalıcı olmayan komut kabul cevabı vermez', gelen: '200' });
        if (JSON.stringify(await durumOku(o.vt)) !== once) s.ihlaller.push({ kural: COK_KAYIT, yer: islemBul(s.islemler[0]?.islem ?? '').uc, beklenen: 'yarıda kalan komut hiç iz bırakmaz', gelen: 'kayıt değişti' });
      }
      if (a.tur === 'sunucu-oldu') { await o.yenidenAc(); s.siralama.push('sunucu yeniden açıldı'); }
      const tekrarlar: Gonderim[] = [];
      for (let i = 0; i < 2; i += 1) { const c = await gonder(o.istemci, birinci, { kimlik: no }); tekrarlar.push(c); s.siralama.push(`${ad(0)} yinelendi: ${String(c.durum)} ${c.ileti}`.trim()); }
      sonuclar = tekrarlar;
      a.sonKayit = durumOzeti(await durumOku(o.vt));
    }
    sonuclar.forEach((c, n) => {
      if (c.sonuc !== 'hata') return;
      const uc = islemBul(s.islemler[hazir.length === 2 ? n : 0]?.islem ?? '').uc;
      s.ihlaller.push({ kural: c.durum === 0 ? KILITLENME : SUNUCU_KURALI, yer: uc, beklenen: 'kabul ya da gerekçeli ret', gelen: `${String(c.durum)} ${c.ileti}` });
    });
  } finally {
    await birak();
    await kapi.kapat();
  }
  if (s.ihlaller.length > 0) return;
  s.ihlaller.push(...await kurallariKos(o, 'her-adim', { susan: susan(), lotlar, denetlenen: s.denetlenen }));
  if (s.ihlaller.length > 0) return;
  s.ihlaller.push(...(await durulupDenetle(o, { kimlik, susan: susan(), lotlar, denetlenen: s.denetlenen })).ihlaller);
}

export async function kesintiKos(a: { sinanan: Sinanan; kopya: KopyaVt; ad: string; tur: KesintiTuru; tohum: number; dizi?: readonly Adim[]; islemler?: readonly Islem[] }): Promise<KesintiSonucu> {
  const bas = Date.now();
  const s: KesintiSonucu = { tur: a.tur, tohum: a.tohum, hazirlik: [], islemler: [], siralama: [], beklemeGoruldu: false, ihlaller: [], denetlenen: {}, denenmedi: null, hazirlikEksik: false, sureMs: 0 };
  const o = await ortamAc(a.sinanan, a.kopya, a.ad);
  const kosu: Kosu = { o, kopya: a.kopya, tur: a.tur, tohum: a.tohum, dizi: a.dizi ?? null, islemler: a.islemler, s };
  try { await kos(kosu); } finally { await o.kapat(); }
  // Aynı hazırlık ve aynı istek, kesintisiz ve bir kez: kesinti ile yinelemenin sonucu bundan farklı olamaz.
  if (kosu.sonKayit !== undefined) {
    const o2 = await ortamAc(a.sinanan, a.kopya, a.ad);
    const olcu: Kosu = { o: o2, kopya: a.kopya, tur: 'kesintisiz', tohum: a.tohum, dizi: a.dizi ?? null, islemler: a.islemler, s: { ...s, hazirlik: [], islemler: [], siralama: [], ihlaller: [], denetlenen: {} } };
    try { await kos(olcu); } finally { await o2.kapat(); }
    if (olcu.sonKayit === undefined) s.denenmedi = 'kesintisiz ölçü alınamadı';
    else s.ihlaller.push(...ozetFarki(olcu.sonKayit, kosu.sonKayit).map((f) => ({ kural: COK_KAYIT, ...f })));
  }
  s.sureMs = Date.now() - bas;
  return s;
}
