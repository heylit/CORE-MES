import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  Adres, AdresEkleGovdesi, AdresGuncelleGovdesi, AdresTuru, FirmaAyrintiCevabi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { CokSatir, FormBolmesi, FormKarti, Girdi, KayitHatasi, OzetliForm, ParcaliSecim, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { KonumGirisi } from './KonumGirisi.tsx';
import { adresiAyir, type AyrilanAdres } from './adres-ayir.ts';
import { ADRES_TURU_ETIKETI, ADRES_TURU_SECENEKLERI, adresTuruMu } from './gorunum.ts';
import { koordinatiDenetle } from './koordinat.ts';
import { cevabiYaz, ESKI_SURUM_ILETISI, eskiyseYenile, useKorumaliEkleme } from './yazma.ts';

interface Degerler {
  tur: AdresTuru;
  ad: string;
  adres: string;
  ilce: string;
  il: string;
  postaKodu: string;
  enlem: string;
  boylam: string;
}

const metin = (d: string | null | undefined): string => d ?? '';
const bosYap = (m: string): string | null => (m.trim() === '' ? null : m.trim());

function dogrula(d: Degerler): AlanHatalari {
  const hata: AlanHatalari = {};
  if (d.ad.trim() === '') hata['ad'] = 'Adresin adını yazın.';
  const k = koordinatiDenetle(d.enlem, d.boylam);
  if (k.enlem) hata['enlem'] = k.enlem;
  if (k.boylam) hata['boylam'] = k.boylam;
  return hata;
}

interface Ozellikler {
  firmaId: number;
  firmaAd: string;
  // Adres yazması kartın sürümünü artırır ve karttaki sürüme bağlıdır.
  kartSurumu: number;
  // null: yeni adres.
  adres: Adres | null;
  kapat: () => void;
}

// Kişi yazana kadar adresin adı türünden ve yerinden gelir ("Teslim, Nilüfer").
const onerilenAd = (d: Degerler): string => (d.ilce.trim() === '' && d.il.trim() === '' ? '' : `${ADRES_TURU_ETIKETI[d.tur]}, ${d.ilce.trim() || d.il.trim()}`);

const KUTU_ADI: Record<keyof AyrilanAdres, string> = { adres: 'Adres', ilce: 'İlçe', il: 'İl', postaKodu: 'Posta kodu' };

export function AdresFormu({ firmaId, firmaAd, kartSurumu, adres, kapat }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ekle = useKorumaliEkleme();
  const [acilisSurumu] = useState(kartSurumu);

  const form = useForm<Degerler, FirmaAyrintiCevabi>({
    ilk: {
      tur: adres?.tur ?? 'teslim',
      ad: metin(adres?.ad),
      adres: metin(adres?.adres),
      ilce: metin(adres?.ilce),
      il: metin(adres?.il),
      postaKodu: metin(adres?.postaKodu),
      enlem: adres?.enlem == null ? '' : String(adres.enlem),
      boylam: adres?.boylam == null ? '' : String(adres.boylam),
    },
    dogrula,
    hataIletisi: 'Adres kaydedilemedi.',
    kaydet: (d) => {
      const k = koordinatiDenetle(d.enlem, d.boylam);
      const govde = {
        tur: d.tur,
        ad: d.ad.trim(),
        adres: bosYap(d.adres),
        ilce: bosYap(d.ilce),
        il: bosYap(d.il),
        postaKodu: bosYap(d.postaKodu),
        enlem: k.deger?.enlem ?? null,
        boylam: k.deger?.boylam ?? null,
        surum: acilisSurumu,
      };
      const yol = `/musteri-tedarikci/firmalar/${firmaId}/adresler`;
      if (adres === null) return ekle<FirmaAyrintiCevabi>(`${yol}/ekle`, govde satisfies AdresEkleGovdesi);
      return api.post<FirmaAyrintiCevabi>(`${yol}/${adres.id}/guncelle`, govde satisfies AdresGuncelleGovdesi);
    },
    basarili: (cevap) => {
      cevabiYaz(istemci, cevap);
      bildir('tamam', adres === null ? 'Adres eklendi.' : 'Adres güncellendi.');
      kapat();
    },
    hatada: (hata) => eskiyseYenile(istemci, firmaId, hata),
  });

  const d = form.degerler, yeni = adres === null;
  const [yapistirilan, yapistirilanYaz] = useState('');
  const [oneri, oneriYaz] = useState('');
  // Elle yazılan kutunun üstüne metinden ayrılan değer yazılmaz; metin boşalınca ya da tamamının yerine yenisi yapıştırılınca bütün kutular yenisinden dolar.
  const [elle, elleYaz] = useState<ReadonlySet<string>>(new Set());
  // Yeni metinden alınmayan kutular: eski sokak yeni ilçeyle sessizce kaydolmasın.
  const [korunan, korunanYaz] = useState<string[]>([]);
  const [konumAcik, konumAcikYaz] = useState(false);
  const degis = (yama: Partial<Degerler>) => {
    const ad = onerilenAd({ ...d, ...yama });
    if (!yeni || 'ad' in yama || (d.ad !== '' && d.ad !== oneri)) { form.degistir(yama); return; }
    oneriYaz(ad);
    form.degistir({ ...yama, ad });
  };
  const elYaz = (alan: keyof AyrilanAdres) => ({ ...form.alan(alan), onChange: (o: { target: { value: string } }) => { const dolu = o.target.value.trim() !== ''; elleYaz((e) => new Set([...e].filter((x) => x !== alan).concat(dolu ? alan : []))); degis({ [alan]: o.target.value }); } });
  const metniAyir = (m: string) => {
    yapistirilanYaz(m);
    korunanYaz([]);
    // Boşaltılan metin kutuları silmez; sıradaki metin hepsini yeniden doldurur.
    if (m.trim() === '') { elleYaz(new Set()); return; }
    const parcalar = Object.entries(adresiAyir(m)) as [keyof AyrilanAdres, string][];
    korunanYaz(parcalar.filter(([a, x]) => elle.has(a) && x !== '' && x !== d[a].trim()).map(([a]) => KUTU_ADI[a]));
    degis(Object.fromEntries(parcalar.filter(([a]) => !elle.has(a))));
  };
  const yer = [d.ilce.trim(), d.il.trim()].filter((x) => x !== '').join(' / ');
  const konum = d.enlem.trim() !== '' || d.boylam.trim() !== '', konumHatali = form.hata('enlem') !== undefined || form.hata('boylam') !== undefined;
  const onerildi = yeni && d.ad !== '' && d.ad === oneri;
  return (
    <Pencere acik tur="yan" formlu kapat={kapat} baslik={yeni ? 'Adres ekle' : `Düzenle: ${adres.ad}`} altBaslik={firmaAd} simge="pin">
      <OzetliForm
        gonder={form.gonder} vazgec={kapat} suruyor={form.gonderiliyor} hataNo={form.hataNo}
        ozet={{
          baslik: ADRES_TURU_ETIKETI[d.tur], sonuc: d.ad.trim() === '' ? 'Adsız adres' : d.ad,
          ek: <div className="tc-ozf-onizleme"><b>{firmaAd}</b><span>{d.adres.trim() || 'Adres'}</span><span>{[d.postaKodu.trim(), yer].filter((x) => x !== '').join(' ') || 'Posta kodu, ilçe / il'}</span></div>,
          satirlar: [
            { ad: 'Ad', deger: d.ad.trim() === '' ? null : onerildi ? 'önerildi' : 'yazıldı', zorunlu: true, varsayilan: onerildi && 'adresten', git: 'ad' },
            { ad: 'İlçe / il', deger: yer === '' ? null : yer, git: 'ilce' },
            { ad: 'Konum', deger: konum ? 'var' : null, git: 'konum' },
          ],
        }}
      >
        <KayitHatasi ileti={form.genelHata === null ? null : form.eskiSurum ? ESKI_SURUM_ILETISI : form.genelHata} />
        <FormKarti simge="pin" baslik="Adres bilgileri" not={yeni ? 'Yapıştırın; il, ilçe ve posta kodu ayrılır.' : undefined}>
          {yeni && (
            <div className="tc-ozf-yapistir">
              <CokSatir etiket="Adresin tamamı" rows={2} autoFocus data-enter-ilerler="" placeholder="E-postadan ya da belgeden yapıştırın" value={yapistirilan} ipucu={korunan.length === 0 ? undefined : `${korunan.join(', ')} elle yazıldı, metinden alınmadı.`} onPaste={(o) => { const k = o.currentTarget; if (k.value !== '' && k.selectionStart === 0 && k.selectionEnd === k.value.length) elleYaz(new Set()); }} onChange={(o) => { metniAyir(o.target.value); }} />
            </div>
          )}
          <div className="tc-ozf-alanlar">
            <ParcaliSecim etiket="Adres türü" deger={d.tur} secenekler={ADRES_TURU_SECENEKLERI} yaz={(t) => { if (adresTuruMu(t)) degis({ tur: t }); }} />
            <div data-git="ad"><Girdi etiket="Ad" required autoComplete="off" {...form.alan('ad')} ipucu={onerildi ? 'Önerildi, değiştirebilirsiniz.' : undefined} /></div>
            <div data-tam=""><Girdi etiket="Adres" autoComplete="off" {...elYaz('adres')} /></div>
            <div data-ucte="" data-git="ilce"><Girdi etiket="İlçe" autoComplete="off" {...elYaz('ilce')} /></div>
            <div data-ucte=""><Girdi etiket="İl" autoComplete="off" {...elYaz('il')} /></div>
            <div data-ucte=""><Girdi etiket="Posta kodu" autoComplete="off" {...elYaz('postaKodu')} /></div>
          </div>
        </FormKarti>
        <FormBolmesi baslik="Konum" dolu={konum} ozet={konum ? [d.enlem, d.boylam].filter((x) => x.trim() !== '').join(', ') : 'harita bağlantısı ya da enlem ve boylam'} acik={konumAcik || konumHatali} acikYaz={konumAcikYaz}>
          <div data-git="konum"><KonumGirisi enlem={d.enlem} boylam={d.boylam} degistir={form.degistir} enlemHata={form.hata('enlem')} boylamHata={form.hata('boylam')} /></div>
        </FormBolmesi>
      </OzetliForm>
    </Pencere>
  );
}
