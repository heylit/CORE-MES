import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KmMsaCalismasi, KmMsaCevabi, KmMsaEsikleri, KmMsaGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { izleriEkle } from '../../kisiler/disari.ts';
import { STUDYO_ILETILER } from '../kurallar.ts';
import * as studyoSorgulari from '../sorgular.ts';
import { parcaninEskiResimleri } from '../studyo.ts';
import { MSA_ILETILER, balonToleransi, grrHesapla, msaDurumu, msaGovdeReddi, type MsaIletisi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const ret = (anahtar: MsaIletisi, alan?: string) => dogrulama(MSA_ILETILER[anahtar], alan);

async function esikler(db: Db): Promise<KmMsaEsikleri> {
  return {
    yeterli: await sistemAyariOku(db, 'kalite-merkezi.msa-grr-yeterli'),
    sinir: await sistemAyariOku(db, 'kalite-merkezi.msa-grr-sinir'),
    ndcEnAz: await sistemAyariOku(db, 'kalite-merkezi.msa-ndc-en-az'),
  };
}

function cevap(c: sorgular.CalismaSatiri, balonlar: readonly studyoSorgulari.BalonSatiri[], e: KmMsaEsikleri): KmMsaCalismasi {
  const b = balonlar.find((x) => x.no === c.balonNo) ?? null;
  const sonuc = grrHesapla(c.olcumler, b === null ? null : balonToleransi(b.alt, b.ust));
  return {
    id: c.id, resimId: c.resimId, balonNo: c.balonNo, olcu: b?.nominal ?? null, alet: c.alet, parcaSayisi: c.parcaSayisi, tekrarSayisi: c.tekrarSayisi,
    operatorler: c.operatorler, olcumler: c.olcumler, sonuc, durum: msaDurumu(sonuc, e), surum: c.surum, guncellendi: c.guncellendi,
  };
}

export async function resimCalismalari(db: Db, resimId: number): Promise<KmMsaCevabi> {
  const r = await studyoSorgulari.resim(db, resimId);
  if (r === null || !r.aktif) throw bulunamadi(MSA_ILETILER.resimYok);
  const [satirlar, balonlar, e] = [await sorgular.resimCalismalari(db, resimId), await studyoSorgulari.resimBalonlari(db, [resimId]), await esikler(db)];
  const calismalar = await izleriEkle(db, satirlar.map((c) => cevap(c, balonlar, e)), await sorgular.calismaIzleri(db, resimId));
  return { calismalar, esikler: e };
}

async function calismaOku(db: Db, id: number): Promise<KmMsaCalismasi> {
  const c = await sorgular.calisma(db, id);
  if (c === null) throw bulunamadi(MSA_ILETILER.calismaYok);
  return cevap(c, await studyoSorgulari.resimBalonlari(db, [c.resimId]), await esikler(db));
}

// Yeni çalışmada surum null; değiştirmede resim ve balon aynı kalır, sürüm eşleşmezse 409. Ölçüm tablosu bütün yazılır.
export async function calismaKaydet(db: Db, kisiId: number, g: KmMsaGovdesi, calismaId: number | null): Promise<KmMsaCalismasi> {
  const r = await studyoSorgulari.resim(db, g.resimId);
  if (r === null) throw bulunamadi(MSA_ILETILER.resimYok);
  if (!r.aktif) throw ret('resimPasif');
  // Eski revizyon salt okunur (kontrol planı ve karakteristiklerle aynı kural).
  if ((await parcaninEskiResimleri(db, r.malzemeNo)).has(r.id)) throw ret('resimEski');
  const red = msaGovdeReddi(g);
  if (red !== null) throw ret(red, red === 'operatorTekrar' ? 'operatorler' : 'olcumler');
  const girdi = { alet: g.alet ?? null, parcaSayisi: g.parcaSayisi, tekrarSayisi: g.tekrarSayisi, operatorler: g.operatorler, olcumler: g.olcumler };
  if (calismaId === null) {
    if (g.surum !== null) throw cakisma(STUDYO_ILETILER.surumDegisti);
    if (!(await studyoSorgulari.resimBalonlari(db, [g.resimId])).some((b) => b.no === g.balonNo)) throw ret('balonYok', 'balonNo');
    return calismaOku(db, await sorgular.calismaEkle(db, g.resimId, g.balonNo, girdi, kisiId));
  }
  const eski = await sorgular.calisma(db, calismaId);
  if (eski === null) throw bulunamadi(MSA_ILETILER.calismaYok);
  if (eski.resimId !== g.resimId || eski.balonNo !== g.balonNo) throw ret('resimDegisemez');
  if (g.surum === null || !(await sorgular.calismaGuncelle(db, calismaId, g.surum, girdi, kisiId))) throw cakisma(STUDYO_ILETILER.surumDegisti);
  return calismaOku(db, calismaId);
}

export async function calismaKaldir(db: Db, kisiId: number, calismaId: number, surum: number): Promise<{ kaldirildi: true }> {
  const c = await sorgular.calisma(db, calismaId);
  if (c === null) throw bulunamadi(MSA_ILETILER.calismaYok);
  const r = await studyoSorgulari.resim(db, c.resimId);
  if (r !== null && (await parcaninEskiResimleri(db, r.malzemeNo)).has(r.id)) throw ret('resimEski');
  if (!(await sorgular.calismaKaldir(db, calismaId, surum, kisiId))) throw cakisma(STUDYO_ILETILER.surumDegisti);
  return { kaldirildi: true };
}
