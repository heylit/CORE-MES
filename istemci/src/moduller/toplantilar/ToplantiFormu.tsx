import { useDeferredValue, useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CakismaCevabi, IlgiliKayitTuru, KonuTuru, RfqMaddeleriCevabi, Toplanti, ToplantiAcGovdesi, ToplantiDegistirGovdesi, ToplantiSablonu, ToplantiTuru } from '#paylasilan/sozlesme/toplantilar.ts';
import {
  GUNDEM_EN_COK, ILGILI_EN_COK, ILGILI_KAYIT_TUR_ADLARI, ILGILI_KAYIT_TURLERI, KATILIMCI_EN_COK, KONU_TUR_ADLARI, KONU_TURLERI, SABLON_TANIMLARI, TOPLANTI_SABLONLARI, TOPLANTI_TUR_ADLARI, TOPLANTI_TURLERI,
} from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, FormKarti, FormPenceresi, Girdi, IsaretKutusu, KisiSecici, Rozet, Secim, type FormOzetSatiri, type SecimAramaCevabi, type SeciliKayit } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { useFormKimligi } from '../../ortak/veri/form-kimligi.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { GecmisTarihUyarisi } from './GecmisTarihUyarisi.tsx';
import { IlgiliKayitSecici } from './IlgiliKayitSecici.tsx';
import { anOlustur, bitisiKaydir, gunMetni, saatAraligi, saatEkle, saati, sureMetni, tarihi } from './gosterim.ts';

interface Katilimci { kisiId: number; ad: string; zorunlu: boolean }
// 4057 a: RFQ maddesine bağlı gündem maddesi; bağ yalnız RFQ konusunda kalır (konu değişince düşer).
interface GundemOgesi { metin: string; rfqMadde: string | null }
// 4142: ana kayıt (konu) dışındaki ilgili kayıt.
interface IlgiliOge { tur: IlgiliKayitTuru; kayit: SeciliKayit }
interface Degerler {
  sablon: ToplantiSablonu | '';
  baslik: string;
  tur: ToplantiTuru;
  tarih: string;
  baslangic: string;
  bitis: string;
  yer: string;
  konuTuru: KonuTuru;
  konu: SeciliKayit | null;
  ilgililer: IlgiliOge[];
  // Okuyanın göremediği ana kayıt formda değişmez ("gizli" gider); göremediği öteki kayıtlar 10 sınırına sayılır.
  anaGizli: boolean;
  gizliOteki: number;
  katilimcilar: Katilimci[];
  gundem: GundemOgesi[];
  // Yazılıp eklenmemiş madde; kayda girmez, formu durdurur.
  yeniMadde: string;
  epostaGonder: boolean;
}

const TUR_SECENEKLERI = TOPLANTI_TURLERI.map((t) => ({ deger: t, baslik: TOPLANTI_TUR_ADLARI[t] }));
// Konu RFQ olmaktan çıkınca ya da başka RFQ seçilince bağlar düşer; madde metni kalır.
const bagiDusur = (liste: readonly GundemOgesi[]): GundemOgesi[] => liste.map((g) => ({ ...g, rfqMadde: null }));
const SABLON_SECENEKLERI = TOPLANTI_SABLONLARI.map((t) => ({ deger: t, baslik: SABLON_TANIMLARI[t].ad }));

