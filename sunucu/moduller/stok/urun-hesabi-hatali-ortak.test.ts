// 5630 denemelerinin ortak olay dili. Veriler uydurmadır (ORN-).
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// OP 30'da ölçümle ayrılan 3 parça ile OP 20'de reddedilen 4; ardından OP 10'dan reddedilen 2.
export const BAS = '10+7 20+3 30+3 M30 20?4 30+4 20ret', SON = '10?2 20+2 30+2 10ret';

// describe içinde bir kez çağrılır.
export function hataliUrunOrtami(onek: string) {
  const t = urunHesabiOrtami(onek);
  const { dogru, hataliKarari, karar, o, olc, olur, urunu, yurut } = t;
  const kayit = async (e: Emir): Promise<{ kayit: number; kol: number }> => (await o().vt.tek<{ kayit: number; kol: number }>(
    'SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [e.id]))!;
  // yurut'un olayları ve: M30 OP 30'un ölçümü sınır dışı, parçaları ayrılır; H3 ayrılanın 3'ü hatalı, S1 1'i sağlam; Dhurda hatalı parçanın kararı; F10 OP 10 biter;
  // W3 hatalı kolun 3 parçası yeniden işlenir, A1 o sırada 1'i yeniden hatalı ayrılır; K3 kol ayrıldığı operasyonu da bitirip işe katılır; B20 OP 20 başlar.
  // Döner: ürün ve ekrana yazılanlar.
  const kos = async (e: Emir, olaylar: string): Promise<{ urun: number[]; ileti: string }> => {
    let ayirma = 0, ileti = '';
    for (const olay of olaylar.split(' ')) {
      const m = /^([MHSDFWAKB])(.+)$/.exec(olay), n = Number(m?.[2]);
      if (m === null) ileti = (await yurut(e, olay)).join(' ');
      else if (m[1] === 'M') {
        const makine = (await o().vt.tek<{ m: number }>('SELECT makine_id::int AS m FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, n]))!.m;
        ayirma = (await dogru(await olc(e, false, { op: n, makine }))).id;
        await olc(e, true, { op: n, makine });
      } else if (m[1] === 'H') await olur(karar(ayirma, { karar: 'hatali', adet: n, hurdaNedeniKodu: 'ORN-HN' }));
      else if (m[1] === 'S') await olur(karar(ayirma, { karar: 'saglam', adet: n }));
      else if (m[1] === 'D') await hataliKarari(await kayit(e), m[2] as 'hurda');
      else if (m[1] === 'B') await t.adimaBasla(e, n);
      else if (m[1] === 'F') await t.bitir(e.id, await t.isEmriNo(e.id, n));
      else {
        const k = await kayit(e);
        if (m[1] === 'A') { await t.ayir(k.kol, n); continue; }
        await t.reworkYap(k, n);
        await t.basla(k.kol);
        if (m[1] === 'K') { await t.say(k.kol, n); await t.bitir(k.kol); }
      }
    }
    return { urun: await urunu(e), ileti };
  };
  return { ...t, kos };
}
