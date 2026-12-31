// 5494 ve 5493'ün ortak kurulumu: üç operasyonlu izlenen iş, ham maddesi OP 10'da; istenirse bir bölümü elle verilmiş. Veriler uydurmadır (ORN-).
import { type BasIsi, basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// describe içinde bir kez çağrılır.
export function urunHesabiOrtami(onek: string) {
  const t = basOperasyonOrtami(onek);
  const ac = (g: BasIsi = {}): Promise<Emir> => t.ac({ es: true, ...g });
  // Ham madde işe elle verilir ("üretime sarf"); parça ara operasyonlarda stokta görünmez.
  const elleVer = (e: Emir, miktar: number, ek: object = {}): Promise<unknown> => t.olur(t.istek('yonetici', 'POST', '/stok/cikis', {
    malzemeId: t.yer.hm, konumId: t.yer.freze.konum, partiId: e.parti, miktar: String(miktar), cikisNedeni: 'uretime_sarf', uretimEmriId: e.id, ...ek,
  }));
  // İşin ürünü [serbest, bekleyen, red]. Lot akışında ham madde de işin lotundadır, sayılmaz.
  const urunu = async (e: Pick<Emir, 'id'>): Promise<number[]> => {
    const s = await t.o().vt.sorgu<{ q: string; m: number }>(
      `SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $1 AND b.miktar <> 0 AND b.malzeme_id <> $2 GROUP BY 1`, [e.id, t.yer.hm]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => s.find((x) => x.q === q)?.m ?? 0);
  };
  const urunYeri = async (e: Emir): Promise<{ malzemeId: number; konumId: number; partiId: number }> => (await t.o().vt.tek<{ malzemeId: number; konumId: number; partiId: number }>(
    `SELECT b.malzeme_id::int AS "malzemeId", b.konum_id::int AS "konumId", b.parti_id::int AS "partiId" FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar > 0 ORDER BY b.kalite_durumu = 'serbest' DESC, b.miktar DESC LIMIT 1`, [e.id, t.yer.hm]))!;
  // Üründen kaliteyle çevrilen adet, açıklaması kalitenin kendi kararı.
  const urunuCevir = async (e: Emir, hedef: 'serbest' | 'sartli' | 'karar_bekliyor' | 'red', kaynak: 'serbest' | 'karar_bekliyor' | 'red', adet: number): Promise<void> => {
    const { partiId, konumId } = await urunYeri(e), { id } = await t.kisi('yonetici');
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef, aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId, statuId: null, kaliteDurumu: kaynak, miktar: String(adet) }] }));
  };
  // yurut'un olayları ve üründe elle karar: R3 bekleyen 3 parçayı kırmızıya, K3 serbeste alır; A3 kırmızının 3'ünü kabul eder.
  const kos = async (e: Emir, olaylar: string): Promise<number[]> => {
    for (const olay of olaylar.split(' ')) {
      const m = /^([RKA])(\d+)$/.exec(olay);
      if (m === null) await t.yurut(e, olay);
      else await urunuCevir(e, m[1] === 'R' ? 'red' : 'serbest', m[1] === 'A' ? 'red' : 'karar_bekliyor', Number(m[2]));
    }
    return urunu(e);
  };
  // Operasyonun hâlinde duran parçadan kaliteyle çevrilen adet, açıklaması kalitenin kendi kararı. Döner: çevrilebilen.
  const araCevir = async (e: Emir, op: number, hedef: 'serbest' | 'sartli' | 'karar_bekliyor' | 'red', adet: number, kaynak: 'serbest' | 'karar_bekliyor' | 'red' = 'serbest'): Promise<number> => {
    const { id } = await t.kisi('yonetici');
    let kalan = adet;
    for (const y of await t.o().vt.sorgu<{ partiId: number; konumId: number; statuId: number; m: number }>(
      `SELECT b.parti_id::int AS "partiId", b.konum_id::int AS "konumId", b.statu_id::int AS "statuId", b.miktar::float AS m FROM stok_bakiye b
        WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.kalite_durumu = $3 AND b.miktar > 0 AND b.parti_id IS NOT NULL ORDER BY b.miktar DESC`, [t.yer.hm, t.statu.get(op), kaynak])) {
      const m = Math.min(kalan, y.m);
      if (m <= 0) break;
      await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: y.partiId, hedef, aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId: y.konumId, statuId: y.statuId, kaliteDurumu: kaynak, miktar: String(m) }] }));
      kalan -= m;
    }
    return adet - kalan;
  };
  // yurut'un olayları ve elle kalite kararı: E10r3 OP 10'da duran sağlamın 3'ü kırmızıya, E10b3 beklere alınır. Döner: elle kırmızıya alınan ve ekrana yazılan uyarılar.
  const elleYurut = async (e: Emir, olaylar: string): Promise<{ red: number; uyarilar: string[] }> => {
    let red = 0;
    const uyarilar: string[] = [];
    for (const olay of olaylar.split(' ')) {
      const elle = /^E(\d+)([rb])(\d+)$/.exec(olay), sayim = /^(\d+)\+(\d+)$/.exec(olay);
      if (elle !== null) {
        const n = await araCevir(e, Number(elle[1]), elle[2] === 'r' ? 'red' : 'karar_bekliyor', Number(elle[3]));
        if (elle[2] === 'r') red += n;
      } else if (sayim !== null) uyarilar.push(await sayimUyarisi(e, Number(sayim[1]), Number(sayim[2])));
      else uyarilar.push(...await t.yurut(e, olay));
    }
    return { red, uyarilar: uyarilar.filter((u) => u !== '') };
  };
  // Her olaydan sonra ürün.
  const izle = async (e: Emir, olaylar: string): Promise<number[][]> => {
    const iz: number[][] = [];
    for (const o of olaylar.split(' ')) { await t.yurut(e, o); iz.push(await urunu(e)); }
    return iz;
  };
  const sonuc = async (e: Emir, olaylar: string): Promise<number[]> => { await t.yurut(e, olaylar); return urunu(e); };
  // İşin hareketleri, yazıldığı sırayla: tür, hâl, kalite, adet, açıklama (emir numarası çıkarılmış).
  const hareketleri = async (e: Emir): Promise<string[]> => {
    const hal = (id: number | null): string => { const op = [10, 20].find((x) => t.statu.get(x) === id); return op === undefined ? '-' : `OP${String(op)}`; };
    return (await t.o().vt.sorgu<{ tur: string; ks: number | null; hs: number | null; kalite: string; m: number; a: string }>(
      `SELECT tur, kaynak_statu_id::int AS ks, hedef_statu_id::int AS hs, COALESCE(kaynak_kalite_durumu, '-') || '>' || COALESCE(hedef_kalite_durumu, '-') AS kalite, miktar::float AS m,
              regexp_replace(COALESCE(aciklama, ''), 'emir [^ ]+', 'emir') AS a FROM stok_hareketi WHERE uretim_emri_id = $1 ORDER BY id`, [e.id]))
      .map((h) => `${h.tur} ${hal(h.ks)}>${hal(h.hs)} ${h.kalite} ${String(h.m)} ${h.a}`);
  };
  // Sayımın yanıtındaki uyarı (yurut yalnız kararınkini döner).
  const sayimUyarisi = async (e: Emir, op: number, adet: number, bekler = false): Promise<string> => await t.adimaSay(e, op, adet, bekler) ?? '';
  return { ...t, ac, araCevir, elleVer, elleYurut, hareketleri, izle, kos, sayimUyarisi, sonuc, urunuCevir, urunYeri, urunu };
}
