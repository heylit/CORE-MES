import { afterEach, beforeEach, expect, it } from 'vitest';
import { OrnekRet } from './ornek.ts';
import { yalit } from './yalitim.ts';

let cerceve: HTMLIFrameElement;
let pencere: Window & typeof globalThis;
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('kisinin-kaydi', 'asıl');
  cerceve = document.body.appendChild(document.createElement('iframe'));
  pencere = cerceve.contentWindow as Window & typeof globalThis;
  // jsdom'un çerçevesinde Response yoktur; tarayıcıda kendisininkidir.
  if (typeof pencere.Response !== 'function') pencere.Response = Response;
});
afterEach(() => { cerceve.remove(); });

it('örnek ekran kişinin deposunu okumaz ve değiştirmez', () => {
  yalit(pencere).cevaplayaniKur(() => undefined, { istasyon: 'ORN-TORNA-1' });
  expect(pencere.localStorage.getItem('kisinin-kaydi')).toBeNull();
  expect(pencere.localStorage.getItem('istasyon')).toBe('ORN-TORNA-1');
  pencere.localStorage.setItem('kisinin-kaydi', 'örnek');
  pencere.localStorage.clear();
  expect(localStorage.getItem('kisinin-kaydi')).toBe('asıl');
  expect(localStorage.getItem('istasyon')).toBeNull();
});

it('istek örnek cevapla biter, sunucuya açılan öteki yollar kapalıdır', async () => {
  yalit(pencere).cevaplayaniKur(({ yontem, yol, arama, govde }) => (yol === '/stok/bilinen' ? { yontem, tur: arama.get('tur'), govde } : undefined));
  const c = await pencere.fetch('http://localhost/api/stok/bilinen?tur=a', { method: 'POST', body: '{"adet":3}' });
  expect(await c.json()).toEqual({ yontem: 'POST', tur: 'a', govde: { adet: 3 } });
  // Örnekte olmayan uç boş başarı değil, 404'tür: eksik örnek testte görünür.
  expect((await pencere.fetch('http://localhost/api/stok/yok')).status).toBe(404);
  expect(pencere.tmiGosterimKayitlari?.map((k) => k.yol)).toEqual(['/stok/bilinen', '/stok/yok']);
  expect([pencere.EventSource, pencere.XMLHttpRequest, pencere.BroadcastChannel, pencere.indexedDB]).toEqual([undefined, undefined, undefined, undefined]);
  expect(pencere.open('http://localhost/')).toBeNull();
});

it('örneğin kuralla durdurduğu komut ekrana sunucunun reddi gibi gelir', async () => {
  const govde = { kod: 'ONAY_GEREKLI', mesaj: 'Kabul siparişi aşıyor.' };
  yalit(pencere).cevaplayaniKur(() => new OrnekRet(409, govde));
  const c = await pencere.fetch('http://localhost/api/stok/mal-kabul', { method: 'POST', body: '{}' });
  expect(c.status).toBe(409);
  expect(await c.json()).toEqual(govde);
  expect(pencere.tmiGosterimKayitlari).toEqual([{ yontem: 'POST', yol: '/stok/mal-kabul', govde: {}, cevap: govde, ret: true }]);
});
