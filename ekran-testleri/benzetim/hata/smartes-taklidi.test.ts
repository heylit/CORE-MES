import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { TANIM, cevapYaz, istekCoz, smartesSaati, smartesTaklidiAc } from './smartes-taklidi.ts';

const zarf = (govde: string): string => `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${govde}</soap:Body></soap:Envelope>`;

describe('SmartES taklidi', () => {
  it('istekten metot adını ve alanları okur; gövdesiz istek tanınmaz', () => {
    assert.deepEqual(istekCoz(zarf('<StocksList xmlns="http://tempuri.org/"><StockNo>BNZ &amp; 1</StockNo></StocksList>')), { metot: 'StocksList', alanlar: { StockNo: 'BNZ & 1' } });
    assert.equal(istekCoz('<a/>'), null);
  });
  it('liste satırları verilen sırayla ve yinelenerek döner; yazma metodu sonuç satırı döner', () => {
    const c = cevapYaz('WorkOrdersStatusList', [{ OK: '6' }, { OK: '3' }, { OK: '6' }]);
    assert.deepEqual([...c.matchAll(/<OK>(\d)<\/OK>/g)].map((m) => m[1]), ['6', '3', '6']);
    assert.match(cevapYaz('WorkOrdersCreateUpdate', []), /<AffectedRows>1<\/AffectedRows>/);
  });
  it('kapıyı dinler, çağrıyı kaydeder, tanımı verir ve kapanınca kapıyı bırakır', async () => {
    const t = await smartesTaklidiAc(0);
    const adres = `http://127.0.0.1:${String(t.kapi)}/Servis.asmx`;
    t.tablolar.set('UsersList', [{ ID: '1' }]);
    assert.match(await (await fetch(adres, { method: 'POST', body: zarf('<UsersList xmlns="http://tempuri.org/"/>') })).text(), /<ID>1<\/ID>/);
    assert.equal(await (await fetch(`${adres}?WSDL`)).text(), TANIM);
    assert.deepEqual(t.cagrilar.map((c) => c.metot), ['UsersList']);
    await t.kapat();
    await assert.rejects(fetch(adres));
  });
  it('saat bölgesiz tesis saatidir', () => { assert.equal(smartesSaati(new Date('2026-12-23T22:30:05Z')), '2026-12-24T01:30:05'); });
});
