import { randomUUID } from 'node:crypto';
import type { planTestOrtami } from './plan-ortak.test.ts';

// Gerçek uçlarla sipariş: katalog, talep, teklif, karar, onay, sipariş. Veriler uydurmadır. Kendi testi yoktur; adı .test.ts'tir çünkü SQL'i
// sınır denetiminde yalnız test dosyasında serbesttir. Dönen: sipariş satırının kimliği.
type Ortam = Pick<ReturnType<typeof planTestOrtami>, 'c' | 'tamam' | 'durum'>;
type Talep = Record<string, unknown> & { id: string; durum: string; karar: Record<string, unknown> | null };
export function siparisVerici({ c, tamam, durum }: Ortam) {
  let hazir = false;
  let firmaId = 0;
  const kataloglar = new Map<number, string>();
  const siparisVer = async (ham: number, miktar: string, emirId: number | null = null): Promise<number> => {
    if (!hazir) {
      await durum().ortam!.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'satin-alma.talep-onayi', 'false', min(id) FROM kisi");
      firmaId = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Tedarikci', tur: 'tedarikci' })).firma.id;
      // Onaylı olmayan tedarikçiye sipariş gerekçe ister (4872 madde 17 a); bu dosyanın konusu değildir.
      await durum().ortam!.sahip.sorgu("INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, gerekce, kisi_id) SELECT $1, 'onayli', 'elle', 'Deneme', min(id) FROM kisi", [firmaId]);
      const { ayarlar } = await tamam<{ ayarlar: { agirliklar: unknown; surum: number } }>(c.yonetici, 'GET', '/satin-alma-acilis');
      await tamam(c.yonetici, 'POST', '/satin-alma-ayarlari/kaydet', {
        sirket: '', agirliklar: ayarlar.agirliklar, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10',
        kurlar: [{ paraBirimi: 'TRY', aylikFaizYuzdesi: '0' }], kategoriler: [], birimler: [], onayLimitleri: [], surum: ayarlar.surum,
      });
      await tamam(c.yonetici, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId, durum: 'onayli', puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
      hazir = true;
    }
    const katalogId = kataloglar.get(ham) ?? (await tamam<{ id: string }>(c.yonetici, 'POST', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: ham, ozellik: '', notlar: '', takmaAdlari: [], surum: null })).id;
    kataloglar.set(ham, katalogId);
    const kalemId = randomUUID();
    const t = await tamam<Talep>(c.yonetici, 'POST', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN talep', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [{ id: kalemId, katalogId, ad: 'ORN hammadde', ozellik: '', miktar, birim: 'adet', kategori: '' }],
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
      uretimEmriId: emirId,
    });
    const govde = (x: Talep): Record<string, unknown> => { const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = x; return g; };
    const bugun = '2026-01-05';
    const teklif = {
      id: randomUUID(), firmaId, tedarikciAdi: 'ORN Tedarikci', teklifTarihi: bugun, gecerlilik: null, paraBirimi: 'TRY', kur: null,
      iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null,
      teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId, birimFiyat: '40' }],
    };
    const kaydet = (kim: string, x: Record<string, unknown>) => tamam<Talep>(kim, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, x);
    const deg = await kaydet(c.yonetici, { ...govde(t), durum: 'degerlendirme', teklifler: [teklif] });
    const yonetici = (await durum().ortam!.sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme Yönetici'"))!.id;
    const karar = { mod: 'tek', teklifId: teklif.id, bolunme: [], gerekce: '', kararVerenKisiId: yonetici, kararTarihi: bugun, ogrenilenler: '', sabitKurlar: [], siparisler: [] };
    const ond = await kaydet(c.yonetici, { ...govde(deg), durum: 'onayda', teklifler: [teklif], karar });
    const on = await kaydet(c.kartOnaycisi, { ...govde(ond), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] });
    await kaydet(c.yonetici, { ...govde(on), durum: 'siparis_verildi',
      karar: { ...on.karar, siparisler: [{ teklifId: teklif.id, siparisNo: `ORN-${kalemId.slice(0, 8)}`, siparisTarihi: bugun, beklenenTeslim: '2027-01-20' }] } });
    return (await tamam<{ siparisler: { satirIdleri: number[] }[] }>(c.yonetici, 'GET', `/satin-alma-talepleri/${t.id}/siparis-takibi`)).siparisler[0]!.satirIdleri[0]!;
  };
  return { siparisVer, firma: () => firmaId };
}
