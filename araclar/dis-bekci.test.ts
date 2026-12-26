import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  ARIZA_ESIGI, ARIZA_OLAY_KIMLIGI, BOS_DURUM, DUZELDI_OLAY_KIMLIGI, HATIRLATMA_MS, durumOku, hedefleriKur, karar, olayArgumanlari, olayMetniTemizle, sonucCoz,
  BOS_UZAK_DURUM, UZAK_TARAYICI, agVarMi, hepsiKurumIciMi, kurumIciCoz, uzakAdres, uzakDurumOku, uzakKarar, uzakTur, uzakTuru, uzakYokla,
} from './dis-bekci.ts';
import type { Durum, Haber, Hedef, Sonuc, UzakDurum, UzakOrtami, UzakTuru } from './dis-bekci.ts';

const SUNUCU: Hedef = { ad: 'sunucu', adres: 'http://127.0.0.1:4100/api/saglik' };
const VEKIL: Hedef = { ad: 'vekil', adres: 'https://tmi:443/api/saglik' };
const OK: Sonuc = { tur: 'ok' };
const CEVAPSIZ: Sonuc = { tur: 'cevapsiz', neden: 'ECONNREFUSED' };
const DK = 60_000;

// Dakikada bir tur koşturur; her turun olayını döner.
function turlar(sonuclar: Array<Array<{ hedef: Hedef; sonuc: Sonuc }>>, baslangic = 0, durum: Durum = BOS_DURUM) {
  let d = durum;
  return sonuclar.map((s, i) => {
    const r = karar(d, s, baslangic + i * DK);
    d = r.durum;
    return r;
  });
}

