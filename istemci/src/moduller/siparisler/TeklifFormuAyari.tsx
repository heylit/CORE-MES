import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormTuru, TeklifFormuCevabi, TeklifFormuDili, TeklifFormuIcerigi, TeklifFormuKurumu, TeklifFormuSablonu } from '#paylasilan/sozlesme/siparisler.ts';
import { CokSatir, DurumKutusu, Dugme, Girdi, Kart, KayitHatasi, Pencere, Rozet, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FormOnizleme } from './FormOnizleme.tsx';
import { AlanPaneli } from './AlanPaneli.tsx';
import { FormMetniAlanlari, SartAlanlari } from './FormMetniAlanlari.tsx';
import { FORM_SOZLERI, type FormVerisi } from './teklif-formu.ts';
import { logoVerisi, teklifKagidi } from './teklif-pdf.ts';
import { siparisKagidi, type KagitVerisi } from './siparis-pdf.ts';
import { surumCakismasiMi } from './yazma.ts';
import './teklif-formu.css';

interface Taslak { ad: string; dil: TeklifFormuDili; icerik: TeklifFormuIcerigi }
// Taslak, yazılmaya başlandığı andaki şablonla birlikte durur: şablonu başkası değiştirdiyse üstüne yazılmaz.
interface AcikTaslak { ilk: TeklifFormuSablonu; t: Taslak }

const DILLER = [{ deger: 'tr', baslik: 'Türkçe' }, { deger: 'en', baslik: 'İngilizce' }] as const;

// Önizlemenin örnek teklifi: uydurma veri; gerçek teklif formu penceresinde basılır.
const ORNEK: FormVerisi = {
  no: 'ORN-T-0001', surumNo: 2, tarih: '2026-01-15', gecerlilik: '2026-02-14', baslik: 'ORN- flanş ve mil işleme', paraBirimi: 'TRY',
  teslimGun: 21, terminTarihi: null, odemeKosulu: '30 gün vadeli', iskontoOrani: '5.00',
  satirlar: [
    { id: 1, kod: 'ORN-MLZ-101', ad: 'ORN- flanş Ø120', miktar: '50.000', birim: 'adet', birimFiyat: '420.0000', iskontoluFiyat: '399.0000', tutar: '19950.00', yerlilik: '62.50' },
    { id: 2, kod: 'ORN-MLZ-102', ad: 'ORN- mil Ø40 x 300', miktar: '120.000', birim: 'adet', birimFiyat: '185.5000', iskontoluFiyat: '176.2250', tutar: '21147.00', yerlilik: null },
    { id: 3, kod: null, ad: 'ORN- burç (kartsız kalem)', miktar: '200.000', birim: 'adet', birimFiyat: '42.0000', iskontoluFiyat: '39.9000', tutar: '7980.00', yerlilik: null },
  ],
  musteri: { ad: 'ORN- Makine A.Ş.', adres: 'ORN- Sanayi Mah. 1. Cad. No: 1\nORN- İlçe / ORN- İl', vergiDairesi: 'ORN- Vergi Dairesi', vergiNo: '0000000000' },
  ilgili: '', hazirlayan: 'ORN- Hazırlayan', musteriReferansi: 'ORN-RFQ-12',
  toplam: { araToplam: '51660.00', iskontoTutari: '2583.00', kdvHaric: '49077.00', kdvOrani: '20', kdvTutari: '9815.40', genelToplam: '58892.40' },
};

// 4516 a (M2): sipariş formu şablonunun örnek siparişi; uydurma veri.
const ORNEK_SIPARIS: KagitVerisi = {
  no: 'ORN-S-0001', firma: 'ORN- Makine A.Ş.', musteriSiparisNo: 'ORN-MS-77', siparisTarihi: '2026-01-20', termin: '2026-02-20', paraBirimi: 'TRY',
  kdvOrani: '20', odemeKosulu: '30 gün vadeli', odemeVadesiGun: '30', aciklama: '',
  kalemler: [
    { kod: 'ORN-MLZ-101', ad: 'ORN- flanş Ø120', miktar: '50', birim: 'adet', birimFiyat: '399.00', termin: null, aciklama: '' },
    { kod: 'ORN-MLZ-102', ad: 'ORN- mil Ø40 x 300', miktar: '120', birim: 'adet', birimFiyat: '176.23', termin: '2026-02-10', aciklama: '' },
  ],
  ozet: { kalemSayisi: 2, fiyatsiz: 0, araToplam: '41097.60', kdvTutari: '8219.52', genelToplam: '49317.12' },
  fiyatGorur: true,
};

