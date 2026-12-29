// 5386'nın denemelerinin ortak kurulumu: işten ayrılan kol kendi payını sayar, sonraki adımda işe döner. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { emirBitir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { partiKaliteDurumuYap } from './servis/hareket.ts';

// describe içinde bir kez çağrılır.
export function kolKarariOrtami(onek: string) {
  const t = gecenKararOrtami(onek);
  const { adimaBasla, adimaSay, ayarla, emirAc, gecir, hurdaSay, isEmriNo, kararVer, kisi, kolAyir, lotun, makineEkle, o, statu, tx, urunu, yeniFreze, yer } = t;
  // Adımlar, parçası kararını beklerken de biter. Bütün adımları biten kol işe katılır.
  const adimiBitir = async (e: Emir, ...opler: number[]): Promise<void> => {
    await ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', 'gec');
    const operator = await kisi('operator');
    for (const op of opler) {
      const isEmriId = await isEmriNo(e.id, op);
      await tx((db) => operatorTerminaliyle(db, () => emirBitir(db, operator, e.id, undefined, undefined, isEmriId)));
    }
  };
  // Adımlar, işin ve kolun, yan yana sürer: her birinin tezgahı ayrıdır.
  const yanYana = async (e: Emir, ...opler: number[]): Promise<void> => {
    for (const op of opler) {
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $3, istasyon_id = $4 WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, op, await makineEkle(yer.freze.id), yer.freze.id]);
      await adimaBasla(e, op);
    }
  };
  // Lotun verilen yerdeki sağlamı şartlı kabul edilir.
  const sartliKabul = async (e: Emir, konumId: number, statuId: number | null, adet: number): Promise<void> => {
    const { id } = await kisi('yonetici');
    await tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef: 'sartli', aciklama: 'ORN şartlı kabul', uretimEmriId: e.id, satirlar: [{ konumId, statuId, kaliteDurumu: 'serbest', miktar: String(adet) }] }));
  };
  // OP 10'u 20 sayılıp bitmiş, parçaları OP 20'nin istasyonuna geçmiş iş. bekleyen: 20'nin ilk parça kararını bekleyeni; sartli: hepsi şartlı kabul edilmiş.
  const op10Bitmis = async ({ bekleyen = 0, sartli = false, ...g }: { adimlar?: 4; girdisiz?: true; op20Ham?: true; op30?: Yer; bekleyen?: number; sartli?: boolean } = {}): Promise<Emir> => {
    await yeniFreze();
    const e = await emirAc(20, g);
    await adimaBasla(e, 10);
    await adimaSay(e, 10, 20 - bekleyen);
    if (bekleyen > 0) await adimaSay(e, 10, bekleyen, true);
    await adimiBitir(e, 10);
    if (g.girdisiz === true) return e;
    await gecir(e, 20 - bekleyen);
    if (bekleyen > 0) await gecir(e, bekleyen, 'karar_bekliyor');
    if (sartli) await sartliKabul(e, yer.freze.konum, statu.get(10)!, 20 - bekleyen);
    return e;
  };
  // Kol, işin `ilk` adımından `adet` parçayla ayrılır, `katildigi` adımda döner.
  const kolu = async (e: Emir, adet: number, katildigi = 30, ilk = 20): Promise<Emir> => ({ ...e, id: await kolAyir(e.id, adet, katildigi, ilk / 10) });
  // Emrin katıldığı emir.
  const katildigi = async (kol: Emir): Promise<number | null> => (await o().vt.tek<{ k: number | null }>('SELECT birlestigi_emir_id AS k FROM uretim_emri WHERE id = $1', [kol.id]))!.k;
  const katil = async (kol: Emir, ...opler: number[]): Promise<void> => {
    await adimiBitir(kol, ...opler);
    assert.notEqual(await katildigi(kol), null, 'kol işe katılmadı');
  };
  // OP 20'de 8 parça kola ayrılmış; kol 5 sağlam, 3 karar bekleyen sayıp OP 30'da katılmış; iş kendi 12'sini sayıp OP 30'a başlamış.
  const katilmis = async (g: Parameters<typeof op10Bitmis>[0] = {}): Promise<{ e: Emir; kol: Emir }> => {
    const e = await op10Bitmis(g), kol = await kolu(e, 8);
    await adimaBasla(kol, 20);
    await adimaSay(kol, 20, 5);
    await adimaSay(kol, 20, 3, true);
    await katil(kol, 20);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 12);
    await adimiBitir(e, 20);
    await adimaBasla(e, 30);
    return { e, kol };
  };
  // Lotun adımdaki parçası ve işin ürünü: her biri [serbest, bekleyen, kırmızı].
  const halleri = async (e: Emir, op = 20): Promise<number[][]> => [await lotun(e.parti, op), await urunu(e)];
  // Sırayı yürütür; adım '<kim><op><ne>': 'k20+5' sağlam, 'k20?+3' karar bekleyen sayar (eksi azaltır), 'e30!1' hurda, 'k20onay' ile 'k20ret' karar,
  // 'k20bas' başlar, 'k20bit' biter. Kararların ekrandaki uyarıları döner.
  const yurut = async (kim: Readonly<Record<string, Emir>>, sira: string): Promise<string[]> => {
    const uyarilar: string[] = [];
    for (const adim of sira.split(' ')) {
      const [, ad, op, ne, adet] = /^([a-z])(\d\d)(bas|bit|onay|ret|!|\??)([+-]?\d+)?$/u.exec(adim)!, e = kim[ad!]!, no = Number(op);
      if (ne === 'bas') await adimaBasla(e, no);
      else if (ne === 'bit') await adimiBitir(e, no);
      else if (ne === 'onay' || ne === 'ret') uyarilar.push(await kararVer(e, no, ne));
      else if (ne === '!') await hurdaSay(e, no, Number(adet));
      else await adimaSay(e, no, Number(adet), ne === '?');
    }
    return uyarilar;
  };
  return { ...t, adimiBitir, halleri, katil, katildigi, katilmis, kolu, op10Bitmis, sartliKabul, yanYana, yurut };
}
