import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import { type KopmaAraParcaIstegi, type KopmaAraParcasi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { type KaynakAdayi, kendiPayindanSec } from '../devreye-alma-kurallar.ts';
import { bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { DEVREYE_STOK_DEGISTI, type GirdiAdayi, girdiAdaylari, istasyonKonumu, onParcalari, statuNeti } from './devreye-alma.ts';
import { bakiyeDegistir, hareket, kilitliEksik, korumali } from './ortak.ts';
import { kaynakPaylari } from './rezerv-emri.ts';
import { rezerveyiAsmasin, statuler } from './uretim.ts';

// 4850: SmartES bağı koparılan emrin istasyonlardaki ara parçası. Aynı fiziksel parçayı baştan alınan emir kendi açılış devriyle yazar; eskisi
// stoktan sarf sayılmadan çıkar. Hammadde ve bitmiş ürün yerinde kalır.
export const KOPMA_CIKISI = 'SmartES bağı koptu';
interface Satir extends KopmaAraParcasi { malzemeId: number; statuId: number | null; kaynaklar: (KaynakAdayi & Pick<GirdiAdayi, 'gecmis'> & { alinan: bigint })[] }

// Lotu işe bağlı satır işindir; bağlı olmayan hâlli satır açık işlere sepetteki gibi bölünür. Hâlsiz satır bölünmez, sırası değişmez.
// Bölme artanı ve öteki işlerin payını kendi düşer; onlar çıkarılmış serbest verilirse iki kez düşülür.
// Koparma parçayı kullanmaz, kaydını yeni emre taşır: işin payı son kullanma tarihi geçmiş lottan da çıkar, oradaki öteki parçaya dokunulmaz (5122).
async function payliAdaylar(db: Db, g: { malzemeId: number; statuId: number | null; uretimEmriId: number }, adaylar: readonly GirdiAdayi[]): Promise<(GirdiAdayi & { kendi: bigint; sahipsiz: bigint })[]> {
  const kaynak = (x: GirdiAdayi) => ({ malzemeId: g.malzemeId, statuId: g.statuId, konumId: x.konumId, partiId: x.partiId, serbest: bindenMetin(x.duran) });
  const bolunur = (x: GirdiAdayi): boolean => g.statuId !== null && x.partiEmriId === null;
  const paylar = await kaynakPaylari(db, adaylar.filter(bolunur).map(kaynak));
  const pay = (x: GirdiAdayi): { kendi: bigint; sahipsiz: bigint } => {
    if (!bolunur(x)) return { kendi: x.partiEmriId === g.uretimEmriId ? x.serbest : 0n, sahipsiz: x.partiEmriId === g.uretimEmriId ? 0n : x.serbest };
    const topla = (emir: number | null): bigint => paylar(kaynak(x)).reduce((t, p) => (p.uretimEmriId === emir ? t + p.miktar : t), 0n);
    return { kendi: topla(g.uretimEmriId), sahipsiz: topla(null) };
  };
  return adaylar.map((x) => {
    const p = pay(x);
    return x.gecmis === null ? { ...x, ...p } : { ...x, kendi: p.kendi, sahipsiz: 0n, serbest: p.kendi < x.serbest ? p.kendi : x.serbest };
  });
}
async function satirlar(db: Db, g: KopmaAraParcaIstegi): Promise<Satir[]> {
  const urunNo = (await uretimEmriOzeti(db, g.uretimEmriId))?.malzemeNo ?? null;
  if (urunNo === null) return [];
  const statuAdlari = new Map((await statuler(db)).statuler.map((x) => [x.id, x.ad]));
  const gorulen = new Set<string>();
  const l: Satir[] = [];
  for (const o of g.onler) {
    for (const p of (await onParcalari(db, g, urunNo, o)).parcalar) {
      const anahtar = `${String(p.malzemeId)}:${String(p.statuId)}`;
      // Statüsüz ürün bitmiş parçadır; statüsüz hammadde henüz işlenmemiştir.
      if (gorulen.has(anahtar) || (p.hammadde === true || p.acilmamis || (p.statuId === null && p.malzemeId === urunNo))) continue;
      gorulen.add(anahtar);
      const net = await statuNeti(db, g.uretimEmriId, p);
      if (net <= 0n) continue;
      const adaylar = await girdiAdaylari(db, { malzemeId: p.malzemeId, statuId: p.statuId, konumId: await istasyonKonumu(db, o.istasyonId), uretimEmriId: g.uretimEmriId, heryer: true, gecmisler: true });
      const k = kendiPayindanSec(await payliAdaylar(db, { malzemeId: p.malzemeId, statuId: p.statuId, uretimEmriId: g.uretimEmriId }, adaylar), net);
      const m = await malzemeOzeti(db, p.malzemeId);
      l.push({
        isEmriId: o.isEmriId, oncekiOpNo: p.opNo, malzemeId: p.malzemeId, statuId: p.statuId, ad: m?.kod ?? m?.ad ?? '', statu: p.statuId === null ? null : statuAdlari.get(p.statuId) ?? null,
        miktar: bindenMetin(net), birim: m?.birim ?? null, kaynaklar: k.secilen, eksik: k.eksik > 0n ? bindenMetin(k.eksik) : null,
        gecmisler: k.secilen.flatMap((x) => (x.gecmis === null ? [] : [{ lotNo: x.gecmis.lotNo, miktar: bindenMetin(x.alinan) }])),
      });
    }
  }
  return l;
}
export const kopmaAraParcalari = async (db: Db, g: KopmaAraParcaIstegi): Promise<KopmaAraParcasi[]> =>
  (await satirlar(db, g)).map(({ malzemeId: _m, statuId: _s, kaynaklar: _k, ...x }) => x);

// Çıkış yalnız üretim emri akışınındır, Stok Merkezi'nden geri alınamaz: alınsaydı aynı parça iki emirde görünürdü. Malzeme fişine (Logo) bağlanmaz.
export async function kopmaAraParcaCikar(db: Db, g: KopmaAraParcaIstegi & { kisiId: number }): Promise<void> {
  const emirNo = (await uretimEmriOzeti(db, g.uretimEmriId))?.emirNo ?? String(g.uretimEmriId);
  await korumali(async () => {
    for (const x of await satirlar(db, g)) {
      if (x.eksik !== null) throw cakisma(DEVREYE_STOK_DEGISTI);
      for (const k of x.kaynaklar) {
        const yer = { malzemeId: x.malzemeId, konumId: k.konumId, partiId: k.partiId, statuId: x.statuId, kaliteDurumu: 'serbest' as const };
        await rezerveyiAsmasin(db, x.malzemeId, x.statuId, g.uretimEmriId, k.alinan, { alinan: { konumId: k.konumId, partiId: k.partiId, kalite: 'serbest' } });
        if (await kilitliEksik(db, yer, k.alinan) > 0n) throw cakisma(DEVREYE_STOK_DEGISTI);
        const miktar = bindenMetin(k.alinan);
        await sorgular.hareketYaz(db, hareket({
          tur: 'cikis', malzemeId: x.malzemeId, miktar, kisiId: g.kisiId, partiId: k.partiId, partiSecimi: k.partiId === null ? null : 'en_eski', kaynakKonumId: k.konumId, kaynakStatuId: x.statuId,
          kaynakKaliteDurumu: 'serbest', cikisNedeni: 'diger', uretimEmriId: g.uretimEmriId, isEmriId: x.isEmriId, malzemeFissiz: true, aciklama: `${KOPMA_CIKISI} · emir ${emirNo} · OP ${String(x.oncekiOpNo)} çıktısı${k.gecmis === null ? '' : ` · SKT ${k.gecmis.sonKullanma} geçmiş, lot ${k.gecmis.lotNo ?? '-'}`}`.slice(0, 200),
        }));
        await bakiyeDegistir(db, { ...yer, fark: -k.alinan });
        await sorgular.rezerveAzalt(db, { malzemeId: x.malzemeId, statuId: x.statuId, uretimEmriId: g.uretimEmriId, miktar });
      }
    }
  });
}

// Emir kapanınca kalkacak ayırmalar ve açık depo istekleri; pencerede yazılır.
export async function kopmadaKaybolanlar(db: Db, uretimEmriId: number): Promise<string[]> {
  const ayrilan = await sorgular.emrinRezerveToplamlari(db, uretimEmriId);
  const adlar: string[] = [];
  for (const r of ayrilan) {
    const m = await malzemeOzeti(db, r.malzemeId);
    adlar.push(`${m?.kod ?? m?.ad ?? ''} ${bindenMetin(BigInt(Math.round(Number(r.miktar) * 1000)))}${m === null || m.birim === null ? '' : ` ${m.birim}`} ayırması kalkar.`);
  }
  const istekler = (await sorgular.emrinAcikIstekleri(db, uretimEmriId, false)).length;
  return [...adlar, ...(istekler > 0 ? [`${String(istekler)} açık depo isteği iptal olur.`] : [])];
}
