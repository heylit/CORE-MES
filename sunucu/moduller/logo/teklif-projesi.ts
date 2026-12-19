import { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { projeGetir } from '../projeler/disari.ts';
import { logoyaGidecekTeklifProjeleri, teklifProjesiIstegi, teklifProjesiLogoSonucu, type SiparislerTeklifProjesi } from '../siparisler/disari.ts';
import type { KopruIstemcisi } from './kopru.ts';
import { PROJE_AYARI, PROJE_KODU_EN_COK } from './kurallar.ts';
import * as s from './sorgular.ts';
import type { TxAcan } from './servis.ts';

// 4636 B3: projesiz giden (ya da projesi CORE'da değişen) teklife Logo'daki proje kodu sonradan yazılır; yeni teklif açılmaz. Yalnız proje Logo'da
// açılmışsa, teklif siparişe dönmemişse ve son sürümse. "Logo: proje kartı gönderimi" kapalıyken yazılmaz (kart B7).
export const TEKLIF_PROJESI_TUR_SINIRI = 20;
export const TEKLIF_PROJESI_ARALIGI_MS = 60_000;
// Yardımcı uç tanımıyor, alan ölçülmemiş (501) ya da yazmayı reddetmişse bu süre sorulmaz; bekleme satırda kalıcıdır (Risk B R4).
export const TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS = 10 * 60_000;
export const TEKLIF_PROJESI_KAPALI = 'Logo\'ya teklif proje kodu yazımı kapalı (Logo bağlantısı, satış gönderimi ya da proje kartı gönderimi).';

// R2: yardımcıya giden kod proje kodu kuralına uyar (boş değil, en çok PROJE_KODU_EN_COK, denetim karakteri yok).
const projeKodu = z.string().trim().min(1).max(PROJE_KODU_EN_COK).regex(/^[^\p{Cc}]+$/u);

// Projenin Logo'da açılmış kodu; Logo'da değilse null (o teklif bu turda atlanır).
async function logodakiKod(db: Db, projeId: number): Promise<string | null> {
  if ((await s.logodakiProjeler(db, [projeId])).length === 0) return null;
  const p = await projeGetir(db, projeId);
  const k = projeKodu.safeParse(p?.kod);
  return k.success ? k.data : null;
}

export async function teklifProjesiTuru(vt: TxAcan, kopru: KopruIstemcisi | null, simdi: Date): Promise<IsBekliyor | undefined> {
  const acik = await vt.tx(async (db) => (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, 'logo.satis-gonderimi')) === true
    && (await sistemAyariOku(db, PROJE_AYARI)) === true);
  if (!acik) return isBekliyor(TEKLIF_PROJESI_KAPALI);
  if (kopru === null) return isBekliyor('Logo bağlantı bilgileri sunucuda tanımlı değil.');
  // Ayırma tek transaction'da, sınır ayırmanın içinde (4636 A-1 kalıbı): işaretlenen her satır bu turda gönderilir.
  const gidecekler = await vt.tx((db) => logoyaGidecekTeklifProjeleri(db, simdi, (projeId) => logodakiKod(db, projeId), { sinir: TEKLIF_PROJESI_TUR_SINIRI }));
  for (const g of gidecekler) await birTeklif(vt, kopru, g, simdi);
  return undefined;
}

async function birTeklif(vt: TxAcan, kopru: KopruIstemcisi, g: SiparislerTeklifProjesi, simdi: Date): Promise<void> {
  const sonuc = (x: Parameters<typeof teklifProjesiLogoSonucu>[2]) => vt.tx((db) => teklifProjesiLogoSonucu(db, g.id, x));
  await vt.tx((db) => teklifProjesiIstegi(db, g.id, simdi));
  let r;
  try {
    // R1: beklenen, CORE'un Logo'daki teklifte bildiği koddur; Logo'da başka kod varsa (elle değişmiş) yardımcı yazmaz.
    r = await kopru.satisTeklifiProjesiYaz(g.logoKayitNo, { projectCode: g.kod, expectedProjectCode: g.bilinen });
  } catch (e) {
    await sonuc({ tur: 'bilinmiyor', hata: e instanceof Error ? e.message : String(e) });
    return;
  }
  if (r.tur === 'basarili') await sonuc({ tur: 'basarili', kod: r.projeKodu ?? g.kod });
  else if (r.tur === 'kurulum-bekliyor') await sonuc({ tur: 'bekle', hata: r.ileti, sonraki: new Date(simdi.getTime() + TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS) });
  else if (r.tur === 'belirsiz') await sonuc({ tur: 'bilinmiyor', hata: r.ileti });
  // Ret (Logo'da kod elle değişmiş ya da teklif yok) her dakika sorulmaz; aynı bekleme sonrası yeniden denenir (Risk B notu).
  else await sonuc({ tur: 'bekle', hata: r.ileti, sonraki: new Date(simdi.getTime() + TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS) });
}
