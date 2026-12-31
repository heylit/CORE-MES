import pg from 'pg';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { DENETCI_KULLANICISI, denetciAc } from '../denetci/denetci.ts';
import { pgVt } from '../denetci/kural.ts';
import type { DenetciVt, KuralSonucu } from '../denetci/kural.ts';
import type { Denetci } from '../denetci/denetci.ts';
import { alan } from '../senaryolar/uretim.ts';
import { isiBitir } from './bitir.ts';
import type { Bitirme } from './bitir.ts';
import { yeniIsleriPlanla } from './dunya.ts';
import { durumOku } from './durum.ts';
import type { Durum } from './durum.ts';
import { artikPayi, durul } from './durulma.ts';
import { istemciAc } from './istemci.ts';
import type { IstekSecenegi, Istemci } from './istemci.ts';
import { adimIstegi, islemBul } from './islemler.ts';
import type { Islem, Istek } from './islemler.ts';
import type { KopyaVt, Tetik } from './kopya.ts';
import { lotuSec } from './lot-islemleri.ts';
import { sunucuAc } from './sunucu.ts';
import type { Sunucu } from './sunucu.ts';
import type { Adim, Uretici } from './uretici.ts';

export interface Sinanan {
  // Sınanan sürümün çalışma ağacı ve onun göçüyle kurulmuş fabrika veritabanı.
  kok: string;
  dunya: string;
  parola: string;
  // Kopyada kapatılan veritabanı bekçileri; yalnız denetçinin sınavında kullanılır (`bozmalar.ts`).
  kapaliTetikler?: readonly Tetik[];
  // Karşılaştırılan eski sürüm: denetçinin aradığı tablo ya da uç o sürümde yoksa kural atlanır. Bugünkü sürümde koşamayan kural hatadır.
  eskiSurum?: true;
}
export interface Ihlal { kural: string; yer: string; beklenen: string; gelen: string }
export type AdimSonucu = 'kabul' | 'ret' | 'atlandi' | 'hata';
export interface Iz { adim: Adim; sonuc: AdimSonucu; ileti: string }
export interface DiziSonucu {
  izler: Iz[];
  ihlaller: Ihlal[];
  // Hangi kural kaç kayda baktı; 0 ise o kural bu dizide denenmedi.
  denetlenen: Record<string, number>;
  // Durulunca kuralları koşmadıysa nedeni.
  durulmadi: string[];
  // Dizideki bir işlemin susturduğu kurallar; bu dizide denenmemiş sayılır.
  susan: string[];
  // İşi sona götürme yapıldıysa kaç komut kabul gördü ve hangi emir bitmedi.
  bitirme: Bitirme | null;
  sureMs: number;
}
export const SUNUCU_HATASI = 'HTTP-5xx';
// Adı konmamış kısıt ihlalinin genel cevabı. Dizinin istekleri düzgündür: ürünün yazdığı satırı veritabanı geri çevirmiştir; terminal bunu olağan ret gibi gösterir.
const ADSIZ_KISIT = /^Girilen değerler kabul edilmedi\./;
export const sunucuHatasiMi = (c: { sonuc: string; ileti: string }): boolean => c.sonuc === 'hata' || ADSIZ_KISIT.test(c.ileti);
// Sunucunun söylediği sayıya bakan kurallar: ihlalde kaydın kendisi sağlamdır, iş sona götürülür ve kayıt kuralları da bakar.
const SUNUCU_SAYISI: ReadonlySet<string> = new Set(['K12', 'K17']);

export interface Ortam {
  sunucu: Sunucu;
  istemci: Istemci;
  eskiSurum: boolean;
  vt: DenetciVt;
  denetci: Denetci;
  veritabani: string;
  // Öldürülen sunucuyu aynı kayıtlarla yeniden açar.
  yenidenAc(): Promise<void>;
  // `sakla`: veritabanı silinmez, sonraki kopyaların kaynağı olur.
  kapat(sakla?: true): Promise<void>;
}

