import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

// 4877 D3b: ölçüm tablosunu okuyan her sorgu düşürülmüş ölçümü süzer. Bilerek süzmeyen okuma burada nedeniyle yazılır; yeni okuma eklenince
// bu test düşer ve süzgeç ya da neden istenir.
const SUZMEYEN: Record<string, { adet: number; neden: string }> = {
  'alet-etkisi/sorgular.ts': { adet: 5, neden: 'aletle gerçekten yapılmış ölçümün kaydıdır; düşürülmüş olması aletin durumunu değiştirmez' },
  'ayirma/sorgular.ts': { adet: 4, neden: 'üçü ayırmayı başlatan ölçümü bulur: ayırma yalnız "doğru" cevabıyla açılır, o ölçüm düşürülemez; dördüncüsü adımın ölçümlerini düşürülme işaretiyle okur, süzgeci kuraldadır' },
  'belge-kaydi/sorgular.ts': { adet: 4, neden: 'son ölçüm (ölçüm raporu ve FAI) düşürülme işaretiyle okunur, düşen satır "Ölçülmedi" basılır; öteki ikisi ölçülen resmi bulur ve düşürüleni sayar' },
  'ilk-parca-olcusu/sorgular.ts': { adet: 2, neden: 'dönemin son ölçümü düşürülme işaretiyle okunur, süzgeci kuraldadır; öteki kararın gördüğü son ölçümün kimliği' },
  'olcum-cevabi/sorgular.ts': { adet: 8, neden: 'cevabın ve kararın kendisini okur; ortak süzgeç tanımı da buradadır' },
};
const KLASOR = join(import.meta.dirname, '../sunucu/moduller/kalite-merkezi');

test('ölçüm tablosunun süzgeçsiz okuması yalnız bilinen yerlerdedir', async () => {
  const bulunan: Record<string, number> = {};
  for (const ad of (await readdir(KLASOR, { recursive: true })).map((x) => x.replaceAll('\\', '/')).filter((x) => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
    const metin = await readFile(join(KLASOR, ad), 'utf8');
    const okuma = [...metin.matchAll(/(?:FROM|JOIN) kalite_merkezi_olcum\b/g)].length;
    const suzulen = [...metin.matchAll(/\$\{SAYILAN\('/g)].length;
    if (okuma !== suzulen) bulunan[ad] = okuma - suzulen;
  }
  assert.deepEqual(bulunan, Object.fromEntries(Object.entries(SUZMEYEN).map(([ad, x]) => [ad, x.adet])));
});
