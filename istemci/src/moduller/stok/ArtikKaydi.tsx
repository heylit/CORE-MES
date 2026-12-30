import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ARTIK_HURDA_ESIGI_MM } from '#paylasilan/sozlesme/stok-kontrol-sabitleri.ts';
import type { ArtikParcaCevabi, ArtikParcaGovdesi } from '#paylasilan/sozlesme/stok-kontrol.ts';
import { Alan } from '../../ortak/arayuz/Alan.tsx';
import { Bant, eksikNotu, FormKarti, Girdi, MalzemeSecici, OzetliForm, Pencere, useBildirim, type FormOzetSatiri, type SeciliKayit } from '../../ortak/arayuz/index.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KonumSecici, type KonumSecimi } from './KonumSecici.tsx';
import { hataMetni, korumaliPost } from './ortak.tsx';

const EN_COK_MM = 100_000;
const EN_COK_ADET = 10_000;
const mm = (m: string): number => Number(m.trim().replace(',', '.'));

/** Yalnız nokta ve üç haneyle biten ölçü (1.250) binlik de ondalık da okunur; milimetre bin kat yanlış yazılmasın diye sorulur. */
export function olcuHatasi(metin: string): string | null {
  if (/^\d+\.\d{3}$/.test(metin.trim())) return 'Nokta binlik mi ondalık mı belli değil. Bin iki yüz elli için 1250 yazın.';
  const n = mm(metin);
  return Number.isFinite(n) && n > 0 && n <= EN_COK_MM ? null : `0 ile ${EN_COK_MM.toLocaleString('tr-TR')} mm arasında bir ölçü yazın.`;
}
export function adetHatasi(metin: string): string | null {
  const m = metin.trim();
  return /^\d+$/.test(m) && Number(m) >= 1 && Number(m) <= EN_COK_ADET ? null : `1 ile ${EN_COK_ADET.toLocaleString('tr-TR')} arasında tam sayı yazın.`;
}

// Kesimden kalan parça (3398, 5502). Pencere açılınca kurulur, kapanınca bırakılır: önceki parçanın ölçüsü sonrakine geçmez.
export function ArtikKaydiPenceresi({ kapat }: { kapat: () => void }) {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const [malzeme, malzemeYaz] = useState<SeciliKayit | null>(null);
  const [konum, konumYaz] = useState<KonumSecimi | null>(null);
  const [boy, boyYaz] = useState('');
  const [en, enYaz] = useState('');
  const [adet, adetYaz] = useState('1');
  const [aciklama, aciklamaYaz] = useState('');
  const [hataNo, hataNoYaz] = useState(0);
  const gitti = useRef(false);
  const kaydet = useMutation({
    mutationFn: (g: ArtikParcaGovdesi) => korumaliPost<ArtikParcaCevabi>('/stok/artik-parcalar', g),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: anahtarlar.hepsi }); bildir('tamam', 'Artık parça kaydedildi.'); kapat(); },
    onError: () => { gitti.current = false; },
  });
  const hatalar = {
    malzeme: malzeme === null ? 'Malzeme kartını seçin.' : null, konum: konum === null ? 'Konumu seçin.' : null, boy: boy.trim() === '' ? 'Kalan boyu yazın.' : olcuHatasi(boy),
    en: en.trim() === '' ? null : olcuHatasi(en), adet: adetHatasi(adet),
  };
  const h = (a: keyof typeof hatalar): { hata?: string } => (hataNo > 0 && hatalar[a] !== null ? { hata: hatalar[a] } : {});
  const gonder = () => {
    if (gitti.current) return;
    if (malzeme === null || konum === null || Object.values(hatalar).some((x) => x !== null)) { hataNoYaz((n) => n + 1); return; }
    gitti.current = true;
    kaydet.mutate({
      malzemeNo: malzeme.id, konumId: konum.id, boy: mm(boy), en: en.trim() === '' ? null : mm(en), adet: Number(adet), aciklama: aciklama.trim() === '' ? null : aciklama.trim(),
    });
  };
  const olcu = (metin: string, hata: string | null): string | null => (metin.trim() === '' || hata !== null ? null : `${mm(metin).toLocaleString('tr-TR')} mm`);
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Malzeme', deger: malzeme?.ad ?? malzeme?.kod ?? null, zorunlu: true, git: 'malzeme' }, { ad: 'Konum', deger: konum?.etiket ?? null, zorunlu: true, git: 'konum' },
    { ad: 'Kalan boy', deger: olcu(boy, hatalar.boy), zorunlu: true, git: 'boy' }, { ad: 'Kalan en', deger: olcu(en, hatalar.en), zorunlu: hatalar.en !== null, git: 'en' },
    { ad: 'Adet', deger: hatalar.adet === null ? String(Number(adet)) : null, zorunlu: true, varsayilan: adet === '1', git: 'adet' },
  ];
  const boyOzeti = satirlar[2]!.deger, enOzeti = satirlar[3]!.deger;
  const kisa = hatalar.boy === null && mm(boy) < ARTIK_HURDA_ESIGI_MM;
  return (
    <Pencere acik kapat={kapat} baslik="Kesimden kalan parça" formlu simge="box">
      <OzetliForm
        ozet={{ baslik: 'Saklanacak parça', sonuc: boyOzeti === null || hatalar.adet !== null ? 'Ölçü yok' : `${String(Number(adet))} adet, ${enOzeti === null ? '' : `${enOzeti} × `}${boyOzeti}`, ...eksikNotu(satirlar, hataNo > 0), satirlar }}
        gonder={gonder} vazgec={kapat} suruyor={kaydet.isPending || kaydet.isSuccess} hataNo={hataNo} kaydetAdi="Artık olarak sakla"
      >
        {kaydet.isError && <Bant ton="hata">{hataMetni(kaydet.error)}</Bant>}
        <FormKarti simge="box" baslik="Parça, yeri ve ölçüsü">
          <div className="tc-ozf-alanlar">
            <div data-git="malzeme"><Alan etiket="Malzeme kartı" zorunlu {...h('malzeme')}>{(b) => (
              <MalzemeSecici etiket="Malzeme kartı" tur="hammadde" baglanti={{ ...b, 'data-durak': malzeme === null ? 'bos' : 'dolu' }} deger={malzeme} sec={(k) => malzemeYaz(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad })} />
            )}</Alan></div>
            <div data-git="konum"><KonumSecici etiket="Konum" deger={konum} degistir={konumYaz} zorunlu {...h('konum')} /></div>
            <div data-yarim="" data-git="boy"><Girdi etiket="Kalan boy (mm)" inputMode="decimal" autoComplete="off" required value={boy} onChange={(e) => boyYaz(e.target.value)} ipucu={kisa ? `${String(ARTIK_HURDA_ESIGI_MM)} mm altı genelde hurdadır.` : undefined} {...h('boy')} /></div>
            <div data-yarim="" data-git="en"><Girdi etiket="Kalan en (mm)" inputMode="decimal" autoComplete="off" value={en} onChange={(e) => enYaz(e.target.value)} ipucu="Yalnız levhada." {...h('en')} /></div>
            <div data-yarim="" data-git="adet"><Girdi etiket="Adet" inputMode="numeric" autoComplete="off" required value={adet} onChange={(e) => adetYaz(e.target.value)} {...h('adet')} /></div>
            <div data-yarim="" data-git="aciklama"><Girdi etiket="Açıklama" value={aciklama} maxLength={200} onChange={(e) => aciklamaYaz(e.target.value)} /></div>
          </div>
        </FormKarti>
      </OzetliForm>
    </Pencere>
  );
}
