// Malzeme fişi (293 a, 294 c, 295 a, 298 a; kart #492): stok hareketinden doğan, elle düzenlenmeyen belge. Logo'ya gidişi Logo modülündedir;
// stok Logo durumunu çözücüyle okur ve elle gönderim isteğini yazar.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import type {
  DevreyeFisiTuru, DevreyeLogoFisi, LogoFisBilgisi, MalzemeFisiAyrintiCevabi, MalzemeFisiGonderGovdesi, MalzemeFisiListeSatiri, MalzemeFisiOzeti, MalzemeFisiSatiri, MalzemeFisiTuru, MalzemeFisleriListesi,
} from '#paylasilan/sozlesme/stok.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { malzemeOzetleri, musterininKartlari } from '../malzemeler/disari.ts';
import { emirHurdalari, emirNolari } from '../uretim-emirleri/disari.ts';
import { binde, bindenMetin, fisNoKimligi, malzemeFisiGonderilebilir, malzemeFisiNo } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { MalKabulHam, MalzemeFisiHam } from './sorgular.ts';

// Mamul hurdası üretimden giriş fişinde ayrı satırdır (233'teki gibi; 294 c V2).
export const HURDA_SATIRI = 'Hurda';
// Logo durumuyla süzmede bakılan en yeni fiş sayısı: durum Logo modülündedir, sayfalama bu adaylar içinde yapılır.
const LOGO_SUZGEC_ADAYI = 2000;

// Logo modülü verir (bağ `sunucu/kablolama.ts`). Kayıt yokken her fişin Logo durumu "bilinmiyor"dur ve fiş gönderilemez.
export interface LogoDurumuSorusu {
  id: number; tur: MalzemeFisiTuru; uretimEmriId: number | null; degisiklik: number; gonderimIstegi: string | null; satirVar: boolean;
}
export type MalzemeFisiLogoCozucusu = (db: Db, fisler: readonly LogoDurumuSorusu[]) => Promise<Map<number, LogoFisBilgisi>>;
let logoDurumu: MalzemeFisiLogoCozucusu | null = null;
export function malzemeFisiLogoCozucusuKaydet(cozucu: MalzemeFisiLogoCozucusu): void { logoDurumu = cozucu; }

export const BILINMIYOR: LogoFisBilgisi = {
  durum: 'bilinmiyor', gonderimSekli: null, neden: 'Logo bağlantısı bu sunucuda kurulu değil.', kayitNo: null, sonDeneme: null, sonrakiDeneme: null,
  denemeSayisi: 0, ardisikHata: 0,
};

export interface FisSatiri { malzemeId: number; stokKodu: string | null; malzemeAd: string | null; birim: string | null; miktar: string; aciklama: string | null; kaynakAmbarNo: number | null; hedefAmbarNo: number | null; musteriMali?: true }
// Müşterinin malı bizim stoğumuz değildir: fişte görünür, Logo'ya gitmez (5459).
const logoSatirlari = (l: readonly FisSatiri[] | undefined): FisSatiri[] => (l ?? []).filter((x) => x.musteriMali !== true);

