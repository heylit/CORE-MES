import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { TelafiAcCevabi, TelafiAcYazimi, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denemeIsaretiniDevret } from '../ayarlar/disari.ts';
import { vazgecilenler, vazgecisEkle } from './bekleyen-isler/sorgular.ts';
import { EMIR_YOK, kayiptanFazlaVazgecis, TELAFI_EKSIK_DEGISTI, TELAFI_KAYNAK_DEGISTI, TELAFI_ROTA_YURURLUKTE_DEGIL, TELAFI_VAZGECIS_ACILDI, TELAFI_VAZGECIS_DUZELDI, telafiEngeli, telafiFazlaIletisi, telafiFazlasi, telafiKalani, telafiOnceligi, telafiOnerisi, vazgecistenDusen } from './kurallar.ts';
import { kurulBekleyenler } from './hatali-kurul.ts';
import { bolmeCozuculeri } from './siparis-acilisi.ts';
import * as s from './sorgular.ts';
import type { UstEmirSatiri } from './sorgular.ts';

// 4322 a, 4923: hurda ve redle (ofis, terminal, SmartES, fason dönüşü, kalite kararı) eksik kalan adet için Telafi emri. Kaynak kök emirdir (kolun ya da partinin kararı köke sayılır);
// aynı ürün, aynı rotanın yürürlükteki revizyonu, proje ve sipariş satırı kaynaktan; teslim kaynağın teslimi (değiştirilebilir),
// öncelik bir üst. Sipariş kalemi ve partileri değişmez (Risk x2).
// Kilitli okuma (Risk x3): eşzamanlı iki açılış aynı önceki telafileri saymaz, ikincisi birincinin emrini görür.
async function kaynak(db: Db, emirId: number, kilit = false): Promise<UstEmirSatiri> {
  const kokId = await s.telafiKoku(db, emirId);
  const e = kokId === null ? null : await s.ustEmirBul(db, kokId, kilit);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  // Kök kilitsiz bulundu: kilit beklerken emir başka emirle birleştiyse kaynak artık odur, eski kök kendi telafisini görür, ötekini görmez.
  if (kilit && (await s.telafiKoku(db, emirId)) !== e.id) throw cakisma(TELAFI_KAYNAK_DEGISTI);
  return e;
}

// Fason dönüşünün giriş kalitesinde reddedilen adet (stok defterindeki kararlar); stok bu modülü okuduğu için bağ kablolamada kurulur.
export type FasonGkkReddiCozucusu = (db: Db, isEmriId: number) => Promise<number>;
let fasonGkkReddi: FasonGkkReddiCozucusu | null = null;
export function fasonGkkReddiCozucusuKaydet(c: FasonGkkReddiCozucusu | null): void { fasonGkkReddi = c; }

async function telafiHesaplari(db: Db, emirler: readonly UstEmirSatiri[]) {
  const idler = emirler.map((e) => e.id);
  const sayimlar = await s.telafiSayimlari(db, idler);
  const fasonReddi = new Map<number, number>();
  if (fasonGkkReddi !== null) for (const f of await s.telafiDonenFasonlari(db, idler)) fasonReddi.set(f.kok, (fasonReddi.get(f.kok) ?? 0) + (await fasonGkkReddi(db, f.isEmriId)));
  return new Map(emirler.map((e) => {
    const { hurda, red: sayilanRed, onceki, ...bitis } = sayimlar.get(e.id)!;
    const red = sayilanRed + (fasonReddi.get(e.id) ?? 0);
    const fazla = telafiFazlasi({ hurda, red, ...bitis });
    const onerilen = telafiOnerisi({ hurda, red, onceki, fazla });
    return [e.id, { hurda, red, onceki, fazla, onerilen, engel: telafiEngeli(e, onerilen) }] as const;
  }));
}
const telafiHesabi = async (db: Db, e: UstEmirSatiri) => (await telafiHesaplari(db, [e])).get(e.id)!;

// Bekleyen işler listesinin satırları; kimlikler hesabın kökleridir (telafiAdaylari).
export async function telafiEksikleri(db: Db, kokIdleri: readonly number[]) {
  const emirler = await s.ustEmirlerBul(db, kokIdleri);
  const hesaplar = await telafiHesaplari(db, emirler);
  return emirler.map((emir) => ({ emir, hesap: hesaplar.get(emir.id)! }));
}

// Eksik kalan adet üretilmeyecek: liste satırı kişi ve nedenle kapanır. Emir kilidi hem telafi açılışını hem ikinci vazgeçişi bekletir.
export async function telafiGerekmiyor(db: Db, kisiId: number, emirId: number, g: { adet: number; neden: string }): Promise<{ kaldi: number }> {
  const e = await kaynak(db, emirId, true);
  const { engel, onerilen } = await telafiHesabi(db, e);
  if (engel !== null) throw cakisma(engel);
  if (telafiKalani(onerilen, (await vazgecilenler(db, [e.id])).get(e.id) ?? 0) !== g.adet) throw cakisma(TELAFI_EKSIK_DEGISTI);
  await vazgecisEkle(db, { emirId: e.id, adet: g.adet, neden: g.neden, kisiId });
  return { kaldi: 0 };
}