function ilkDegerler(t: Toplanti | null): Degerler {
  if (t === null) {
    return {
      sablon: '', baslik: '', tur: 'uretim', tarih: tesisGunu(Date.now()), baslangic: '09:00', bitis: '09:30', yer: '', konuTuru: 'serbest', konu: null, ilgililer: [],
      anaGizli: false, gizliOteki: 0, katilimcilar: [], gundem: [], yeniMadde: '', epostaGonder: true,
    };
  }
  return {
    sablon: t.sablon ?? '', baslik: t.baslik, tur: t.tur, tarih: tarihi(t.baslangic), baslangic: saati(t.baslangic), bitis: saati(t.bitis), yer: t.yer ?? '',
    konuTuru: t.konuTuru, konu: t.konu === null ? null : { id: t.konu.id, kod: t.konu.no ?? '', ad: t.konu.ad ?? t.konu.no ?? '' },
    // Okuyanın göremediği kayıt formda yoktur; sunucu onu korur.
    ilgililer: t.ilgililer.flatMap((i) => (i.ana || i.id === null ? [] : [{ tur: i.tur, kayit: { id: i.id, kod: i.no ?? '', ad: i.ad ?? i.no ?? '' } }])),
    anaGizli: t.ilgililer.some((i) => i.ana && i.id === null), gizliOteki: t.ilgililer.filter((i) => !i.ana && i.id === null).length,
    katilimcilar: t.katilimcilar.map((k) => ({ kisiId: k.kisiId, ad: k.ad, zorunlu: k.zorunlu })), gundem: t.gundemMaddeleri.map((m) => ({ metin: m.metin, rfqMadde: m.rfqMadde })), yeniMadde: '', epostaGonder: true,
  };
}

// 3904-3: RFQ sayfasından (/toplantilar/yeni?rfq=) açılan form üretilebilirlik GG şablonu ve Konu=RFQ ile başlar; RFQ kaydı
// okuyana göre gelince seçilir (RFQ yazarıyla uzlaşı; şablonun ön seçimi varsayım).
const RFQ_SABLONU: ToplantiSablonu = 'uretilebilirlik-gg';
const duz = (liste: readonly string[]): GundemOgesi[] => liste.map((metin) => ({ metin, rfqMadde: null }));
function rfqIlkDegerleri(): Degerler {
  const d = ilkDegerler(null);
  const tanim = SABLON_TANIMLARI[RFQ_SABLONU];
  return { ...d, sablon: RFQ_SABLONU, tur: tanim.tur, bitis: saatEkle(d.baslangic, tanim.sureDk), baslik: tanim.ad, gundem: duz(tanim.gundem), konuTuru: 'rfq' };
}
// 4057 a: RFQ'da seçilen maddeler gündemin kendisidir (gündem elle yeniden yazılmaz); etiket RFQ'dan okunur.
const rfqMaddeMetni = (m: { etiket: string }): string => m.etiket.slice(0, 300);

function govde(d: Degerler): Omit<ToplantiDegistirGovdesi, 'surum'> {
  return {
    sablon: d.sablon === '' ? null : d.sablon, baslik: d.baslik, tur: d.tur, baslangic: anOlustur(d.tarih, d.baslangic), bitis: anOlustur(d.tarih, d.bitis), yer: d.yer,
    konu: d.anaGizli ? { tur: 'gizli' } : d.konuTuru === 'serbest' || d.konu === null ? { tur: 'serbest' } : { tur: d.konuTuru, id: d.konu.id },
    ilgililer: d.konuTuru === 'serbest' && !d.anaGizli ? [] : d.ilgililer.map((i) => ({ tur: i.tur, id: i.kayit.id })),
    katilimcilar: d.katilimcilar.map((k) => ({ kisiId: k.kisiId, zorunlu: k.zorunlu })),
    // Bağsız madde düz metin gider; RFQ konusunda bağlı madde { metin, rfqMadde } (4057 a).
    gundem: d.gundem.map((g) => ({ metin: g.metin.trim(), rfqMadde: d.konuTuru === 'rfq' ? g.rfqMadde : null })).filter((g) => g.metin !== '')
      .map((g) => (g.rfqMadde === null ? g.metin : g)),
    epostaGonder: d.epostaGonder,
  };
}

function dogrula(d: Degerler): Record<string, string> {
  const h: Record<string, string> = {};
  if (d.baslik.trim() === '') h.baslik = 'Başlık zorunlu.';
  if (d.tarih === '') h.tarih = 'Tarih zorunlu.';
  if (d.baslangic === '') h.baslangic = 'Başlangıç saatini seçin.';
  if (d.bitis === '') h.bitis = 'Bitiş saatini seçin.';
  else if (d.bitis <= d.baslangic) h.bitis = 'Bitiş başlangıçtan sonra olmalı.';
  if (!d.anaGizli && d.konuTuru !== 'serbest' && d.konu === null) h.konu = `${KONU_TUR_ADLARI[d.konuTuru]} seçin ya da serbest konu seçin.`;
  if (d.yeniMadde.trim() !== '') h.yeniMadde = d.gundem.length >= GUNDEM_EN_COK
    ? `Gündemde en çok ${String(GUNDEM_EN_COK)} madde olur; bu madde eklenmedi. Kutuyu boşaltın.` : 'Bu madde gündeme eklenmedi. "Madde ekle"ye basın ya da kutuyu boşaltın.';
  return h;
}