// Fişlerin net satırları; üretimden girişe emrin mamul hurdası eklenir. Kartı bulunamayan satır kodsuz kalır (Logo onu reddeder, düşmez).
type FisKimligi = Pick<MalzemeFisiHam, 'id' | 'uretimEmriId'> & { tur: MalzemeFisiTuru | DevreyeFisiTuru };
export async function fisSatirlariOku(db: Db, fisler: readonly FisKimligi[]): Promise<Map<number, FisSatiri[]>> {
  const sonuc = new Map(fisler.map((f) => [f.id, [] as FisSatiri[]]));
  if (fisler.length === 0) return sonuc;
  const ham = await sorgular.malzemeFisiSatirlari(db, fisler.map((f) => f.id));
  const girisler = fisler.filter((f) => f.tur === 'uretim_girisi' && f.uretimEmriId !== null);
  const hurdalar = (await emirHurdalari(db, girisler.map((f) => f.uretimEmriId!))).filter((h) => h.hurdaAdet !== 0);
  const kartlar = await malzemeOzetleri(db, [...ham.map((x) => x.malzemeId), ...hurdalar.map((h) => h.malzemeId)]);
  const musterinin = await musterininKartlari(db, [...kartlar.keys()]);
  const sahipli = (no: number, lottan = false) => (lottan || musterinin.has(no) ? { musteriMali: true as const } : {});
  for (const x of ham) {
    const k = kartlar.get(x.malzemeId);
    sonuc.get(x.fisId)?.push({
      malzemeId: x.malzemeId, stokKodu: k?.kod ?? null, malzemeAd: k?.ad ?? null, birim: k?.birim ?? null, miktar: bindenMetin(binde(x.miktar)), aciklama: null,
      kaynakAmbarNo: x.kaynakAmbarNo, hedefAmbarNo: x.hedefAmbarNo, ...sahipli(x.malzemeId, x.sahipli),
    });
  }
  for (const f of girisler) {
    for (const h of hurdalar.filter((x) => x.uretimEmriId === f.uretimEmriId)) {
      sonuc.get(f.id)?.push({
        malzemeId: h.malzemeId, stokKodu: h.stokKodu, malzemeAd: kartlar.get(h.malzemeId)?.ad ?? null, birim: h.birim, miktar: String(h.hurdaAdet), aciklama: HURDA_SATIRI,
        kaynakAmbarNo: null, hedefAmbarNo: null, ...sahipli(h.malzemeId),
      });
    }
  }
  return sonuc;
}

async function logoDurumlari(db: Db, fisler: readonly MalzemeFisiHam[], satirlar: Map<number, FisSatiri[]>): Promise<Map<number, LogoFisBilgisi>> {
  if (logoDurumu === null || fisler.length === 0) return new Map();
  return logoDurumu(db, fisler.map((f) => ({
    id: f.id, tur: f.tur, uretimEmriId: f.uretimEmriId, degisiklik: f.degisiklik, gonderimIstegi: f.gonderimIstegi, satirVar: logoSatirlari(satirlar.get(f.id)).length > 0,
  })));
}

async function ozetler(db: Db, fisler: readonly MalzemeFisiHam[]): Promise<{ ozet: MalzemeFisiOzeti[]; satirlar: Map<number, FisSatiri[]> }> {
  const satirlar = await fisSatirlariOku(db, fisler);
  const nolar = await emirNolari(db, fisler.flatMap((f) => (f.uretimEmriId === null ? [] : [f.uretimEmriId])));
  const logo = await logoDurumlari(db, fisler, satirlar);
  const ozet = fisler.map((f): MalzemeFisiOzeti => {
    const emirNo = f.uretimEmriId === null ? null : (nolar.get(f.uretimEmriId) ?? null);
    const l = logo.get(f.id) ?? BILINMIYOR;
    const satirSayisi = satirlar.get(f.id)?.length ?? 0;
    return {
      id: f.id, no: malzemeFisiNo(f), tur: f.tur, acilis: f.acilis, uretimEmriId: f.uretimEmriId, emirNo, satirSayisi, gonderimIstegi: f.gonderimIstegi,
      logo: l, gonderilebilir: malzemeFisiGonderilebilir(l, logoSatirlari(satirlar.get(f.id)).length > 0), surum: f.surum,
    };
  });
  return { ozet, satirlar };
}

// Mal kabul belgesi listede görünür (515 a) ama Logo'ya fiş olarak gitmez: irsaliye Logo'da kesilir ve mal kabulle eşlenir (K7).
const MAL_KABUL_LOGO: LogoFisBilgisi = {
  durum: 'gonderilmez', gonderimSekli: null, neden: "Mal kabul Logo'ya fiş olarak gitmez; irsaliye Logo'da kesilir ve mal kabulle eşlenir.", kayitNo: null,
  sonDeneme: null, sonrakiDeneme: null, denemeSayisi: 0, ardisikHata: 0,
};
const fisSatiri = (f: MalzemeFisiOzeti): MalzemeFisiListeSatiri => ({ ...f, irsaliyeNo: null });
// Belge değişmez (düzeltme yeni belgedir); sürüm sabittir, gönderim yoktur.
const malKabulSatiri = (m: MalKabulHam): MalzemeFisiListeSatiri => ({
  id: m.id, no: m.no, tur: 'mal_kabul', acilis: m.zaman, uretimEmriId: null, emirNo: null, satirSayisi: m.satirSayisi, gonderimIstegi: null,
  logo: MAL_KABUL_LOGO, gonderilebilir: false, surum: 1, irsaliyeNo: m.irsaliyeNo,
});
const bosListe = (s: MalzemeFisleriListesi): SayfaliListe<MalzemeFisiListeSatiri> => ({ satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: s.sayfaBoyu ?? 50 });

