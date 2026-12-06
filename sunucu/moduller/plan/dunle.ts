import type { Db } from '#cekirdek/db.ts';
import { dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { DunkuPlanCevabi } from '#paylasilan/sozlesme/plan-dunle.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { tabanVeCanli } from './calisma-plani.ts';
import { andakiYer, canliyaAlmaEtkisi } from './dunle-kurallar.ts';
import { ayrintiyiSuz } from './maliyet-gizleme.ts';
import { gorunum } from './planlama-servis.ts';
import * as sorgular from './sorgular.ts';
import type { CanliHamYer } from './sorgular.ts';

// 4236 K4: seçilen andaki onaylı plan, bugünkü onaylı plan ve aradaki canlıya almalar (Kokpit "Dünle karşılaştır"). Yalnız okur.
// Uç kapısı planlama okumasıdır; onaylı planı okumak GET /plan'ın yetkisini de ister (canli-farki gibi, 506 a): iki okumanın birleşimi
// yetkiyi genişletmez. İşler ve anahtarları taban-ve-canli okumasınınkidir (taban ya da canlı yeri olan iş emirleri).
const planOkurMu = (k: Kullanici) => islemVarMi(k, 'plan.oku') || islemVarMi(k, 'plan.yaz');
// Defter satırı sınırı: bir günde düşen bekleyen değişiklik bunun çok altındadır (VARSAYIM); aşarsa en eskiler gelir.
const DEFTER_EN_COK = 500;
const NEDEN_DEFTERI = ['uygulandi', 'kaynak', 'degisiklik'];

const yerOf = (y: CanliHamYer | null) => (y === null ? null : {
  kaynak: y.makineId !== null ? { tur: 'makine' as const, id: y.makineId } : { tur: 'kisi' as const, id: y.kisiId! },
  baslangic: new Date(y.baslangic).toISOString(), bitis: new Date(y.bitis).toISOString(),
});

export async function dunkuPlan(db: Db, kullanici: Kullanici, an: string): Promise<DunkuPlanCevabi> {
  if (!planOkurMu(kullanici)) throw yetkiYok('Dünkü planı görmek plan okuma yetkisi de ister.');
  const anMs = Date.parse(an), anIso = new Date(anMs).toISOString();
  // Saat farkına bir dakika pay; gelecekteki an için onaylı plan geçmişi yoktur.
  if (anMs > Date.now() + 60_000) throw dogrulama('Karşılaştırılan an gelecekte olamaz.', 'an');
  const bas = await sorgular.canliGecmisiBasi(db);
  const kayitBasi = bas === null ? null : bas.toISOString();
  if (bas === null || anMs < bas.getTime()) return { an: anIso, kayitVar: false, kayitBasi, isler: [], canliyaAlmalar: [], defter: [], defterKesildi: false };

  const tc = await tabanVeCanli(db, kullanici);
  const idler = tc.isler.map((i) => i.isEmriId);
  const gecmis = await sorgular.canliGecmisiSonra(db, idler, anIso);
  const simdiki = await sorgular.canliHamYerleri(db, idler);
  const isGecmisi = new Map<number, typeof gecmis>();
  for (const g of gecmis) isGecmisi.set(g.isEmriId, [...(isGecmisi.get(g.isEmriId) ?? []), g]);

  const alinanlar = await sorgular.canliyaAlinanlarSonra(db, anIso);
  const etki = canliyaAlmaEtkisi(gecmis, simdiki);
  const degisiklikler = await sorgular.degisiklikler(db, alinanlar.map((x) => x.senaryoId));
  // Bir fazlası okunur: sınırı aşan gün ekrana "eski satırlar gösterilmiyor" diye söylenir (Risk bilgi notu).
  const defterHam = await sorgular.defterSonra(db, anIso, NEDEN_DEFTERI, DEFTER_EN_COK + 1);
  const defterKesildi = defterHam.length > DEFTER_EN_COK;
  const defter = defterKesildi ? defterHam.slice(1) : defterHam;
  const adlar = await kisiAdlari(db, [...new Set([...alinanlar.map((x) => x.kisiId), ...defter.map((d) => d.kisiId)])]);
  const g = gorunum(kullanici);

  return {
    an: anIso, kayitVar: true, kayitBasi,
    isler: tc.isler.map((i) => ({
      k: i.k, anahtar: i.anahtar, isEmriId: i.isEmriId, uretimEmriId: i.uretimEmriId,
      once: yerOf(andakiYer(isGecmisi.get(i.isEmriId) ?? [], simdiki.get(i.isEmriId) ?? null, anMs)),
      canli: yerOf(simdiki.get(i.isEmriId) ?? null),
    })),
    canliyaAlmalar: alinanlar.map((x) => ({
      senaryoId: x.senaryoId, ad: x.ad, kisi: adlar.get(x.kisiId) ?? null, zaman: new Date(x.zaman).toISOString(),
      isEmriIdleri: [...(etki.get(x.zaman) ?? [])].sort((a, b) => a - b),
      degisiklikler: degisiklikler.filter((d) => d.senaryoId === x.senaryoId).map((d) => ({ tur: d.tur, ozet: d.ozet, isEmriIdleri: d.isEmriIdleri })),
    })),
    defter: defter.map(({ kisiId, zaman, ...d }) => ayrintiyiSuz({ ...d, kisi: adlar.get(kisiId) ?? null, zaman: zaman.toISOString() }, g)),
    defterKesildi,
  };
}
