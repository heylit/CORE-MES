// Yeni iş (958 a, 5104 D4): kaynağı olmayan araç işi. Numune, tamir, kalibrasyon, iade ve diğer iş depodan geçer, dönüşlü açılabilir;
// malzeme alma, evrak ve araç bakımı depoya düşmez. Yer kayıtlı firmadır ya da adres yazılır, adres sonra haritada işaretlenir.
import { useEffect, useId, useRef, useState } from 'react';
import type { ElleKalemGovdesi, FirmaSecenegi, KalemYonu } from '#paylasilan/sozlesme/sevkiyat.ts';
import { CokSatir, Dugme, FiltreCipleri, FormKarti, Girdi, IsaretKutusu, KayitHatasi, OnayPenceresi, OzetliForm, Pencere, Secim, eksikNotu, useBildirim, type FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { useFormKimligi } from '../../ortak/veri/form-kimligi.ts';
import { tarihMetni } from './bicim.ts';
import { kutuSayisi, sayiHatasi } from './form-sayi.ts';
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
// "3" adettir; "2 boy" ve "3 4" gibi yazılan miktar açıklamaya girer.
const sayiGibi = (m: string) => /^[-+]?[\d.,]+$/.test(m.trim());
const KILOGRAM = { ornek: '40 ya da 40,5', enCok: 100_000 }, ADET = { ornek: '3 ya da 2,5', enCok: 99_999_999, ondalik: 4 };
export function yeniIsGovdesi(t: Taslak): ElleKalemGovdesi {
  // Evrak ve araç işinde taşınan mal yoktur; tür değişmeden yazılmış ölçü ve ağırlık da gitmez.
  const mal = !malsizMi({ elleTuru: t.tur }), adet = mal && sayiGibi(t.miktar) ? kutuSayisi(t.miktar) : null;
  return {
    tur: t.tur, yon: t.yon, firmaId: t.adresli ? null : t.firma?.id ?? null, yerMetni: t.adresli ? t.adres.trim() : null, kilogram: mal ? kutuSayisi(t.kilogram) : null,
    malzemeNo: null, adet: adet === null ? null : String(adet), istenenTarih: t.istenenTarih,
    aciklama: [t.ne, mal ? t.olcu : '', mal && adet === null ? t.miktar : '', t.ilgili, t.not].map((x) => x.trim()).filter(Boolean).join(' · '),
    tasima: 'biz', donusTarihi: donusAcilir(t) && t.donuslu ? t.donusTarihi : null,
  };
}
// Gizli alanın hatası kaydı durdurmaz.
export function yeniIsHatalari(t: Taslak): Record<string, string> {
  const h: Record<string, string> = {}, mal = !malsizMi({ elleTuru: t.tur });
  if (t.adresli ? t.adres.trim() === '' : t.firma === null) h[t.adresli ? 'adres' : 'firma'] = t.adresli ? 'Yeri ya da adresi yazın.' : 'Listeden firma seçin.';
  if (t.ne.trim() === '') h.ne = 'Ne taşınacağını yazın.';
  const miktar = mal && sayiGibi(t.miktar) ? sayiHatasi(t.miktar, ADET) : undefined, kg = mal ? sayiHatasi(t.kilogram, KILOGRAM) : undefined;
  if (miktar !== undefined) h.miktar = miktar;
  if (kg !== undefined) h.kilogram = kg;
  if (t.istenenTarih === '') h.istenenTarih = 'Günü seçin.';
  if (donusAcilir(t) && t.donuslu) {
    if (t.donusTarihi === '') h.donusTarihi = 'Dönüş gününü seçin.';
    else if (t.donusTarihi < t.istenenTarih) h.donusTarihi = 'Dönüş günü iş gününden önce olamaz.';
  }
  return h;
}
const SUNUCU_ALANLARI: Record<string, keyof Taslak> = { adet: 'miktar', aciklama: 'ne', kilogram: 'kilogram', istenenTarih: 'istenenTarih', donusTarihi: 'donusTarihi', yon: 'yon', tur: 'tur' };

export function yeniIsOzeti(t: Taslak, h: Readonly<Record<string, string>>): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const tur = TURLER.find((x) => x.deger === t.tur)!, mal = !malsizMi({ elleTuru: t.tur });
  const satir = (ad: string, git: keyof Taslak, deger: string): FormOzetSatiri => ({ ad, git, zorunlu: true, deger: h[git] === undefined && deger !== '' ? deger : null });
  const varsa = (ad: string, git: keyof Taslak, deger: string): FormOzetSatiri => ({ ad, git, zorunlu: h[git] !== undefined, deger: h[git] === undefined && deger !== '' ? deger : null });
  const gun = t.istenenTarih === '' ? '' : tarihMetni(t.istenenTarih);
  return {
    sonuc: gun === '' ? tur.baslik : `${tur.baslik}, ${gun}`,
    satirlar: [
      { ad: 'İş', git: 'tur', deger: tur.yon === undefined ? `${tur.baslik}, ${YON_ADLARI[t.yon].toLocaleLowerCase('tr')}` : tur.baslik },
      satir(t.yon === 'gidis' ? 'Nereye' : 'Nereden', t.adresli ? 'adres' : 'firma', t.adresli ? t.adres.trim() : t.firma?.ad ?? ''),
      satir('Ne', 'ne', t.ne.trim()),
      ...(mal ? [varsa('Miktar', 'miktar', t.miktar.trim()), varsa('Ağırlık', 'kilogram', t.kilogram.trim() === '' ? '' : `${t.kilogram.trim()} kg`)] : []),
      satir('Gün', 'istenenTarih', gun),
      ...(donusAcilir(t) && t.donuslu ? [satir('Dönüş günü', 'donusTarihi', t.donusTarihi === '' ? '' : tarihMetni(t.donusTarihi))] : []),
    ],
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
      <div className="tc-sevkiyat-arama tc-sevkiyat-secili-firma tc-sevkiyat-buyuyen">
        <CokSatir etiket={etiket} required readOnly rows={1} value={secili.ad} hata={hata} />
        <Dugme aria-label="Firmayı değiştir" onClick={() => sec(null)}>Değiştir</Dugme>
      </div>
    );
  }
  const firmalar = metin.trim() === '' ? [] : arama.data?.firmalar ?? [];
  return (
    <div className="tc-sevkiyat-arama">
      <Girdi etiket={etiket} required type="search" value={metin} hata={hata} aria-controls={liste} placeholder="Müşteri ya da tedarikçi adı veya kodu" onChange={(e) => setMetin(e.target.value)} />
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
  const [ilk] = useState<Taslak>({
    tur: 'malzeme', yon: 'gelis', firma: null, adresli: false, adres: '', ne: '', olcu: '', miktar: '', kilogram: '', istenenTarih: bugun, ilgili: '', not: '', donuslu: false, donusTarihi: '',
  });
  const komut = useKalemKomutu(), kimlikle = useFormKimligi({ yalin: 'iş', belirtili: 'işi' });
  const { bildir } = useBildirim();
  // "Bir malzeme daha" ile kaydedilenler; araç hepsine birlikte seçilir.
  const [kaydedilenler, kaydedilenlerYaz] = useState<readonly number[]>([]);
  const [acilis, acilisYaz] = useState(ilk);
  const [cikis, cikisYaz] = useState<{ yap: () => void } | null>(null);
  const devamMi = useRef(false);
  const form = useForm<Taslak, { idler: readonly number[]; devam: boolean }>({
    ilk,
    hataIletisi: 'İş kaydedilemedi.',
    dogrula: yeniIsHatalari,
    alanEsle: (alan, d) => (alan === 'firmaId' || alan === 'yerMetni' ? (d.adresli ? 'adres' : 'firma') : SUNUCU_ALANLARI[alan] ?? null),
    kaydet: async (d) => {
      const devam = devamMi.current;
      const c = await kimlikle((formKimligi) => komut.mutateAsync({ tur: 'elle', govde: yeniIsGovdesi(d), formKimligi }));
      return { idler: 'kalemIdleri' in c ? c.kalemIdleri : [], devam };
    },
    basarili: ({ idler, devam }, d) => {
      bildir('tamam', idler.length > 1 ? 'İş ve dönüşü kaydedildi.' : 'İş kaydedildi.');
      const hepsi = [...kaydedilenler, ...idler.slice(0, 1)];
      kaydedilenlerYaz(hepsi);
      if (!devam) { acildi(hepsi); return; }
      const siradaki = { ...d, ne: '', olcu: '', miktar: '', kilogram: '' };
      acilisYaz(siradaki);
      form.sifirla(siradaki);
    },
  });
  const t = form.degerler, kirli = JSON.stringify(t) !== JSON.stringify(acilis);
  useAyrilmaUyarisi('Yeni iş', kirli);
  const turSec = (tur: ElleTuru) => { const y = TURLER.find((x) => x.deger === tur)?.yon; form.degistir({ tur, yon: y ?? (TURLER.find((z) => z.deger === t.tur)?.yon === undefined ? t.yon : 'gidis') }); };
  const nereye = t.yon === 'gidis' ? 'Nereye' : 'Nereden', malli = !malsizMi({ elleTuru: t.tur });
  const gonder = (devam: boolean) => { if (form.gonderiliyor) return; devamMi.current = devam; form.gonder(); };
  const yerDugmesi = <Dugme simge={t.adresli ? 'search' : 'pin'} aria-label={t.adresli ? undefined : 'Kayıtlı değil, adres yazacağım'} onClick={() => { form.degistir({ adresli: !t.adresli }); }}>{t.adresli ? 'Kayıtlı firma seçeceğim' : 'Adres yazacağım'}</Dugme>;
  const kayitVar = kaydedilenler.length > 0;
  const cik = (yap: () => void) => { if (form.gonderiliyor) return; if (kirli) cikisYaz({ yap }); else yap(); };
  const kapan = () => { if (kayitVar) acildi([]); else kapat(); };
  // Adresin yerini nokta tanımlayabilen işaretler, firmanın yeri Noktalar sayfasında tanımlanır; ötekinde kayıttan sonra açılacak adım yoktur.
  const sonraki = !aracSecer ? null : t.adresli ? (yerIsaretler ? 'yer' : null) : t.firma?.noktaId === null ? null : 'arac';
  const ozet = yeniIsOzeti(t, yeniIsHatalari(t));
  return (
    <>
      <Pencere acik kapat={() => { cik(kapan); }} tur="yan" baslik="Yeni iş" formlu simge="truck" yaziSorusu={false}>
        <OzetliForm ozet={{ baslik: 'Yeni iş', ...ozet, ...eksikNotu(ozet.satirlar, form.hataNo > 0) }} gonder={() => { gonder(false); }} suruyor={form.gonderiliyor} hataNo={form.hataNo}
          vazgec={kayitVar ? undefined : () => { cik(kapan); }}
          kaydetAdi={sonraki === 'yer' ? 'Kaydet ve yerini işaretle' : sonraki === 'arac' ? 'Kaydet ve araç seç' : 'Kaydet'}
          ekDugme={<>
            <Dugme disabled={form.gonderiliyor} onClick={() => { gonder(true); }}>{t.tur === 'malzeme' ? 'Kaydet, bir malzeme daha' : 'Kaydet, bir iş daha'}</Dugme>
            {kayitVar && <Dugme disabled={form.gonderiliyor} onClick={() => { cik(() => { acildi([...kaydedilenler]); }); }}>{sonraki === null ? 'Bitir' : `Kaydedilen ${String(kaydedilenler.length)} ${sonraki === 'yer' ? 'işle devam et' : 'işe araç seç'}`}</Dugme>}
          </>}>
          <KayitHatasi ileti={form.genelHata} />
          <FormKarti simge="truck" baslik="Ne işi">
            <div data-git="tur" className="tc-sevkiyat-yeni-is"><FiltreCipleri etiket="Ne işi" secenekler={TURLER} secili={t.tur} sec={turSec} /></div>
            {t.tur === 'malzeme' && <p className="tc-sevkiyat-ince">Bu iş stok hareketi yazmaz. Malzeme stoğa girecekse gelince mal kabulden siparişsiz girilir.</p>}
            <div className="tc-ozf-alanlar">
              {TURLER.find((x) => x.deger === t.tur)?.yon === undefined && <div><Secim etiket="Yön" secenekler={YONLER} value={t.yon} hata={form.hata('yon')} onChange={(e) => { form.degistir({ yon: e.target.value as KalemYonu }); }} /></div>}
              {t.adresli
                ? <div data-tam="" data-git="adres" className="tc-sevkiyat-yer"><Girdi etiket={`${nereye}: yer ya da adres`} required maxLength={120} ipucu="Kaydettikten sonra haritada yeri işaretlenir; daha önce işaretlenmiş adres yeniden sorulmaz." {...form.alan('adres')} />{yerDugmesi}</div>
                : <div data-tam="" data-git="firma" className="tc-sevkiyat-yer"><FirmaAra etiket={`${nereye}: firma`} secili={t.firma} hata={form.hata('firma')} sec={(firma) => { form.degistir({ firma }); }} />{t.firma === null && yerDugmesi}</div>}
              <div data-tam="" data-git="ne"><Girdi etiket="Ne" required maxLength={120} placeholder={t.tur === 'evrak' ? 'Ör. imzalı sözleşme' : t.tur === 'arac' ? 'Ör. yağ değişimi' : 'Ör. numune kutusu, çelik lama'} {...form.alan('ne')} /></div>
              {malli && <>
                <div data-ucte="" className="tc-sevkiyat-yarim"><Girdi etiket="Ölçü (varsa)" maxLength={60} {...form.alan('olcu')} /></div>
                <div data-ucte="" className="tc-sevkiyat-yarim" data-git="miktar"><Girdi etiket="Miktar" maxLength={30} autoComplete="off" placeholder="Ör. 3 ya da 2 boy" {...form.alan('miktar')} /></div>
                <div data-ucte="" className="tc-sevkiyat-yarim" data-git="kilogram"><Girdi etiket="Ağırlık (kg)" inputMode="decimal" autoComplete="off" maxLength={9} ipucu="Bilmiyorsanız boş bırakın." {...form.alan('kilogram')} /></div>
              </>}
              <div data-yarim="" className="tc-sevkiyat-gun" data-git="istenenTarih"><Girdi etiket="Gün" type="date" required {...form.alan('istenenTarih')} /></div>
              <div {...(malli ? {} : { 'data-yarim': '' })} className="tc-sevkiyat-gun"><Girdi etiket="Sipariş ya da emir (varsa)" maxLength={40} {...form.alan('ilgili')} /></div>
              {donusAcilir(t) && <div><IsaretKutusu etiket="Dönüşlü (geri gelecek)" checked={t.donuslu} onChange={(e) => { form.degistir({ donuslu: e.target.checked }); }} /></div>}
              {donusAcilir(t) && t.donuslu && <div data-git="donusTarihi"><Girdi etiket="Dönüş günü" type="date" required min={t.istenenTarih} {...form.alan('donusTarihi')} /></div>}
              <div data-tam="" className="tc-sevkiyat-buyuyen"><CokSatir etiket="Not" rows={1} maxLength={100} ipucu="Adres ve notu sevkiyatı gören herkes okur." {...form.alan('not')} /></div>
            </div>
          </FormKarti>
        </OzetliForm>
      </Pencere>
      <OnayPenceresi acik={cikis !== null} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden çık" tehlikeli onayla={() => { cikis?.yap(); }} vazgec={() => { cikisYaz(null); }}>
        <p>Yazdığınız iş kaydedilmedi. Çıkarsanız silinir.{kayitVar ? ' Daha önce kaydettikleriniz durur.' : ''}</p>
      </OnayPenceresi>
    </>
  );
}