describe('dış bekçi', () => {
  it('sağlık cevabını sınıflar', () => {
    assert.deepEqual(sonucCoz(200, null), { tur: 'ok' });
    assert.deepEqual(sonucCoz(503, null), { tur: 'vt-yok' });
    assert.deepEqual(sonucCoz(502, null), { tur: 'beklenmeyen', durum: 502 });
    assert.deepEqual(sonucCoz(null, 'ECONNREFUSED'), { tur: 'cevapsiz', neden: 'ECONNREFUSED' });
    assert.deepEqual(sonucCoz(null, null), { tur: 'cevapsiz', neden: 'bilinmiyor' });
  });

  it('sağlıklı turda olay yazmaz', () => {
    const r = karar(BOS_DURUM, [{ hedef: SUNUCU, sonuc: OK }], 0);
    assert.equal(r.olay, null);
    assert.deepEqual(r.durum, BOS_DURUM);
  });

  it('eşikten kısa arızada (bekçinin yeniden açması) olay yazmaz', () => {
    const r = turlar([[{ hedef: SUNUCU, sonuc: CEVAPSIZ }], [{ hedef: SUNUCU, sonuc: CEVAPSIZ }], [{ hedef: SUNUCU, sonuc: OK }]]);
    assert.ok(ARIZA_ESIGI > 2);
    assert.deepEqual(r.map((x) => x.olay), [null, null, null]);
    assert.deepEqual(r.at(-1)?.durum, BOS_DURUM);
  });

  it('eşikte bir kez hata, sürerken saatte bir hatırlatma, düzelince bilgi yazar', () => {
    const ariza = Array.from({ length: ARIZA_ESIGI + 60 }, () => [{ hedef: SUNUCU, sonuc: CEVAPSIZ }]);
    const r = turlar([...ariza, [{ hedef: SUNUCU, sonuc: OK }]]);
    const olaylar = r.map((x, i) => (x.olay === null ? null : { i, ...x.olay })).filter((x) => x !== null);
    assert.equal(olaylar.length, 3);
    assert.equal(olaylar[0]?.i, ARIZA_ESIGI - 1);
    assert.equal(olaylar[0]?.kimlik, ARIZA_OLAY_KIMLIGI);
    assert.match(olaylar[0]?.metin ?? '', /Sunucu cevap vermiyor \(ECONNREFUSED\)/);
    assert.equal(olaylar[1]?.i, ARIZA_ESIGI - 1 + HATIRLATMA_MS / DK);
    assert.match(olaylar[1]?.metin ?? '', /dk sürüyor/);
    assert.equal(olaylar[2]?.kimlik, DUZELDI_OLAY_KIMLIGI);
    assert.equal(olaylar[2]?.tur, 'INFORMATION');
    assert.match(olaylar[2]?.metin ?? '', /arıza yaklaşık 63 dk sürdü/);
  });

  it('neden değişince hemen yazar; vekil arızası ayrı söylenir', () => {
    const r = turlar([
      ...Array.from({ length: ARIZA_ESIGI }, () => [{ hedef: SUNUCU, sonuc: OK }, { hedef: VEKIL, sonuc: CEVAPSIZ }]),
      [{ hedef: SUNUCU, sonuc: { tur: 'vt-yok' } }, { hedef: VEKIL, sonuc: OK }],
    ]);
    assert.match(r[ARIZA_ESIGI - 1]?.olay?.metin ?? '', /^TMIV2 dış bekçi: Vekil üzerinden sunucu cevap vermiyor/);
    assert.match(r[ARIZA_ESIGI]?.olay?.metin ?? '', /veritabanına ulaşamıyor \(503\)/);
  });

  it('olay metni tırnak ve satır sonu taşımaz, argümanlar kaynak ve kimliği verir', () => {
    assert.equal(olayMetniTemizle('a "b"\r\nc'), 'a b c');
    assert.equal(olayMetniTemizle('x'.repeat(2000)).length, 800);
    assert.deepEqual(olayArgumanlari({ tur: 'ERROR', kimlik: '300', metin: 'm' }), ['/T', 'ERROR', '/ID', '300', '/L', 'APPLICATION', '/SO', 'TMIV2', '/D', 'm']);
  });

  it('hedefler: sunucu her zaman, vekil yalnız kurum içi ve yalın adresle', () => {
    assert.deepEqual(hedefleriKur({}), { hedefler: [SUNUCU] });
    assert.deepEqual(hedefleriKur({ TMIV2_PORT: '4200' }), { hedefler: [{ ad: 'sunucu', adres: 'http://127.0.0.1:4200/api/saglik' }] });
    assert.ok('hata' in hedefleriKur({ TMIV2_PORT: 'x' }));
    const vekil = hedefleriKur({ TMIV2_DIS_BEKCI_VEKIL: 'https://tmi' });
    assert.deepEqual(vekil, { hedefler: [SUNUCU, { ad: 'vekil', adres: 'https://tmi/api/saglik' }] });
    assert.ok(!('hata' in hedefleriKur({ TMIV2_DIS_BEKCI_VEKIL: 'https://tmi-sunucu:8443' })));
    for (const red of ['https://ornek.com', 'https://203.0.113.5', 'ftp://tmi', 'https://tmi/api', 'https://k:p@tmi', 'https://tmi?x=1', 'bozuk']) {
      assert.ok('hata' in hedefleriKur({ TMIV2_DIS_BEKCI_VEKIL: red }), red);
    }
  });

  it('bozuk ya da eksik durum dosyası boş durum sayılır', () => {
    assert.deepEqual(durumOku(null), BOS_DURUM);
    assert.deepEqual(durumOku('{bozuk'), BOS_DURUM);
    assert.deepEqual(durumOku('{"ardArda":-3,"sonOlay":"x"}'), BOS_DURUM);
    assert.deepEqual(durumOku('{"ardArda":4,"arizaBaslangici":10,"sonOlay":20,"sonNeden":"n"}'), { ardArda: 4, arizaBaslangici: 10, sonOlay: 20, sonNeden: 'n' });
  });
});