export async function ortamAc(s: Sinanan, kopya: KopyaVt, ad: string, env: Record<string, string | undefined> = process.env): Promise<Ortam> {
  const veritabani = await kopya.ac(s.dunya, ad, s.kapaliTetikler);
  const sunucu = await sunucuAc({ kok: s.kok, veritabani, env });
  const istemci = istemciAc(sunucu.adres, s.parola);
  // Sunucunun sayısını kayıtla karşılaştıran kurallar yöneticinin gördüğünü okur; sunucu yeniden açılınca da son istemciyi kullanır.
  const denetci = await denetciAc(env, veritabani, async (yol) => {
    const c = await o.istemci.istek('ornek.yonetici', 'GET', yol);
    if (c.durum !== 200) throw new Error(`GET ${yol}: ${String(c.durum)} ${JSON.stringify(c.govde).slice(0, 200)}`);
    return c.govde;
  });
  const b = new pg.Client({
    host: env['TMIV2_PG_HOST'] ?? '127.0.0.1', port: Number(env['TMIV2_PG_PORT'] ?? '5432'), database: veritabani, user: DENETCI_KULLANICISI,
    password: env['TMIV2_ROBOT_DENETCI_PAROLASI'], application_name: 'tmiv2-zorlama-durum',
  });
  await b.connect();
  const o: Ortam = {
    sunucu, istemci, denetci, veritabani, eskiSurum: s.eskiSurum === true, vt: pgVt(b),
    async yenidenAc() {
      o.istemci.kapat();
      o.sunucu = await sunucuAc({ kok: s.kok, veritabani, env });
      o.istemci = istemciAc(o.sunucu.adres, s.parola);
    },
    async kapat(sakla) {
      o.istemci.kapat();
      await denetci.kapat();
      await b.end();
      await o.sunucu.kapat();
      if (sakla !== true) await kopya.sil(veritabani);
    },
  };
  return o;
}

// Terminalin kaydı 200 ile reddedilir; neden cevabın içindedir.
const redIletisi = (govde: unknown): string | null => { const red = alan(govde, 'reddedilen'); return Array.isArray(red) && red.length > 0 ? String(alan(red[0], 'ileti')) : null; };
export interface Gonderim { sonuc: AdimSonucu; ileti: string; durum: number; govde: unknown }
export async function gonder(i: Istemci, x: Istek, secenek: IstekSecenegi = {}): Promise<Gonderim> {
  const govde = x.govdeKur === undefined ? x.govde : await x.govdeKur(async (yol) => (await i.istek(x.hesap, 'GET', yol)).govde);
  let c = await i.istek(x.hesap, x.yontem, x.yol, govde, secenek);
  if (x.onay !== undefined && alan(c.govde, 'kod') === 'ONAY_GEREKLI') c = await i.istek(x.hesap, x.yontem, x.yol, { ...(govde as Record<string, unknown>), ...x.onay(alan(c.govde, 'ayrinti')) }, secenek);
  const lotla = await lotuSec(i, { ...x, govde }, redIletisi(c.govde) ?? '');
  if (lotla !== null) c = await i.istek(x.hesap, x.yontem, x.yol, lotla, secenek);
  const red = redIletisi(c.govde);
  const reddedildi = red !== null;
  const ileti = reddedildi ? red : c.durum === 200 ? '' : String(alan(c.govde, 'mesaj') ?? JSON.stringify(c.govde)).slice(0, 300);
  return { ...c, ileti, sonuc: c.durum >= 500 || c.durum === 0 ? 'hata' : c.durum === 200 && !reddedildi ? 'kabul' : 'ret' };
}

// Statü, lot ve emir numarası dizi kısalınca değişir; satırın kendisi değişmez. Karşılaştırma bu adla yapılır, rapora ham metin de yazılır.
export function yerAdi(yer: string, d: Durum, dunyaLotlari: ReadonlySet<string>): string {
  let ad = yer.replace(/statü (\d+)/g, (tam, id: string) => { const op = d.statuler.find((s) => s.id === Number(id))?.opNo; return op === undefined ? tam : `statü OP ${String(op)}`; });
  ad = ad.replace(/lot ([^,\s]+)/g, (tam, lot: string) => (dunyaLotlari.has(lot) ? tam : 'lot yeni'));
  ad = ad.replace(/\b(hareket|mal kabul|hatalı kaydı|teslim|malzeme isteği|geri alınan) [A-Z0-9-]*\d+/g, '$1');
  const kokler = d.emirler.filter((e) => e.ustId === null);
  for (const e of [...d.emirler].sort((x, y) => y.no.length - x.no.length)) {
    let kok = e;
    for (let i = 0; i < 20 && kok.ustId !== null; i += 1) kok = d.emirler.find((x) => x.id === kok.ustId) ?? { ...kok, ustId: null };
    ad = ad.replaceAll(e.no, `${String(kokler.findIndex((x) => x.id === kok.id) + 1)}${e.ustId === null ? '' : ' kolu'}`);
  }
  return ad;
}

