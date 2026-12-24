import { sahteKopruAc } from '../../../sunucu/moduller/logo/sahte-kopru.ts';
import type { SahteSenaryo } from '../../../sunucu/moduller/logo/sahte-kopru.ts';
import { rastgeleUret } from '../tohum.ts';
import { LOGO_ANAHTARI, disVeriAc } from './dis-veri.ts';
import type { KopyaVt } from './kopya.ts';
import { ortamAc } from './kosucu.ts';
import type { Ihlal, Ortam, Sinanan } from './kosucu.ts';

// Logo'ya giden kart: cevap kaybolur, geç gelir, köprü reddeder ya da CORE yeniden başlar; hepsi tohumlu sırayla. Sonunda köprü düzelir.
// Beklenen: Logo'da her karttan en çok bir tane; açılan kart CORE'da kendi Logo kaydına bağlı.
const SENARYOLAR: readonly SahteSenaryo[] = ['basari', 'cevap-kayboldu', 'gec-islenen', 'zaman-asimi', 'yavas', 'oturum-yok', 'sunucu-hatasi', 'yetkisiz'];
const ARALIKLAR_MS = [5000, 60_000, 6 * 60_000, 25 * 3_600_000] as const;
// İstek süresinden uzun, denemenin süresinden kısa.
const GEC_MS = 900;
const KART_SAYISI = 4;
const BOZUK_TUR = 40;
// Köprü düzelince kuyruk bu kadar turda boşalmalıdır.
const DUZGUN_TUR = 80;
export const BOZUK_LOGO = 'LOGO';

export interface BozukLogoSonucu { tohum: number; ihlaller: Ihlal[]; iz: string[]; kart: number; logoda: number; denenmedi: string | null; sureMs: number }

interface Kart extends Record<string, unknown> { kod: string; bizim: boolean; durum: string | null; kayit: string | null; hata: string | null }

async function cagir(o: Ortam, yol: string, govde: unknown): Promise<void> {
  const c = await o.istemci.istek('ornek.yonetici', 'POST', `/api${yol}`, govde);
  if (c.durum !== 200) throw new Error(`POST ${yol}: ${String(c.durum)} ${JSON.stringify(c.govde).slice(0, 300)}`);
}

