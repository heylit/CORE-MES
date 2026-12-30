import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ESKI_SURUM_ILETISI } from '#paylasilan/hata.ts';
import type {
  KmKategoriDugumu, KmKategoriDurumu, KmKategoriKarariGovdesi, KmKategoriOnaylariCevabi, KmOnayTuru, KmTedarikciOnayi, KmTedarikciOnayiGovdesi, KmTedarikciOnaylariCevabi,
} from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
import { CokSatir, eksikNotu, FormKarti, Girdi, IsaretKutusu, KayitHatasi, OzetliForm, Pencere, Secim, useBildirim, type FormOzetSatiri } from '../../../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { yenidenDenenebilirMi } from '../../../../ortak/veri/istek-kimligi.ts';
import { trd } from '../bicim.ts';
import { DURUM_ADI, eklenebilirKategoriler, kategoriOnayiAnahtari } from './KategoriOnaylari.tsx';

// Tedarikçiye onay ekleme ve değiştirme (3279-2 a, 5502). Şirket onayı seçilen her kategoriye ayrı karar yazar; müşteri onayı ve adıyla diğer
// onay tek kayıttır.
export const tedarikciOnayiAnahtari = (firmaId: number) => ['kalite-merkezi', 'tedarikci-onaylari', firmaId] as const;
export interface OnayBelgesi { kimlik: string; ad: string }
type Tur = KmOnayTuru | 'sirket';
const TUR_ADI: Record<Tur, string> = { sirket: 'Şirket onayı (bizim Kalite kararımız)', musteri: 'Müşteri onayı', diger: 'Diğer (adıyla)' };
const TURLER = (Object.keys(TUR_ADI) as Tur[]).map((t) => ({ deger: t, baslik: TUR_ADI[t] }));
const DURUMLAR = (Object.keys(DURUM_ADI) as KmKategoriDurumu[]).map((d) => ({ deger: d, baslik: DURUM_ADI[d] }));
const anahtar = (d: Pick<KmKategoriDugumu, 'tur' | 'kod'>): string => `${d.tur}|${d.kod}`;
const adlar = (l: readonly KmKategoriDugumu[]): string => l.map((d) => d.ad).join(', ');
const BOS_KAPSAM = 'Kararı olmayan aktif kategori yok; var olan kararı tablodan değiştirin.';

interface Ozellikler {
  firmaId: number; agac: readonly KmKategoriDugumu[]; kararlar: KmKategoriOnaylariCevabi['onaylar']; belgeler: readonly OnayBelgesi[];
  musteriler: KmTedarikciOnaylariCevabi['musteriler']; onay: KmTedarikciOnayi | null; kapat: () => void;
}

export function OnayFormu({ onay, ...z }: Ozellikler) {
  const { kayit, anahtar: no, yenile } = useAcilisFormu(onay);
  return <Alanlar key={no} onay={kayit} yenile={yenile} {...z} />;
}

