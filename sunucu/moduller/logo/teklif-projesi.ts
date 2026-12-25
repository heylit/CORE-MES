import { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { projeKodAdlari, siparisProjeBaglari } from '../projeler/disari.ts';
import { logoyaGidecekProjeler, logoProjeCevapsizVarMi, logoProjesiIstegi, logoProjesiSonucu, yenidenDenenecekProje, type LogoProjeAdayi, type LogoProjeHedefi, type SiparislerLogoProjesi } from '../siparisler/disari.ts';
import type { KopruIstemcisi } from './kopru.ts';
import { PROJE_AYARI, PROJE_CEVAPSIZ_MS, PROJE_KODU_EN_COK, satisSiparisiProjesi } from './kurallar.ts';
import * as s from './sorgular.ts';
import type { TxAcan } from './servis.ts';

// 4636 B3: projesiz giden (ya da projesi CORE'da değişen) teklife Logo'daki proje kodu sonradan yazılır; yeni teklif açılmaz. Yalnız proje Logo'da
// açılmışsa, teklif siparişe dönmemişse ve son sürümse. 5126: CORE'un gönderdiği satış siparişine de aynı turda yazılır. "Logo: proje kartı gönderimi" kapalıyken yazılmaz (kart B7).
export const TEKLIF_PROJESI_TUR_SINIRI = 20;
export const TEKLIF_PROJESI_ARALIGI_MS = 60_000;
// Yardımcı uç tanımıyor, alan ölçülmemiş (501) ya da yazmayı reddetmişse bu süre sorulmaz; bekleme satırda kalıcıdır (Risk B R4).
export const TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS = 10 * 60_000;
// 5126: siparişin kalıcı reddi günde bir sorulur ki eski retler tur sınırını doldurmasın. Ret metinleri araclar/logo-yardimcisi/EkSiparisProjesi.cs
// ile aynıdır; tanınmayan ret (Logo'nun kendi hatası) geçici sayılır.
export const SIPARIS_PROJESI_RET_BEKLEMESI_MS = 24 * 60 * 60_000;
const SIPARIS_KALICI_RET = /sevk edilmiş|faturalanmış|iptal edilmiş|elle değişmiş|siparişi değil|Logo'da bulunamadı/;
// 5147: sonucu bilinmeyen yazma PROJE_CEVAPSIZ_MS sonra yeniden denenir; yardımcı önce Logo'daki kodu okur, aynıysa yazmaz, elle değişmişse
// dokunmaz. Bütün Logo işleri tek sıradadır: yardımcı takılıyken sıra kapanmasın diye turda en çok bu kadar denenir, cevapsızdan sonra ara verilir.
export const PROJE_YENIDEN_SINIRI = 3;
export const PROJE_YENIDEN_ARASI_MS = 10 * 60_000;
export const TEKLIF_PROJESI_KAPALI = 'Logo\'ya teklif ve sipariş proje kodu yazımı kapalı (Logo bağlantısı, satış gönderimi ya da proje kartı gönderimi).';

// R2: yardımcıya giden kod proje kodu kuralına uyar (boş değil, en çok PROJE_KODU_EN_COK, denetim karakteri yok).
const projeKodu = z.string().trim().min(1).max(PROJE_KODU_EN_COK).regex(/^[^\p{Cc}]+$/u);

const TURLER = ['teklif', 'siparis'] as const;

// Rozetteki not da aynı anahtarlara bakar: yazma kapalıyken "kendiliğinden yazılır" denmez.
export const projeYazimiAcik = async (db: Db): Promise<boolean> => (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, 'logo.satis-gonderimi')) === true
  && (await sistemAyariOku(db, PROJE_AYARI)) === true;

export async function teklifProjesiTuru(vt: TxAcan, kopru: KopruIstemcisi | null, saat: () => Date): Promise<IsBekliyor | undefined> {
  if (!(await vt.tx(projeYazimiAcik))) return isBekliyor(TEKLIF_PROJESI_KAPALI);
  if (kopru === null) return isBekliyor('Logo bağlantı bilgileri sunucuda tanımlı değil.');
  let cevapsiz = false;
  for (const tur of TURLER) {
    // Ayırma tek transaction'da, sınır ayırmanın içinde (4636 A-1 kalıbı): işaretlenen her satır bu turda gönderilir.
    const gidecekler = await vt.tx((db) => logoyaGidecekProjeler(db, tur, saat(), logodakiKodlar(db), TEKLIF_PROJESI_TUR_SINIRI));
    for (const g of gidecekler) if (!(await birBelge(vt, kopru, tur, g, saat()))) cevapsiz = true;
  }
  if (!cevapsiz) await yenidenDene(vt, kopru, saat);
  return undefined;
}