export async function bozukLogoKos(a: { sinanan: Sinanan; kopya: KopyaVt; ad: string; tohum: number }): Promise<BozukLogoSonucu> {
  const bas = Date.now();
  const s: BozukLogoSonucu = { tohum: a.tohum, ihlaller: [], iz: [], kart: 0, logoda: 0, denenmedi: null, sureMs: 0 };
  const r = rastgeleUret(a.tohum);
  const o = await ortamAc(a.sinanan, a.kopya, a.ad);
  const kopru = await sahteKopruAc({ anahtar: LOGO_ANAHTARI });
  const dis = await disVeriAc({ kok: a.sinanan.kok, veritabani: o.veritabani });
  try {
    await cagir(o, '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } });
    await cagir(o, '/malzeme-logo-karsiliklari/kaydet', { cesit: 'tur', tmiDegeri: 'hammadde', logoDegeri: '10' });
    await cagir(o, '/logo/birim-setleri/ekle', { kod: '06', ad: null });
    await cagir(o, '/malzeme-logo-karsiliklari/kaydet', { cesit: 'birim', tmiDegeri: 'kg', logoDegeri: '06' });
    await cagir(o, '/ayarlar/logo.baglanti/degistir', { deger: true });
    await cagir(o, '/ayarlar/logo.malzeme-gonderimi/degistir', { deger: true });
    let an = Date.now();
    let kart = 0;
    let gecIslenecek = 0;
    const kartAc = async (): Promise<void> => {
      kart += 1;
      const kimlik = `bnz-logo-${String(a.tohum)}-${String(kart)}`;
      await cagir(o, `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, {
        kayit: { id: kimlik, tur: 'hammadde', fam: 'metal', com: { kod: 'HM-BNZ-00001', ad: `BNZ Logo ${String(kart)}`, birim: 'kg' }, onay: { durum: 'aktif' }, grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 + kart } },
        ozet: { benzersiz_anahtar: `hammadde|metal|${kimlik}`, mukerrer_gerekcesi: null }, surum: null,
      });
    };
    await kartAc();
    const tur = async (senaryo: SahteSenaryo, yeniden: boolean): Promise<void> => {
      kopru.senaryo = senaryo;
      kopru.gecikmeMs = senaryo === 'gec-islenen' ? GEC_MS : 100;
      if (senaryo === 'gec-islenen') gecIslenecek = Date.now() + 2 * GEC_MS;
      s.iz.push(`${senaryo}${yeniden ? ' (yeniden başladı)' : ''}: ${JSON.stringify(await dis.tur(yeniden ? 'logo-yeniden-basladi' : 'logo', new Date(an), kopru.adres))}`);
    };
    for (let i = 0; i < BOZUK_TUR; i += 1) {
      if (kart < KART_SAYISI && r.sayi() < 0.3) await kartAc();
      await tur(r.sec(SENARYOLAR), r.sayi() < 0.2);
      const aralik = r.sec(ARALIKLAR_MS);
      an += aralik;
      // Köprünün kuyruğunda kalan istek dakikalar değil saniyeler içinde işlenir: saat ileri alınmadan önce işlenmesi beklenir.
      if (aralik > ARALIKLAR_MS[0]) await new Promise((coz) => { setTimeout(coz, Math.max(0, gecIslenecek - Date.now())); });
    }
    while (kart < KART_SAYISI) await kartAc();
    // Fabrikanın kendi kartları da kuyruktadır ve çift açılmaya karşı aynı kurala bağlıdır; türünün ya da biriminin Logo karşılığı olmayan kart bekler.
    const oku = (): Promise<Kart[]> => o.vt.sorgu<Kart>(`SELECT stok_kodu AS kod, kimlik LIKE 'bnz-logo-%' AS bizim, logo_gonderim_durumu AS durum, logo_kayit_no AS kayit, logo_hata AS hata
      FROM malzeme_katalog_karti WHERE logo_gonderim_durumu IS NOT NULL ORDER BY no`);
    let kartlar = await oku();
    for (let i = 0; i < DUZGUN_TUR && kartlar.some((k) => k.bizim && k.durum !== 'gonderildi'); i += 1) { an += 11 * 60_000; await tur('basari', false); kartlar = await oku(); }
    s.kart = kartlar.length;
    kartlar.forEach((k, i) => {
      const yer = `malzeme kartı ${String(i + 1)}`;
      const acilan = kopru.acilan.get(k.kod) ?? 0;
      const logoNo = kopru.kartlar.get(k.kod);
      if (acilan > 0) s.logoda += 1;
      if (acilan > 1) s.ihlaller.push({ kural: BOZUK_LOGO, yer, beklenen: "Logo'da 1 kart", gelen: `${String(acilan)} kart` });
      if (k.durum !== 'gonderildi' && !k.bizim && acilan > 0) s.ihlaller.push({ kural: BOZUK_LOGO, yer, beklenen: `Logo kaydı ${String(logoNo ?? 'yok')} bağlı`, gelen: k.durum ?? 'boş' });
      if (k.durum === 'gonderildi' && String(logoNo ?? '') !== k.kayit) s.ihlaller.push({ kural: BOZUK_LOGO, yer, beklenen: `Logo kaydı ${String(logoNo ?? 'yok')}`, gelen: k.kayit ?? 'yok' });
      if (k.bizim && k.durum !== 'gonderildi') s.ihlaller.push({ kural: BOZUK_LOGO, yer, beklenen: 'köprü düzelince gönderilir ya da Logo kaydına bağlanır', gelen: `${k.durum ?? 'boş'}: ${k.hata ?? ''}` });
    });
    if (s.logoda === 0) s.denenmedi = `hiç kart Logo'ya gitmedi: ${s.iz.slice(-2).join(' ')}`;
  } finally {
    s.sureMs = Date.now() - bas;
    await dis.kapat();
    await kopru.kapat();
    await o.kapat();
  }
  return s;
}