// Sunucu alanları formun alanlarına düşer: zaman alanları saat girdilerine, konu seçiciye.
// Gizli ana kaydın kutusu yoktur; reddi genel iletide yazar.
const alanEsle = (alan: string, d: Degerler): string | null => {
  if (alan === 'baslangic' || alan === 'bitis' || alan === 'baslik' || alan === 'yer' || alan === 'tur') return alan;
  if (alan.startsWith('konu')) return d.anaGizli ? null : 'konu';
  if (alan.startsWith('ilgililer')) return 'ilgililer';
  if (alan.startsWith('katilimcilar')) return 'katilimcilar';
  if (alan.startsWith('gundem')) return 'gundem';
  return null;
};

// TOP-30: aynı saatte dolu kişi ve yer uyarısı; kaydetmeyi durdurmaz. Saat geçersizken sorulmaz. Form uzun olduğundan Kaydet'in üstünde
// durur: saati üstte, kişiyi altta değiştiren de görür. Alanları örtmesin diye ilk iki satır yazılır.
const CAKISMA_GOSTERILEN = 2;
function cakismaAdresi(d: Degerler, toplantiId: number | null): string | null {
  if (d.tarih === '' || d.baslangic === '' || d.bitis <= d.baslangic) return null;
  return new URLSearchParams([
    ['baslangic', anOlustur(d.tarih, d.baslangic)], ['bitis', anOlustur(d.tarih, d.bitis)], ['yer', d.yer.trim()],
    ...d.katilimcilar.map((k) => ['kisi', String(k.kisiId)]), ...(toplantiId === null ? [] : [['toplanti', String(toplantiId)]]),
  ]).toString();
}
function CakismaUyarisi({ adres: guncel }: { adres: string | null }) {
  const adres = useDeferredValue(guncel);
  const sorgu = useQuery({
    queryKey: anahtarlar.cakismalar(adres ?? ''), queryFn: () => api.get<CakismaCevabi>(`/toplantilar/cakismalar?${adres ?? ''}`), enabled: adres !== null,
  });
  const liste = adres === null ? [] : sorgu.data?.cakismalar ?? [];
  if (liste.length === 0) return null;
  const ilk = liste.slice(0, CAKISMA_GOSTERILEN).map((c) => `${c.tur === 'yer' ? 'Yer: ' : ''}${c.ad}, ${saatAraligi(c.baslangic, c.bitis)}`);
  if (liste.length > CAKISMA_GOSTERILEN) ilk.push(`${String(liste.length - CAKISMA_GOSTERILEN)} çakışma daha`);
  return (
    <div className="tc-top-uyari tc-top-cakisma" role="status">
      <p>Aynı saatte başka toplantı var<span className="tc-top-cakisma-sayi"> ({liste.length} çakışma)</span>; yine de kaydedebilirsiniz.</p>
      <ul>{ilk.map((metin, sira) => <li key={`${String(sira)}-${metin}`}>{metin}</li>)}</ul>
    </div>
  );
}

// Yeni toplantı ve değiştirme aynı formdur (Seçenek 2, onay a). E-posta seçeneği yalnız davet e-postası giderken görünür.
interface ToplantiFormuOzellikleri {
  toplanti: Toplanti | null; eposta: boolean; kapat: () => void; kaydedildi: (t: Toplanti) => void; rfqId?: number; rfqMaddeleri?: readonly string[];
}
export function ToplantiFormu({ toplanti, ...z }: ToplantiFormuOzellikleri) {
  const { kayit, anahtar, yenile } = useAcilisFormu(toplanti);
  return <ToplantiAlanlari key={anahtar} toplanti={kayit} yenile={yenile} {...z} />;
}

