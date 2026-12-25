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
const TURLER = ['teklif', 'siparis'] as const;
const projeKodu = z.string().trim().min(1).max(PROJE_KODU_EN_COK).regex(/^[^\p{Cc}]+$/u);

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
      for (const tur of TURLER) {
        const g = await yenidenDenenecekProje(db, tur, simdi, new Date(simdi.getTime() - PROJE_CEVAPSIZ_MS), logodakiKodlar(db));
        if (g !== null) return { tur, g };
      }
      return null;
    });
    if (s === null || !(await birBelge(vt, kopru, s.tur, s.g, simdi))) return;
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

// Cevap geldiyse true (başarı ya da ret); sonucu bilinmiyorsa false.
async function birBelge(vt: TxAcan, kopru: KopruIstemcisi, tur: 'teklif' | 'siparis', g: SiparislerLogoProjesi, simdi: Date): Promise<boolean> {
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
  const bekle = (hata: string, ms: number) => sonuc({ tur: 'bekle', hata, sonraki: new Date(simdi.getTime() + ms) });
  if (r.tur === 'basarili') await sonuc({ tur: 'basarili', kod: r.projeKodu ?? g.kod });
  else if (r.tur === 'belirsiz') { await sonuc({ tur: 'bilinmiyor', hata: r.ileti }); return false; }
  // Ret (Logo'da kod elle değişmiş ya da belge yok) her dakika sorulmaz; bekleme sonrası yeniden denenir (Risk B notu).
  else if (tur === 'siparis' && r.tur === 'reddedildi' && SIPARIS_KALICI_RET.test(r.ileti)) await bekle(r.ileti, SIPARIS_PROJESI_RET_BEKLEMESI_MS);
  else await bekle(r.ileti, TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS);
  return true;
}
