import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { ApqpCevabi, KapiKarariVerisi, OgeVerisi, PswDurumu } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { PPAP_OGE_SAYISI } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { APQP_VAR, APQP_YOK, PROJE_YOK, gecilenFaz, kapiKarariReddi, kapiYenidenAcmaReddi } from './kurallar.ts';
import type { GecerliKapi } from './kurallar.ts';
import { projeKilitle } from './servis.ts';
import * as sorgular from './sorgular.ts';
import type { KapiSatiri } from './sorgular.ts';

const gecerliKapilar = (kapilar: readonly KapiSatiri[]): GecerliKapi[] =>
  kapilar.filter((k) => k.yeniden_acma_an === null).map((k) => ({ faz: k.faz, karar: k.karar }));

// APQP açılmamış projede kayıt null döner; proje yoksa 404.
export async function apqpOku(db: Db, projeId: number): Promise<ApqpCevabi> {
  const a = await sorgular.apqpGetir(db, projeId);
  if (a === null) {
    if (!(await sorgular.projeVarMi(db, projeId))) throw bulunamadi(PROJE_YOK);
    return { apqp: null, kapilar: [], ogeler: [] };
  }
  const [kapilar, sartlar, ogeler] = [await sorgular.kapilar(db, projeId), await sorgular.kapiSartlari(db, projeId), await sorgular.ppapOgeleri(db, projeId)];
  const adlar = await kisiAdlari(db, [
    a.acan_id, ...kapilar.flatMap((k) => [k.karar_veren_id, ...(k.yeniden_acan_id === null ? [] : [k.yeniden_acan_id])]),
    ...sartlar.map((s) => s.sorumlu_id), ...ogeler.map((o) => o.guncelleyen_id),
  ]);
  const ad = (id: number | null): string | null => (id === null ? null : adlar.get(id) ?? null);
  const ogeHaritasi = new Map(ogeler.map((o) => [o.oge, o]));
  return {
    apqp: {
      seviye: a.seviye, durdu: a.durdu, pswDurumu: a.psw_durumu as PswDurumu | null, gecilenFaz: gecilenFaz(gecerliKapilar(kapilar)),
      acanAd: ad(a.acan_id), acilis: a.acilis, surum: a.surum,
    },
    kapilar: kapilar.map((k) => ({
      id: k.id, faz: k.faz, karar: k.karar, aciklama: k.aciklama, kararVerenAd: ad(k.karar_veren_id), kararAn: k.karar_an,
      sartlar: sartlar.filter((s) => s.kapi_id === k.id).map((s) => ({
        sira: s.sira, metin: s.metin, sorumluKisiId: s.sorumlu_id, sorumluAd: ad(s.sorumlu_id), sonGun: s.son_gun,
      })),
      yenidenAcanAd: ad(k.yeniden_acan_id), yenidenAcmaGerekcesi: k.yeniden_acma_gerekcesi, yenidenAcmaAn: k.yeniden_acma_an,
    })),
    ogeler: Array.from({ length: PPAP_OGE_SAYISI }, (_, i) => {
      const o = ogeHaritasi.get(i + 1);
      return {
        oge: i + 1, durum: o?.durum ?? null, aciklama: o?.aciklama ?? null,
        guncelleyenAd: o === undefined ? null : ad(o.guncelleyen_id), guncelleme: o?.guncelleme ?? null,
      };
    }),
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

// PRJ-31, PRJ-32: kapı kararı sırayla; "dur" APQP'yi durdurur.
export async function kapiKarariVer(db: Db, kisiId: number, projeId: number, faz: number, g: KapiKarariVerisi): Promise<ApqpCevabi> {
  await surumIlerlet(db, kisiId, projeId, g.surum);
  const a = await sorgular.apqpGetir(db, projeId);
  if (a === null) throw bulunamadi(APQP_YOK);
  const ret = kapiKarariReddi(a.durdu, gecerliKapilar(await sorgular.kapilar(db, projeId)), faz, { ...g, sartSayisi: g.sartlar.length });
  if (ret !== null) throw dogrulama(ret);
  const kapiId = await sorgular.kapiEkle(db, projeId, faz, g.karar, g.aciklama, kisiId);
  await sorgular.kapiSartlariEkle(db, kapiId, g.sartlar);
  if (g.karar === 'dur') await sorgular.apqpDurumYaz(db, projeId, true);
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
