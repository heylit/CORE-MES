import { useEffect, useId, useMemo, useState } from 'react';
import type { AlternatifKurali, AlternatifKuraliKaydetGovdesi, KapsamTuru, MuadilTuru } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import type { PayTuru } from '#paylasilan/sozlesme/stok-kontrol-sabitleri.ts';
import { CokSatir, Dugme, FormKarti, FormPenceresi, Girdi, OnayPenceresi, Secim, sayiCoz, useBildirim, type Secenek } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useAcilisKaydi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import type { KatalogKarti } from '../tipler.ts';
import { useKartlar } from '../veri.ts';
import { UC_DURUMLU, kuralHatalari, kuralOzeti, payDegerli, sayiMetni, type KuralFormu } from './form-ozeti.ts';
import { kuralKaydet, muadilKaydet, useAlternatifTanimlari, useKuralKaldir, useTanimKaydi, type MuadilTablosu } from './veri.ts';

type UcDurum = '' | 'evet' | 'hayir';
const ucDurum = (v: boolean | null): UcDurum => (v === null ? '' : v ? 'evet' : 'hayir');
const ucDeger = (v: string): boolean | null => (v === '' ? null : v === 'evet');
const metin = (v: string): string | null => (v.trim() === '' ? null : v.trim());

const KAPSAMLAR: readonly Secenek[] = [
  { deger: 'aile', baslik: 'Aile (bütün sınıflar)' }, { deger: 'sinif', baslik: 'Sınıf' },
  { deger: 'kalite', baslik: 'Kalite' }, { deger: 'kart', baslik: 'Tek kart' },
];
const KAPSAM_IPUCU: Record<KapsamTuru, string> = {
  aile: 'Katalogdaki aile, ör. metal', sinif: 'Katalogdaki "aile/sınıf", ör. metal/aluminyum', kalite: 'Katalogdaki kalite, ör. 6082', kart: 'Kartın stok kodu',
};
const PAYLAR: readonly Secenek[] = [
  { deger: '', baslik: 'Üst kapsamdan' }, { deger: 'tam', baslik: 'Yalnız aynı ölçü' },
  { deger: 'mm', baslik: 'Sabit mm' }, { deger: 'yuzde', baslik: 'Yüzde (en az mm ile)' },
];
function kuralFormu(k: AlternatifKurali | null, kapsamTuru: KapsamTuru, kapsam: string): KuralFormu {
  return {
    kapsamTuru: k?.kapsamTuru ?? kapsamTuru, kapsam: k?.kapsam ?? kapsam,
    kaliteAcik: ucDurum(k?.kaliteAcik ?? null), durumAcik: ucDurum(k?.durumAcik ?? null), sartliAcik: ucDurum(k?.sartliAcik ?? null),
    boyUzunKesilir: ucDurum(k?.boyUzunKesilir ?? null), yuzeySerbest: ucDurum(k?.yuzeySerbest ?? null),
    payTuru: k?.payTuru ?? '', payDeger: sayiMetni(k?.payDeger), payEnAzMm: sayiMetni(k?.payEnAzMm),
    kapali: ucDurum(k?.kapali ?? null), gerekce: k?.gerekce ?? '',
  };
}

export function kuralGovdesi(d: KuralFormu, surum: number | undefined): AlternatifKuraliKaydetGovdesi {
  return {
    kapsamTuru: d.kapsamTuru as KapsamTuru, kapsam: d.kapsam.trim(),
    kaliteAcik: ucDeger(d.kaliteAcik), durumAcik: ucDeger(d.durumAcik), sartliAcik: ucDeger(d.sartliAcik),
    boyUzunKesilir: ucDeger(d.boyUzunKesilir), yuzeySerbest: ucDeger(d.yuzeySerbest),
    payTuru: d.payTuru === '' ? null : (d.payTuru as PayTuru), payDeger: payDegerli(d.payTuru) ? sayiCoz(d.payDeger) : null,
    payEnAzMm: d.payTuru === 'yuzde' ? sayiCoz(d.payEnAzMm) : null, kapali: ucDeger(d.kapali), gerekce: metin(d.gerekce),
    ...(surum === undefined ? {} : { surum }),
  };
}

