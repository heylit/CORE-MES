import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { GECISLER, LOGODAN_IPTAL_ENGELLERI, SIPARIS_DUZENLEME_ILETILERI as I, iptalIziUyarisi, logodanIptalEngeli, siparisDuzenlemeReddi, siparisDuzenlemeUyarilari, type SiparisDuzenlemeOlgusu } from './kurallar.ts';

// 4658 D2: "Düzenlemeye aç" durdurma ve uyarı kuralları (Risk plan koşul 2, 3, 4; göç koşul 2).
const temiz = (no: string, ek: Partial<SiparisDuzenlemeOlgusu> = {}): SiparisDuzenlemeOlgusu => ({
  no, teslimVar: false, faturaVar: false, alacakVar: false, degerlendirildi: false, logodanAlindi: false, grupta: false,
  kapatmaVeyaBekletme: false, logoBelirsiz: false, fasonGitti: false, logoKayitli: false, epostaGitti: false, ...ek,
});

describe('4658 D2 sipariş düzenleme kuralları', () => {
  test('yalnız siparişteki talep açılır; siparişsiz talep reddedilir', () => {
    assert.equal(siparisDuzenlemeReddi('siparis_verildi', [temiz('SP-1')]), null);
    for (const d of ['taslak', 'degerlendirme', 'onayda', 'iptal'] as const) assert.equal(siparisDuzenlemeReddi(d, [temiz('SP-1')]), I.durum);
    assert.equal(siparisDuzenlemeReddi('siparis_verildi', []), I.durum);
  });
  test('her durduran kendi iletisiyle, hangi siparişte olduğunu söyleyerek durdurur', () => {
    const durum: [keyof SiparisDuzenlemeOlgusu, (no: string) => string][] = [
      ['teslimVar', I.teslim], ['faturaVar', I.fatura], ['alacakVar', I.alacak], ['degerlendirildi', I.degerlendirme], ['logodanAlindi', I.logodan],
      ['grupta', I.grup], ['kapatmaVeyaBekletme', I.kapatma], ['logoBelirsiz', I.logoBelirsiz], ['fasonGitti', I.fason],
    ];
    for (const [alan, ileti] of durum) {
      assert.equal(siparisDuzenlemeReddi('siparis_verildi', [temiz('SP-1'), temiz('SP-2', { [alan]: true })]), ileti('SP-2'), alan);
      assert.equal(siparisDuzenlemeReddi('teslim_alindi', [temiz('SP-2', { [alan]: true })]), ileti('SP-2'), `${alan} (teslim alındı görünen)`);
    }
  });
  test('uyarılar durdurmaz: Logo\'daki sipariş iptal kuyruğu, e-postayla giden Sipariş Emri', () => {
    const o = [temiz('SP-1', { logoKayitli: true, epostaGitti: true }), temiz('SP-2', { epostaGitti: true }), temiz('SP-3')];
    assert.equal(siparisDuzenlemeReddi('siparis_verildi', o), null);
    assert.deepEqual(siparisDuzenlemeUyarilari(o), [I.logoIptali(['SP-1']), I.eposta(['SP-1', 'SP-2'])]);
    assert.deepEqual(siparisDuzenlemeUyarilari([temiz('SP-3')]), []);
  });
  test('iz uyarısı: hata önce, sonra bekleyenler; gönderilmiş ya da Logo\'suz iz uyarı vermez', () => {
    assert.equal(iptalIziUyarisi([{ no: 'SP-1', logoIptalDurumu: 'gonderildi', logoIptalHata: null }, { no: 'SP-2', logoIptalDurumu: null, logoIptalHata: null }]), null);
    assert.equal(iptalIziUyarisi([{ no: 'SP-1', logoIptalDurumu: 'bekliyor', logoIptalHata: null }]), I.iptalBekleniyor(['SP-1']));
    assert.equal(iptalIziUyarisi([{ no: 'SP-1', logoIptalDurumu: 'bekliyor', logoIptalHata: null }, { no: 'SP-2', logoIptalDurumu: 'hata', logoIptalHata: 'ORN' }]), I.iptalHatasi('SP-2', 'ORN'));
  });
  test('Risk 7: geçiş tablosunda siparişten değerlendirmeye geçiş var (komut yolu); teslim alındıdan yok', () => {
    assert.ok(GECISLER.siparis_verildi.includes('degerlendirme'));
    assert.deepEqual(GECISLER.teslim_alindi, []);
  });
});

// Logo'da iptal edilen ya da silinen siparişin CORE'da kendiliğinden iptali: gerçek bir iz varsa durur ve nedenini söyler.
test('4763 S5 Logo\'dan alınan bağsız sipariş iptal edilir; mal kabul, fatura, ödeme, değerlendirme, grup, kapatma ve fason durdurur', () => {
  assert.equal(logodanIptalEngeli('siparis_verildi', [temiz('SP-1', { logodanAlindi: true, logoKayitli: true, epostaGitti: true })]), null);
  const E = LOGODAN_IPTAL_ENGELLERI;
  for (const alan of ['teslimVar', 'faturaVar', 'alacakVar', 'degerlendirildi', 'grupta', 'kapatmaVeyaBekletme', 'fasonGitti'] as const) {
    assert.equal(logodanIptalEngeli('siparis_verildi', [temiz('SP-1', { logodanAlindi: true, [alan]: true })]), E[alan], alan);
  }
  assert.equal(logodanIptalEngeli('teslim_alindi', [temiz('SP-1')]), E.durum);
  assert.equal(logodanIptalEngeli('siparis_verildi', []), E.durum);
});
