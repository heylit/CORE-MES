import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { TelafiAcCevabi, TelafiAcYazimi, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denemeIsaretiniDevret } from '../ayarlar/disari.ts';
import { EMIR_YOK, TELAFI_ROTA_YURURLUKTE_DEGIL, telafiEngeli, telafiFazlaIletisi, telafiOnceligi, telafiOnerisi } from './kurallar.ts';
import { bolmeCozuculeri } from './siparis-acilisi.ts';
import * as s from './sorgular.ts';
import type { UstEmirSatiri } from './sorgular.ts';

// 4322 a: hurda ve red kararlarıyla eksik kalan adet için Telafi emri. Kaynak kök emirdir (kolun ya da partinin kararı köke sayılır);
// aynı ürün, aynı rotanın yürürlükteki revizyonu, proje ve sipariş satırı kaynaktan; teslim kaynağın teslimi (değiştirilebilir),
// öncelik bir üst. Sipariş kalemi ve partileri değişmez (Risk x2).
// Kilitli okuma (Risk x3): eşzamanlı iki açılış aynı önceki telafileri saymaz, ikincisi birincinin emrini görür.
async function kaynak(db: Db, emirId: number, kilit = false): Promise<UstEmirSatiri> {
  const kokId = await s.telafiKoku(db, emirId);
  const e = kokId === null ? null : await s.ustEmirBul(db, kokId, kilit);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  return e;
}

async function telafiKaynagi(db: Db, e: UstEmirSatiri): Promise<{ id: number; emirNo: string } | null> {
  const k = e.telafiKaynakEmirId === null ? null : await s.ustEmirBul(db, e.telafiKaynakEmirId);
  return k === null ? null : { id: k.id, emirNo: k.emirNo };
}

export async function telafiDurumu(db: Db, emirId: number): Promise<TelafiDurumuCevabi> {
  const e = await kaynak(db, emirId);
  const sayim = await s.telafiSayimi(db, e.id);
  return {
    kaynak: { id: e.id, emirNo: e.emirNo }, ...sayim, onerilen: telafiOnerisi(sayim), teslim: e.teslim, engel: telafiEngeli(e),
    telafiler: await s.kokunTelafileri(db, e.id), telafiKaynagi: await telafiKaynagi(db, e),
  };
}

export async function telafiAc(db: Db, kullanici: Kullanici, emirId: number, g: TelafiAcYazimi): Promise<TelafiAcCevabi> {
  const e = await kaynak(db, emirId, true);
  const engel = telafiEngeli(e);
  if (engel !== null) throw cakisma(engel);
  const onerilen = telafiOnerisi(await s.telafiSayimi(db, e.id));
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
  // Risk n2: deneme kaynağın telafisi de deneme sayılır; kaynak temizlenirken telafi onu kilitlemez.
  await denemeIsaretiniDevret(db, 'uretim_emri', e.id, uretimEmriId);
  const acilan = await s.ustEmirBul(db, uretimEmriId);
  return { uretimEmriId, emirNo: acilan?.emirNo ?? '' };
}
