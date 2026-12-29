import assert from 'node:assert/strict';
import { before } from 'node:test';
import type { MalKabulCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { alimYansit } from '../sevkiyat/disari.ts';
import { depoGonderimOrtami, type Hata, type Yuk } from './depo-gonderim-ortak.test.ts';

export type Getiren = Pick<MalKabulGovdesi, 'getiren' | 'getirenAracId' | 'getirenSoforKisiId'>;
export type Satir = MalKabulGovdesi['satirlar'][number];
export interface Donus { yuk: Yuk; kalemId: number; siparisSatirId: number; talepId: string }

// 5416, 5477: bizim aracın alacağı mal ve kabulü (kendi testi yoktur). describe içinde çağrılır.
export function almaIsiOrtami() {
  const ortam = depoGonderimOrtami();
  const { o, istek, yeniSayi, fasonYuku, hizmetSiparisi, tek, tamam, kalem, isi, gonder, bosIs, duraklar, stokluKart, fasonFirmaKur, nokta, degerler } = ortam;
  let urunNo = 0, yoneticiId = 0;
  before(async () => {
    ({ urunNo, yoneticiId } = degerler());
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
  });

  // Firmaya giden parça ve onu bizim alacağımız dönüş kalemi.
  async function donus(adet: number, ayni?: Yuk): Promise<Donus> {
    const yuk = await fasonYuku(adet, ayni);
    tamam(await gonder({ birak: yuk.birak, gorulenIsId: null, adet, tasima: 'firma' }));
    const kalemId = await tek("SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND yon = 'gelis'", [yuk.isEmriId]);
    tamam(await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(kalemId)}/tasima`, { tasima: 'biz' }));
    const { siparisSatirId } = await hizmetSiparisi(yuk.firmaId);
    const { talepId } = (await o().sahip.tek<{ talepId: string }>('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = $3 WHERE id = $1 RETURNING talep_id AS "talepId"', [siparisSatirId, yuk.isEmriId, adet]))!;
    return { yuk, kalemId, siparisSatirId, talepId };
  }
  // Malzeme siparişi ve onu bizim alacağımız alım kalemi. Fason dönüşü taşıyan belge düzeltilemez; düzeltme bununla denenir.
  async function alim(miktar: number, firma?: number) {
    const firmaId = firma ?? (await fasonFirmaKur(false)).firmaId;
    if (firma === undefined) await nokta(firmaId);
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);
    const m = await stokluKart('ticari_mal', 1);
    const { siparisSatirId } = await hizmetSiparisi(firmaId);
    const s = (await o().sahip.tek<{ talepId: string; katalogId: string }>(`UPDATE satin_alma_siparis_satiri s SET miktar = $2 FROM satin_alma_talep_kalemi k
      WHERE s.id = $1 AND k.talep_id = s.talep_id AND k.id = s.kalem_id RETURNING s.talep_id AS "talepId", k.katalog_id AS "katalogId"`, [siparisSatirId, miktar]))!;
    await o().sahip.sorgu('UPDATE satin_alma_katalog SET malzeme_no = $1 WHERE id = $2', [m.no, s.katalogId]);
    await o().sahip.sorgu('UPDATE satin_alma_teklif SET firma_id = $1 WHERE talep_id = $2', [firmaId, s.talepId]);
    await o().vt.tx((db) => alimYansit(db, { talepId: s.talepId, talepNo: `ORN-T-${String(yeniSayi())}`, kisiId: yoneticiId, alimlar: [{ firmaId, istenenTarih: null, tasima: 'biz' }] }));
    return { kalemId: await tek('SELECT id FROM sevkiyat_bekleyen WHERE talep_id = $1', [s.talepId]), satir: (adet: number): Satir => ({ malzemeId: m.no, miktar: String(adet), siparisSatirId }) };
  }
  const satir = (d: Donus, adet: number, ek: Partial<Satir> = {}): Satir => ({ malzemeId: urunNo, miktar: String(adet), siparisSatirId: d.siparisSatirId, fasonIsi: { isEmriId: d.yuk.isEmriId! }, ...ek });
  const kabul = (satirlar: Satir[], ek: Getiren & Partial<MalKabulGovdesi> = {}, ad = 'depo') => istek<MalKabulCevabi & Hata>(ad, 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar, ...ek });
  const duzelt = (belgeId: number, satirlar: Satir[], ek: Getiren = {}, ad = 'depo') => istek<MalKabulCevabi & Hata>(ad, 'POST', `/stok/mal-kabuller/${String(belgeId)}/duzelt`, { satirlar, ...ek });
  const beklenir = async (kalemId: number) => (await o().sahip.tek<{ is: number | null; tasima: string }>('SELECT is_id AS "is", tasima FROM sevkiyat_bekleyen WHERE id = $1 AND depo_zamani IS NULL AND kaldirildi IS NULL', [kalemId]));
  const kapandi = async (d: { kalemId: number }, isId: number, gun: string): Promise<void> => {
    assert.deepEqual([(await isi(isId)).iptal, (await kalem(d.kalemId)).is, (await duraklar(gun)).includes(isId), await bosIs()], [true, null, false, 0]);
  };
  return { ...ortam, donus, alim, satir, kabul, duzelt, beklenir, kapandi };
}