// Teslim fişi, toplama listesi ve hareket fişi Logo'ya gitmez; Logo'ya giden, aynı hareketlerin malzeme fişidir.
const BELGE_LOGO_NEDENI: Record<DigerBelge, string> = {
  teslim_fisi: "Teslim fişi Logo'ya gitmez; hareket Logo'ya malzeme fişiyle gider.",
  toplama: "Toplama listesi Logo'ya gitmez; toplanan malzemenin hareketi ayrıca fişlenir.",
  hareket_fisi: "Hareket fişi CORE içindir; Logo'ya malzeme fişi gider.",
};
type DigerBelge = 'teslim_fisi' | 'toplama' | 'hareket_fisi';
const DIGER_BELGELER: readonly DigerBelge[] = ['teslim_fisi', 'toplama', 'hareket_fisi'];
const digerBelgeMi = (t: string | undefined): t is DigerBelge => DIGER_BELGELER.includes(t as DigerBelge);
const BELGE_BUL: Record<DigerBelge, (db: Db, idler: readonly number[]) => Promise<sorgular.BelgeHam[]>> = {
  teslim_fisi: sorgular.teslimFisleriBul, toplama: sorgular.toplamalarBul, hareket_fisi: sorgular.hareketFisleriBul,
};
const belgeSatiri = (tur: DigerBelge, b: sorgular.BelgeHam, emirNo: string | null): MalzemeFisiListeSatiri => ({
  id: b.id, no: b.no, tur, acilis: b.zaman, uretimEmriId: b.uretimEmriId, emirNo, satirSayisi: b.satirSayisi, gonderimIstegi: null,
  logo: { ...MAL_KABUL_LOGO, neden: BELGE_LOGO_NEDENI[tur] }, gonderilebilir: false, surum: 1, irsaliyeNo: null,
});

// Belge kimliklerini birleşik sıradaki yerleriyle doldurur.
async function listeSatirlari(db: Db, anahtarlar: readonly sorgular.ListeFisiAnahtari[]): Promise<MalzemeFisiListeSatiri[]> {
  const idler = (k: sorgular.BelgeKaynagi) => anahtarlar.filter((a) => a.kaynak === k).map((a) => a.id);
  const fisIdler = idler('fis');
  const kabulIdler = idler('mal_kabul');
  const fisler = fisIdler.length ? (await ozetler(db, await sorgular.malzemeFisleriBul(db, fisIdler))).ozet : [];
  const kabuller = kabulIdler.length ? await sorgular.malKabullerBul(db, kabulIdler) : [];
  const harita = new Map<string, MalzemeFisiListeSatiri>();
  for (const f of fisler) harita.set(`fis-${f.id}`, fisSatiri(f));
  for (const m of kabuller) harita.set(`mal_kabul-${m.id}`, malKabulSatiri(m));
  const digerleri: { t: DigerBelge; l: sorgular.BelgeHam[] }[] = [];
  for (const t of DIGER_BELGELER) digerleri.push({ t, l: idler(t).length ? await BELGE_BUL[t](db, idler(t)) : [] });
  const nolar = await emirNolari(db, digerleri.flatMap((d) => d.l.flatMap((b) => (b.uretimEmriId === null ? [] : [b.uretimEmriId]))));
  for (const d of digerleri) for (const b of d.l) harita.set(`${d.t}-${b.id}`, belgeSatiri(d.t, b, b.uretimEmriId === null ? null : (nolar.get(b.uretimEmriId) ?? null)));
  return anahtarlar.flatMap((a) => {
    const x = harita.get(`${a.kaynak}-${a.id}`);
    return x ? [x] : [];
  });
}