function ToplantiAlanlari({ toplanti, eposta, kapat, kaydedildi, rfqId, rfqMaddeleri = [], yenile }: ToplantiFormuOzellikleri & { yenile: (() => void) | undefined }) {
  const istemci = useQueryClient(), kimlik = useId();
  const kimlikle = useFormKimligi({ yalin: 'toplantı', belirtili: 'toplantıyı' });
  // Formun getirdiği değerler; RFQ'dan sonradan gelen konu ve gündem de buraya yazılır, kişi yazmış sayılmaz.
  const [taban, tabanYaz] = useState<Degerler>(() => (toplanti === null && rfqId !== undefined ? rfqIlkDegerleri() : ilkDegerler(toplanti)));
  const [ekTur, ekTurYaz] = useState<IlgiliKayitTuru>('siparis');
  const form = useForm<Degerler, Toplanti>({
    ilk: taban,
    dogrula,
    alanEsle,
    hataIletisi: 'Toplantı kaydedilemedi',
    kaydet: async (d) => {
      const g = govde(d);
      const cevap = toplanti === null
        // Yeni toplantıda gizli ana olmaz; "gizli" yalnız değiştirmede gider.
        ? await kimlikle((istekKimligi) => tekrarKorumaliGonder((deneme) => api.post<Toplanti>('/toplantilar', g as ToplantiAcGovdesi, deneme), { istekKimligi }))
        : await api.put<Toplanti>(`/toplantilar/${String(toplanti.id)}`, { ...g, surum: toplanti.surum });
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      return cevap;
    },
    basarili: (t) => { kaydedildi(t); },
    hatada: (h) => { if (eskiSurumHatasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const d = form.degerler;
  const rfq = useQuery({
    queryKey: anahtarlar.rfqKonusu(rfqId ?? 0),
    queryFn: () => api.get<SecimAramaCevabi>(`/toplantilar/konu-ara?tur=rfq&id=${String(rfqId)}`),
    enabled: toplanti === null && rfqId !== undefined,
  });
  const rfqKaydi = rfq.data?.sonuclar[0];
  // Form RFQ'dan gelen ilk cevapla dolar, sonraki yenileme formu değiştirmez; kişi beklerken konuyu değiştirdiyse ya da madde eklediyse onunki kalır. Güncel form ve taban ref ile okunur.
  const doldu = useRef({ konu: false, gundem: false });
  const guncel = useRef({ form, taban });
  guncel.current = { form, taban };
  useEffect(() => {
    const f = guncel.current.form;
    if (rfqKaydi === undefined || doldu.current.konu) return;
    doldu.current.konu = true;
    if (f.degerler.konuTuru !== 'rfq' || f.degerler.konu !== null) return;
    const konu = { id: rfqKaydi.id, kod: rfqKaydi.kod, ad: rfqKaydi.ad };
    f.degistir({ konu });
    tabanYaz((t) => ({ ...t, konu }));
  }, [rfqKaydi]);
  const rfqBulunamadi = rfq.isError || (rfq.isSuccess && rfqKaydi === undefined);
  const maddeAdresi = new URLSearchParams([['rfq', String(rfqId ?? 0)], ...rfqMaddeleri.map((m) => ['madde', m] as [string, string])]).toString();
  const maddeler = useQuery({
    queryKey: anahtarlar.rfqMaddeleri(maddeAdresi),
    queryFn: () => api.get<RfqMaddeleriCevabi>(`/toplantilar/rfq-maddeleri?${maddeAdresi}`),
    enabled: toplanti === null && rfqId !== undefined && rfqMaddeleri.length > 0,
  });
  const gelenMaddeler = maddeler.data?.maddeler;
  useEffect(() => {
    const { form: f, taban: t } = guncel.current;
    if (gelenMaddeler === undefined || doldu.current.gundem) return;
    doldu.current.gundem = true;
    // Maddelerin bağı açılıştaki RFQ'nundur; kişi başka konu seçtiyse eklenmez.
    if (gelenMaddeler.length === 0 || f.degerler.konuTuru !== 'rfq' || (f.degerler.konu !== null && f.degerler.konu.id !== rfqId)) return;
    const gelen = gelenMaddeler.map((m) => ({ metin: rfqMaddeMetni(m), rfqMadde: m.anahtar }));
    const eklenen = f.degerler.gundem.filter((g) => !t.gundem.includes(g));
    f.degistir({ gundem: [...gelen, ...eklenen].slice(0, GUNDEM_EN_COK) });
    tabanYaz((o) => ({ ...o, gundem: gelen.slice(0, GUNDEM_EN_COK) }));
  }, [gelenMaddeler, rfqId]);
  const eksikMadde = gelenMaddeler !== undefined && gelenMaddeler.length < rfqMaddeleri.length;
  const katilimciYaz = (liste: Katilimci[]) => { form.degistir({ katilimcilar: liste }); };
  const gundemYaz = (liste: GundemOgesi[]) => { form.degistir({ gundem: liste }); };
  const tasi = (i: number, yon: -1 | 1) => {
    const liste = [...d.gundem];
    const [m] = liste.splice(i, 1);
    if (m !== undefined) liste.splice(i + yon, 0, m);
    gundemYaz(liste);
  };
  // 3842 a: şablon seçilince tür, süre ve boşsa başlık ile gündem şablondan gelir; kullanıcı sonra değiştirebilir.
  // 3904-2: konu türü olan şablon (devreye alma: proje) konuyu o türe çevirir; seçili kayıt yalnız tür değişince boşalır.
  const sablonSec = (deger: string) => {
    if (deger === '') { form.degistir({ sablon: '' }); return; }
    const sablon = deger as ToplantiSablonu;
    const tanim = SABLON_TANIMLARI[sablon];
    form.degistir({
      sablon, tur: tanim.tur, ...(d.baslangic === '' ? {} : { bitis: saatEkle(d.baslangic, tanim.sureDk) }),
      baslik: d.baslik.trim() === '' ? tanim.ad : d.baslik, gundem: d.gundem.length === 0 ? duz(tanim.gundem) : d.gundem,
      ...(tanim.konuTuru !== undefined && tanim.konuTuru !== d.konuTuru ? { konuTuru: tanim.konuTuru, konu: null } : {}),
    });
  };
  const ayniKayit = (a: { tur: string; id: number }, b: { tur: string; id: number }) => a.tur === b.tur && a.id === b.id;
  const ilgiliEkle = (k: SeciliKayit | null) => {
    if (k === null || d.ilgililer.length >= ILGILI_EN_COK - 1) return;
    const yeni = { tur: ekTur, id: k.id };
    if ((d.konu !== null && ayniKayit(yeni, { tur: d.konuTuru, id: d.konu.id })) || d.ilgililer.some((i) => ayniKayit(yeni, { tur: i.tur, id: i.kayit.id }))) return;
    form.degistir({ ilgililer: [...d.ilgililer, { tur: ekTur, kayit: { id: k.id, kod: k.kod, ad: k.ad } }] });
  };
  // Eklenen satır kutuyu aşağı iter; art arda madde yazan kişi yazdığı yeri görmeye devam eder.
  const maddeKutusu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const kap = maddeKutusu.current;
    if (kap?.contains(document.activeElement)) kap.scrollIntoView?.({ block: 'nearest' });
  }, [d.gundem.length]);
  const maddeEkle = () => {
    if (d.yeniMadde.trim() === '' || d.gundem.length >= GUNDEM_EN_COK) return;
    form.degistir({ gundem: [...d.gundem, { metin: d.yeniMadde.trim(), rfqMadde: null }], yeniMadde: '' });
  };

  const h = dogrula(d), yeniKayit = toplanti === null, konuluMu = d.konuTuru !== 'serbest' || d.anaGizli;
  const kisiHatasi = form.hata('katilimcilar');
  const saatHatasi = h.baslangic ?? h.bitis;
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Başlık', git: 'baslik', zorunlu: true, deger: h.baslik === undefined ? 'yazıldı' : null },
    { ad: 'Tarih', git: 'tarih', zorunlu: true, deger: h.tarih === undefined ? gunMetni(d.tarih) : null, varsayilan: yeniKayit && d.tarih === taban.tarih },
    {
      ad: 'Saat', git: h.baslangic === undefined && h.bitis !== undefined ? 'bitis' : 'baslangic', zorunlu: true, deger: saatHatasi === undefined ? `${d.baslangic}-${d.bitis}` : null,
      varsayilan: yeniKayit && d.baslangic === taban.baslangic && d.bitis === taban.bitis,
    },
    { ad: 'Yer', git: 'yer', deger: d.yer.trim() === '' ? null : d.yer.trim() },
    {
      ad: 'Konu', git: 'konu', zorunlu: d.konuTuru !== 'serbest',
      deger: d.anaGizli ? 'Kayıt gizli' : d.konuTuru === 'serbest' ? KONU_TUR_ADLARI.serbest : d.konu === null ? null : d.konu.kod === '' ? d.konu.ad : d.konu.kod,
      varsayilan: yeniKayit && d.konuTuru === 'serbest',
    },
    { ad: 'Katılımcı', git: 'katilimcilar', deger: d.katilimcilar.length === 0 ? null : `${String(d.katilimcilar.length)} kişi` },
    { ad: 'Gündem', git: 'yeniMadde', deger: d.gundem.length === 0 ? null : `${String(d.gundem.length)} madde` },
    // Kişi yazarken eksik diye sayılmaz; kaydetmeyi durdurduysa sayılır.
    ...(form.hata('yeniMadde') === undefined ? [] : [{ ad: 'Eklenmemiş madde', git: 'yeniMadde', zorunlu: true, deger: null }]),
  ];

  return (
    <FormPenceresi
      acik kapat={kapat} form={form} baslik={yeniKayit ? 'Yeni toplantı' : 'Toplantıyı değiştir'} kaydetMetni={yeniKayit ? 'Kaydet ve davet et' : 'Kaydet'}
      kirli={JSON.stringify(d) !== JSON.stringify(taban)} {...(yenile === undefined ? {} : { yenile })}
      ozetli={{ simge: 'calendar', yanda: true, sonuc: saatHatasi === undefined ? `Süre ${sureMetni(d.baslangic, d.bitis)}` : d.baslangic === '' || d.bitis === '' ? 'Saat seçilmedi' : 'Saatleri düzeltin', satirlar }}
    >
      <FormKarti simge="calendar" baslik="Toplantı ve konu">
        <div className="tc-ozf-alanlar">
          <div>
            <Secim
              etiket="Şablon" value={d.sablon} secenekler={SABLON_SECENEKLERI} bosSecenek="Şablonsuz" onChange={(e) => sablonSec(e.target.value)}
              ipucu="Gündemi, süreyi ve sistemden girdileri getirir."
            />
          </div>
          <div data-git="baslik"><Girdi etiket="Başlık" required maxLength={200} autoComplete="off" {...form.alan('baslik')} /></div>
          <div data-ucte="" data-git="tarih"><Girdi etiket="Tarih" type="date" required {...form.alan('tarih')} /></div>
          <div className="tc-top-saat" data-ucte="" data-git="baslangic">
            <Girdi
              etiket="Başlangıç" type="time" required value={d.baslangic} hata={form.hata('baslangic')}
              onChange={(e) => form.degistir({ baslangic: e.target.value, bitis: bitisiKaydir(d.baslangic, d.bitis, e.target.value) })}
            />
          </div>
          <div className="tc-top-saat" data-ucte="" data-git="bitis"><Girdi etiket="Bitiş" type="time" required {...form.alan('bitis')} /></div>
          <div data-tam="" className="tc-top-gecmis"><GecmisTarihUyarisi tarih={d.tarih} /></div>
          <div data-yarim="" data-git="tur"><Secim etiket="Tür" value={d.tur} secenekler={TUR_SECENEKLERI} hata={form.hata('tur')} onChange={(e) => form.degistir({ tur: e.target.value as ToplantiTuru })} /></div>
          <div data-yarim="" data-git="yer"><Girdi etiket="Yer" maxLength={120} autoComplete="off" {...form.alan('yer')} /></div>
        </div>
        {d.anaGizli ? (
          <p className="tc-top-ipucu" role="status">Konu: {KONU_TUR_ADLARI[d.konuTuru]} · Kayıt gizli. Göremediğiniz ana kayıt değiştirilemez; toplantının öteki bilgilerini değiştirebilirsiniz.</p>
        ) : (
          <div className="tc-ozf-alanlar" data-git="konu">
            <IlgiliKayitSecici
              etiketli etiket="Konu" turler={KONU_TURLERI} turAdi={(t) => KONU_TUR_ADLARI[t]} tur={d.konuTuru} deger={d.konu} hata={form.hata('konu')}
              turSec={(t) => form.degistir({ konuTuru: t, konu: null, gundem: bagiDusur(d.gundem) })}
              sec={(k) => form.degistir({ konu: k === null ? null : { id: k.id, kod: k.kod, ad: k.ad }, ...(k?.id === d.konu?.id ? {} : { gundem: bagiDusur(d.gundem) }) })}
              kayitsiz={<p className="tc-top-ipucu tc-top-kayitsiz">Serbest konuda bağlı kayıt yoktur; konu başlıktır.</p>}
            />
          </div>
        )}
        {rfqBulunamadi && d.konuTuru === 'rfq' && d.konu === null && <p className="tc-top-ipucu" role="status">RFQ bulunamadı ya da görme yetkin yok.</p>}
        {d.konuTuru === 'serbest' && form.hata('konu') !== undefined && <p className="tc-top-hata" role="alert">{form.hata('konu')}</p>}
        {konuluMu && (
          <fieldset className="tc-top-kume">
            <legend>Diğer ilgili kayıtlar ({d.ilgililer.length})</legend>
            {d.ilgililer.length > 0 && (
              <ul className="tc-top-satirlar">
                {d.ilgililer.map((i) => (
                  <li key={`${i.tur}:${String(i.kayit.id)}`}>
                    <span className="tc-top-ad"><Rozet ton="bilgi">{ILGILI_KAYIT_TUR_ADLARI[i.tur]}</Rozet> <span className="mono">{i.kayit.kod}</span>{i.kayit.ad !== '' && i.kayit.ad !== i.kayit.kod ? ` · ${i.kayit.ad}` : ''}</span>
                    <span className="tc-top-grup">
                      <Dugme simge="x" aria-label={`${i.kayit.kod} kaldır`} onClick={() => form.degistir({ ilgililer: d.ilgililer.filter((x) => x !== i) })} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {d.ilgililer.length + d.gizliOteki < ILGILI_EN_COK - 1 ? (
              <div className="tc-ozf-alanlar tc-top-ilgili-ekle">
                <IlgiliKayitSecici
                  etiket="Eklenecek kayıt türü" turler={ILGILI_KAYIT_TURLERI} turAdi={(t) => ILGILI_KAYIT_TUR_ADLARI[t]} tur={ekTur} deger={null}
                  turSec={ekTurYaz} sec={ilgiliEkle}
                />
              </div>
            ) : <p className="tc-top-ipucu" role="status">En çok {ILGILI_EN_COK} ilgili kayıt olur (ana kayıt dahil).</p>}
            {form.hata('ilgililer') !== undefined && <p className="tc-top-hata" role="alert">{form.hata('ilgililer')}</p>}
          </fieldset>
        )}
      </FormKarti>

      <FormKarti simge="users" baslik="Katılımcılar" not={`düzenleyen dışında ${String(d.katilimcilar.length)}`}>
        {d.katilimcilar.length > 0 && (
          <ul className="tc-top-satirlar">
            {d.katilimcilar.map((k) => (
              <li key={k.kisiId}>
                <span className="tc-top-ad">{k.ad}</span>
                <span className="tc-top-grup" role="group" aria-label={`${k.ad} katılımı`}>
                  <Dugme aria-pressed={k.zorunlu} onClick={() => katilimciYaz(d.katilimcilar.map((x) => (x.kisiId === k.kisiId ? { ...x, zorunlu: true } : x)))}>Zorunlu</Dugme>
                  <Dugme aria-pressed={!k.zorunlu} onClick={() => katilimciYaz(d.katilimcilar.map((x) => (x.kisiId === k.kisiId ? { ...x, zorunlu: false } : x)))}>Bilgi için</Dugme>
                  <Dugme simge="x" aria-label={`${k.ad} kaldır`} onClick={() => katilimciYaz(d.katilimcilar.filter((x) => x.kisiId !== k.kisiId))} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {d.katilimcilar.length < KATILIMCI_EN_COK && (
          <div data-git="katilimcilar">
            {/* Kartın adı etiketidir; ayrı etiket telefonda formu uzatırdı. */}
            <KisiSecici
              etiket="Kişi ekle" deger={null} yerTutucu="Kişi ekle" baglanti={{ id: `${kimlik}-kisi`, 'aria-describedby': kisiHatasi === undefined ? undefined : `${kimlik}-kisi-hata`, 'aria-invalid': kisiHatasi === undefined ? undefined : true }}
              sec={(k) => { if (k !== null && !d.katilimcilar.some((x) => x.kisiId === k.id)) katilimciYaz([...d.katilimcilar, { kisiId: k.id, ad: k.ad, zorunlu: true }]); }}
            />
          </div>
        )}
        {kisiHatasi !== undefined && <p id={`${kimlik}-kisi-hata`} className="tc-top-hata" role="alert">{kisiHatasi}</p>}
        {eposta && <IsaretKutusu etiket="Katılımcılara e-posta daveti de gitsin" checked={d.epostaGonder} onChange={(e) => form.degistir({ epostaGonder: e.target.checked })} />}
        <p className="tc-top-ipucu">Toplantı tek günlüktür. Katılımcılara bildirim gider, düzenleyene gitmez.</p>
      </FormKarti>

      <FormKarti simge="list" baslik="Gündem">
        {d.gundem.length > 0 && (
          <ol className="tc-top-satirlar">
            {d.gundem.map((g, i) => (
              <li key={`${String(i)}-${g.metin}`}>
                <span className="tc-top-ad">{g.metin}{g.rfqMadde !== null && <> <Rozet ton="bilgi">RFQ</Rozet></>}</span>
                <span className="tc-top-grup">
                  <Dugme simge="up" aria-label="Yukarı" disabled={i === 0} onClick={() => tasi(i, -1)} />
                  <Dugme simge="down" aria-label="Aşağı" disabled={i === d.gundem.length - 1} onClick={() => tasi(i, 1)} />
                  <Dugme simge="x" aria-label="Maddeyi kaldır" onClick={() => gundemYaz(d.gundem.filter((_, j) => j !== i))} />
                </span>
              </li>
            ))}
          </ol>
        )}
        {(d.gundem.length < GUNDEM_EN_COK || d.yeniMadde !== '') && (
          <div ref={maddeKutusu} className="tc-top-ekle" data-git="yeniMadde">
            <Girdi
              etiket="Yeni madde" maxLength={300} autoComplete="off" {...form.alan('yeniMadde')}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey && d.yeniMadde.trim() !== '') { e.preventDefault(); maddeEkle(); } }}
            />
            <Dugme simge="plus" onClick={maddeEkle} disabled={d.yeniMadde.trim() === '' || d.gundem.length >= GUNDEM_EN_COK}>Madde ekle</Dugme>
          </div>
        )}
        {d.gundem.some((g) => g.rfqMadde !== null) && <p className="tc-top-ipucu">RFQ işaretli maddeler toplantıda "Formda aç" ile RFQ'ya yazılır.</p>}
        {eksikMadde && <p className="tc-top-ipucu" role="status">RFQ'dan seçilen maddelerin bir kısmı bulunamadı ya da görme yetkin yok.</p>}
        {form.hata('gundem') !== undefined && <p className="tc-top-hata" role="alert">{form.hata('gundem')}</p>}
      </FormKarti>
      <CakismaUyarisi adres={cakismaAdresi(d, toplanti?.id ?? null)} />
    </FormPenceresi>
  );
}
