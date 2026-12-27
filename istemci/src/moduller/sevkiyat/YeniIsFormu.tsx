// Yeni iş (958 a, 5104 D4): kaynağı olmayan araç işi. Numune, tamir, kalibrasyon, iade ve diğer iş depodan geçer, dönüşlü açılabilir;
// malzeme alma, evrak ve araç bakımı depoya düşmez. Yer kayıtlı firmadır ya da adres yazılır, adres sonra haritada işaretlenir.
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { ElleKalemGovdesi, FirmaSecenegi, KalemYonu } from '#paylasilan/sozlesme/sevkiyat.ts';
import { CokSatir, Dugme, FiltreCipleri, FormHucre, FormIzgara, Girdi, IsaretKutusu, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { malsizMi, YON_ADLARI } from './isler.ts';
import { useFirmaArama, useKalemKomutu } from './veri.ts';

type ElleTuru = ElleKalemGovdesi['tur'];
// yon: türün tek yönü varsa sorulmaz.
const TURLER: readonly { deger: ElleTuru; baslik: string; yon?: KalemYonu; donus?: true }[] = [
  { deger: 'malzeme', baslik: 'Malzeme alma', yon: 'gelis' }, { deger: 'evrak', baslik: 'Evrak' }, { deger: 'arac', baslik: 'Araç bakımı', yon: 'gidis' },
  { deger: 'numune', baslik: 'Numune', donus: true }, { deger: 'tamir', baslik: 'Tamir', donus: true }, { deger: 'kalibrasyon', baslik: 'Kalibrasyon', donus: true },
  { deger: 'iade', baslik: 'İade' }, { deger: 'diger', baslik: 'Diğer', donus: true },
];
const YONLER = (['gidis', 'gelis'] as const).map((deger) => ({ deger, baslik: deger === 'gidis' ? `${YON_ADLARI.gidis} (bizden çıkar)` : `${YON_ADLARI.gelis} (bize girer)` }));

interface Taslak {
  tur: ElleTuru; yon: KalemYonu; firma: FirmaSecenegi | null; adresli: boolean; adres: string; ne: string; olcu: string; miktar: string; kilogram: string;
  istenenTarih: string; ilgili: string; not: string; donuslu: boolean; donusTarihi: string;
}
// "3" adettir; "2 boy" gibi yazılan miktar açıklamaya girer.
const SAYI = /^\d+([.,]\d+)?$/;
const sayi = (m: string): string | null => (SAYI.test(m.trim()) && Number(m.trim().replace(',', '.')) > 0 ? m.trim().replace(',', '.') : null);
export function yeniIsGovdesi(t: Taslak): ElleKalemGovdesi {
  // Evrak ve araç işinde taşınan mal yoktur; tür değişmeden yazılmış ölçü ve ağırlık da gitmez.
  const mal = !malsizMi({ elleTuru: t.tur }), adet = mal ? sayi(t.miktar) : null, kg = mal ? sayi(t.kilogram) : null;
  return {
    tur: t.tur, yon: t.yon, firmaId: t.adresli ? null : t.firma?.id ?? null, yerMetni: t.adresli ? t.adres.trim() : null, kilogram: kg === null ? null : Number(kg),
    malzemeNo: null, adet, istenenTarih: t.istenenTarih,
    aciklama: [t.ne, mal ? t.olcu : '', mal && adet === null ? t.miktar : '', t.ilgili, t.not].map((x) => x.trim()).filter(Boolean).join(' · '),
    tasima: 'biz', donusTarihi: donusAcilir(t) && t.donuslu ? t.donusTarihi : null,
  };
}
const donusAcilir = (t: Pick<Taslak, 'tur' | 'yon'>): boolean => t.yon === 'gidis' && TURLER.find((x) => x.deger === t.tur)?.donus === true;

function FirmaAra({ etiket, secili, hata, sec }: { etiket: string; secili: FirmaSecenegi | null; hata: string | undefined; sec: (f: FirmaSecenegi | null) => void }) {
  const [metin, setMetin] = useState(''), [sorgu, setSorgu] = useState('');
  useEffect(() => { const h = setTimeout(() => setSorgu(metin), 250); return () => clearTimeout(h); }, [metin]);
  const arama = useFirmaArama(sorgu, secili === null && sorgu.trim() !== '');
  const liste = useId();
  if (secili) {
    return (
      <div className="tc-sevkiyat-arama">
        <Girdi etiket={etiket} required readOnly value={secili.ad} hata={hata} />
        <Dugme onClick={() => sec(null)}>Firmayı değiştir</Dugme>
      </div>
    );
  }
  const firmalar = metin.trim() === '' ? [] : arama.data?.firmalar ?? [];
  return (
    <div className="tc-sevkiyat-arama">
      <Girdi etiket={etiket} required type="search" value={metin} aria-controls={liste} placeholder="Müşteri ya da tedarikçi adı veya kodu" onChange={(e) => setMetin(e.target.value)} />
      {arama.isError && <p role="alert" className="tc-sevkiyat-hata">{hataIletisi(arama.error, 'Firmalar alınamadı')}</p>}
      {metin.trim() !== '' && arama.data && !firmalar.length && <p role="status" className="tc-sevkiyat-not">Firma bulunamadı. Finans &gt; Firmalar ekranından ekleyin.</p>}
      {firmalar.length > 0 && (
        <ul id={liste} className="tc-sevkiyat-arama-sonuclari" aria-label="Firmalar">
          {firmalar.map((f) => (
            <li key={f.id}><button type="button" onClick={() => { sec(f); setMetin(''); }}><b>{f.ad}</b><em>{[f.kod, f.il, f.noktaId === null ? 'yeri kayıtlı değil' : null].filter(Boolean).join(' · ')}</em></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function YeniIsFormu({ bugun, yerIsaretler, aracSecer, kapat, acildi }: {
  bugun: string; yerIsaretler: boolean; aracSecer: boolean; kapat: () => void; acildi: (kalemIdleri: number[]) => void;
}) {
  const [t, setT] = useState<Taslak>({
    tur: 'malzeme', yon: 'gelis', firma: null, adresli: false, adres: '', ne: '', olcu: '', miktar: '', kilogram: '', istenenTarih: bugun, ilgili: '', not: '', donuslu: false, donusTarihi: '',
  });
  const komut = useKalemKomutu();
  const { bildir } = useBildirim();
  const formKimligi = useId();
  // "Bir malzeme daha" ile kaydedilenler; araç hepsine birlikte seçilir.
  const [kaydedilenler, kaydedilenlerYaz] = useState<readonly number[]>([]);
  const alan = <K extends keyof Taslak>(ad: K) => (deger: Taslak[K]) => setT((x) => ({ ...x, [ad]: deger }));
  const turSec = (tur: ElleTuru) => { const y = TURLER.find((x) => x.deger === tur)?.yon; setT((x) => ({ ...x, tur, yon: y ?? (TURLER.find((z) => z.deger === x.tur)?.yon === undefined ? x.yon : 'gidis') })); };
  const nereye = t.yon === 'gidis' ? 'Nereye' : 'Nereden', malli = !malsizMi({ elleTuru: t.tur }), kgHatali = malli && t.kilogram.trim() !== '' && sayi(t.kilogram) === null;
  const tamam = (t.adresli ? t.adres.trim() !== '' : t.firma !== null) && t.ne.trim() !== '' && !kgHatali;
  const gonder = (devam: boolean) => {
    if (!tamam || komut.isPending) return;
    komut.mutate({ tur: 'elle', govde: yeniIsGovdesi(t) }, {
      onSuccess: (c) => {
        const idler = 'kalemIdleri' in c ? c.kalemIdleri : [];
        bildir('tamam', idler.length > 1 ? 'İş ve dönüşü kaydedildi.' : 'İş kaydedildi.');
        const hepsi = [...kaydedilenler, ...idler.slice(0, 1)];
        kaydedilenlerYaz(hepsi);
        if (devam) setT((x) => ({ ...x, ne: '', olcu: '', miktar: '', kilogram: '' }));
        else acildi(hepsi);
      },
    });
  };
  const formGonder = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    gonder((e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'devam');
  };
  const kayitVar = kaydedilenler.length > 0;
  // Adresin yerini nokta tanımlayabilen işaretler, firmanın yeri Noktalar sayfasında tanımlanır; ötekinde kayıttan sonra açılacak adım yoktur.
  const sonraki = !aracSecer ? null : t.adresli ? (yerIsaretler ? 'yer' : null) : t.firma?.noktaId === null ? null : 'arac';
  // Aramadan sonra pasif olan firma alanında yazar; yazılanlar kalır, yalnız firma değişir.
  const firmaHatasi = komut.error instanceof ApiHatasi && komut.error.govde.alan === 'firmaId' ? komut.error.govde.mesaj : undefined;
  return (
    <Pencere acik kapat={() => { if (kayitVar) acildi([]); else kapat(); }} tur="yan" baslik="Yeni iş"
      alt={<>
        {kayitVar ? <Dugme onClick={() => { acildi([...kaydedilenler]); }}>{sonraki === null ? 'Bitir' : `Kaydedilen ${String(kaydedilenler.length)} ${sonraki === 'yer' ? 'işle devam et' : 'işe araç seç'}`}</Dugme> : <Dugme onClick={kapat}>Vazgeç</Dugme>}
        <Dugme type="submit" form={formKimligi} value="devam" disabled={!tamam || komut.isPending}>{t.tur === 'malzeme' ? 'Kaydet, bir malzeme daha' : 'Kaydet, bir iş daha'}</Dugme>
        <Dugme type="submit" form={formKimligi} tur="birincil" simge={sonraki === 'arac' ? 'truck' : sonraki === 'yer' ? 'pin' : 'check'} disabled={!tamam} yukleniyor={komut.isPending}>{sonraki === 'yer' ? 'Kaydet ve yerini işaretle' : sonraki === 'arac' ? 'Kaydet ve araç seç' : 'Kaydet'}</Dugme>
      </>}>
      <form id={formKimligi} className="tc-sevkiyat-form" onSubmit={formGonder} aria-label="Yeni iş">
        <FiltreCipleri etiket="Ne işi" secenekler={TURLER} secili={t.tur} sec={turSec} />
        {t.tur === 'malzeme' && <p className="tc-sevkiyat-ince">Bu iş stok hareketi yazmaz. Malzeme stoğa girecekse gelince mal kabulden siparişsiz girilir.</p>}
        {TURLER.find((x) => x.deger === t.tur)?.yon === undefined && <Secim etiket="Yön" secenekler={YONLER} value={t.yon} onChange={(e) => alan('yon')(e.target.value as KalemYonu)} />}
        {t.adresli
          ? <Girdi etiket={`${nereye}: yer ya da adres`} required maxLength={120} value={t.adres} ipucu="Kaydettikten sonra haritada yeri işaretlenir; daha önce işaretlenmiş adres yeniden sorulmaz." onChange={(e) => alan('adres')(e.target.value)} />
          : <FirmaAra etiket={`${nereye}: firma`} secili={t.firma} hata={firmaHatasi} sec={(f) => { komut.reset(); alan('firma')(f); }} />}
        <div><Dugme simge={t.adresli ? 'search' : 'pin'} onClick={() => alan('adresli')(!t.adresli)}>{t.adresli ? 'Kayıtlı firma seçeceğim' : 'Kayıtlı değil, adres yazacağım'}</Dugme></div>
        <FormIzgara>
          <FormHucre genislik="tam"><Girdi etiket="Ne" required maxLength={120} placeholder={t.tur === 'evrak' ? 'Ör. imzalı sözleşme' : t.tur === 'arac' ? 'Ör. yağ değişimi' : 'Ör. numune kutusu, çelik lama'} value={t.ne} onChange={(e) => alan('ne')(e.target.value)} /></FormHucre>
          {malli && <>
          <FormHucre genislik="yarim"><Girdi etiket="Ölçü (varsa)" maxLength={60} value={t.olcu} onChange={(e) => alan('olcu')(e.target.value)} /></FormHucre>
          <FormHucre genislik="yarim"><Girdi etiket="Miktar" maxLength={30} placeholder="Ör. 3 ya da 2 boy" value={t.miktar} onChange={(e) => alan('miktar')(e.target.value)} /></FormHucre>
          <FormHucre genislik="yarim"><Girdi etiket="Ağırlık (kg)" inputMode="decimal" maxLength={9} value={t.kilogram} {...(kgHatali ? { hata: 'Sayı yazın, ör. 40 ya da 40,5.' } : { ipucu: 'Bilmiyorsanız boş bırakın.' })} onChange={(e) => alan('kilogram')(e.target.value)} /></FormHucre>
          </>}
          <FormHucre genislik="yarim"><Girdi etiket="Gün" type="date" required value={t.istenenTarih} onChange={(e) => alan('istenenTarih')(e.target.value)} /></FormHucre>
          <FormHucre genislik="tam"><Girdi etiket="Sipariş ya da emir (varsa)" maxLength={40} value={t.ilgili} onChange={(e) => alan('ilgili')(e.target.value)} /></FormHucre>
          <FormHucre genislik="tam"><CokSatir etiket="Not" rows={2} maxLength={100} value={t.not} ipucu="Adres ve notu sevkiyatı gören herkes okur." onChange={(e) => alan('not')(e.target.value)} /></FormHucre>
        </FormIzgara>
        {donusAcilir(t) && (
          <fieldset className="tc-sevkiyat-alan-grubu">
            <legend>Dönüş</legend>
            <IsaretKutusu etiket="Dönüşlü (geri gelecek)" checked={t.donuslu} onChange={(e) => alan('donuslu')(e.target.checked)} />
            {t.donuslu && <Girdi etiket="Dönüş günü" type="date" required min={t.istenenTarih} value={t.donusTarihi} onChange={(e) => alan('donusTarihi')(e.target.value)} />}
          </fieldset>
        )}
        {komut.isError && firmaHatasi === undefined && <p role="alert" className="tc-sevkiyat-hata">{hataIletisi(komut.error, 'İş kaydedilemedi')}</p>}
      </form>
    </Pencere>
  );
}
