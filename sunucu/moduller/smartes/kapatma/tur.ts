import type { Db, Veritabani } from '#cekirdek/db.ts';
import { isEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { bagiSil, olayYaz } from '../elle-esleme/sorgular.ts';
import type { SmartesIstemcisi } from '../istemci.ts';
import { type AynaSatiri, gecmisSayimParametreleri, isEmriDurumuOku, kirp, OKUMA_METOTLARI, skalerBasariliMi } from '../kurallar.ts';
import { satirGondericisi } from '../satir-guncelleme.ts';
import { engel, type GonderimSonucu, hataMetni, okumaCagrisi, servisTanimi, sonucYaz, turBasi, type TurOrtami } from '../servis.ts';
import { gidenDenemesiYaz, gidenSatirlari } from '../sorgular.ts';
import { gecSilindiMi, hedefKayit, PASIF_KALDI, pasifEngeli, SILME_METODU, silmeEngeli, silmeParametreleri } from './kurallar.ts';
import { type Hedef, hedefler, kayitlariOku, omurPencereleri } from './servis.ts';
import { acikKapatmalar, atilmisSilme, aynadanSil, aynayiPasifle, baskasindaMi, eslenmisMi, hareketler, type Kapatma, kapatmaBasladi, kapatmaBitti } from './sorgular.ts';

// Silme kaydın bütün ömrünü okur (60 pencereye dek): bir tur öteki akışları uzun bekletmesin.
export const KAPATMA_TUR_SINIRI = 5;
const SAAT = 3_600_000;

interface Is { k: Kapatma; hedef: Hedef | null; elle: boolean; hareket: boolean; atilmis: number | null; pencereler: { bas: Date; son: Date }[] | null }
async function isleriBul(db: Db, simdi: Date): Promise<{ isler: Is[]; kalan: boolean }> {
  const acik = await acikKapatmalar(db);
  const isler: Is[] = [];
  for (const k of acik.slice(0, KAPATMA_TUR_SINIRI)) {
    const hedef = (await hedefler(db, [k.isEmriId])).get(k.isEmriId) ?? null;
    const o = await isEmriOzeti(db, k.isEmriId);
    isler.push({
      k, hedef, elle: await eslenmisMi(db, { isEmriId: k.isEmriId, no: k.no, smartesId: hedef?.smartesId ?? null }), hareket: (await hareketler(db, [k.no])).has(k.no), atilmis: await atilmisSilme(db, k),
      pencereler: k.islem === 'pasif' || o === null ? null : await omurPencereleri(db, k.isEmriId, o.uretimEmriId, simdi),
    });
  }
  return { isler, kalan: acik.length > isler.length };
}

// Pencerelerde bu numaranın çalışma kaydı var mı (üretim, hazırlık, duruş; adedi 0 olan da); okunamazsa nedeni.
async function calismaVar(istemci: SmartesIstemcisi, no: string, pencereler: readonly { bas: Date; son: Date }[], simdi: Date): Promise<boolean | string> {
  for (const p of pencereler) {
    const r = await okumaCagrisi(istemci, OKUMA_METOTLARI['is-emri-durumu'], gecmisSayimParametreleri(no, p), simdi);
    if (r.tur !== 'basarili') return `SmartES'teki çalışma kayıtları okunamadı: ${hataMetni(r)}`;
    if (r.deger.some((x) => { const k = isEmriDurumuOku(x); return k === null || k.isEmriNo === null || k.isEmriNo.trim() === no; })) return true;
  }
  return false;
}

// null: istek açık kalır, sonucu sonraki tur okur.
type Sonuc = { hata: string | null } | null;
const oldu = { hata: null };
const olmadi = (hata: string) => ({ hata });

// SmartES'in kaydı kabul ettiği bütün değerleriyle pasif gider, sonra yeniden okunur: etkilenen kayıt sayısına güvenilmez.
async function pasifle(vt: Veritabani, o: TurOrtami, istemci: SmartesIstemcisi, is: Is & { hedef: Hedef }, satir: AynaSatiri): Promise<string | null> {
  const { k } = is;
  if (!satir.pasif && !satir.bitti) {
    const r = await satirGondericisi(istemci, o, [satir.isEmriTarihi])({ smartesId: satir.smartesId, yer: { no: k.no, silindi: false, ayniNo: 1 }, ozet: '', adet: null, beklenen: null, kapanis: 'pasif', neden: null });
    if (r.hata !== null) return r.hata;
    const sonra = await kayitlariOku(istemci, k.no, o.saat(), istemci.liste);
    if (typeof sonra === 'string') return `Pasife alındığı doğrulanamadı. ${sonra}`;
    if (!sonra.some((x) => x.smartesId === satir.smartesId && x.pasif)) return 'SmartES cevap verdi ama iş açık kaldı';
  }
  const zaman = o.saat();
  await sonucYaz(vt, o, 'gonderim', { yaz: async (db) => {
    if (!is.hedef.kopuk && (await gidenSatirlari(db, [k.isEmriId]))[0]?.smartesIsEmriNo === k.no) await gidenDenemesiYaz(db, { isEmriId: k.isEmriId, smartesIsEmriNo: k.no, zaman, sonuc: { tur: 'kapandi' }, vardi: true });
    if (!satir.bitti) await aynayiPasifle(db, satir.smartesId);
    await olayYaz(db, { isEmriId: k.isEmriId, tur: 'pasif', no: k.no, smartesId: satir.smartesId, operasyon: satir.operasyon, gerekce: k.gerekce, kisiId: k.isteyenId, zaman });
  } });
  return null;
}

// Silme çağrısı atılmış istek: çağrı yinelenmez, kayıt SmartES'te duruyor mu diye bakılır.
async function silindiMi(vt: Veritabani, o: TurOrtami, istemci: SmartesIstemcisi, k: Kapatma, smartesId: number, cevap: string | null): Promise<Sonuc> {
  const l = await kayitlariOku(istemci, k.no, o.saat(), istemci.liste);
  if (typeof l === 'string') return null;
  if (l.some((x) => x.smartesId === smartesId)) return olmadi(`SmartES silmedi${cevap === null ? '' : ` (${cevap})`}; ${PASIF_KALDI}`);
  const zaman = o.saat();
  await sonucYaz(vt, o, 'gonderim', { yaz: async (db) => {
    await bagiSil(db, k.isEmriId);
    await aynadanSil(db, smartesId);
    await olayYaz(db, { isEmriId: k.isEmriId, tur: 'silindi', no: k.no, smartesId, operasyon: null, gerekce: k.gerekce, kisiId: k.isteyenId, zaman });
    await kapatmaBitti(db, k.isEmriId, null, zaman);
  } });
  return oldu;
}

// Oku, pasife al, yeniden oku, sil: pasife alınca tezgâhta başlatılamaz, arada başlamış olan ikinci okumada görülür.
async function sil(vt: Veritabani, o: TurOrtami, istemci: SmartesIstemcisi, is: Is & { hedef: Hedef }): Promise<Sonuc> {
  const { k, hedef, elle, hareket, pencereler } = is;
  const tanim = await servisTanimi(istemci, SILME_METODU, o.saat());
  if (!Array.isArray(tanim) || !tanim.some((x) => x.ad === 'ID')) return olmadi('SmartES servisinde silme metodu bulunamadı');
  // null: önceki silme çağrısı geç işlemiş, kayıt artık yok.
  const engeliOku = async (araliklar: readonly { bas: Date; son: Date }[]): Promise<AynaSatiri | string | null> => {
    const simdi = o.saat();
    const kayitlar = await kayitlariOku(istemci, k.no, simdi, istemci.liste);
    if (typeof kayitlar === 'string') return kayitlar;
    const hal = { kayitlar, smartesId: hedef.smartesId, baskasinda: await baskasindaMi(vt, hedef), silmeAtilmis: is.atilmis !== null };
    if (gecSilindiMi(hal)) return null;
    const neden = silmeEngeli({ ...hal, isEmriId: k.isEmriId, elle, hareket, pencere: pencereler !== null });
    if (neden !== null) return neden;
    const calisma = await calismaVar(istemci, k.no, araliklar, simdi);
    return typeof calisma === 'string' ? calisma : calisma ? 'çalışma ya da duruş kaydı var' : kayitlar[0]!;
  };
  const okumaBasi = o.saat();
  const once = await engeliOku(pencereler ?? []);
  if (once === null) return silindiMi(vt, o, istemci, k, is.atilmis!, null);
  if (typeof once === 'string') return olmadi(once);
  const hata = await pasifle(vt, o, istemci, is, once);
  if (hata !== null) return olmadi(`önce pasife alınamadı: ${hata}`);
  // İki sistemin saati ayrı olabilir: arada başlayan çalışma bir saat payla iki yana aranır.
  const sonra = await engeliOku([{ bas: new Date(okumaBasi.getTime() - SAAT), son: new Date(o.saat().getTime() + SAAT) }]);
  if (sonra === null) return silindiMi(vt, o, istemci, k, once.smartesId, null);
  if (typeof sonra === 'string' || sonra.smartesId !== once.smartesId) return olmadi(`${typeof sonra === 'string' ? sonra : 'SmartES\'teki kayıt değişmiş'}; ${PASIF_KALDI}`);
  const { smartesId } = sonra;
  await vt.tx((db) => kapatmaBasladi(db, k.isEmriId, smartesId, o.saat()));
  const r = await istemci.skaler(SILME_METODU, silmeParametreleri(smartesId), { yinele: false });
  return silindiMi(vt, o, istemci, k, smartesId, r.tur !== 'basarili' ? hataMetni(r) : skalerBasariliMi(r.deger) ? null : r.deger.hata ?? null);
}

async function pasif(vt: Veritabani, o: TurOrtami, istemci: SmartesIstemcisi, is: Is & { hedef: Hedef }): Promise<Sonuc> {
  const kayitlar = await kayitlariOku(istemci, is.k.no, o.saat(), istemci.liste);
  if (typeof kayitlar === 'string') return olmadi(kayitlar);
  const hal = { kayitlar, smartesId: is.hedef.smartesId, baskasinda: await baskasindaMi(vt, is.hedef) };
  const satir = hedefKayit(hal);
  if (typeof satir === 'string') return olmadi(satir);
  // Zaten pasif olan iş isteneni karşılar: CORE'daki iz ona uyar.
  const neden = satir.pasif ? null : pasifEngeli(hal);
  return neden !== null ? olmadi(neden) : { hata: await pasifle(vt, o, istemci, is, kayitlar[0]!) };
}

// Kişinin pasife alma ve silme istekleri; gönderimle aynı işte koştuğu için onunla yarışmaz.
export async function kapatmaTuru(vt: Veritabani, o: TurOrtami): Promise<GonderimSonucu> {
  const bas = await turBasi(vt, o, 'gonderim', async (db) => await engel(db, o.istemci) ?? { tur: 'hazir' as const, ...await isleriBul(db, o.saat()) });
  if (bas.tur !== 'hazir') return bas;
  const { istemci } = o;
  if (istemci === null) return { tur: 'ortam-degiskeni-yok' };
  const sayac = { gonderilen: 0, kapanan: 0, hatali: 0 };
  for (const is of bas.isler) {
    const { k, hedef } = is;
    const r = k.basladi !== null && k.smartesId !== null ? await silindiMi(vt, o, istemci, k, k.smartesId, null)
      : hedef === null || hedef.no !== k.no ? olmadi('Adımın SmartES bağı değişti')
        : await (k.islem === 'sil' ? sil : pasif)(vt, o, istemci, { ...is, hedef });
    if (r === null) continue;
    const { hata } = r;
    await sonucYaz(vt, o, 'gonderim', { yaz: async (db) => { await kapatmaBitti(db, k.isEmriId, hata === null ? null : kirp(hata), o.saat()); } });
    if (hata === null) sayac.kapanan++; else sayac.hatali++;
  }
  return { tur: 'islendi', ...sayac, ...(bas.kalan ? { devam: true } : {}) };
}