// 4927: listede gizlenen boş fişler. Hurdası sayılan ya da Logo'ya gitmiş (ya da denenmiş) fiş boş görünse de listede kalır.
async function gizliBosFisler(db: Db): Promise<number[]> {
  const adaylar = await sorgular.islenmemisFisler(db);
  const satirlar = await fisSatirlariOku(db, adaylar);
  const logo = await logoDurumlari(db, adaylar, satirlar);
  return adaylar.filter((f) => {
    const l = logo.get(f.id);
    return (satirlar.get(f.id)?.length ?? 0) === 0 && (l === undefined || (l.kayitNo === null && l.sonDeneme === null && l.durum !== 'gonderildi' && l.durum !== 'hata'));
  }).map((f) => f.id);
}

export async function malzemeFisiListesi(db: Db, s: MalzemeFisleriListesi): Promise<SayfaliListe<MalzemeFisiListeSatiri>> {
  const no = s.metin ? fisNoKimligi(s.metin) : null;
  // Arama malzeme fişi ve mal kabul numarasını önekten çözer; teslim fişi, toplama ve hareket fişi numarasıyla bulunur. Emir fişi ayrıca
  // emirden (uretimEmriId) süzülür. Çözülemeyen metin boş liste verir, uydurulmaz.
  if (s.metin && no === null) {
    if (s.logoDurumu !== undefined || s.uretimEmriId !== undefined) return bosListe(s);
    const adaylar = (await sorgular.belgeNoBul(db, s.metin)).filter((a) => s.tur === undefined || a.kaynak === s.tur);
    const bulunan = s.malzemeId === undefined ? adaylar : await sorgular.malzemeninBelgeleri(db, adaylar, s.malzemeId);
    return sayfaliListe(s, { say: async () => bulunan.length, satirlar: async () => listeSatirlari(db, bulunan) });
  }
  if (no !== null && s.tur !== undefined && s.tur !== no.tur) return bosListe(s);
  const tur = no?.tur ?? s.tur;
  const gizli = s.bosHaric !== undefined && no === null && s.uretimEmriId === undefined && s.malzemeId === undefined && s.logoDurumu === undefined && tur !== 'mal_kabul' && !digerBelgeMi(tur)
    ? await gizliBosFisler(db) : [];
  // Mal kabul Logo'ya gitmez ve emre bağlı değildir: Logo durumu ya da emirle süzülen listede çıkmaz.
  const yalnizFis = s.logoDurumu !== undefined || s.uretimEmriId !== undefined;
  if (tur === 'mal_kabul' || digerBelgeMi(tur) || (tur === undefined && !yalnizFis)) {
    if ((tur === 'mal_kabul' || digerBelgeMi(tur)) && yalnizFis) return bosListe(s);
    if (no !== null) {
      if (s.malzemeId !== undefined && (await sorgular.malzemeninBelgeleri(db, [{ kaynak: 'mal_kabul', id: no.id }], s.malzemeId)).length === 0) return bosListe(s);
      const m = await sorgular.malKabullerBul(db, [no.id]);
      return sayfaliListe(s, { say: async () => m.length, satirlar: async () => m.map(malKabulSatiri) });
    }
    const kaynak: sorgular.BelgeKaynagi | null = tur === 'mal_kabul' || digerBelgeMi(tur) ? tur : null;
    const m = s.malzemeId ?? null;
    const l = await sayfaliListe(s, { say: () => sorgular.listeFisiSay(db, kaynak, m, gizli), satirlar: (d) => sorgular.listeFisleri(db, kaynak, s, d, m, gizli) });
    return { ...l, satirlar: await listeSatirlari(db, l.satirlar) };
  }
  const suzgec: sorgular.MalzemeFisiSuzgeci = { tur, uretimEmriId: s.uretimEmriId, malzemeId: s.malzemeId, ...(no ? { idler: [no.id] } : {}), ...(gizli.length > 0 ? { haric: gizli } : {}) };
  if (s.logoDurumu === undefined) {
    const l = await sayfaliListe(s, { say: () => sorgular.malzemeFisiSay(db, suzgec), satirlar: (d) => sorgular.malzemeFisleri(db, suzgec, s, d) });
    return { ...l, satirlar: (await ozetler(db, l.satirlar)).ozet.map(fisSatiri) };
  }
  const durum = s.logoDurumu;
  const adaylar = (await ozetler(db, await sorgular.malzemeFisiKimlikleri(db, suzgec, LOGO_SUZGEC_ADAYI))).ozet.filter((f) => f.logo.durum === durum).map(fisSatiri);
  // Adaylar en yeniden eskiye gelir.
  const dizili = s.sirala === 'acilis' && s.yon === 'artan' ? adaylar.toReversed() : adaylar;
  return sayfaliListe(s, { say: async () => dizili.length, satirlar: async (d) => dizili.slice(d.atla, d.atla + d.sinir) });
}