const ihlalleri = (sonuclar: readonly KuralSonucu[], ad: (yer: string) => string): Ihlal[] => {
  const bozuk = sonuclar.find((s) => s.sonuc === 'kosmadi');
  if (bozuk !== undefined) throw new Error(`Denetçi koşmadı (${bozuk.no}): ${bozuk.ileti ?? ''}`);
  return sonuclar.flatMap((s) => s.bulgular.map((b) => ({ kural: s.no, yer: ad(b.yer), beklenen: b.beklenen, gelen: b.gelen })));
};

// İşi durultup bütün kuralları koşar. Döndürdüğü ihlaller açıklanan eksileri ve susan kuralları içermez.
export async function durulupDenetle(o: Ortam, a: { kimlik: (ad: string) => string; susan: ReadonlySet<string>; lotlar: ReadonlySet<string>; denetlenen: Record<string, number> }): Promise<{ ihlaller: Ihlal[]; kalan: string[] }> {
  const durulma = await durul({
    vt: o.vt, kimlik: a.kimlik,
    yap: async (istek) => { const c = await gonder(o.istemci, istek); return { kabul: c.sonuc === 'kabul', ileti: c.ileti }; },
  });
  const statuNo = (yer: string): number | null => { const m = /statü (\d+)/.exec(yer); return m === null ? null : Number(m[1]); };
  // Eksisi kapatılamayan statü K1'de nasıl açıklanıyorsa biten emirde de öyledir; istasyonda kalan artı, sayılmadan bitirilen adet kadardır.
  const artigi = artikPayi(durulma.sayilmayan);
  const bitende = (emir: string, ham: string, miktar: number): boolean =>
    (miktar < 0 ? durulma.sayilmayan.has(emir) && durulma.aciklananStatuler.has(statuNo(ham)) : artigi(emir, miktar));
  const aciklandi = (i: Ihlal, ham: string): boolean => {
    if (i.kural === 'K1') return durulma.aciklananStatuler.has(statuNo(ham));
    const emir = /^emir ([^,]+)/.exec(ham)?.[1] ?? '';
    return (i.kural === 'K3' || i.kural === 'K5') && durulma.erkenEmirler.has(emir) || i.kural === 'K5' && bitende(emir, ham, Number(i.gelen));
  };
  return { kalan: durulma.kalan, ihlaller: await kurallariKos(o, 'durulunca', a, (i, ham) => !aciklandi(i, ham)) };
}

export async function kurallariKos(o: Ortam, an: 'her-adim' | 'durulunca', a: { susan: ReadonlySet<string>; lotlar: ReadonlySet<string>; denetlenen: Record<string, number> }, suz: (i: Ihlal, hamYer: string) => boolean = () => true): Promise<Ihlal[]> {
  const sonuclar = (await o.denetci.kos({ an })).filter((x) => !(o.eskiSurum && x.sonuc === 'kosmadi' && /does not exist|: 40[034] /.test(x.ileti ?? '')));
  for (const x of sonuclar) a.denetlenen[x.no] = Math.max(a.denetlenen[x.no] ?? 0, x.denetlenen);
  if (sonuclar.every((x) => x.sonuc === 'gecti' || x.sonuc === 'denenmedi')) return [];
  const d = await durumOku(o.vt);
  const ham = ihlalleri(sonuclar, (y) => y);
  return ihlalleri(sonuclar, (y) => yerAdi(y, d, a.lotlar)).filter((i, n) => !a.susan.has(i.kural) && suz(i, ham[n]?.yer ?? ''));
}