// Kapsam önerileri katalogdaki kartlardan; kartta stok kodu yazılır, sunucuya kart numarası gider.
export function kapsamOnerileri(kartlar: readonly KatalogKarti[]): Record<KapsamTuru, string[]> {
  const kume = (f: (k: KatalogKarti) => string | null) => [...new Set(kartlar.map(f).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'tr'));
  return {
    aile: kume((k) => k.kayit.fam), sinif: kume((k) => (k.kayit.fam && k.kayit.cls ? `${k.kayit.fam}/${k.kayit.cls}` : null)),
    kalite: kume((k) => k.kayit.grade), kart: kume((k) => (k.kayit.tur === 'hammadde' ? k.kayit.com.kod || null : null)),
  };
}
const BOS_KARTLAR: readonly KatalogKarti[] = [];
const kartNoKoddan = (kartlar: readonly KatalogKarti[], kod: string) => kartlar.find((k) => k.kayit.com.kod === kod.trim())?.no ?? null;
const kartKoduNodan = (kartlar: readonly KatalogKarti[], no: string) => kartlar.find((k) => String(k.no) === no)?.kayit.com.kod || no;


export function KuralPenceresi({ kayit: acilan, kapsamTuru = 'aile', kapsam = '', kapat }: {
  kayit: AlternatifKurali | null; kapsamTuru?: KapsamTuru; kapsam?: string; kapat: () => void;
}) {
  const kaydet = useTanimKaydi();
  const kaldir = useKuralKaldir();
  const kurallar = useAlternatifTanimlari().data?.kurallar;
  const { kayit, yeni, al } = useAcilisKaydi(acilan === null ? null : kurallar?.find((k) => k.id === acilan.id) ?? acilan);
  const kartSorgusu = useKartlar();
  const kartlar = kartSorgusu.data ?? BOS_KARTLAR;
  const oneriler = useMemo(() => kapsamOnerileri(kartlar), [kartlar]);
  const liste = useId();
  // Var olan ya da karttan açılan kuralın kapsamı sabittir ve kart numarasıyla gelir; yeni kart kuralında stok kodu yazılır.
  const kapsamSabit = kayit !== null || kapsam !== '';
  const [silAcik, silAcikYaz] = useState(false);
  const { bildir } = useBildirim();
  const kapsamHatasi = (d: KuralFormu): string | null => {
    if (d.kapsam.trim() === '') return 'Kapsamı yazın.';
    if (kapsamSabit || d.kapsamTuru !== 'kart') return null;
    if (kartSorgusu.data === undefined) return kartSorgusu.isError ? 'Kart listesi okunamadı; yeniden okunuyor, az sonra kaydedin.' : 'Kart listesi okunuyor; az sonra kaydedin.';
    return kartNoKoddan(kartlar, d.kapsam) === null ? 'Bu stok koduyla kart yok.' : null;
  };
  const form = useForm<KuralFormu>({
    ilk: kuralFormu(kayit, kapsamTuru, kapsam),
    dogrula: (d) => kuralHatalari(d, kapsamHatasi(d)),
    kaydet: (d) => {
      const govde = kuralGovdesi(d, kayit?.surum);
      const no = govde.kapsamTuru === 'kart' && !kapsamSabit ? kartNoKoddan(kartlar, govde.kapsam) : null;
      return kaydet(() => kuralKaydet(no === null ? govde : { ...govde, kapsam: String(no) }));
    },
    basarili: () => { bildir('tamam', 'Kural kaydedildi'); kapat(); },
    hataIletisi: 'Kural kaydedilemedi.',
    // Kilitli kapsamın kutusu hata göstermez.
    alanEsle: (alan) => (alan === 'kapsamTuru' || (alan === 'kapsam' && kapsamSabit) ? null : alan),
  });
  // Okunamayan kart listesi kaydetmeye basılınca yeniden okunur.
  useEffect(() => { if (form.hataNo > 0 && kartSorgusu.isError) void kartSorgusu.refetch(); }, [form.hataNo]);
  const d = form.degerler;
  const yer = d.kapsamTuru === 'kart' && kapsamSabit ? kartKoduNodan(kartlar, d.kapsam) : d.kapsam.trim();
  const sil = () => {
    if (!kayit) return;
    kaldir.mutate({ id: kayit.id, surum: kayit.surum }, {
      onSuccess: () => { bildir('tamam', 'Kural kaldırıldı'); kapat(); },
      onError: (e) => { bildir('hata', hataIletisi(e, 'Kural kaldırılamadı')); silAcikYaz(false); },
    });
  };
  return (
    <>
      <FormPenceresi acik kapat={kapat} baslik={kayit ? 'Kuralı düzenle' : 'Kural ekle'} form={form}
        yenile={yeni === null ? undefined : () => { al(yeni); form.sifirla(kuralFormu(yeni, kapsamTuru, kapsam)); }}
        ozetli={{ simge: kayit ? 'edit' : 'plus', yanda: true, ...kuralOzeti(d, kuralHatalari(d, kapsamHatasi(d)), yer) }}>
        <FormKarti simge="flag" baslik="Kabul kuralı" eylem={kayit && <Dugme tur="tehlike" simge="trash" onClick={() => silAcikYaz(true)}>Kuralı kaldır</Dugme>}>
          <div className="tc-ozf-alanlar">
            <div>
              <Secim etiket="Kapsam" secenekler={KAPSAMLAR} value={d.kapsamTuru} disabled={kapsamSabit}
                onChange={(e) => form.degistir({ kapsamTuru: e.target.value, kapsam: '' })} />
            </div>
            <div data-git="kapsam">
              {kapsamSabit
                ? <Girdi etiket="Uygulandığı yer" readOnly value={yer} />
                : <Girdi etiket="Uygulandığı yer" required ipucu={KAPSAM_IPUCU[d.kapsamTuru as KapsamTuru]} list={liste} autoComplete="off" {...form.alan('kapsam')} />}
              <datalist id={liste}>{oneriler[d.kapsamTuru as KapsamTuru].map((o) => <option key={o} value={o} />)}</datalist>
            </div>
            <div><Secim etiket="Ölçü payı" secenekler={PAYLAR} {...form.alan('payTuru')} /></div>
            {payDegerli(d.payTuru) && (
              <div data-yarim="" data-git="payDeger"><Girdi etiket={d.payTuru === 'mm' ? 'Pay (mm)' : 'Pay (%)'} required inputMode="decimal" autoComplete="off" {...form.alan('payDeger')} /></div>
            )}
            {d.payTuru === 'yuzde' && <div data-yarim="" data-git="payEnAzMm"><Girdi etiket="En az (mm)" inputMode="decimal" autoComplete="off" {...form.alan('payEnAzMm')} /></div>}
            {UC_DURUMLU.map((x) => <div key={x.alan} className="tc-alt-uc" data-git={x.alan}><Secim etiket={x.ad} secenekler={x.secenekler} {...form.alan(x.alan)} /></div>)}
            <div data-tam="" data-git="gerekce"><CokSatir etiket="Gerekçe" rows={2} required={d.kapali === 'evet'} ipucu="Kapatırken zorunlu" {...form.alan('gerekce')} /></div>
          </div>
        </FormKarti>
      </FormPenceresi>
      <OnayPenceresi acik={silAcik} baslik="Kuralı kaldır" onayMetni="Kaldır" tehlikeli yukleniyor={kaldir.isPending} onayla={sil} vazgec={() => silAcikYaz(false)}>
        <p>Bu kapsamdaki kartlar üst kapsamın ya da varsayılanın sınırlarına döner.</p>
      </OnayPenceresi>
    </>
  );
}