export async function malzemeFisiAyrintisi(db: Db, id: number, hareketleriCevir: (h: Awaited<ReturnType<typeof sorgular.malzemeFisininHareketleri>>) => Promise<MalzemeFisiAyrintiCevabi['hareketler']>): Promise<MalzemeFisiAyrintiCevabi> {
  const [f] = await sorgular.malzemeFisleriBul(db, [id]);
  if (!f) throw bulunamadi('Malzeme fişi bulunamadı.');
  const { ozet, satirlar } = await ozetler(db, [f]);
  return { fis: ozet[0]!, satirlar: (satirlar.get(id) ?? []).map((x): MalzemeFisiSatiri => x), hareketler: await hareketleriCevir(await sorgular.malzemeFisininHareketleri(db, id)) };
}

// Gönder ve Yeniden gönder (295 a): yalnız Logo durumu izin veriyorsa. İstek fişe yazılır; Logo işi sonraki turunda görür.
export async function malzemeFisiGonder(db: Db, kisiId: number, id: number, g: MalzemeFisiGonderGovdesi): Promise<MalzemeFisiOzeti> {
  const [f] = await sorgular.malzemeFisleriBul(db, [id]);
  if (!f) throw bulunamadi('Malzeme fişi bulunamadı.');
  const { ozet } = await ozetler(db, [f]);
  const o = ozet[0]!;
  if (o.logo.durum === 'bilinmiyor') throw cakisma('Logo bağlantısı bu sunucuda kurulu değil; fiş gönderilemez.');
  if (!o.gonderilebilir) {
    throw cakisma(o.logo.gonderimSekli === 'kapali'
      ? 'Bu fiş türünün Logo gönderimi kapalı (Sistem Ayarları).'
      : 'Fiş şu an gönderilemez: elle gönderim beklemiyor ya da hatalı değil.', { durum: o.logo.durum });
  }
  await surumluGuncelle({ guncelle: () => sorgular.gonderimIstegiYaz(db, id, g.surum, kisiId), varMi: () => sorgular.malzemeFisiVarMi(db, id), bulunamadiIletisi: 'Malzeme fişi bulunamadı.' });
  const [yeni] = await sorgular.malzemeFisleriBul(db, [id]);
  return (await ozetler(db, [yeni!])).ozet[0]!;
}

