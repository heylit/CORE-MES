import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import type { Db } from '#cekirdek/db.ts';
import type { LogoTeklifDurumlariCevabi } from '#paylasilan/sozlesme/logo.ts';
import { ayarSonlari, sistemAyariOku } from '../ayarlar/disari.ts';
import { logoyaGidecekTeklifDurumlari, teklifDurumuIstegi, teklifDurumuLogoSonucu, type SiparislerTeklifDurumu } from '../siparisler/disari.ts';
import type { KopruIstemcisi } from './kopru.ts';
import { teklifDurumuGonder } from './satis-degisiklik.ts';
import type { TeklifDurumu } from './satis-degisiklik-sozlesmesi.ts';
import type { TxAcan } from './servis.ts';
import * as s from './sorgular.ts';

// 4636 A: CORE'daki teklif kabulü, reddi ve kabulün geri alınması Logo'daki teklifin onay durumuna yazılır (yardımcının durum ucu,
// mevcut değişiklik ve kapatma anahtarlarıyla). İş bu anahtarla açılır, varsayılan kapalı (kart 2a: kodlar Logo'da ölçülmeden açılmaz).
// Akış durmaz: gönderilemeyen satırın nedeni Siparişler'in Logo sırasında kalır, sonraki turda yeniden denenir; sonucu bilinmeyen yinelenmez.
export const TEKLIF_DURUMU_AYARI = 'logo.satis-teklifi-durum-gonderimi';
export const TEKLIF_DURUMU_KAPALI = 'Logo\'ya satış teklifi durum gönderimi Sistem Ayarları\'nda kapalı.';
const DURUM_ADI: Readonly<Record<1 | 2 | 4, TeklifDurumu>> = { 1: 'onay-bekliyor', 2: 'onaylanmadi', 4: 'onaylandi' };
export const TEKLIF_DURUMU_TUR_SINIRI = 20;
export const TEKLIF_DURUMU_ARALIGI_MS = 60_000;

export const teklifDurumuCakismasi = (logodaki: number, beklenen: number): string =>
  `Logo'da teklif durumu ${String(logodaki)}; CORE ${String(beklenen)} bekliyordu (Logo'da elle değişmiş olabilir). Yazılmadı.`;

// Eşik: gönderimin ilk açıldığı an (3a, Risk 2). İlk turda, gönderimden önce, anahtarın açıldığı anla yazılır; sonra değişmez.
async function esikOku(db: Db, simdi: Date): Promise<Date> {
  const var_ = await s.teklifDurumuEsigi(db);
  if (var_ !== null) return var_;
  const [son] = await ayarSonlari(db, [TEKLIF_DURUMU_AYARI]);
  const esik = son?.zaman == null ? simdi : new Date(son.zaman);
  return s.teklifDurumuEsigiYaz(db, esik);
}

// 3a liste: anahtar açılınca ilk turda gidecek satırlar (gönderimle aynı süzgeç). Eşik henüz yoksa şimdiki an sayılır.
export async function gidecekTeklifDurumlari(db: Db, simdi: Date): Promise<SiparislerTeklifDurumu[]> {
  return logoyaGidecekTeklifDurumlari(db, (await s.teklifDurumuEsigi(db)) ?? simdi, null);
}

export async function teklifDurumlariListesi(db: Db, simdi: Date): Promise<LogoTeklifDurumlariCevabi> {
  const satirlar = await gidecekTeklifDurumlari(db, simdi);
  return {
    acik: (await sistemAyariOku(db, TEKLIF_DURUMU_AYARI)) === true,
    satirlar: satirlar.map((g) => ({ teklifNo: g.no, surumNo: g.surumNo, logoKayitNo: g.logoKayitNo, istenen: g.istenen, gonderilen: g.gonderilen, hata: g.hata })),
  };
}

export async function teklifDurumuTuru(vt: TxAcan, kopru: KopruIstemcisi | null, simdi: Date): Promise<IsBekliyor | undefined> {
  const acik = await vt.tx(async (db) => (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, TEKLIF_DURUMU_AYARI)) === true);
  if (!acik) return isBekliyor(TEKLIF_DURUMU_KAPALI);
  if (kopru === null) return isBekliyor('Logo bağlantı bilgileri sunucuda tanımlı değil.');
  // Ayırma tek transaction'da: satırlar kilitlenir, "gönderimde" işaretlenir; eşzamanlı ikinci tur aynı satırı almaz (Risk 4).
  const gidecekler = await vt.tx(async (db) => {
    const esik = await esikOku(db, simdi);
    return logoyaGidecekTeklifDurumlari(db, esik, { simdi, sinir: TEKLIF_DURUMU_TUR_SINIRI });
  });
  for (const g of gidecekler) await birTeklif(vt, kopru, g, simdi);
  return undefined;
}

async function birTeklif(vt: TxAcan, kopru: KopruIstemcisi, g: SiparislerTeklifDurumu, simdi: Date): Promise<void> {
  const sonuc = (x: Parameters<typeof teklifDurumuLogoSonucu>[2]) => vt.tx((db) => teklifDurumuLogoSonucu(db, g.id, x, simdi));
  // Risk 1: Logo'daki durum aynada (4635 D2) bilinip CORE'un son gönderdiğinden (yoksa 1) farklıysa yazılmaz; istenenle aynıysa istek atılmaz.
  // Bu satıra istek gittiyse ayna ancak ondan sonra okunduysa geçerlidir; yoksa Logo'daki durum bilinmiyor sayılır (Risk A-2).
  const ayna = await vt.tx((db) => s.aynadakiTeklifDurumu(db, g.logoKayitNo));
  const guncel = ayna !== null && (g.sonIstek === null || (ayna.okuma !== null && ayna.okuma > g.sonIstek));
  const logodaki = guncel ? ayna.durum : null;
  const beklenen = g.gonderilen ?? 1;
  if (logodaki !== null && logodaki === g.istenen) { await sonuc({ tur: 'basarili', deger: g.istenen }); return; }
  if (logodaki !== null && logodaki !== beklenen) { await sonuc({ tur: 'reddedildi', hata: teklifDurumuCakismasi(logodaki, beklenen) }); return; }
  await vt.tx((db) => teklifDurumuIstegi(db, g.id, simdi));
  let r;
  try {
    r = await teklifDurumuGonder(vt, kopru, g.logoKayitNo, DURUM_ADI[g.istenen]);
  } catch (e) {
    await sonuc({ tur: 'bilinmiyor', hata: e instanceof Error ? e.message : String(e) });
    return;
  }
  if (r.tur === 'basarili') await sonuc({ tur: 'basarili', deger: g.istenen });
  else if (r.tur === 'belirsiz') await sonuc({ tur: 'bilinmiyor', hata: r.ileti });
  else await sonuc({ tur: 'reddedildi', hata: r.ileti });
}
