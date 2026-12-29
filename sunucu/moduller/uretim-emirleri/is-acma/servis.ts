import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { aramaMetni } from '#paylasilan/kayit-aramasi.ts';
import { IS_ACMA_ARAMA_SINIRI, type IsAcmaAramaCevabi, type IsAcmaCevabi, type IsAcmaEmri } from '#paylasilan/sozlesme/is-acma.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { hurdaNedenleriniListele, SABIT_HURDA_KODLARI } from '../../durus-nedenleri/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { siparisiUyanSatirlar, siparisSatiriOzetleri } from '../../siparisler/disari.ts';
import { REWORK_ADIMI } from '../hatali-parca.ts';
import { calismaDurumu, ekAdimAcilisi, EMIR_YOK, gorunenDurum, reworkAcilisi, reworkAdimiEngeli, sayimIhlali } from '../kurallar.ts';
import { acikAltPartiVar as altPartiVar, kolDurumu } from '../is-emri-servis.ts';
import { SMARTES_EMRI_ILETISI } from '../smartes-kaynagi.ts';
import { adimSonOlayi, altPartilerGetir, gizliAdimlar, isEmirleriGetir, smartesKilitliMi, ustEmirBul, type IsEmriSatiri } from '../sorgular.ts';
import { isAcmaEmirleri, isAcmaEmirleriniAra, isAcmaKayitlari, type IsAcmaEmirSatiri } from './sorgular.ts';

async function emirleriCevir(db: Db, satirlar: readonly IsAcmaEmirSatiri[], siparisOkur: boolean): Promise<IsAcmaEmri[]> {
  const ozetler = siparisOkur ? await siparisSatiriOzetleri(db, satirlar.flatMap((e) => e.siparisSatiriId ?? [])) : new Map<number, never>();
  const adlar = await firmaAdlari(db, [...ozetler.values()].map((o) => o.firmaId));
  return satirlar.map((e) => {
    const o = e.siparisSatiriId === null ? undefined : ozetler.get(e.siparisSatiriId);
    return {
      id: e.id, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd, adet: e.adet, durum: gorunenDurum(e.durum, e.baslamis), arsiv: e.arsiv,
      ustEmirNo: e.ustEmirNo, siparis: o === undefined ? null : { no: o.siparisNo, musteri: adlar.get(o.firmaId) ?? null },
    };
  });
}

export async function isAcmaEmirAra(db: Db, ara: string | undefined, siparisOkur: boolean): Promise<IsAcmaAramaCevabi> {
  const aranan = aramaMetni(ara);
  const satirlar = await isAcmaEmirleriniAra(db, {
    ara: aranan, siparisSatirlari: aranan !== null && siparisOkur ? await siparisiUyanSatirlar(db, aranan) : [],
    // Deneme işaretli emir listelerde olduğu gibi seçimde de görünmez.
    gizli: await denemeIsaretliKimlikler(db, 'uretim_emri'), sinir: IS_ACMA_ARAMA_SINIRI + 1,
  });
  return { emirler: await emirleriCevir(db, satirlar.slice(0, IS_ACMA_ARAMA_SINIRI), siparisOkur), dahaVar: satirlar.length > IS_ACMA_ARAMA_SINIRI };
}

// Okuma kilitsizdir: engel burada söylenir, açan komut aynı kuralı kilit altında yeniden uygular.
export async function isAcmaDurumu(db: Db, emirId: number, siparisOkur: boolean): Promise<IsAcmaCevabi> {
  const e = await ustEmirBul(db, emirId);
  const satir = (await isAcmaEmirleri(db, [emirId]))[0];
  if (e === null || satir === undefined) throw bulunamadi(EMIR_YOK);
  const isEmirleri = await isEmirleriGetir(db, [emirId]);
  const adimlar: (IsEmriSatiri & { calismaEngeli: string | null })[] = [];
  for (const i of isEmirleri) {
    const calismaEngeli = i.durum === 'calisiyor' ? sayimIhlali(e.durum, calismaDurumu((await adimSonOlayi(db, emirId, i.id))?.olay ?? null)) : null;
    adimlar.push({ ...i, calismaEngeli });
  }
  const gizli = await gizliAdimlar(db, [emirId]);
  const acikIdler = (await altPartilerGetir(db, [emirId])).filter((p) => p.durum !== 'bitti' && p.durum !== 'iptal').map((p) => p.id);
  const partiler = (await isAcmaEmirleri(db, acikIdler)).filter((p) => !p.arsiv);
  const nedenler = await hurdaNedenleriniListele(db, { yalnizAktif: false });
  const nedenAdi = new Map(nedenler.map((n) => [n.id, n.ad]));
  const smartesEngeli = await smartesKilitliMi(db, emirId) ? SMARTES_EMRI_ILETISI : null;
  return {
    emir: { ...(await emirleriCevir(db, [satir], siparisOkur))[0]!, surum: e.surum },
    partiler: partiler.map((p) => ({ id: p.id, emirNo: p.emirNo, adet: p.adet, durum: gorunenDurum(p.durum, p.baslamis) })),
    rework: {
      ...reworkAcilisi({ ...e, acikAltPartiVar: partiler.length > 0, smartesEngeli }, adimlar),
      adimlar: adimlar.filter((a) => !gizli.has(a.id)).map((a) => ({ isEmriId: a.id, opNo: a.opNo, ad: a.ad, engel: reworkAdimiEngeli(adimlar, a) })),
      nedenler: nedenler.filter((n) => n.aktif && !SABIT_HURDA_KODLARI.includes(n.kod)).map((n) => ({ kod: n.kod, ad: n.ad })),
      kayitlar: (await isAcmaKayitlari(db, [emirId, ...acikIdler], REWORK_ADIMI)).map((k) => ({
        id: k.id, adet: k.adet, opNo: k.opNo, opAd: k.opAd, neden: nedenAdi.get(k.hurdaNedeniId) ?? '', karar: k.karar,
        hedefEmir: { id: k.hedefEmirId, emirNo: k.hedefEmirNo, surum: k.hedefSurum }, reworkIsEmriId: k.reworkIsEmriId, adimDolu: k.adimDolu, yazilanIs: k.yazilanIs, oneri: k.oneri,
      })),
    },
    ekAdim: ekAdimAcilisi(kolDurumu(e, isEmirleri, await altPartiVar(db, emirId)), partiler.length > 0, smartesEngeli),
  };
}
