import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KmParcaKaynaklariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import {
  AcilirBolum, AramaliAlan, Bant, CokSatir, Dugme, FormHucre, FormIzgara, Girdi, KayitHatasi, OneriliGirdi, Pencere, Secim, useBildirim, type FormGenisligi,
} from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { ilkDegerler, taslakOku, taslakYaz, type FormVerisi, type KmAlan } from '../AdimliForm.tsx';
import { AcikKayit, type AcikKayitDegeri } from '../AcikKayit.tsx';
import { Ekler } from '../Ekler.tsx';
import { useTekYazim } from '../is-akisi.tsx';
import { useKararEtiketi } from '../karar-etiketi.tsx';
import { parcaAnahtari, parcaDizini } from '../kurallar.ts';
import { useKarantinaSorulari } from '../ncr/KarantinaSorulari.tsx';
import { ncrAlanlari } from '../ncr/NcrFormu.tsx';
import { etkilenenMiktarHatasi } from '../ncr/ncr-kurallari.ts';
import { parcaKaynagiAnahtari, useUretilenParcalar } from '../parcalar/kaynak.ts';
import { MRB_KARAR_BEKLIYOR } from '../sabitler.ts';
import type { Ncr } from '../tipler.ts';
import { kisileriHatirla, useKmKomutu, type KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { baslangicKaynagi, kaynaklariKur, kaynaktanDoldur } from './bildirim.ts';
import { AYIRMA_BILGISI_MS } from './KayitPenceresi.tsx';

const TASLAK = 'ncr';
const ELLE = '_elle';
const ARAMA_GECIKMESI_MS = 250;
const TASLAK_GECIKMESI_MS = 500;
const EK_ALANLAR: readonly (readonly [string, FormGenisligi])[] = [
  ['no', 'orta'], ['tarih', 'orta'], ['kaynak', 'orta'], ['ciddiyet', 'orta'], ['sorumlu', 'orta'], ['tedarikci', 'orta'], ['parcaNo', 'orta'], ['parcaAdi', 'orta'], ['rev', 'orta'],
  ['lot', 'orta'], ['emir', 'orta'], ['proje', 'orta'],
];
const metin = (v: unknown): string => String(v ?? '');
const bosMu = (v: unknown): boolean => metin(v).trim() === '';

// Yanıtı kaybolan "Bildir" yinelenince aynı kayda yazar; o kaydı arada başkası değiştirdiyse "Kaydı yenile" kaydın kendisini açar.
// Kısa bildirim: üç zorunlu alan önde, kaydın öteki alanlarının hepsi "Ek bilgi"dedir.
interface Ozellikler { veri: KmVerisi; yetki: KmYetkisi; on: FormVerisi | undefined; kapat: () => void; acildi: (kimlik: string) => void }
export function BildirimFormu(p: Ozellikler) {
  return <AcikKayit veri={p.veri} kol="ncr" acilan={null}>{(a) => <BildirimIcerigi {...p} acik={a} />}</AcikKayit>;
}

function BildirimIcerigi({ veri, yetki, on, kapat, acildi, acik }: Ozellikler & { acik: AcikKayitDegeri<Ncr> }) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const { bildirimle: etiketle } = useKararEtiketi();
  const sorular = useKarantinaSorulari();
  const tek = useTekYazim();
  const { kimlik } = acik;
  const alanlar = useMemo(() => new Map(ncrAlanlari(veri, null).map((a) => [a.k, a])), [veri]);
  const [acilis] = useState<FormVerisi>(() => ilkDegerler([...alanlar.values()], on));
  const [d, dYaz] = useState(acilis);
  // Kişinin elle yazdığı alanlar; taslakla saklanır ki "Devam et"ten sonra da başka seçim yalnız eskisinden kalanı boşaltsın.
  const [elle, elleYaz] = useState<ReadonlySet<string>>(new Set());
  const [secili, seciliYaz] = useState<string | null>(null);
  const [aranan, arananYaz] = useState('');
  const [ara, araYaz] = useState('');
  const [teklif, teklifYaz] = useState(() => taslakOku(TASLAK));
  const [denendi, denendiYaz] = useState(false);
  const [suruyor, suruyorYaz] = useState(false);
  const [hata, hataYaz] = useState<string | null>(null);
  const govde = useRef<HTMLDivElement>(null);
  const degisti = JSON.stringify(d) !== JSON.stringify(acilis);

  useEffect(() => { const z = setTimeout(() => { araYaz(aranan.trim()); }, ARAMA_GECIKMESI_MS); return () => { clearTimeout(z); }; }, [aranan]);
  useEffect(() => {
    if (!degisti || teklif !== null) return undefined;
    const z = setTimeout(() => { taslakYaz(TASLAK, { ...d, [ELLE]: [...elle] }); }, TASLAK_GECIKMESI_MS);
    return () => { clearTimeout(z); };
  }, [d, elle, degisti, teklif]);

  const uretilenler = useUretilenParcalar();
  const kartlar = useQuery({
    queryKey: parcaKaynagiAnahtari(`ara:${ara}`), queryFn: () => api.get<KmParcaKaynaklariCevabi>(`/kalite-merkezi/parca-kaynaklari?ara=${encodeURIComponent(ara)}`), enabled: ara.length > 1,
  });
  const parcalar = useMemo(() => {
    const l = parcaDizini(veri, uretilenler.data?.parcalar ?? []).map((p) => ({ no: p.no, ad: p.ad }));
    const var_ = new Set(l.map((p) => parcaAnahtari(p.no)));
    return [...l, ...(kartlar.data?.parcalar ?? []).filter((p) => !var_.has(parcaAnahtari(p.kod))).map((p) => ({ no: p.kod, ad: p.ad ?? '' }))];
  }, [veri, uretilenler.data, kartlar.data]);
  const kaynaklar = useMemo(() => kaynaklariKur(veri, parcalar), [veri, parcalar]);
  // Üretim emrinden ya da parçadan gelindiyse kaynak seçili açılır ve eksik alanları ondan dolar.
  const ilkKaynak = useRef(false);
  useEffect(() => {
    if (ilkKaynak.current) return;
    const k = baslangicKaynagi(acilis, kaynaklar);
    if (k === undefined) return;
    ilkKaynak.current = true;
    if (secili !== null) return;
    const s = kaynaktanDoldur(d, k, new Set());
    seciliYaz(k.deger);
    // Gelen değer korunur: seçilenden yalnız boş alan dolar.
    const bosDolan = Object.fromEntries(Object.entries(s.degisen).filter(([a]) => bosMu(d[a])));
    dYaz({ ...d, ...bosDolan });
  }, [kaynaklar]);

  const yaz = (k: string, v: unknown) => { dYaz((o) => ({ ...o, [k]: v })); if (!elle.has(k)) elleYaz(new Set([...elle, k])); };
  const devamEt = (taslak: FormVerisi) => {
    const { [ELLE]: yazilan, ...alanlari } = taslak;
    ilkKaynak.current = true;
    dYaz({ ...acilis, ...alanlari, no: acilis.no });
    elleYaz(new Set(Array.isArray(yazilan) ? yazilan.map(String) : []));
    teklifYaz(null);
  };
  const sec = (deger: string) => {
    ilkKaynak.current = true;
    const s = kaynaktanDoldur(d, kaynaklar.find((k) => k.deger === deger), elle);
    seciliYaz(deger);
    elleYaz(s.elle);
    dYaz({ ...d, ...s.degisen });
  };

  const hatalar: Record<string, string | undefined> = {
    parcaNo: bosMu(d.parcaNo) ? 'İş emri, lot ya da parça seçin; listede yoksa parça no\'yu Ek bilgi\'ye yazın.' : undefined,
    hataTipi: bosMu(d.hataTipi) ? 'Hata tipini seçin.' : undefined, tanim: bosMu(d.tanim) ? 'Kısaca yazın.' : undefined,
    miktar: etkilenenMiktarHatasi(d as Partial<Ncr>, null), no: bosMu(d.no) ? 'No boş olamaz.' : undefined, tarih: bosMu(d.tarih) ? 'Tarihi yazın.' : undefined,
  };
  const hatasi = (k: string): string | undefined => (denendi ? hatalar[k] : undefined);
  const kaydet = async () => {
    if (Object.values(hatalar).some((h) => h !== undefined)) {
      denendiYaz(true);
      // Kapalı bölümdeki eksik alan görünmeden "Bildir" sessizce durmasın.
      if (hatalar.no ?? hatalar.tarih) govde.current?.querySelector('details')?.setAttribute('open', '');
      setTimeout(() => { govde.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, 0);
      return;
    }
    if (!tek.al()) return;
    suruyorYaz(true);
    hataYaz(null);
    try {
      const kayit = { ...(acik.kayit ?? {}), ...d, miktar: bosMu(d.miktar) ? null : Number(metin(d.miktar).trim().replace(',', '.')), _id: kimlik, mrb: MRB_KARAR_BEKLIYOR, durum: 'Açık' } as Ncr;
      const sonuc = await sorular.sor(kayit.mrb, (cevap) => komut.kaydet('ncr', kayit, cevap));
      if (sonuc === null) { bildir('bilgi', 'Kaydedilmedi; yazdıklarınız formda duruyor.'); return; }
      kisileriHatirla(d);
      taslakYaz(TASLAK, null);
      if (sonuc.uyari) bildir('hata', sonuc.uyari);
      if (sonuc.bilgi) bildir('tamam', `${metin(d.no)} açıldı. ${sonuc.bilgi}`, { sure: AYIRMA_BILGISI_MS });
      else bildir('tamam', `${metin(d.no)} açıldı`);
      etiketle(sonuc.etiketler);
      acildi(sonuc.kimlik);
    } catch (e) {
      hataYaz(hataIletisi(e, 'Kayıt kaydedilemedi. Bağlantıyı kontrol edip yeniden deneyin.'));
    } finally {
      tek.birak();
      suruyorYaz(false);
    }
  };

  const kisiler = useMemo(() => [...new Set([veri.kisi, ...veri.ncr.map((n) => n.sorumlu), ...veri.capa.map((c) => c.sorumlu)].filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'tr')), [veri]);
  const alan = (a: KmAlan) => {
    const ortak = { etiket: a.etiket, value: metin(d[a.k]), hata: a.k === 'parcaNo' && hatasi(a.k) !== undefined ? 'Parça no yazın.' : hatasi(a.k) };
    if (a.tur === 'secim') {
      const l = (a.secenekler ?? []).map((s) => (Array.isArray(s) ? { deger: String(s[0]), baslik: String(s[1]) } : { deger: String(s), baslik: String(s) }));
      return <Secim {...ortak} onChange={(e) => { yaz(a.k, e.target.value); }} secenekler={l} />;
    }
    if (a.liste === 'kisi') return <OneriliGirdi etiket={a.etiket} deger={metin(d[a.k])} yaz={(v) => { yaz(a.k, v); }} oneriler={kisiler} />;
    return <Girdi {...ortak} required={a.zorunlu} type={a.tur === 'tarih' ? 'date' : 'text'} onChange={(e) => { yaz(a.k, e.target.value); }} />;
  };
  const tip = alanlar.get('hataTipi')!;
  const tipler = [...(tip.secenekler ?? [])].map(String);
  const gelenTip = metin(d.hataTipi);
  const ozet = [d.parcaNo && [d.parcaNo, d.parcaAdi].filter(Boolean).join(' '), d.rev && `Rev ${metin(d.rev)}`, d.lot && `Lot ${metin(d.lot)}`, d.emir, d.proje].filter(Boolean).map(String);
  return (
    <>
      <Pencere acik tur="yan" baslik="Uygunsuzluk bildir" kapat={kapat} degisti={degisti}
        alt={<><Dugme onClick={kapat} disabled={suruyor}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={suruyor} onClick={() => { void kaydet(); }}>Bildir</Dugme></>}>
        <div className="tc-km-u-kart" ref={govde}>
          {teklif !== null && (
            <Bant eylem={<span className="tc-km-u-sira"><Dugme onClick={() => { devamEt(teklif.d); }}>Devam et</Dugme><Dugme onClick={() => { taslakYaz(TASLAK, null); teklifYaz(null); }}>Yoksay</Dugme></span>}>
              Yarım kalmış bir bildirim var ({new Date(teklif.t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}).
            </Bant>
          )}
          {hata !== null && <KayitHatasi ileti={hata} yenile={acik.yenile && (() => { taslakYaz(TASLAK, null); acildi(kimlik); })} />}
          <FormIzgara>
            <FormHucre genislik="tam">
              <AramaliAlan etiket="İş emri, lot ya da parça" zorunlu deger={secili ?? ''} secenekler={kaynaklar} sec={sec} araDegisti={arananYaz} genis
                yerTutucu={bosMu(d.parcaNo) ? 'Okutun ya da yazın' : metin(d.parcaNo)} araYerTutucu="İş emri, lot ya da parça no" hata={hatasi('parcaNo')} />
            </FormHucre>
            {ozet.length > 0 && <FormHucre genislik="tam"><p className="tc-km-u-dolan">{ozet.map((x, i) => (i === 0 ? <strong key={x}>{x}</strong> : <span key={x}>{x}</span>))}</p></FormHucre>}
            <FormHucre genislik="yarim">
              <Secim etiket="Hata tipi" required value={gelenTip} bosSecenek="Seçiniz" hata={hatasi('hataTipi')} onChange={(e) => { yaz('hataTipi', e.target.value); }}
                secenekler={(gelenTip === '' || tipler.includes(gelenTip) ? tipler : [...tipler, gelenTip]).map((h) => ({ deger: h, baslik: h }))} />
            </FormHucre>
            <FormHucre genislik="kisa"><Girdi etiket="Adet" inputMode="decimal" value={metin(d.miktar)} ipucu="Bilinmiyorsa boş bırakın." hata={hatasi('miktar')} onChange={(e) => { yaz('miktar', e.target.value); }} /></FormHucre>
            <FormHucre genislik="tam"><CokSatir etiket="Ne gördünüz?" required rows={3} value={metin(d.tanim)} hata={hatasi('tanim')} onChange={(e) => { yaz('tanim', e.target.value); }} /></FormHucre>
          </FormIzgara>
          <Ekler veri={veri} yetki={yetki} kol="ncr" kimlik={kimlik} no={metin(d.no)} parcaNo={metin(d.parcaNo)} />
          <AcilirBolum baslik="Ek bilgi">
            <FormIzgara>{EK_ALANLAR.map(([k, g]) => <FormHucre key={k} genislik={g}>{alan(alanlar.get(k)!)}</FormHucre>)}</FormIzgara>
          </AcilirBolum>
        </div>
      </Pencere>
      {sorular.pencere}
    </>
  );
}