function Alanlar({ firmaId, agac, kararlar, belgeler, musteriler, onay: m, kapat, yenile }: Ozellikler & { yenile: (() => void) | undefined }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [tur, turYaz] = useState<Tur>(m?.tur ?? 'sirket');
  const [musteri, musteriYaz] = useState(m === null || m.musteriFirmaId === null ? '' : String(m.musteriFirmaId));
  const [ad, adYaz] = useState(m?.ad ?? '');
  const [tumu, tumuYaz] = useState(m?.kapsamTumu ?? false);
  const [ilkKapsam] = useState<string[]>(() => m?.kapsam.map((k) => anahtar({ tur: k.kategoriTuru, kod: k.kategoriKodu })) ?? []);
  const [kapsam, kapsamYaz] = useState(ilkKapsam);
  const [durum, durumYaz] = useState<KmKategoriDurumu>(m?.durum ?? 'onayli');
  const [aciklama, aciklamaYaz] = useState(m?.aciklama ?? '');
  const [bitis, bitisYaz] = useState(m?.bitis ?? '');
  const [belge, belgeYaz] = useState(m?.belgeKimligi ?? '');
  const [hataNo, hataNoYaz] = useState(0);
  const [ret, retYaz] = useState<string | null>(null);
  // Şirket onayında yarıda kalan kayıtta yazılmış kategoriler: liste yenilenmeden de yeniden gönderilmez.
  const [yazilan, yazilanYaz] = useState<readonly string[]>([]);
  const gidiyor = useRef(false);
  const sirket = tur === 'sirket';
  // Şirket onayında kapsam yalnız kararı olmayan aktif kategorilerdir (var olan karar tablodaki Değiştir ile değişir); ötekinde aktif
  // kategoriler ve onayın eskiden kapsadığı (sonradan pasifleşmiş) kategoriler.
  const secenekler = sirket ? eklenebilirKategoriler(agac, kararlar).filter((d) => !yazilan.includes(anahtar(d))) : agac.filter((d) => d.aktif || ilkKapsam.includes(anahtar(d)));
  const secili = secenekler.filter((d) => kapsam.includes(anahtar(d)));
  const dusen = ilkKapsam.filter((k) => !agac.some((d) => anahtar(d) === k)).length;
  const musteriVar = musteriler.some((x) => String(x.id) === musteri), belgeVar = belge === '' || belgeler.some((b) => b.kimlik === belge);
  const metin = aciklama.trim() === '' ? null : aciklama.trim();
  const tumKategoriler = !sirket && tumu;
  const hatalar = {
    musteri: tur === 'musteri' && !musteriVar ? 'Müşteriyi seçin.' : undefined, ad: tur === 'diger' && ad.trim() === '' ? 'Onayın adını yazın.' : undefined,
    kapsam: !tumKategoriler && secili.length === 0 ? `En az bir kategori seçin${sirket ? '' : ' ya da bütün kategoriler deyin'}.` : undefined,
    aciklama: durum === 'sartli' && metin === null ? 'Şartlı onayda şart yazılmalıdır.' : undefined,
  };
  const h: Partial<typeof hatalar> = hataNo > 0 ? hatalar : {};
  const kapaliNedeni = sirket && secenekler.length === 0 ? BOS_KAPSAM : null;

  const yaz = useMutation({
    mutationFn: async () => {
      if (sirket) {
        const biten: KmKategoriDugumu[] = [];
        for (const d of secili) {
          const g: KmKategoriKarariGovdesi = { firmaId, kategoriTuru: d.tur, kategoriKodu: d.kod, durum, aciklama: metin, surum: null };
          try {
            await api.post('/kalite-merkezi/kategori-onaylari/karar', g);
          } catch (x) {
            const neden = yenidenDenenebilirMi(x) ? `${d.ad} için cevap gelmedi, yazılmış olabilir; tabloya bakın.` : `${d.ad}: ${hataIletisi(x, 'Onay kaydedilemedi.')}`;
            throw new Error(`${biten.length === 0 ? '' : `Yazıldı: ${adlar(biten)}. `}Yazılmadı: ${adlar(secili.slice(biten.length))}. ${neden}`, { cause: x });
          }
          biten.push(d);
          yazilanYaz((l) => [...l, anahtar(d)]);
        }
        return;
      }
      // Ekranda sorulmayan ad gönderilmez; adla kaydedilmiş müşteri onayının adı değiştirmede olduğu gibi kalır.
      const g: KmTedarikciOnayiGovdesi = {
        id: m?.id ?? null, firmaId, tur, musteriFirmaId: tur === 'musteri' ? Number(musteri) : null, ad: tur === 'diger' ? ad.trim() : m?.ad ?? null, kapsamTumu: tumu,
        kapsam: tumu ? [] : secili.map((d) => ({ kategoriTuru: d.tur, kategoriKodu: d.kod })), durum, aciklama: metin, bitis: bitis === '' ? null : bitis,
        belgeKimligi: belge === '' || !belgeVar ? null : belge, surum: m?.surum ?? null,
      };
      await api.post('/kalite-merkezi/tedarikci-onaylari/kaydet', g);
    },
    onSuccess: () => { bildir('tamam', 'Onay kaydedildi'); kapat(); },
    onError: (x) => {
      retYaz(sirket && x instanceof Error && x.cause !== undefined ? x.message : eskiSurumHatasiMi(x) ? ESKI_SURUM_ILETISI
        : yenidenDenenebilirMi(x) ? 'Cevap gelmedi, onay yazılmış olabilir. Onay listesine bakın; yoksa yeniden kaydedin.' : hataIletisi(x, 'Onay kaydedilemedi.'));
    },
    onSettled: () => {
      gidiyor.current = false;
      void istemci.invalidateQueries({ queryKey: tedarikciOnayiAnahtari(firmaId) });
      void istemci.invalidateQueries({ queryKey: kategoriOnayiAnahtari(firmaId) });
    },
  });
  const gonder = () => {
    if (gidiyor.current || kapaliNedeni !== null) return;
    if (Object.values(hatalar).some((x) => x !== undefined)) { hataNoYaz((n) => n + 1); return; }
    gidiyor.current = true;
    retYaz(null);
    yaz.mutate();
  };
  const sec = (a: string, acik: boolean) => { kapsamYaz((l) => (acik ? [...new Set([...l, a])] : l.filter((x) => x !== a))); };

  const sartli = durum === 'sartli', belgeAdi = belgeler.find((b) => b.kimlik === belge)?.ad ?? null;
  const satirlar: FormOzetSatiri[] = [
    ...(tur === 'musteri' ? [{ ad: 'Müşteri', deger: musteriler.find((x) => String(x.id) === musteri)?.ad ?? null, zorunlu: true, git: 'musteri' }] : []),
    ...(tur === 'diger' ? [{ ad: 'Onayın adı', deger: ad.trim() || null, zorunlu: true, git: 'ad' }] : []),
    { ad: 'Kapsam', deger: tumKategoriler ? 'bütün kategoriler' : secili.length === 0 ? null : `${String(secili.length)} kategori`, zorunlu: true, git: 'kapsam' },
    { ad: 'Durum', deger: DURUM_ADI[durum], varsayilan: m === null && durum === 'onayli', git: 'durum' },
    { ad: sartli ? 'Şart' : 'Not', deger: metin === null ? null : 'yazıldı', zorunlu: sartli, git: 'aciklama' },
    ...(sirket ? [] : [
      bitis === '' ? { ad: 'Bitiş', deger: 'süresiz', varsayilan: 'yazılmadı', git: 'bitis' } : { ad: 'Bitiş', deger: trd(bitis), git: 'bitis' },
      { ad: 'Belge', deger: belgeAdi, git: 'belge' },
    ]),
  ];
  return (
    <Pencere acik kapat={kapat} baslik={m ? 'Onayı değiştir' : 'Onay ekle'} formlu simge={m ? 'edit' : 'plus'}>
      <OzetliForm
        ozet={{ baslik: sirket ? 'Şirket onayı' : tur === 'musteri' ? 'Müşteri onayı' : 'Diğer onay', sonuc: DURUM_ADI[durum], ...(kapaliNedeni === null ? eksikNotu(satirlar, hataNo > 0) : { not: kapaliNedeni }), satirlar }}
        gonder={gonder} vazgec={kapat} suruyor={yaz.isPending} kapali={kapaliNedeni !== null} hataNo={hataNo}
      >
        <KayitHatasi ileti={ret} yenile={ret === ESKI_SURUM_ILETISI ? yenile : undefined} />
        <FormKarti simge="flag" baslik="Onay" not="Onay silinmez: onaysız yapılır ya da süresi biter.">
          <div className="tc-ozf-alanlar">
            <div data-git="tur"><Secim etiket="Onay türü" required value={tur} disabled={m !== null} secenekler={TURLER} onChange={(o) => { turYaz(o.target.value as Tur); kapsamYaz([]); tumuYaz(false); }} /></div>
            {tur === 'musteri' && (
              <div data-git="musteri">
                <Secim
                  etiket="Müşteri" required value={musteriVar ? musteri : ''} bosSecenek="Seçiniz" hata={h.musteri} secenekler={musteriler.map((x) => ({ deger: String(x.id), baslik: x.ad }))}
                  ipucu={musteri !== '' && !musteriVar ? `Kayıtlı müşteri${m?.musteriAd ? ` (${m.musteriAd})` : ''} artık listede yok; yeniden seçin.` : undefined} onChange={(o) => { musteriYaz(o.target.value); }}
                />
              </div>
            )}
            {tur === 'diger' && <div data-git="ad"><Girdi etiket="Onayın adı" required maxLength={120} value={ad} hata={h.ad} onChange={(o) => { adYaz(o.target.value); }} /></div>}
            <fieldset data-tam="" data-git="kapsam" className="tc-km-onay-kapsam">
              <legend>Kapsam (birden çok seçilir)</legend>
              {!sirket && <IsaretKutusu etiket="Bütün kategoriler" checked={tumu} aria-invalid={h.kapsam !== undefined || undefined} onChange={(o) => { tumuYaz(o.target.checked); }} />}
              {kapaliNedeni !== null && <p className="tc-km-soluk">{kapaliNedeni}</p>}
              {!tumKategoriler && secenekler.map((d, i) => (
                <IsaretKutusu key={anahtar(d)} etiket={`${d.ustAd} › ${d.ad}`} checked={kapsam.includes(anahtar(d))} aria-invalid={(sirket && i === 0 && h.kapsam !== undefined) || undefined}
                  onChange={(o) => { sec(anahtar(d), o.target.checked); }} />
              ))}
              {dusen > 0 && <p className="tc-km4-risk">Onayın kapsadığı {String(dusen)} kategori artık listede yok; kaydedince kapsamdan çıkar.</p>}
              {h.kapsam !== undefined && <p className="tc-km4-risk" role="alert">{h.kapsam}</p>}
            </fieldset>
            <div data-yarim="" data-git="durum"><Secim etiket="Durum" required value={durum} secenekler={DURUMLAR} onChange={(o) => { durumYaz(o.target.value as KmKategoriDurumu); }} /></div>
            {!sirket && <div data-yarim="" data-git="bitis"><Girdi etiket="Geçerlilik bitişi" ipucu="Boşsa süresiz. Geçince Satın Alma'da onaysız okunur." type="date" value={bitis} onChange={(o) => { bitisYaz(o.target.value); }} /></div>}
            <div data-tam="" data-git="aciklama"><CokSatir etiket={sartli ? 'Şart' : 'Not'} rows={1} required={sartli} maxLength={500} value={aciklama} hata={h.aciklama} onChange={(o) => { aciklamaYaz(o.target.value); }} /></div>
            {!sirket && (
              <div data-tam="" data-git="belge">
                <Secim
                  etiket="Belge" ipucu={belgeVar ? 'Belge "Onay ve sertifikalar" adımından eklenir; Satın Alma yalnız var olduğunu görür.' : 'Kayıtlı belge artık yok; seçilmezse onay belgesiz kaydedilir.'}
                  value={belgeVar ? belge : ''} bosSecenek="Belge yok" secenekler={belgeler.map((b) => ({ deger: b.kimlik, baslik: b.ad }))} onChange={(o) => { belgeYaz(o.target.value); }}
                />
              </div>
            )}
          </div>
        </FormKarti>
      </OzetliForm>
    </Pencere>
  );
}