describe('uzak kip: ikinci bilgisayar', () => {
  function haberler(turler: UzakTuru[], durum: UzakDurum = BOS_UZAK_DURUM): (string | null)[] {
    let d = durum;
    return turler.map((t, i) => { const r = uzakKarar(d, t, 'Sunucu cevap vermiyor (ETIMEDOUT).', i * DK); d = r.durum; return r.haber?.baslik ?? null; });
  }

  it('K16, T19: üçüncü kaçırmada tek haber, açılınca tek düzeldi haberi; tek kaçırma haber değildir', () => {
    assert.deepEqual(haberler(['sunucu', 'ok', 'sunucu', 'sunucu', 'ok']), [null, null, null, null, null]);
    assert.deepEqual(haberler(['sunucu', 'sunucu', 'sunucu', ...Array<UzakTuru>(120).fill('sunucu'), 'ok', 'ok']).filter((h) => h !== null), ['CORE MES sunucusu yanıt vermiyor', 'CORE MES yeniden çalışıyor']);
    assert.match(uzakKarar({ tur: 'sunucu', ardArda: 9, haber: 'sunucu', baslangic: 0 }, 'ok', '', 12 * DK).haber?.metin ?? '', /12 dakika/);
  });

  it('T19: kendi ağı kesikse "sunucu kapalı" demez; ağ gelip sunucu da kapalıysa onu ayrıca söyler', () => {
    assert.deepEqual(haberler(['ag', 'ag', 'ag', 'ag', 'ok']), [null, null, 'Bu bilgisayar ağa ulaşamıyor', null, 'CORE MES yeniden çalışıyor']);
    assert.deepEqual(haberler(['ag', 'ag', 'ag', 'sunucu', 'sunucu', 'sunucu']), [null, null, 'Bu bilgisayar ağa ulaşamıyor', null, null, 'CORE MES sunucusu yanıt vermiyor']);
    // Neden değişince sayım baştan başlar: iki tur ağ, bir tur sunucu üç kaçırma sayılmaz.
    assert.deepEqual(haberler(['ag', 'ag', 'sunucu']), [null, null, null]);
    assert.equal(uzakTuru(CEVAPSIZ, false), 'ag');
    assert.equal(uzakTuru(CEVAPSIZ, true), 'sunucu');
    assert.equal(uzakTuru({ tur: 'vt-yok' }, false), 'sunucu');
  });

  it('ağ: yalnız kendi içini gösteren ya da ağdan alınmamış adres bağlantı sayılmaz', () => {
    const a = (address: string, internal = false) => ({ address, internal, netmask: '', family: 'IPv4' as const, mac: '', cidr: null });
    assert.equal(agVarMi({ lo: [a('127.0.0.1', true)], eth: [a('169.254.3.4'), a('fe80::1')] }), false);
    assert.equal(agVarMi({ lo: [a('127.0.0.1', true)], eth: [a('192.168.1.20')] }), true);
  });

  it('K24: yalnız adres alır; kendi makinesini ve kurum dışını yoklamaz', () => {
    assert.deepEqual(uzakAdres(['--uzak', 'https://mes.sirket.example:4101']), { adres: 'https://mes.sirket.example:4101/api/saglik' });
    assert.deepEqual(uzakAdres(['--uzak', 'https://192.168.1.10:4101']), { adres: 'https://192.168.1.10:4101/api/saglik' });
    for (const red of [[], ['https://tmi', 'fazla'], ['https://127.0.0.1:4101'], ['https://localhost:4101'], ['https://[::1]:4101'], ['https://203.0.113.5'], ['ftp://tmi'], ['https://k:p@tmi'], ['https://tmi/api']]) {
      assert.ok('hata' in uzakAdres(['--uzak', ...red]), red.join(' '));
    }
  });

  it('kurum dışını gösteren ada istek çıkmaz', async () => {
    const coz = (ad: string) => new Promise<string>((bitti) => { kurumIciCoz(ad, {}, (hata, adres) => { bitti(hata === null ? String(adres) : hata.code ?? ''); }); });
    assert.equal(await coz('203.0.113.5'), 'KURUM_DISI');
    assert.equal(await coz('10.0.0.5'), '10.0.0.5');
    const a = (...adresler: string[]) => hepsiKurumIciMi(adresler.map((address) => ({ address })));
    assert.deepEqual([a('10.0.0.5', '192.168.1.4'), a('10.0.0.5', '203.0.113.5'), a('203.0.113.5', '10.0.0.5'), a()], [true, false, false, false], 'karışık çözümde de çıkmaz');
  });

  it('bozuk durum dosyası boş durum sayılır', () => {
    for (const m of [null, '{bozuk', '{"tur":"x","ardArda":1,"haber":null,"baslangic":null}', '{"tur":"ok"}']) assert.deepEqual(uzakDurumOku(m), BOS_UZAK_DURUM);
  });

  describe('tek tur', () => {
    let kok: string;
    let sunucu: http.Server;
    let adres: string;
    const gelen: (string | undefined)[] = [];
    before(async () => {
      kok = mkdtempSync(path.join(tmpdir(), 'uzak-bekci-'));
      sunucu = http.createServer((istek, cevap) => { gelen.push(istek.headers['user-agent']); cevap.writeHead(istek.url === '/api/saglik' ? 200 : 404).end('{}'); });
      await new Promise<void>((hazir) => { sunucu.listen(0, '127.0.0.1', hazir); });
      adres = `http://127.0.0.1:${String((sunucu.address() as AddressInfo).port)}/api/saglik`;
    });
    after(() => { sunucu.close(); rmSync(kok, { recursive: true, force: true }); });

    const ortam = (ek: Partial<UzakOrtami>): UzakOrtami => ({ durumDosyasi: path.join(kok, 'alt', 'durum.json'), yokla: () => Promise.resolve(CEVAPSIZ), agVar: () => true, goster: () => Promise.resolve(), yaz: () => undefined, simdi: () => 0, ...ek });

    it('gerçek istek sağlık ucuna kendi adıyla gider', async () => {
      assert.deepEqual(await uzakYokla(adres), OK);
      assert.deepEqual(gelen, [UZAK_TARAYICI]);
      assert.equal((await uzakYokla(adres.replace(/:\d+\//, ':1/'))).tur, 'cevapsiz');
    });

    it('D6-1: her tur tek satır yazar; ulaşılamayan adres ilk turda nedeniyle görünür', async () => {
      const satirlar: string[] = [];
      const arg = ['--uzak', 'https://tmi:4101'];
      const [yok, var_] = [ortam({ yaz: (s) => { satirlar.push(s); } }), ortam({ yaz: (s) => { satirlar.push(s); }, yokla: () => Promise.resolve(OK) })];
      for (const o of [yok, yok, yok, yok, var_]) assert.equal(await uzakTur(arg, o), 0);
      const metin = (i: number) => satirlar[i]?.replace(/^\S+ \[uzak bekçi\] /, '');
      assert.deepEqual([metin(0), metin(1), metin(2)], ['yanıt yok: ECONNREFUSED, 1/3', 'yanıt yok: ECONNREFUSED, 2/3', 'yanıt yok: ECONNREFUSED, 3/3']);
      assert.match(metin(3) ?? '', /^CORE MES sunucusu yanıt vermiyor/);
      assert.deepEqual([metin(4), metin(5)], ['yanıt yok: ECONNREFUSED, 4. tur', 'sunucu yanıt verdi']);
    });

    it('sertifika tanınmazsa haber bilgisayarı değil sertifikayı söyler', () => {
      const haber = (neden: string) => uzakKarar({ tur: 'sunucu', ardArda: 2, haber: null, baslangic: 0 }, 'sunucu', `Sunucu cevap vermiyor (${neden}).`, 0).haber;
      for (const kod of ['DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID']) assert.match(haber(kod)?.baslik ?? '', /sertifikası/, kod);
      assert.match(haber('ECONNREFUSED')?.baslik ?? '', /yanıt vermiyor/);
    });

    it('bildirim gösterilemezse durum ilerlemez, sonraki tur yeniden dener', async () => {
      const arg = ['--uzak', 'https://tmi:4101'];
      const gorulen: Haber[] = [];
      const [duser, gosterir] = [ortam({ goster: () => Promise.reject(new Error('yok')) }), ortam({ goster: (h) => { gorulen.push(h); return Promise.resolve(); } })];
      assert.deepEqual([await uzakTur(arg, duser), await uzakTur(arg, duser), await uzakTur(arg, duser), await uzakTur(arg, gosterir), await uzakTur(arg, gosterir)], [0, 0, 2, 0, 0]);
      assert.equal(gorulen.length, 1);
      assert.match(gorulen[0]?.metin ?? '', /ECONNREFUSED/);
    });

    it('K24: .env okunmaz, adres hatasında dosya yazılmaz', async () => {
      const dosya = path.join(kok, 'yok', 'durum.json');
      assert.equal(await uzakTur(['--uzak', 'bozuk'], ortam({ durumDosyasi: dosya })), 1);
      assert.equal(existsSync(dosya), false);
      const kaynak = readFileSync(new URL('./dis-bekci.ts', import.meta.url), 'utf8');
      assert.equal(kaynak.slice(kaynak.indexOf('// ---- Uzak kip'), kaynak.indexOf('const dogrudanKosuyor')).includes('ortamiYukle'), false);
      writeFileSync(path.join(kok, 'bozuk.json'), '{');
      assert.equal(await uzakTur(['--uzak', 'https://tmi:4101'], ortam({ durumDosyasi: path.join(kok, 'bozuk.json') })), 0);
    });
  });
});