const BOS_BELGE = { no: '', yayin: '', revTarihi: '', revNo: '' };

// 4457: şablonun ön izlemesi örnek teklifin (sipariş şablonunda örnek siparişin) PDF'idir (pencerede indirilenle aynı çizici).
function SablonOnizlemesi({ tur, dil, icerik, kurum, logo }: { tur: FormTuru; dil: TeklifFormuDili; icerik: TeklifFormuIcerigi; kurum: TeklifFormuKurumu; logo: string | null }) {
  const kagit = useMemo(
    () => (tur === 'siparis' ? siparisKagidi(ORNEK_SIPARIS, kurum, logoVerisi(logo), { dil, icerik }) : teklifKagidi({ dil, icerik, kurum, veri: ORNEK, logo })),
    [tur, dil, icerik, kurum, logo],
  );
  return <FormOnizleme kagit={kagit} etiket={tur === 'siparis' ? 'Örnek sipariş formunun ön izlemesi' : 'Örnek teklif formunun ön izlemesi'} />;
}

const taslakOf = (s: TeklifFormuSablonu): Taslak => ({ ad: s.ad, dil: s.dil, icerik: { ...s.icerik, sartlar: [...s.icerik.sartlar] } });
const ayni = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Sistem Ayarları > Formlar > Teklif formu (3245 d): şablon kütüphanesi, firma bilgileri, metinler ve şartlar; sağda canlı önizleme.
// Logo Sistem Ayarları > Genel'deki kurum logosudur; burada yalnız gösterilir. 4516 a (M2): aynı ekran Sipariş formu şablonlarını da
// düzenler (tur); firma bilgileri iki formda ortaktır. Alan paneli teklif formunun alanlarına özgüdür, sipariş formunda yoktur.
export function SiparisFormuAyari() {
  return <TeklifFormuAyari tur="siparis" />;
}