async function yenidenDene(vt: TxAcan, kopru: KopruIstemcisi, saat: () => Date): Promise<void> {
  if (await vt.tx((db) => logoProjeCevapsizVarMi(db, new Date(saat().getTime() - PROJE_YENIDEN_ARASI_MS)))) return;
  for (let i = 0; i < PROJE_YENIDEN_SINIRI; i += 1) {
    const simdi = saat();
    // Tek tek ayrılır: cevapsızda bırakılanların istek zamanı değişmez.
    const s = await vt.tx(async (db) => {
      const esik = new Date(simdi.getTime() - PROJE_CEVAPSIZ_MS);
      let en: { tur: 'teklif' | 'siparis'; g: SiparislerLogoProjesi } | null = null;
      // İki türün en eskisi: sürekli cevapsız kalan teklifler siparişin sırasını almasın.
      for (const tur of TURLER) {
        const g = await yenidenDenenecekProje(db, tur, esik, logodakiKodlar(db));
        if (g !== null && (en === null || (g.sonIstek?.getTime() ?? 0) < (en.g.sonIstek?.getTime() ?? 0))) en = { tur, g };
      }
      return en;
    });
    if (s === null || !(await birBelge(vt, kopru, s.tur, s.g, simdi, true))) return;
  }
}

// Belgelerin projesi; projesi olmayan dönmez. Siparişin projesi gönderirken seçilenle aynı kuralla bulunur (başlık, yoksa tek bağlı proje).
export async function belgeProjeleri<T extends LogoProjeAdayi>(db: Db, adaylar: readonly T[]): Promise<{ a: T; projeId: number }[]> {
  const baglar = new Map<number, { id: number }[]>();
  for (const b of await siparisProjeBaglari(db, adaylar.flatMap((a) => (a.projeId === null && a.siparisId !== null ? [a.siparisId] : [])))) {
    baglar.set(b.siparisId, [...(baglar.get(b.siparisId) ?? []), { id: b.projeId }]);
  }
  return adaylar.flatMap((a) => {
    const projeId = a.projeId ?? satisSiparisiProjesi(null, baglar.get(a.siparisId ?? 0) ?? []);
    return projeId === null ? [] : [{ a, projeId }];
  });
}
// Belgelerin projesinin Logo'da açılmış kodu; Logo'da olmayan dönmez (belge bu turda atlanır).
const logodakiKodlar = (db: Db): LogoProjeHedefi => async (adaylar) => {
  const projeli = await belgeProjeleri(db, adaylar);
  const acik = (await s.logodakiProjeler(db, [...new Set(projeli.map((x) => x.projeId))])).map((x) => x.belgeNo);
  const kodlar = await projeKodAdlari(db, acik);
  return projeli.flatMap(({ a, projeId }) => {
    const k = projeKodu.safeParse(kodlar.get(projeId)?.kod);
    return k.success ? [{ ...a, kod: k.data }] : [];
  });
};

// Yardımcı Logo'ya bakıp cevap verdiyse true (başarı ya da ret). yeniden: önceki yazmanın sonucu bilinmiyor; ulaşılamayan ya da kurulmamış
// yardımcı bunu değiştirmez, gönderimdeki kod unutulmaz (unutulsa Logo'da kalan kod CORE'dan gizlenirdi).
async function birBelge(vt: TxAcan, kopru: KopruIstemcisi, tur: 'teklif' | 'siparis', g: SiparislerLogoProjesi, simdi: Date, yeniden = false): Promise<boolean> {
  const sonuc = (x: Parameters<typeof logoProjesiSonucu>[3]) => vt.tx((db) => logoProjesiSonucu(db, tur, g.id, x));
  await vt.tx((db) => logoProjesiIstegi(db, tur, g.id, simdi));
  // R1: beklenen, CORE'un Logo'daki belgede bildiği koddur; Logo'da başka kod varsa (elle değişmiş) yardımcı yazmaz.
  const govde = { projectCode: g.kod, expectedProjectCode: g.bilinen };
  let r;
  try {
    r = await (tur === 'teklif' ? kopru.satisTeklifiProjesiYaz(g.logoKayitNo, govde) : kopru.satisSiparisiProjesiYaz(g.logoKayitNo, { number: g.no.trim(), ...govde }));
  } catch (e) {
    await sonuc({ tur: 'bilinmiyor', hata: e instanceof Error ? e.message : String(e) });
    return false;
  }
  if (r.tur === 'basarili') { await sonuc({ tur: 'basarili', kod: r.projeKodu ?? g.kod }); return true; }
  if (r.tur === 'belirsiz' || (yeniden && r.tur !== 'reddedildi')) { await sonuc({ tur: 'bilinmiyor', hata: r.ileti }); return false; }
  // Ret (Logo'da kod elle değişmiş ya da belge yok) her dakika sorulmaz; bekleme sonrası yeniden denenir (Risk B notu).
  const ms = tur === 'siparis' && r.tur === 'reddedildi' && SIPARIS_KALICI_RET.test(r.ileti) ? SIPARIS_PROJESI_RET_BEKLEMESI_MS : TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS;
  await sonuc({ tur: 'bekle', hata: r.ileti, sonraki: new Date(simdi.getTime() + ms) });
  return r.tur === 'reddedildi';
}
