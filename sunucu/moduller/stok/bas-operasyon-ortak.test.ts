// 5487'nin ortak kurulumu: OP 10'un malzemesi yok, ham madde OP 20'de (parça stokta orada başlar). Eş işin ham maddesi OP 10'dadır; izlenmeyen
// işin rotasında ham madde yoktur, stokta yalnız ürünü görünür.
// Operasyonlar aynı istasyonda, ayrı makinelerde sürer: parça taşınmadan sayılır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { ekKoyucu } from './malzemesiz-ilk-adim-ortak.test.ts';

export interface BasIsi { es?: true; izlenmeyen?: true; ek?: true; adimlar?: 2 | 4; birim?: string; adimdan?: 30; fason?: number; baslat?: number; ortak?: Emir; lotlu?: true; ayri?: true; op30?: Yer }

// describe içinde bir kez çağrılır.
export function basOperasyonOrtami(onek: string) {
  const t = gecenKararOrtami(onek);
  // adimdan 30: OP 20'nin de malzemesi yok, ham madde OP 30'da (iş dört adımlı). ek: eş işin başına, hiçbir operasyonu başlamadan, ekrandan OP 5 eklenir. fason: OP 20 bu firmanındır,
  // gidiş ve dönüşle ilerler. baslat: bundan sonraki operasyonları deneme kendisi başlatır.
  // ortak: aynı istasyonda ikinci iş; ham maddesi bu işin lotundandır (lot akışında kendi lotu). lotlu: "Üretim lotu akışı" açık; ham madde depodan işe teslimle verilir, üretim
  // lotu o anda doğar ve iş o lotla yürür. ayri: OP 10 başka istasyondadır; sonraki operasyon parçayı teslim almadan, önceki istasyondan sayar.
  const malKabul = async (konumId: number, miktar: string): Promise<number> => {
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: t.yer.hm, miktar, konumId }] }));
    return (await t.o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [t.yer.hm]))!.id;
  };
  const lotaVer = async (e: Emir, miktar: string): Promise<number> => {
    const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar, statuId: null, partiId: e.parti, kaynak: { konumId: t.yer.depo.konum }, hedef: { istasyonId: e.ist.id }, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID(),
    }));
    await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: miktar }));
    const l = await t.o().vt.sorgu<{ id: number }>('SELECT p.id::int FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE r.uretim_emri_id = $1 AND r.lot_no IS NOT NULL AND p.malzeme_id = $2', [e.id, t.yer.hm]);
    assert.equal(l.length, 1, 'üretim lotu doğmadı');
    return l[0]!.id;
  };
  const ac = async (g: BasIsi = {}): Promise<Emir> => {
    if (g.ortak === undefined) await t.yeniFreze();
    const { id, konum } = t.yer.freze, ist = g.ayri === true ? await t.istasyon('talasli') : { id, konum, makine: await t.makineEkle(id) };
    const { es, izlenmeyen, adimdan, ek, fason, ortak, lotlu, ayri, baslat = fason === undefined ? Infinity : 10, ...oteki } = g, malzemesiz = es === undefined && ek === undefined ? { girdisiz: true as const, ...(adimdan === undefined && izlenmeyen === undefined ? { op20Ham: true as const } : {}) } : {};
    if (lotlu === true) await t.ayarla('stok.uretim-lotu-akisi', true);
    const parti = lotlu === true ? await malKabul(t.yer.depo.konum, '40') : ortak?.parti;
    const e = await t.emirAc(35, { ist, hamYeri: ist, ...(ayri === true ? { oncekiIstasyondan: true as const } : {}), ...(parti === undefined ? {} : { parti }), ...oteki, ...malzemesiz, ...(adimdan === undefined ? {} : { adimlar: 4 as const }) });
    if (adimdan !== undefined && es === undefined) {
      await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $3', [e.id, t.yer.hm, adimdan]);
    }
    if (fason !== undefined) await t.o().sahip.sorgu(
      'UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL, fason_firma_id = $2, termin_gun = 5, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, fason]);
    if (ek === true) await ekKoyucu({ o: t.o, istek: t.istek, surum: t.surumu } as unknown as Parameters<typeof ekKoyucu>[0])(e.id);
    const oplar = (await t.o().vt.sorgu<{ op: number }>('SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.id])).map((x) => x.op);
    if (lotlu === true) e.parti = await lotaVer(e, '40');
    for (const op of oplar) {
      if (op > 20 || op < 10 || (op === 20 && ortak !== undefined)) await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $3 WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, op, await t.makineEkle(id)]);
      if (op <= baslat) await t.adimaBasla(e, op);
    }
    return e;
  };
  // Boşlukla ayrılan olaylar: 10+16 sayım, 10?4 ilk parça kararını bekleyen sayım, 20-4 azaltma, 10x4 bekleyeni geri alma, 20h2 hurda, 20y1 hurdayı geri alma,
  // 10ret, 10onay.
  // Kararların ekrana yazdığı uyarılar döner.
  const yurut = async (e: Emir, olaylar: string): Promise<string[]> => {
    const uyarilar: string[] = [];
    for (const olay of olaylar.split(' ')) {
      const m = /^(\d+)([+?xhy-])(\d+)$/.exec(olay), karar = /^(\d+)(ret|onay)$/.exec(olay);
      if (m !== null) {
        const op = Number(m[1]), n = Number(m[3]), tur = m[2]!;
        const adet = '-xy'.includes(tur) ? -n : n;
        await ('hy'.includes(tur) ? t.hurdaSay(e, op, adet) : t.adimaSay(e, op, adet, '?x'.includes(tur)));
      } else {
        assert.ok(karar, olay);
        const uyari = await t.kararVer(e, Number(karar[1]), karar[2] as 'ret' | 'onay');
        if (uyari !== '') uyarilar.push(uyari);
      }
    }
    return uyarilar;
  };
  // Malzemenin adım hâlindeki (null: ham) stoku: [serbest, bekleyen, red, şartlı].
  const halde = async (op: number | null): Promise<number[]> => {
    const s = await t.o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT DISTINCT FROM $2 GROUP BY 1', [t.yer.hm, op === null ? null : t.statu.get(op)!]);
    return ['serbest', 'karar_bekliyor', 'red', 'sartli'].map((q) => { const m = s.find((x) => x.q === q)?.m ?? 0; return Math.abs(m) < 1e-9 ? 0 : m; });
  };
  const uclu = (l: readonly number[]): number[] => l.slice(0, 3);
  const op20 = async (): Promise<number[]> => uclu(await halde(20));
  const ham = async (): Promise<number[]> => uclu(await halde(null));
  // Ham madde lotunun kalite kararı (giriş kontrolü, şartlı kabul); miktar verilmezse hepsi.
  const hamHali = async (e: Emir, hedef: 'sartli' | 'karar_bekliyor' | 'red', miktar?: number, uretimEmriId?: number): Promise<void> => {
    const { id } = await t.kisi('yonetici');
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef, aciklama: 'ORN karar', uretimEmriId, ...(miktar === undefined ? {} : { enCok: String(miktar) }) }));
  };
  // Ham maddenin serbest kalanı istasyonda `kalan` olsun: fazlası depodan elle çıkarılır.
  const hamKalsin = async (e: Emir, kalan: number): Promise<void> => {
    const govde = { cikisNedeni: 'diger', aciklama: 'ORN', malzemeId: t.yer.hm, konumId: t.yer.freze.konum, partiId: e.parti, miktar: String((await halde(null))[0]! - kalan) };
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', govde));
  };
  // İstasyonda duran, uygunsuz bulunmuş başka lot.
  const kirmiziLot = async (miktar: number): Promise<void> => {
    const partiId = await malKabul(t.yer.freze.konum, String(miktar)), { id } = await t.kisi('yonetici');
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef: 'red', aciklama: 'ORN karar' }));
  };
  return { ...t, ac, halde, ham, hamHali, hamKalsin, kirmiziLot, op20, yurut };
}
