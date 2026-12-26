// Depoya bırakılan iş parçasının geri gönderilmesini ölçen testlerin ortak kurulumu. Veriler uydurmadır (ORN-).
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';

export function geriGonderimOrtami(onek: string) {
  const ortam = kararEksisiOrtami(onek);
  const { yer, alindi, basla, emirAc, gonder, istek, kolAyir, o, op10, say, statu, yeniFreze } = ortam;
  let zemin = 0;
  // Her testten önce çağrılır.
  const hazirla = async (): Promise<void> => {
    await yeniFreze();
    zemin = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ZMN-' || (SELECT count(*) FROM stok_konum), 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id::int AS id"))!.id;
  };
  type Cevap = { durum: number; govde: { mesaj?: string; teslim?: Teslim } };
  const geri = (e: { id: number; parti: number }, miktar: number, uretimEmriId: number | null = e.id, hedef = yer.freze): Promise<Cevap> => istek('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: yer.hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { konumId: zemin }, hedef: { istasyonId: hedef.id }, uretimEmriId,
    kartOnayi: true, not: null, kaynakKimligi: `ORN-${String(Math.random())}`,
  });
  const depoya = (e: Emir, miktar: number, kaynak = yer.freze): Promise<Teslim> => gonder(e, miktar, { kaynak: { istasyonId: kaynak.id }, hedef: { konumId: zemin } });
  const depodaki = (): Promise<number[]> => satirlar(zemin);
  const satirlar = async (konum: number): Promise<number[]> => (await o().vt.sorgu<{ m: number }>(
    'SELECT miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar <> 0 ORDER BY 1', [yer.hm, konum, statu.get(10)])).map((x) => x.m);
  const ayrilan = async (emir: number): Promise<number> => (await o().vt.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id = $2', [emir, statu.get(10)]))!.m;
  // 10 parçalık iş Freze'de 5 sayar, `giden` parçasını depoya yollar, 5 - giden parçası kola ayrılır; `hurda` parça eksiye yazılır.
  const kur = async (giden: number, hurda: number, g: { birim?: string; gidenKilo?: number } = {}): Promise<{ e: Emir; kol: number }> => {
    const [hepsi, kilo] = [Math.round(10_000 * Number(g.birim ?? '1')) / 1000, g.gidenKilo ?? giden];
    const e = await emirAc(10, { birim: g.birim ?? '1' });
    await op10(e, 10);
    await alindi(await gonder(e, hepsi), hepsi);
    await basla(e.id);
    await say(e.id, 5);
    const t = await depoya(e, kilo);
    const kol = await kolAyir(e.id, 5 - giden);
    if (hurda > 0) await say(e.id, hurda, 'hurda');
    await alindi(t, kilo);
    return { e, kol };
  };

  // Depodaki yerin gönderme listesi: [iş, miktar].
  const liste = async (): Promise<[number | null, number][]> => (await istek<{ satirlar: { malzemeId: number; statuId: number | null; uretimEmriId: number | null; miktar: string }[] }>(
    'yonetici', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${String(zemin)}`)).govde.satirlar.filter((x) => x.malzemeId === yer.hm).map((x): [number | null, number] => [x.uretimEmriId, Number(x.miktar)]).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  return { ...ortam, zemindeki: () => zemin, hazirla, geri, depoya, satirlar, depodaki, ayrilan, kur, liste };
}