// ---- Logo modülüne (disari.ts) ------------------------------------------------------------------------------------------------------
export interface LogoIcinFis {
  id: number; tur: MalzemeFisiTuru | DevreyeLogoFisi; no: string; uretimEmriId: number | null; emirNo: string | null;
  // Fişin açıldığı an, tesis saatiyle (Logo fiş tarihi ve saati).
  tarih: string; saat: string;
  degisiklik: number; gonderimIstegi: string | null;
  satirlar: { stokKodu: string | null; birim: string | null; miktar: string; aciklama: string | null; kaynakAmbarNo: number | null; hedefAmbarNo: number | null }[];
}
const saatBicimi = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' });
export async function logoIcinFisler(db: Db, idler: readonly number[]): Promise<Map<number, LogoIcinFis>> {
  const devreye = (await sorgular.devreyeFisleriBul(db, idler)).flatMap((f) => (f.tur === 'devreye_ara' ? [] : [{ ...f, tur: f.tur }]));
  return logoFisleri(db, [...await sorgular.malzemeFisleriBul(db, idler), ...devreye]);
}
export async function logoFisleri(db: Db, fisler: readonly (Omit<MalzemeFisiHam, 'tur'> & { tur: LogoIcinFis['tur'] })[]): Promise<Map<number, LogoIcinFis>> {
  const satirlar = await fisSatirlariOku(db, fisler);
  const nolar = await emirNolari(db, fisler.flatMap((f) => (f.uretimEmriId === null ? [] : [f.uretimEmriId])));
  return new Map(fisler.map((f) => {
    const an = new Date(f.acilis);
    return [f.id, {
      id: f.id, tur: f.tur, no: malzemeFisiNo(f), uretimEmriId: f.uretimEmriId, emirNo: f.uretimEmriId === null ? null : (nolar.get(f.uretimEmriId) ?? null),
      tarih: tesisGunu(an), saat: saatBicimi.format(an), degisiklik: f.degisiklik, gonderimIstegi: f.gonderimIstegi,
      satirlar: logoSatirlari(satirlar.get(f.id)).map(({ stokKodu, birim, miktar, aciklama, kaynakAmbarNo, hedefAmbarNo }) => ({ stokKodu, birim, miktar, aciklama, kaynakAmbarNo, hedefAmbarNo })),
    }];
  }));
}
// 4947: fişin numarası, günü ve emri; satırları okumaz. Devreye alma fişi emrin Fişler sekmesindedir, kendi sayfası yoktur.
export async function fisBasliklari(db: Db, idler: readonly number[]): Promise<Map<number, { no: string; tarih: string; devreye: boolean; uretimEmriId: number | null }>> {
  if (idler.length === 0) return new Map();
  const baslik = (f: { id: number; tur: MalzemeFisiHam['tur'] | sorgular.DevreyeFisiHam['tur']; acilis: string; uretimEmriId: number | null }, devreye: boolean) =>
    [f.id, { no: malzemeFisiNo(f), tarih: tesisGunu(new Date(f.acilis)), devreye, uretimEmriId: f.uretimEmriId }] as const;
  return new Map([
    ...(await sorgular.malzemeFisleriBul(db, idler)).map((f) => baslik(f, false)), ...(await sorgular.devreyeFisleriBul(db, idler)).map((f) => baslik(f, true)),
  ]);
}
export interface FisDegisikligi { id: number; tur: MalzemeFisiTuru | DevreyeLogoFisi; uretimEmriId: number | null; degisiklik: number; degisiklikZamani: string; gonderimIstegi: string | null }
export async function malzemeFisiDegisiklikleri(db: Db, a: { zaman: string | null; id: number; sinir: number }): Promise<FisDegisikligi[]> {
  return (await sorgular.degisenMalzemeFisleri(db, a)).map(({ id, tur, uretimEmriId, degisiklik, degisiklikZamani, gonderimIstegi }) => ({ id, tur, uretimEmriId, degisiklik, degisiklikZamani, gonderimIstegi }));
}
export async function emirlerinFisKimlikleri(db: Db, emirIdler: readonly number[]): Promise<{ id: number; tur: MalzemeFisiTuru; uretimEmriId: number }[]> {
  return (await sorgular.emirlerinMalzemeFisleri(db, emirIdler)).map((f) => ({ id: f.id, tur: f.tur, uretimEmriId: f.uretimEmriId! }));
}
// Emrin fişleri (3175 a): emrin sarf, üretimden giriş ve fire fişi ile hareketlerinin bağlı olduğu ambar fişleri, Logo durumlarıyla.
export async function emrinFisOzetleri(db: Db, emirId: number, ambarFisIdler: readonly number[]): Promise<MalzemeFisiOzeti[]> {
  const emrin = await sorgular.emirlerinMalzemeFisleri(db, [emirId]);
  const ambar = ambarFisIdler.length === 0 ? [] : await sorgular.malzemeFisleriBul(db, [...new Set(ambarFisIdler)]);
  return (await ozetler(db, [...emrin, ...ambar.filter((f) => f.tur === 'ambar')])).ozet;
}