export interface MuadilAcilisi { t: MuadilTablosu; kayit: { deger: string; muadil: string; tur: MuadilTuru; notu: string | null; surum: number } | null }
interface MuadilFormu { deger: string; muadil: string; tur: string; notu: string }
const TURLER: readonly Secenek[] = [
  { deger: 'tam', baslik: 'Tam muadil (doğrudan)' }, { deger: 'ust', baslik: 'Üst muadil (genelde pahalı)' }, { deger: 'sartli', baslik: 'Şartlı (onay ister)' },
];

const muadilFormu = (k: MuadilAcilisi['kayit']): MuadilFormu => ({ deger: k?.deger ?? '', muadil: k?.muadil ?? '', tur: k?.tur ?? 'tam', notu: k?.notu ?? '' });

export function MuadilPenceresi({ acilis: { t, kayit: acilan }, kapat }: { acilis: MuadilAcilisi; kapat: () => void }) {
  const kaydet = useTanimKaydi();
  const tanimlar = useAlternatifTanimlari().data;
  const { bildir } = useBildirim();
  const ad = t === 'kalite' ? 'Kalite' : 'Durum';
  const guncel = (t === 'kalite' ? tanimlar?.kaliteMuadilleri.map((m) => ({ ...m, deger: m.kalite })) : tanimlar?.durumMuadilleri.map((m) => ({ ...m, deger: m.durum })))
    ?.find((m) => m.deger === acilan?.deger && m.muadil === acilan.muadil);
  const { kayit, yeni, al } = useAcilisKaydi(acilan === null ? null : guncel ?? acilan);
  const form = useForm<MuadilFormu>({
    ilk: muadilFormu(kayit),
    dogrula: (d) => ({
      ...(d.deger.trim() === '' ? { deger: `${ad} yazın.` } : {}),
      ...(d.muadil.trim() === '' ? { muadil: 'Muadili yazın.' } : {}),
    }),
    kaydet: (d) => kaydet(() => muadilKaydet(t, {
      deger: d.deger.trim(), muadil: d.muadil.trim(), tur: d.tur as MuadilTuru, notu: metin(d.notu), ...(kayit ? { surum: kayit.surum } : {}),
    })),
    basarili: () => { bildir('tamam', 'Muadil kaydedildi'); kapat(); },
    hataIletisi: 'Muadil kaydedilemedi.',
    alanEsle: (alan) => (alan === t ? 'deger' : alan),
  });
  const deger = form.degerler.deger.trim(), muadil = form.degerler.muadil.trim();
  return (
    <FormPenceresi acik kapat={kapat} baslik={kayit ? `${ad} muadilini düzenle` : `${ad} muadili ekle`} form={form}
      yenile={yeni === null ? undefined : () => { al(yeni); form.sifirla(muadilFormu(yeni)); }}
      ozetli={{
        simge: kayit ? 'edit' : 'plus', sonuc: deger === '' || muadil === '' ? 'Muadil yazılmadı' : `${deger} yerine ${muadil}`,
        satirlar: [{ ad, deger: deger || null, zorunlu: true }, { ad: 'Yerine kullanılabilir', deger: muadil || null, zorunlu: true }],
      }}>
      <FormKarti simge="flag" baslik="Muadil">
        <div className="tc-ozf-alanlar">
          <div data-yarim=""><Girdi etiket={ad} required readOnly={kayit !== null} {...form.alan('deger')} /></div>
          <div data-yarim=""><Girdi etiket="Yerine kullanılabilir" required readOnly={kayit !== null} {...form.alan('muadil')} /></div>
          <div><Secim etiket="Tür" secenekler={TURLER} {...form.alan('tur')} /></div>
          <div><CokSatir etiket="Not" rows={1} {...form.alan('notu')} /></div>
        </div>
      </FormKarti>
    </FormPenceresi>
  );
}