export function TeklifFormuAyari({ tur = 'teklif' }: { tur?: FormTuru }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const anahtar = tur === 'siparis' ? anahtarlar.siparisFormuAyari : anahtarlar.teklifFormuAyari;
  const ayar = useQuery({ queryKey: anahtar, queryFn: () => api.get<TeklifFormuCevabi>(tur === 'siparis' ? '/siparisler/siparis-formu' : '/siparisler/teklif-formu') });
  const logo = useKurumLogosu();
  const [seciliId, seciliIdYaz] = useState<number | null>(null);
  const [taslaklar, taslaklarYaz] = useState<Record<number, AcikTaslak>>({});
  const [kurumTaslak, kurumTaslakYaz] = useState<TeklifFormuKurumu | null>(null);
  const [kopyaAdi, kopyaAdiYaz] = useState<string | null>(null);
  const { kayit: kurumKaydi, yeni: yeniKurum, al: kurumAl } = useAcilisParcasi(ayar.data, (a) => a?.kurum, kurumTaslak !== null);
  const [hata, hataYaz] = useState<string | null>(null);
  const [kurumHatasi, kurumHatasiYaz] = useState<string | null>(null);

  const yerineKoy = (cevap: TeklifFormuCevabi) => { istemci.setQueryData(anahtar, cevap); };
  const hataDurumu = (h: Error, varsayilan: string, yaz = hataYaz) => {
    const metin = hataIletisi(h, varsayilan);
    yaz(metin);
    if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtar });
    else bildir('hata', metin);
  };

  const sablonKaydet = useMutation({
    mutationFn: ({ id, surum, t }: { id: number; surum: number; t: Taslak }) => api.post<TeklifFormuCevabi>(`/siparisler/teklif-formu/sablonlar/${String(id)}/kaydet`, { surum, ...t }),
    onSuccess: (cevap, { id }) => { yerineKoy(cevap); taslaklarYaz(({ [id]: _, ...geri }) => geri); hataYaz(null); bildir('tamam', 'Şablon kaydedildi.'); },
    onError: (h) => hataDurumu(h, 'Şablon kaydedilemedi.'),
  });
  const kopyala = useMutation({
    mutationFn: ({ id, ad }: { id: number; ad: string }) => api.post<TeklifFormuCevabi>(`/siparisler/teklif-formu/sablonlar/${String(id)}/kopyala`, { ad }),
    onSuccess: (cevap, { ad }) => {
      yerineKoy(cevap);
      const yeni = cevap.sablonlar.find((s) => s.ad === ad.trim());
      if (yeni) seciliIdYaz(yeni.id);
      kopyaAdiYaz(null);
      hataYaz(null);
      bildir('tamam', 'Şablon kopyalandı.');
    },
    onError: (h) => hataDurumu(h, 'Şablon kopyalanamadı.'),
  });
  const varsayilanYap = useMutation({
    mutationFn: ({ id, surum }: { id: number; surum: number }) => api.post<TeklifFormuCevabi>(`/siparisler/teklif-formu/sablonlar/${String(id)}/varsayilan-yap`, { surum }),
    onSuccess: (cevap) => { yerineKoy(cevap); hataYaz(null); bildir('tamam', 'Varsayılan şablon değişti.'); },
    // Düğme listenin yanında, form hatası sayfanın sonundadır: bu hata bildirimle söylenir.
    onError: (h) => {
      const cakisma = surumCakismasiMi(h);
      bildir('hata', cakisma ? 'Şablonu o sırada başkası değiştirdi. Liste yenilendi; yeniden basın.' : hataIletisi(h, 'Varsayılan değiştirilemedi.'));
      if (cakisma) void istemci.invalidateQueries({ queryKey: anahtar });
    },
  });
  const kurumKaydet = useMutation({
    mutationFn: ({ surum, kurum }: { surum: number; kurum: TeklifFormuKurumu }) => api.post<TeklifFormuCevabi>('/siparisler/teklif-formu/kurum/kaydet', { surum, kurum }),
    // Firma bilgisi ucu teklif listesini döner; iki formun önbelleği de yenilenir.
    onSuccess: (cevap) => {
      if (tur === 'teklif') yerineKoy(cevap);
      void istemci.invalidateQueries({ queryKey: tur === 'teklif' ? anahtarlar.siparisFormuAyari : anahtar });
      if (tur === 'siparis') void istemci.invalidateQueries({ queryKey: anahtarlar.teklifFormuAyari });
      kurumTaslakYaz(null); kurumHatasiYaz(null); bildir('tamam', 'Firma bilgileri kaydedildi.');
    },
    onError: (h) => hataDurumu(h, 'Firma bilgileri kaydedilemedi.', kurumHatasiYaz),
  });

  if (ayar.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ayar.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(ayar.error, 'Form şablonları alınamadı')} yenile={() => { void ayar.refetch(); }} />;
  const { sablonlar } = ayar.data;
  const sablon = sablonlar.find((s) => s.id === seciliId) ?? sablonlar.find((s) => s.varsayilan) ?? sablonlar[0];
  if (sablon === undefined) return <DurumKutusu durum="bos" mesaj="Şablon yok." />;

  const acikTaslak = (s: TeklifFormuSablonu): AcikTaslak | undefined => {
    const a = taslaklar[s.id];
    return a !== undefined && !ayni(a.t, taslakOf(a.ilk)) ? a : undefined;
  };
  const kayitli = taslakOf(sablon);
  const yazilan = acikTaslak(sablon);
  const taslak = yazilan?.t ?? kayitli;
  const degisti = yazilan !== undefined;
  const baskasiDegistirdi = yazilan !== undefined && !ayni(taslakOf(yazilan.ilk), kayitli);
  const taslagiBirak = () => { taslaklarYaz(({ [sablon.id]: _, ...geri }) => geri); hataYaz(null); };
  const taslakYaz = (f: (t: Taslak) => Taslak) => {
    // Varsayılan şablon arkada değişse de yazılan şablon ekranda kalır.
    seciliIdYaz(sablon.id);
    taslaklarYaz((h) => { const a = degisti ? h[sablon.id] : undefined; return { ...h, [sablon.id]: { ilk: a?.ilk ?? sablon, t: f(a?.t ?? kayitli) } }; });
  };
  const icerikYaz = (parca: Partial<TeklifFormuIcerigi>) => taslakYaz((t) => ({ ...t, icerik: { ...t.icerik, ...parca } }));
  const belge = taslak.icerik.belge ?? BOS_BELGE;
  const belgeYaz = (alan: keyof typeof BOS_BELGE, deger: string) => icerikYaz({ belge: { ...belge, [alan]: deger } });
  const adHatasi = taslak.ad.trim() === '' ? 'Şablon adı boş olamaz.' : undefined;
  const baslikHatasi = taslak.icerik.baslik.trim() === '' ? 'Form başlığı boş olamaz.' : undefined;

  const kurumTabani = kurumKaydi ?? ayar.data;
  const kurum = kurumTaslak ?? kurumTabani.kurum;
  const kurumDegisti = kurumTaslak !== null && !ayni(kurumTaslak, kurumTabani.kurum);
  const kurumAlanYaz = (alan: keyof TeklifFormuKurumu, deger: string) => kurumTaslakYaz({ ...kurum, [alan]: deger });

  return (
    <div className="tc-tf-duzen">
      <div className="tc-tf-sutun">
        <Kart baslik="Şablonlar" simge="layers">
          <ul className="tc-tf-sablonlar">
            {sablonlar.map((s) => (
              <li key={s.id}>
                <button type="button" className="tc-tf-sablon" aria-pressed={s.id === sablon.id} onClick={() => { seciliIdYaz(s.id); hataYaz(null); }}>
                  <span className="tc-tf-sablon-ad">
                    <strong>{s.ad}</strong>
                    <small>{`${s.dil === 'en' ? 'İngilizce' : 'Türkçe'} · ${String(s.icerik.sartlar.length)} şart`}</small>
                  </span>
                  {s.varsayilan && <Rozet ton="tamam">Varsayılan</Rozet>}
                  {acikTaslak(s) !== undefined && <Rozet ton="uyari">Kaydedilmedi</Rozet>}
                </button>
              </li>
            ))}
          </ul>
          <div className="tc-tf-arac">
            <Dugme simge="layers" onClick={() => kopyaAdiYaz(`${sablon.ad} (kopya)`.slice(0, 80))}>Kopyala</Dugme>
            {!sablon.varsayilan && (
              <Dugme simge="check" yukleniyor={varsayilanYap.isPending} onClick={() => varsayilanYap.mutate({ id: sablon.id, surum: sablon.surum })}>Varsayılan yap</Dugme>
            )}
          </div>
        </Kart>

        <Kart baslik="Firma bilgileri" simge="building">
          <p className="tc-tf-ipucu">Bütün şablonların antetinde basılır. Logo, Sistem Ayarları › Firma bilgileri’ndeki kurum logosudur.</p>
          <Girdi etiket="Ünvan" autoComplete="off" maxLength={200} value={kurum.unvan} onChange={(o) => kurumAlanYaz('unvan', o.target.value)} />
          <CokSatir etiket="Adres" rows={2} maxLength={400} value={kurum.adres} onChange={(o) => kurumAlanYaz('adres', o.target.value)} />
          <div className="tc-tf-iki">
            <Girdi etiket="Telefon" autoComplete="off" maxLength={60} value={kurum.telefon} onChange={(o) => kurumAlanYaz('telefon', o.target.value)} />
            <Girdi etiket="E-posta" autoComplete="off" maxLength={120} value={kurum.eposta} onChange={(o) => kurumAlanYaz('eposta', o.target.value)} />
          </div>
          <Girdi etiket="Vergi dairesi ve no" autoComplete="off" maxLength={120} value={kurum.vergi} onChange={(o) => kurumAlanYaz('vergi', o.target.value)} />
          <KayitHatasi ileti={kurumHatasi} yazilanDurur={kurumDegisti} yenile={yeniKurum ? () => { kurumAl(yeniKurum); kurumTaslakYaz(null); kurumHatasiYaz(null); } : undefined} />
          <div className="tc-tf-arac">
            <Dugme
              tur="birincil"
              simge="check"
              disabled={!kurumDegisti}
              yukleniyor={kurumKaydet.isPending}
              onClick={() => kurumKaydet.mutate({ surum: kurumTabani.kurumSurum, kurum })}
            >
              Firma bilgilerini kaydet
            </Dugme>
            {kurumDegisti && <Dugme onClick={() => { kurumTaslakYaz(null); kurumHatasiYaz(null); }}>Vazgeç</Dugme>}
          </div>
        </Kart>

        <Kart baslik="Metinler" simge="edit">
          <div className="tc-tf-iki">
            <Girdi etiket="Şablon adı" required autoComplete="off" maxLength={80} value={taslak.ad} hata={adHatasi} onChange={(o) => taslakYaz((t) => ({ ...t, ad: o.target.value }))} />
            <Secim etiket="Dil" secenekler={DILLER} value={taslak.dil} onChange={(o) => taslakYaz((t) => ({ ...t, dil: o.target.value === 'en' ? 'en' : 'tr' }))} />
          </div>
          <FormMetniAlanlari tur={tur} icerik={taslak.icerik} degistir={icerikYaz} />
        </Kart>

        {tur === 'teklif' && (
          <Kart baslik="Alanlar" simge="layers">
            <p className="tc-tf-ipucu">Bu şablonla basılan bütün tekliflerde geçerlidir. Değer, teklifin kendi formunda yazılır.</p>
            <AlanPaneli icerik={taslak.icerik} dil={taslak.dil} degistir={icerikYaz} />
          </Kart>
        )}

        <Kart baslik="Doküman kutusu" simge="file">
          <p className="tc-tf-ipucu">Kalite sisteminin doküman bilgisi; antetin sağında basılır. Hepsi boşsa kutu basılmaz. Gizlilik derecesi ve alt uyarı antet ile alt bilgidedir.</p>
          <div className="tc-tf-iki">
            <Girdi etiket="Doküman no" autoComplete="off" maxLength={40} value={belge.no} onChange={(o) => belgeYaz('no', o.target.value)} />
            <Girdi etiket="Yayın tarihi" autoComplete="off" maxLength={40} value={belge.yayin} onChange={(o) => belgeYaz('yayin', o.target.value)} />
          </div>
          <div className="tc-tf-iki">
            <Girdi etiket="Revizyon tarihi" autoComplete="off" maxLength={40} value={belge.revTarihi} onChange={(o) => belgeYaz('revTarihi', o.target.value)} />
            <Girdi etiket="Revizyon no" autoComplete="off" maxLength={20} value={belge.revNo} onChange={(o) => belgeYaz('revNo', o.target.value)} />
          </div>
          <div className="tc-tf-iki">
            <Girdi etiket="Gizlilik derecesi" autoComplete="off" maxLength={40} placeholder={FORM_SOZLERI[taslak.dil].gizlilik} value={taslak.icerik.gizlilik ?? ''}
              ipucu="Antette ve alt bilgide basılır; boşsa varsayılan." onChange={(o) => icerikYaz({ gizlilik: o.target.value })} />
            <Girdi etiket="Alt uyarı" autoComplete="off" maxLength={60} placeholder={FORM_SOZLERI[taslak.dil].kontrolsuzKopya} value={taslak.icerik.uyari ?? ''}
              ipucu="Alt bilginin sonunda kırmızı basılır; boşsa varsayılan." onChange={(o) => icerikYaz({ uyari: o.target.value })} />
          </div>
        </Kart>

        <Kart baslik={`Şartlar (${String(taslak.icerik.sartlar.length)})`} simge="list">
          <SartAlanlari icerik={taslak.icerik} degistir={icerikYaz} />
        </Kart>

        <KayitHatasi ileti={hata} yazilanDurur={degisti} yenile={baskasiDegistirdi ? taslagiBirak : undefined} />
        <div className="tc-tf-arac">
          <Dugme
            tur="birincil"
            simge="check"
            disabled={!degisti || adHatasi !== undefined || baslikHatasi !== undefined}
            yukleniyor={sablonKaydet.isPending}
            onClick={() => sablonKaydet.mutate({ id: sablon.id, surum: baskasiDegistirdi ? yazilan.ilk.surum : sablon.surum, t: taslak })}
          >
            Şablonu kaydet
          </Dugme>
          {degisti && <Dugme simge="rotate" onClick={taslagiBirak}>Kaydedilene dön</Dugme>}
        </div>
      </div>

      <div className="tc-tf-onizleme">
        <Kart baslik="Önizleme" simge="eye" sag={<span className="tc-tf-ipucu">{tur === 'siparis' ? 'Örnek sipariş (ORN-)' : 'Örnek teklif (ORN-)'}</span>}>
          <div className="tc-tf-kutu-olcek">
            <SablonOnizlemesi tur={tur} dil={taslak.dil} icerik={taslak.icerik} kurum={kurum} logo={logo.data?.logo ?? null} />
          </div>
        </Kart>
      </div>

      <Pencere
        acik={kopyaAdi !== null}
        kapat={() => kopyaAdiYaz(null)}
        baslik="Şablonu kopyala"
        alt={(
          <>
            <Dugme onClick={() => kopyaAdiYaz(null)} disabled={kopyala.isPending}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="layers" yukleniyor={kopyala.isPending} disabled={(kopyaAdi ?? '').trim() === ''} onClick={() => kopyala.mutate({ id: sablon.id, ad: kopyaAdi ?? '' })}>Kopyala</Dugme>
          </>
        )}
      >
        <Girdi etiket="Yeni şablonun adı" required autoComplete="off" maxLength={80} value={kopyaAdi ?? ''} onChange={(o) => kopyaAdiYaz(o.target.value)} />
      </Pencere>
    </div>
  );
}