// Hurda sayımı azaltılınca çağrılır. Kök kilitlenmez: kolun sayımı kolu kilitlemiştir, bölme ise önce kökü kilitler.
export async function vazgecisiHurdayaCek(db: Db, kisiId: number, emirId: number): Promise<void> {
  const kokId = await s.telafiKoku(db, emirId);
  const vazgecilen = kokId === null ? 0 : (await vazgecilenler(db, [kokId])).get(kokId) ?? 0;
  if (kokId === null || vazgecilen <= 0) return;
  const fazlasi = kayiptanFazlaVazgecis(vazgecilen, await telafiHesabi(db, await kaynak(db, kokId)));
  if (fazlasi > 0) await vazgecisEkle(db, { emirId: kokId, adet: -fazlasi, neden: TELAFI_VAZGECIS_DUZELDI, kisiId });
}

// Arşive alma penceresinin uyarısı (5326): emir arşive alınınca telafisi açılamayacak adet. Kolun ve partinin hurdası kökte sayılır, kök açık
// kaldıkça telafisi açılır; telafisi zaten açılamayan emirde kaybedilen yoktur.
export async function acilmamisTelafi(db: Db, emirId: number): Promise<number> {
  const e = await kaynak(db, emirId);
  if (e.id !== emirId) return 0;
  const { engel, onerilen } = await telafiHesabi(db, e);
  return engel === null ? onerilen : 0;
}

// 4877: hurda ya da red kararı kurul imzasında bekleyen adet. Karar uygulanmadan sayıma girmez, öneriye eklenmez; Planlama bilerek erken açabilir.
async function kuruldakiKayip(db: Db, kokId: number): Promise<number> {
  const kayitlar = await s.telafiKararsizHatalilari(db, kokId);
  const kurul = await kurulBekleyenler(db, kayitlar.map((h) => h.id));
  return kayitlar.reduce((t, h) => t + (['hurda', 'red'].includes(kurul.get(h.id)?.karar ?? '') ? h.adet : 0), 0);
}

async function telafiKaynagi(db: Db, e: UstEmirSatiri): Promise<{ id: number; emirNo: string } | null> {
  const k = e.telafiKaynakEmirId === null ? null : await s.ustEmirBul(db, e.telafiKaynakEmirId);
  return k === null ? null : { id: k.id, emirNo: k.emirNo };
}

// Emrin (kolun, partinin) kök emrine açılmış telafi emirleri; emir yoksa boş.
export async function emrinTelafileri(db: Db, emirId: number): Promise<{ id: number; emirNo: string; adet: number; durum: string }[]> {
  const kokId = await s.telafiKoku(db, emirId);
  return kokId === null ? [] : s.kokunTelafileri(db, kokId);
}

export async function telafiDurumu(db: Db, emirId: number): Promise<TelafiDurumuCevabi> {
  const e = await kaynak(db, emirId);
  return {
    kaynak: { id: e.id, emirNo: e.emirNo }, ...(await telafiHesabi(db, e)), kuruldaki: await kuruldakiKayip(db, e.id), teslim: e.teslim,
    telafiler: await s.kokunTelafileri(db, e.id), telafiKaynagi: await telafiKaynagi(db, e),
  };
}

export async function telafiAc(db: Db, kullanici: Kullanici, emirId: number, g: TelafiAcYazimi): Promise<TelafiAcCevabi> {
  const e = await kaynak(db, emirId, true);
  const { engel, onerilen } = await telafiHesabi(db, e);
  if (engel !== null) throw cakisma(engel);
  // Uyarıyla geç: önerilenden fazlası onay ister; onay isteğin gövdesiyle denetim kaydına girer (iz).
  if (g.adet > onerilen && g.fazlaOnay !== true) throw new UygulamaHatasi('CAKISMA', telafiFazlaIletisi(onerilen), { alan: 'fazlaOnay' });
  const rota = bolmeCozuculeri();
  const rotaId = rota === undefined ? null : await rota.revizyonunRotasi(db, e.kaynakRotaRevizyonId!);
  const hedef = rota === undefined || rotaId === null ? null : await rota.turunRotasi(db, e.malzemeNo!, e.emirTuru, rotaId);
  if (rota === undefined || hedef?.revizyonId == null) throw cakisma(TELAFI_ROTA_YURURLUKTE_DEGIL);
  const { uretimEmriId } = await rota.emreKopyala(db, kullanici, hedef.revizyonId, {
    adet: g.adet, teslim: g.teslim, oncelik: telafiOnceligi(e.oncelik), taslak: false, projeId: e.projeId,
    siparisSatiriId: e.siparisSatiriId, siparisPartiId: null, emirTuru: 'telafi', telafiKaynakEmirId: e.id,
  });
  const geriAlinan = vazgecistenDusen(g.adet, onerilen, (await vazgecilenler(db, [e.id])).get(e.id) ?? 0);
  if (geriAlinan > 0) await vazgecisEkle(db, { emirId: e.id, adet: -geriAlinan, neden: TELAFI_VAZGECIS_ACILDI, kisiId: kullanici.id });
  // Risk n2: deneme kaynağın telafisi de deneme sayılır; kaynak temizlenirken telafi onu kilitlemez.
  await denemeIsaretiniDevret(db, 'uretim_emri', e.id, uretimEmriId);
  const acilan = await s.ustEmirBul(db, uretimEmriId);
  return { uretimEmriId, emirNo: acilan?.emirNo ?? '' };
}