export const lotlariOku = async (o: Ortam): Promise<Set<string>> => new Set((await o.vt.sorgu<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE lot_no IS NOT NULL')).map((x) => x.no));
export const susanKurallar = (islemler: readonly string[]): Set<string> => new Set(islemler.flatMap((x) => islemBul(x).susturur ?? []));

export type Kaynak = ({ uretici: Uretici; adimSayisi: number } | { dizi: readonly Adim[]; islemler: readonly Islem[] }) & { bitir?: boolean };
// Tohumların yarısında karışıklıktan sonra iş sona götürülür; ötekilerde dizi yarıda kalır ve daha çok tohum denenir.
export const bitirilirMi = (tohum: number): boolean => tohum % 2 === 0;

type Yap = (istek: Istek) => Promise<{ kabul: boolean; ileti: string }>;
export async function sonaGotur(o: Ortam, a: { bugun: string; kimlik: (ad: string) => string; yap: Yap; sevksiz?: true }): Promise<Bitirme> {
  const tezgahlar = await o.vt.sorgu<{ id: number; istasyon: number }>("SELECT id, istasyon_id AS istasyon FROM makine WHERE kod LIKE 'BNZ-Z-%' ORDER BY id");
  const istasyonlar = [...new Set(tezgahlar.map((t) => t.istasyon))].map((i) => tezgahlar.filter((t) => t.istasyon === i).map((t) => t.id));
  return await isiBitir({ ...a, vt: o.vt, planla: async (isler) => await yeniIsleriPlanla(o.istemci, isler, istasyonlar), durul: async () => { await durul({ vt: o.vt, kimlik: a.kimlik, yap: a.yap }); } });
}

// Her adımdan sonra her-adım kuralları, dizi bitince iş durultulup hepsi koşar. İlk ihlalde durur: sonrası bozuk kaydın üstüne kurulur.
export async function diziKos(o: Ortam, k: Kaynak, bugun = tesisGunu(Date.now())): Promise<DiziSonucu> {
  const bas = Date.now();
  const s: DiziSonucu = { izler: [], ihlaller: [], denetlenen: {}, durulmadi: [], susan: [], bitirme: null, sureMs: 0 };
  const lotlar = await lotlariOku(o);
  let sira = 0;
  const kimlik = (ad: string): string => `bnz-${ad}-${String(sira += 1)}`;
  const susanlar = (): Set<string> => susanKurallar(s.izler.filter((i) => i.sonuc === 'kabul').map((i) => i.adim.islem));
  const bitir = (): DiziSonucu => { s.sureMs = Date.now() - bas; return s; };
  const uygula = async (adim: Adim, istek: Istek): Promise<void> => {
    const c = await gonder(o.istemci, istek);
    s.izler.push({ adim, sonuc: c.sonuc, ileti: c.ileti });
    if (sunucuHatasiMi(c)) s.ihlaller.push({ kural: SUNUCU_HATASI, yer: islemBul(adim.islem).uc, beklenen: 'kabul ya da gerekçeli ret', gelen: `${String(c.durum)} ${c.ileti}` });
  };

  const uzunluk = 'dizi' in k ? k.dizi.length : k.adimSayisi;
  for (let i = 0; i < uzunluk; i += 1) {
    const b = { d: await durumOku(o.vt), kimlik, bugun };
    let x: { adim: Adim; istek: Istek } | null;
    if ('dizi' in k) {
      const adim = k.dizi[i] as Adim;
      const istek = adimIstegi(b, adim, k.islemler);
      if (istek === null) { s.izler.push({ adim, sonuc: 'atlandi', ileti: 'uygun kayıt yok' }); continue; }
      x = { adim, istek };
    } else {
      x = k.uretici.sonraki(b);
      if (x === null) break;
    }
    await uygula(x.adim, x.istek);
    // Reddedilen istek kaydı değiştirmemelidir; o yüzden retten sonra da bakılır.
    s.ihlaller.push(...await kurallariKos(o, 'her-adim', { susan: susanlar(), lotlar, denetlenen: s.denetlenen }));
    if (s.ihlaller.length > 0) return bitir();
  }

  const denetim = { kimlik, lotlar, denetlenen: s.denetlenen };
  const denetle = async (): Promise<void> => {
    const son = await durulupDenetle(o, { ...denetim, susan: susanlar() });
    s.durulmadi = son.kalan;
    s.ihlaller.push(...son.ihlaller);
  };
  await denetle();
  s.susan = [...susanlar()].sort();
  if (k.bitir !== true || s.ihlaller.some((i) => !SUNUCU_SAYISI.has(i.kural))) return bitir();
  const yap: Yap = async (istek) => {
    const c = await gonder(o.istemci, istek);
    if (sunucuHatasiMi(c)) s.ihlaller.push({ kural: SUNUCU_HATASI, yer: `${istek.yontem} ${istek.yol.replace(/\d+/g, ':id')}`, beklenen: 'kabul ya da gerekçeli ret', gelen: `${String(c.durum)} ${c.ileti}` });
    return { kabul: c.sonuc === 'kabul', ileti: c.ileti };
  };
  s.bitirme = await sonaGotur(o, { bugun, kimlik, yap });
  const oncekiler = new Set(s.ihlaller.map((i) => `${i.kural} ${i.yer}`));
  await denetle();
  s.ihlaller = s.ihlaller.filter((i, n) => n < oncekiler.size || !oncekiler.has(`${i.kural} ${i.yer}`));
  return bitir();
}
