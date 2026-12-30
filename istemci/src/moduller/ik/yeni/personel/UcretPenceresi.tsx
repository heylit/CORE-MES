import { Bant, FormKarti, FormPenceresi, Girdi, Secim, sayiCoz, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { para, YOK } from '../bicim.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { kutuMetni, okunmuyor } from '../ortak/sayi-kutusu.ts';
import type { Personel } from '../tipler.ts';
import { useFormKaydi, useIkKomutu } from '../veri.ts';
import { adSoyadMetni, bugun, ucretTarihte, ucretUygula, uzunTarih, ZAM_NEDENLERI } from './kurallar.ts';

type Yontem = 'tutar' | 'yuzde';
const YONTEMLER = [{ deger: 'tutar', baslik: 'Yeni brüt tutar' }, { deger: 'yuzde', baslik: 'Yüzde artış' }] as const;

// Gelecek ayın ilk günü önerilir (bugünkü pencere).
function onerilenTarih(gun: string): string {
  const [y, a] = gun.split('-').map(Number) as [number, number];
  return a === 12 ? `${y + 1}-01-01` : `${y}-${String(a + 1).padStart(2, '0')}-01`;
}

export function yeniBrut(mevcut: number, yontem: Yontem, deger: number): number {
  return yontem === 'yuzde' ? Math.round(mevcut * (1 + deger / 100) * 100) / 100 : deger;
}

interface Degerler { tarih: string; yontem: Yontem; deger: string; neden: string; not: string }

/** Boş yüzde sıfır zam sayılmaz; yazılmış 0 ve eksi yüzde geçer, yeni ücret sıfırdan büyük kaldıkça. */
export function ucretHatalari(d: Pick<Degerler, 'tarih' | 'yontem' | 'deger'>, mevcut: number, iseGiris: string | undefined): Record<string, string> {
  const n = sayiCoz(d.deger), yuzde = d.yontem === 'yuzde';
  const deger = okunmuyor(d.deger, yuzde ? '12,5' : '52.345,50') ?? (n === null ? (yuzde ? 'Yüzdeyi yazın.' : 'Tutarı yazın.') : yeniBrut(mevcut, d.yontem, n) > 0 ? null : 'Yeni ücret sıfırdan büyük olmalı.');
  return {
    ...(!d.tarih ? { tarih: 'Tarihi yazın.' } : iseGiris && d.tarih < iseGiris ? { tarih: 'Yürürlük tarihi işe girişten önce olamaz.' } : {}),
    ...(deger === null ? {} : { deger }),
  };
}

export function UcretPenceresi({ acik, ...z }: { acik: boolean; kapat: () => void; p: Personel; o: IkEkranOzellikleri }) {
  return acik ? <UcretFormu {...z} /> : null;
}

// Ücret değişikliği: ileri tarihli olursa planlı satır olarak yazılır; kesinleşmiş bordrolar değişmez.
// Yüzde açılıştaki ücretten hesaplanır: arada başkası zam yazdıysa onun üstüne binmez, önce kayıt yenilenir.
function UcretFormu({ kapat, p: canli, o }: { kapat: () => void; p: Personel; o: IkEkranOzellikleri }) {
  const komut = useIkKomutu();
  const { bildir } = useBildirim();
  const { kayit, yeni, al } = useFormKaydi(canli, o.depo);
  const p = kayit ?? canli;
  const gun = bugun();
  const mevcut = ucretTarihte(p, gun);
  const bastan = (k: Personel): Degerler => ({ tarih: onerilenTarih(gun), yontem: 'tutar', deger: kutuMetni(ucretTarihte(k, gun)), neden: ZAM_NEDENLERI[0], not: '' });
  const form = useForm<Degerler>({
    ilk: bastan(p),
    hataIletisi: 'Ücret değişikliği kaydedilemedi.',
    dogrula: (d) => ucretHatalari(d, mevcut, p.iseGiris),
    kaydet: (d) => komut.kaydet(ucretUygula(p, d.tarih, yeniBrut(mevcut, d.yontem, sayiCoz(d.deger) ?? 0), d.neden, d.not.trim(), gun), { uyariFormda: true }),
    basarili: (_, d) => { bildir('tamam', d.tarih > gun ? `Ücret değişikliği ${uzunTarih(d.tarih)} için planlandı.` : 'Ücret güncellendi.'); kapat(); },
  });
  const d = form.degerler, h = ucretHatalari(d, mevcut, p.iseGiris);
  const nb = h['deger'] === undefined ? yeniBrut(mevcut, d.yontem, sayiCoz(d.deger) ?? 0) : null;
  const fark = mevcut && nb !== null ? Math.round((nb / mevcut - 1) * 1000) / 10 : null;
  const kilitli = Boolean(d.tarih) && o.depo.tur('pay').some((r) => r.snap && r.empId === p.id && `${r.donem ?? ''}-01` >= `${d.tarih.slice(0, 7)}-01`);

  return (
    <FormPenceresi
      acik kapat={kapat} baslik={`${adSoyadMetni(p)}: ücret değişikliği`} form={form} {...(yeni ? { yenile: () => { al(yeni); form.sifirla(bastan(yeni)); } } : {})}
      ozetli={{
        simge: 'lira', kisa: true, sonuc: nb === null ? 'Tutar yazılmadı' : para(nb),
        satirlar: [
          { ad: 'Yürürlük tarihi', git: 'tarih', deger: h['tarih'] === undefined ? uzunTarih(d.tarih) : null, zorunlu: true },
          { ad: 'Değer', git: 'deger', deger: nb === null ? null : para(nb), zorunlu: true },
        ],
      }}
    >
      <FormKarti simge="lira" baslik="Ücret">
        <div className="tc-ozf-alanlar">
          <div data-yarim=""><Secim
            etiket="Yöntem" value={d.yontem} secenekler={YONTEMLER}
            onChange={(e) => { const y = e.target.value as Yontem; form.degistir({ yontem: y, deger: y === 'yuzde' ? '10' : kutuMetni(mevcut) }); }}
          /></div>
          <div data-yarim="" data-git="deger"><Girdi etiket="Değer" required inputMode={d.yontem === 'yuzde' ? 'text' : 'decimal'} autoComplete="off" {...form.alan('deger')} /></div>
          <div data-ucte="" className="tc-ik-yarim tc-ik-gun" data-git="tarih"><Girdi etiket="Yürürlük tarihi" type="date" required ipucu="Ayın ilk günü önerilir." {...form.alan('tarih')} /></div>
          <div data-ucte="" className="tc-ik-yarim"><Secim etiket="Neden" secenekler={ZAM_NEDENLERI.map((n) => ({ deger: n, baslik: n }))} {...form.alan('neden')} /></div>
          <div data-ucte="" className="tc-ik-tam"><Girdi etiket="Not" placeholder="İsteğe bağlı" {...form.alan('not')} /></div>
        </div>
        <dl className="tc-ikp-onizleme" aria-live="polite">
          <div><dt>Mevcut</dt><dd>{para(mevcut)}</dd></div>
          <div><dt>Yeni</dt><dd>{nb === null ? YOK : para(nb)}</dd></div>
          <div><dt>Fark</dt><dd>{fark === null ? YOK : `${fark >= 0 ? '+' : ''}${fark.toLocaleString('tr-TR')}%`}</dd></div>
        </dl>
        {kilitli && <Bant ton="uyari">Bu tarihten sonra kesinleşmiş bordro var; o aylar değişmez. Fark ödemesini ilgili bordroya ek ödeme olarak girin.</Bant>}
      </FormKarti>
    </FormPenceresi>
  );
}
