import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, onayGerekli, yetkiYok } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { ApqpCevabi, KapiKarariVerisi, KapiSarti, KunyeVerisi, OgeVerisi, Teslimat, PswDurumu, SartKomutuCevabi, SartlarimCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { PPAP_OGE_SAYISI } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { kisiAdlari, kisiSecenekleri } from '../kisiler/disari.ts';
import {
  ACIK_SART_ONAY, APQP_VAR, APQP_YOK, GEC_ACIK_TESLIMAT, ekipReddi, PROJE_YOK, SART_YOK, SORUMLU_ETKIN_DEGIL, acikTeslimatlar, gecilenFaz, kapiKarariReddi,
  kapiYenidenAcmaReddi, oncekiAcikSartlar, sartDurumReddi, sartYetkilisiMi, teslimatlar,
} from './kurallar.ts';
import type { GecerliKapi, ParcaHalkasi, SatirGorevi, TeslimatSonucu } from './kurallar.ts';
import { projeKilitle, projeSiparisKalemleri, rolAdlari } from './servis.ts';
import * as sorgular from './sorgular.ts';
import type { GorevSatiri, KapiSartiSatiri, KapiSatiri } from './sorgular.ts';

// 3845 dilim 2: parçanın proses halkaları Proses'ten okunur; bağ kablolamadadır (projeler -> proses -> üretim emirleri -> projeler
// döngüsü olmasın diye). Bağ yoksa teslimatların kaynaklı olanları bilinmez (null) gösterilir.
export interface ApqpParcaDosyasi {
  malzeme: { no: number; kod: string; ad: string | null };
  parcaRevizyonu: string | null;
  rota: { revizyon: string } | null;
  halkalar: readonly ParcaHalkasi[];
}
export type ApqpParcaCozucusu = (db: Db, malzemeNo: number) => Promise<ApqpParcaDosyasi>;
let parcaCozucusu: ApqpParcaCozucusu | null = null;
export const apqpParcaCozucusuKaydet = (c: ApqpParcaCozucusu | null): void => { parcaCozucusu = c; };

// 3975-2: parçanın en yeni PPAP dosyası Kalite Merkezi'nden okunur (Kalite Merkezi üst kattadır; bağ kablolamada). Bağ yoksa bilinmez.
export type ApqpPpapCozucusu = (db: Db, malzemeNo: number) => Promise<{ id: number; revizyon: string | null; pswDurumu: PswDurumu } | null>;
let ppapCozucusu: ApqpPpapCozucusu | null = null;
export const apqpPpapCozucusuKaydet = (c: ApqpPpapCozucusu | null): void => { ppapCozucusu = c; };

// 4205 D5: satırın otomatik kanıtı: parçanın kaynak modüldeki son yayını (revizyon, gün). Bağ kablolamada; bağ yoksa bilinmez (null).
// Kanıt yalnız gösterilir; satırın durumunu değiştirmez (durum elle, görev ya da kaynak halkadan gelir).
export interface ApqpYayin { revizyon: string; tarih: string }
export type ApqpKanitCozucusu = (db: Db, malzemeNo: number) => Promise<ApqpYayin | null>;
const kanitCozuculeri = new Map<string, ApqpKanitCozucusu>();
const kanitKaydet = (anahtar: string) => (c: ApqpKanitCozucusu | null): void => {
  if (c === null) kanitCozuculeri.delete(anahtar); else kanitCozuculeri.set(anahtar, c);
};
// Otomatik kanıtı Proses'ten gelen satırlar: proses.oku olmayan kanıtı görmez (prosesAyrintisiniGizle).
// 4205 D5b: ön rota (EBOM) kanıtı ayrı satır açmaz, proses akışı satırında (ppap-5) durur; kapı hazırlığı değişmez.
const PROSES_KANITLARI: ReadonlySet<string> = new Set(['ppap-5', 'ppap-6']);
// Kalite Merkezi'nden gelenler: kalite-merkezi.oku olmayan görmez (ppapDosyasiniGizle).
const KALITE_KANITLARI: ReadonlySet<string> = new Set(['ppap-7', 'ppap-8']);
export const apqpPfmeaCozucusuKaydet = kanitKaydet('ppap-6');
export const apqpOnRotaCozucusuKaydet = kanitKaydet('ppap-5');
export const apqpKontrolPlaniCozucusuKaydet = kanitKaydet('ppap-7');
export const apqpMsaCozucusuKaydet = kanitKaydet('ppap-8');

async function parcaDosyalari(db: Db, projeId: number): Promise<{ siparisli: boolean; dosyalar: ApqpParcaDosyasi[] | null }> {
  const k = await projeSiparisKalemleri(db, projeId);
  const siparisli = k.siparisler.length > 0;
  if (parcaCozucusu === null) return { siparisli, dosyalar: null };
  const cozucu = parcaCozucusu;
  const dosyalar: ApqpParcaDosyasi[] = [];
  for (const no of [...new Set(k.siparisler.flatMap((sp) => sp.kalemler.map((x) => x.malzemeNo)))]) dosyalar.push(await cozucu(db, no));
  return { siparisli, dosyalar };
}

const gecerliKapilar = (kapilar: readonly KapiSatiri[]): GecerliKapi[] =>
  kapilar.filter((k) => k.yeniden_acma_an === null).map((k) => ({ faz: k.faz, karar: k.karar }));

// APQP açılmamış projede kayıt null döner; proje yoksa 404.
export async function apqpOku(db: Db, projeId: number): Promise<ApqpCevabi> {
  const a = await sorgular.apqpGetir(db, projeId);
  if (a === null) {
    if (!(await sorgular.projeVarMi(db, projeId))) throw bulunamadi(PROJE_YOK);
    return { apqp: null, kapilar: [], ogeler: [], parcalar: [], teslimatlar: [], acikKapiTaslari: [] };
  }
  const { parcalar, teslimat } = await teslimatOku(db, projeId, a.psw_durumu);
  const [kapilar, sartlar, ogeler] = [await sorgular.kapilar(db, projeId), await sorgular.kapiSartlari(db, projeId), await sorgular.ppapOgeleri(db, projeId)];
  const ekip = await sorgular.apqpEkibi(db, projeId);
  const adlar = await kisiAdlari(db, [
    a.acan_id, ...ekip.map((u) => u.kisi_id), ...kapilar.flatMap((k) => [k.karar_veren_id, ...(k.yeniden_acan_id === null ? [] : [k.yeniden_acan_id])]),
    ...sartlar.flatMap((s) => [s.sorumlu_id, ...(s.kapatan_id === null ? [] : [s.kapatan_id])]), ...ogeler.map((o) => o.guncelleyen_id),
  ]);
  const ad = (id: number | null): string | null => (id === null ? null : adlar.get(id) ?? null);
  const ogeHaritasi = new Map(ogeler.map((o) => [o.oge, o]));
  return {
    apqp: {
      seviye: a.seviye, durdu: a.durdu, pswDurumu: a.psw_durumu as PswDurumu | null, gecilenFaz: gecilenFaz(gecerliKapilar(kapilar)),
      acanAd: ad(a.acan_id), acilis: a.acilis, sopTarihi: a.sop_tarihi, ppapSunumTarihi: a.ppap_sunum_tarihi,
      ekip: ekip.map((u) => ({ alan: u.alan, kisiId: u.kisi_id, kisiAd: ad(u.kisi_id), lider: u.lider })), surum: a.surum,
    },
    kapilar: kapilar.map((k) => ({
      id: k.id, faz: k.faz, karar: k.karar, aciklama: k.aciklama, kararVerenAd: ad(k.karar_veren_id), kararAn: k.karar_an,
      sartlar: sartlar.filter((s) => s.kapi_id === k.id).map((s) => sartGorunumu(s, ad)),
      acikSartlaGecildi: k.acik_sartla_gecildi,
      yenidenAcanAd: ad(k.yeniden_acan_id), yenidenAcmaGerekcesi: k.yeniden_acma_gerekcesi, yenidenAcmaAn: k.yeniden_acma_an,
    })),
    ogeler: Array.from({ length: PPAP_OGE_SAYISI }, (_, i) => {
      const o = ogeHaritasi.get(i + 1);
      return {
        oge: i + 1, durum: o?.durum ?? null, aciklama: o?.aciklama ?? null,
        guncelleyenAd: o === undefined ? null : ad(o.guncelleyen_id), guncelleme: o?.guncelleme ?? null,
      };
    }),
    parcalar,
    teslimatlar: teslimat,
    acikKapiTaslari: await sorgular.acikKapiTaslari(db, projeId),
  };
}

const sartGorunumu = (s: KapiSartiSatiri, ad: (id: number | null) => string | null): KapiSarti => ({
  sira: s.sira, metin: s.metin, sorumluKisiId: s.sorumlu_id, sorumluAd: ad(s.sorumlu_id), sonGun: s.son_gun,
  durum: s.durum, kapatanAd: ad(s.kapatan_id), kapanisAn: s.kapanis_an, kapanisAciklama: s.kapanis_aciklama,
});

const kontrolVar = (g: GorevSatiri): boolean => g.kontrol_kisi_id !== null || g.kontrol_rol_id !== null;
const satirGorevi = (g: GorevSatiri): SatirGorevi => ({ durum: g.durum, onaylandi: g.onaylandi, kontrolVar: kontrolVar(g), belgeVar: g.kanit_no !== null });

// 4205 D2: satıra bağlı görevin özeti; yapan kişi yoksa rolün adı.
async function gorevOzetleri(db: Db, gorevler: readonly GorevSatiri[]): Promise<Map<string, Teslimat['gorev']>> {
  if (gorevler.length === 0) return new Map();
  const kisiler = await kisiAdlari(db, gorevler.flatMap((g) => (g.sorumlu_kisi_id === null ? [] : [g.sorumlu_kisi_id])));
  const roller = gorevler.some((g) => g.sorumlu_kisi_id === null && g.yapan_rol_id !== null) ? await rolAdlari(db) : new Map<number, string>();
  return new Map(gorevler.flatMap((g) => (g.apqp_teslimat === null ? [] : [[g.apqp_teslimat, {
    id: g.id, ad: g.ad, durum: g.durum as NonNullable<Teslimat['gorev']>['durum'], onaylandi: g.onaylandi,
    yapanAd: (g.sorumlu_kisi_id === null ? null : kisiler.get(g.sorumlu_kisi_id)) ?? (g.yapan_rol_id === null ? null : roller.get(g.yapan_rol_id)) ?? null,
    planBitis: g.plan_bitis, gercekBitis: g.gercek_bitis, ilerleme: g.ilerleme, kanitNo: g.kanit_no, kanitRev: g.kanit_rev, riskNotu: g.risk_notu,
  }] as const])));
}

async function teslimatOku(db: Db, projeId: number, psw: string | null): Promise<{ parcalar: ApqpCevabi['parcalar']; teslimat: Teslimat[] }> {
  const { siparisli, dosyalar } = await parcaDosyalari(db, projeId);
  const gorevler = await sorgular.apqpGorevleri(db, projeId);
  const ozetler = await gorevOzetleri(db, gorevler);
  const elle = new Map((await sorgular.ppapOgeleri(db, projeId)).map((o) => [o.oge, o.durum]));
  const parcalar: ApqpCevabi['parcalar'] = [];
  for (const d of dosyalar ?? []) {
    parcalar.push({
      no: d.malzeme.no, kod: d.malzeme.kod, ad: d.malzeme.ad, parcaRevizyonu: d.parcaRevizyonu, rotaRevizyonu: d.rota?.revizyon ?? null,
      ppap: ppapCozucusu === null ? null : { dosya: await ppapCozucusu(db, d.malzeme.no) },
    });
  }
  const otomatik = new Map<string, Teslimat['otomatikKanit']>();
  for (const [anahtar, cozucu] of kanitCozuculeri) {
    const liste: NonNullable<Teslimat['otomatikKanit']> = [];
    for (const d of dosyalar ?? []) {
      const y = await cozucu(db, d.malzeme.no);
      if (y !== null) liste.push({ parcaKodu: d.malzeme.kod, ...y });
    }
    otomatik.set(anahtar, dosyalar === null ? null : liste);
  }
  return {
    parcalar,
    teslimat: teslimatlar({
      siparisli, psw, parcaHalkalari: dosyalar === null ? null : dosyalar.map((d) => d.halkalar), elle,
      gorevler: new Map(gorevler.flatMap((g) => (g.apqp_teslimat === null ? [] : [[g.apqp_teslimat, satirGorevi(g)] as const]))),
    }).map((t: TeslimatSonucu): Teslimat => ({ ...t, gorev: ozetler.get(t.anahtar) ?? null, otomatikKanit: otomatik.get(t.anahtar) ?? null })),
  };
}

// PRJ-30: APQP yalnız aktif projede, proje başına bir kez açılır; seviye açan seçer.
export async function apqpAc(db: Db, kisiId: number, projeId: number, seviye: number): Promise<ApqpCevabi> {
  await projeKilitle(db, projeId, true);
  if (!(await sorgular.apqpEkle(db, projeId, seviye, kisiId))) throw cakisma(APQP_VAR);
  return apqpOku(db, projeId);
}

// Her yazma önce kaydın sürümünü koşullu artırır: satır kilitlenir, eşzamanlı ikinci yazma 409 alır.
async function surumIlerlet(db: Db, kisiId: number, projeId: number, surum: number): Promise<void> {
  await projeKilitle(db, projeId, true);
  await surumluGuncelle({
    guncelle: () => sorgular.apqpSurumArtir(db, projeId, surum, kisiId),
    varMi: () => sorgular.apqpVarMi(db, projeId),
    bulunamadiIletisi: APQP_YOK,
  });
}

// Seviye değişebilir; öğe durumları ve kanıtlar silinmez.
export async function apqpSeviye(db: Db, kisiId: number, projeId: number, g: { seviye: number; surum: number }): Promise<ApqpCevabi> {
  await projeKilitle(db, projeId, true);
  await surumluGuncelle({
    guncelle: () => sorgular.apqpSeviyeYaz(db, projeId, g.seviye, g.surum, kisiId),
    varMi: () => sorgular.apqpVarMi(db, projeId),
    bulunamadiIletisi: APQP_YOK,
  });
  return apqpOku(db, projeId);
}

export async function pswYaz(db: Db, kisiId: number, projeId: number, g: { durum: PswDurumu | null; surum: number }): Promise<ApqpCevabi> {
  await projeKilitle(db, projeId, true);
  await surumluGuncelle({
    guncelle: () => sorgular.apqpPswYaz(db, projeId, g.durum, g.surum, kisiId),
    varMi: () => sorgular.apqpVarMi(db, projeId),
    bulunamadiIletisi: APQP_YOK,
  });
  return apqpOku(db, projeId);
}

export async function ppapOgeYaz(db: Db, kisiId: number, projeId: number, oge: number, g: OgeVerisi): Promise<ApqpCevabi> {
  await surumIlerlet(db, kisiId, projeId, g.surum);
  await sorgular.ppapOgeYaz(db, projeId, oge, g, kisiId);
  return apqpOku(db, projeId);
}

// 4205 D1: künye (SOP, PPAP sunum tarihi, CFT) baştan yazılır; kapı ve durdurma künyeyi kilitlemez.
export async function kunyeYaz(db: Db, kisiId: number, projeId: number, g: KunyeVerisi): Promise<ApqpCevabi> {
  await surumIlerlet(db, kisiId, projeId, g.surum);
  const eski = new Set((await sorgular.apqpEkibi(db, projeId)).map((u) => u.kisi_id));
  const yeniKisiVar = g.ekip.some((u) => !eski.has(u.kisiId));
  const etkin = yeniKisiVar ? new Set((await kisiSecenekleri(db)).map((k) => k.id)) : new Set<number>();
  const ret = ekipReddi(g.ekip, eski, etkin);
  if (ret !== null) throw dogrulama(ret, 'ekip');
  await sorgular.kunyeTarihleriYaz(db, projeId, g.sopTarihi, g.ppapSunumTarihi);
  await sorgular.apqpEkibiYaz(db, projeId, g.ekip);
  return apqpOku(db, projeId);
}

// PRJ-31, PRJ-32: kapı kararı sırayla; "dur" APQP'yi durdurur.
export async function kapiKarariVer(db: Db, kisiId: number, projeId: number, faz: number, g: KapiKarariVerisi): Promise<ApqpCevabi> {
  await surumIlerlet(db, kisiId, projeId, g.surum);
  const a = await sorgular.apqpGetir(db, projeId);
  if (a === null) throw bulunamadi(APQP_YOK);
  const kapilar = await sorgular.kapilar(db, projeId);
  const ret = kapiKarariReddi(a.durdu, gecerliKapilar(kapilar), faz, { ...g, sartSayisi: g.sartlar.length });
  if (ret !== null) throw dogrulama(ret);
  // 4025 A6: önceki kapılarda açık şart varsa karar onayla kaydedilir ve işaretlenir; onaysız istek açık şartları geri alır.
  const tumSartlar = await sorgular.kapiSartlari(db, projeId);
  const acikSartlar = oncekiAcikSartlar(
    kapilar.map((k) => ({ faz: k.faz, gecerli: k.yeniden_acma_an === null, sartlar: tumSartlar.filter((s) => s.kapi_id === k.id) })), faz, g.karar,
  );
  if (acikSartlar.length > 0 && !g.acikSartlaGec) {
    const fazi = new Map(kapilar.map((k) => [k.id, k.faz]));
    throw onayGerekli(ACIK_SART_ONAY, { acikSartlar: acikSartlar.map((s) => ({ faz: fazi.get(s.kapi_id) ?? null, sira: s.sira, sonGun: s.son_gun })) });
  }
  // PRJ-36: "Geç" yalnız fazın teslimatları tamamken; şart sorumlusu etkin kişi olmalı.
  if (g.karar === 'gec' && acikTeslimatlar((await teslimatOku(db, projeId, a.psw_durumu)).teslimat, faz).length > 0) throw dogrulama(GEC_ACIK_TESLIMAT);
  if (g.sartlar.length > 0) {
    const etkin = new Set((await kisiSecenekleri(db)).map((k) => k.id));
    if (g.sartlar.some((x) => !etkin.has(x.sorumluKisiId))) throw dogrulama(SORUMLU_ETKIN_DEGIL, 'sartlar');
  }
  const kapiId = await sorgular.kapiEkle(db, projeId, faz, g.karar, g.aciklama, kisiId, acikSartlar.length > 0);
  await sorgular.kapiSartlariEkle(db, kapiId, g.sartlar);
  if (g.karar === 'dur') await sorgular.apqpDurumYaz(db, projeId, true);
  else await sorgular.kapiTasiniKapat(db, projeId, faz, kisiId);
  return apqpOku(db, projeId);
}

// PRJ-33: yanlış karar silinmez; gerekçeyle yeniden açılır, iz kalır. "Dur" yeniden açılınca APQP sürer.
export async function kapiYenidenAc(
  db: Db, kisiId: number, projeId: number, faz: number, g: { gerekce: string; surum: number },
): Promise<ApqpCevabi> {
  await surumIlerlet(db, kisiId, projeId, g.surum);
  const ret = kapiYenidenAcmaReddi(gecerliKapilar(await sorgular.kapilar(db, projeId)), faz);
  if (ret !== null) throw dogrulama(ret);
  const karar = await sorgular.kapiYenidenAc(db, projeId, faz, g.gerekce, kisiId);
  if (karar === 'dur') await sorgular.apqpDurumYaz(db, projeId, false);
  return apqpOku(db, projeId);
}

// 4025 A2: şartı sorumlusu ya da kapı yetkilisi kapatır; aynı kurallarla gerekçeyle geri açar. İz hareket defterinde kalır.
// Kapatma APQP sürümünü artırmaz: sorumlu kaydı görmeden (Görevlerim'den) kapatabilir; satır kilidi eşzamanlı yazmayı sıraya koyar.
export async function sartDurumuDegistir(
  db: Db, kisi: { id: number; kapiYetkisi: boolean }, projeId: number, faz: number, sira: number,
  eylem: 'kapat' | 'geri-ac', aciklama: string | null,
): Promise<SartKomutuCevabi> {
  await projeKilitle(db, projeId, true);
  const s = await sorgular.gecerliKapiSarti(db, projeId, faz, sira);
  if (s === null) throw bulunamadi(SART_YOK);
  if (!sartYetkilisiMi(kisi.id, s.sorumlu_id, kisi.kapiYetkisi)) throw yetkiYok();
  const ret = sartDurumReddi(s.durum, eylem);
  if (ret !== null) throw cakisma(ret);
  await sorgular.sartDurumYaz(db, s.id, eylem, aciklama, kisi.id);
  const yeni = await sorgular.gecerliKapiSarti(db, projeId, faz, sira);
  if (yeni === null) throw bulunamadi(SART_YOK);
  const adlar = await kisiAdlari(db, [yeni.sorumlu_id, ...(yeni.kapatan_id === null ? [] : [yeni.kapatan_id])]);
  return { sart: sartGorunumu(yeni, (id) => (id === null ? null : adlar.get(id) ?? null)) };
}

// 4025 A4: kişinin sorumlu olduğu açık şartlar; gecikme ekranda bugünle hesaplanır.
export async function sartlarim(db: Db, kisiId: number): Promise<SartlarimCevabi> {
  return {
    sartlar: (await sorgular.acikKapiSartlari(db, kisiId)).map((s) => ({
      projeId: s.proje_id, projeKod: s.proje_kod, faz: s.faz, sira: s.sira, metin: s.metin, sonGun: s.son_gun,
    })),
  };
}

// Kalite Merkezi'ni okuyamayan PPAP dosyasını ve Kalite'den gelen kanıtı (kontrol planı, MSA) görmez: bilinmez (null), yok değil.
export function ppapDosyasiniGizle(c: ApqpCevabi, kaliteGorur: boolean): ApqpCevabi {
  if (kaliteGorur) return c;
  return {
    ...c,
    parcalar: c.parcalar.map((p) => ({ ...p, ppap: null })),
    teslimatlar: c.teslimatlar.map((t) => (KALITE_KANITLARI.has(t.anahtar) ? { ...t, otomatikKanit: null } : t)),
  };
}

// Proses okuma yetkisi olmayan teslimatın durumunu görür; özet, bağlantı ve parça revizyonları gizlenir (veri yok değil, yetki yok: null).
export function prosesAyrintisiniGizle(c: ApqpCevabi, prosesGorur: boolean): ApqpCevabi {
  if (prosesGorur) return c;
  return {
    ...c,
    parcalar: c.parcalar.map((p) => ({ ...p, parcaRevizyonu: null, rotaRevizyonu: null })),
    teslimatlar: c.teslimatlar.map((t) => {
      const u = PROSES_KANITLARI.has(t.anahtar) ? { ...t, otomatikKanit: null } : t;
      return u.kaynak === 'proses' ? { ...u, ozet: null, yol: null, yolAdi: null } : u;
    }),
  };
}
